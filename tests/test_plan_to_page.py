"""
Tests for the step from a plan to its page: a one-page resume is laid out without a model,
and a plan in a form of its own is still written by one.
"""

from __future__ import annotations

import json
import tempfile
import unittest
from typing import Any
from unittest.mock import MagicMock

from src.api.app import create_app
from src.api.service import DocumentStudioService
from src.utils.data_sanitizer import sanitize_professional_data
from src.utils.pdf_compiler import PDFCompiler
from src.utils.resume_content import ResumeChoice, build_resume_content
from src.utils.resume_plan import write_plan
from tests.shared_fixtures import LocalClient, rich_profile

REFS = ("proj-1", "proj-2", "exp-1", "exp-2", "edu-1", "award-1")


def _plan(language: str = "en", strategy: str = "targeted_resume") -> str:
    sanitized = sanitize_professional_data(rich_profile(), strategy, target_language=language)
    choice = ResumeChoice(
        refs=REFS,
        target_matches=frozenset({"proj-1"}),
        summary="Engineer who builds **careful** machines.",
        skill_ids=frozenset({"skill-1"}),
    )
    return write_plan(
        build_resume_content(
            sanitized, choice, language=language, strategy=strategy, cultural_standard="anglo_saxon"
        )
    )


class PlanToPageTest(unittest.TestCase):
    """What the page shows is the plan, and nothing but the plan."""

    def setUp(self) -> None:
        self.coder = MagicMock(model_name="m")
        self.coder.generate_latex.return_value = "\\section{Written by a model}\nText."
        self.database = MagicMock()
        self.database.get_professional_data.return_value = rich_profile()

    def _lay_out(self, plan: str, **options: Any) -> tuple[str, list[tuple[str, dict[str, Any]]]]:
        """The LaTeX of the plan, and every event on the way."""
        with tempfile.TemporaryDirectory() as folder:
            studio = DocumentStudioService(
                db_factory=lambda: self.database,
                coder_factory=lambda: self.coder,
                compiler=PDFCompiler(output_dir=folder),
            )
            response = LocalClient(create_app(studio)).post(
                "/api/pipeline/latex/stream",
                json={"blueprint": plan, "provider": "ollama", "compile_pdf": False, **options},
            )
        self.assertEqual(response.status_code, 200, response.text)
        events = [
            (name.removeprefix("event: "), json.loads(data))
            for name, _, data in (
                block.partition("\ndata: ") for block in response.text.split("\n\n")
            )
            if name.startswith("event: ")
        ]
        return next(data["latex_code"] for name, data in events if name == "latex"), events

    def test_a_plan_becomes_its_page_without_a_model(self) -> None:
        """In every language and strategy, as one page that says what happened."""
        for language in ("en", "fr", "pt-br"):
            for strategy in ("targeted_resume", "generalist_online_resume", "networking_resume"):
                with self.subTest(language=language, strategy=strategy):
                    latex, events = self._lay_out(
                        _plan(language, strategy),
                        language=language,
                        strategy=strategy,
                        compile_pdf=True,
                    )
                    self.assertIn(r"\textbf{careful} machines.", latex)
                    self.assertEqual(latex.count(r"\begin{document}"), 1)
                    statuses = [data for name, data in events if name == "status"]
                    self.assertIn("without an AI model", statuses[0]["detail"])
                    self.assertEqual([data["step"] for data in statuses], [1, 2])
                    self.assertEqual(statuses[0]["step_count"], 2)
                    compiled = next(data for name, data in events if name == "compiled")
                    self.assertTrue(compiled["success"])
                    self.assertEqual(compiled["page_count"], 1)
        self.coder.generate_latex.assert_not_called()

    def test_an_edited_plan_is_printed_as_it_was_edited(self) -> None:
        """An entry removed, a bullet reworded and a new summary are not brought back."""
        plan = _plan()
        blocks = plan.split("\n\n")
        removed = next(block for block in blocks if block.startswith("### ") and "Role:" in block)
        project = next(block for block in blocks if "[TARGET MATCH]" in block)
        bullet = project.splitlines()[-1]
        name = removed.split("**")[1]
        edited = "\n\n".join(block for block in blocks if block != removed)
        edited = edited.replace(bullet, "- Typed by hand & kept.").replace("careful", "quick")
        latex, _ = self._lay_out(edited)
        self.assertNotIn(name, latex)
        self.assertIn(r"\item Typed by hand \& kept.", latex)
        self.assertIn(r"\textbf{quick} machines.", latex)
        self.assertNotIn("careful", latex)
        self.coder.generate_latex.assert_not_called()

    def test_a_plan_in_a_form_of_its_own_goes_to_the_model(self) -> None:
        """An instruction, a heading of the user's own and an older plan lose nothing."""
        plan = _plan()
        for foreign in (
            f"{plan}\n\n(make this shorter)",
            f"{plan}\n\n## Hobbies of mine\n- Chess",
            "[TARGET MATCH] Embedded Linux Project",
        ):
            with self.subTest(end=foreign[-30:]):
                self.coder.generate_latex.reset_mock()
                latex, events = self._lay_out(foreign)
                self.assertIn("Written by a model", latex)
                given = self.coder.generate_latex.call_args.kwargs["filtered_content"]
                self.assertIn(foreign, given)
                detail = next(data["detail"] for name, data in events if name == "status")
                self.assertIn("lines in a form of their own", detail)

    def test_the_page_shows_the_profile_of_its_plan(self) -> None:
        """Without a profile there is no name to print, so the model writes as before."""
        latex, _ = self._lay_out(_plan(), professional_id="prof-7")
        self.assertIn(rich_profile()["name"], latex)
        self.database.get_professional_data.assert_called_with(professional_id="prof-7")
        self.database.get_professional_data.return_value = None
        latex, _ = self._lay_out(_plan())
        self.assertIn("Written by a model", latex)


if __name__ == "__main__":
    unittest.main()
