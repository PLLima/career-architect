"""Tests for a one-page resume that is still too long in its tightest layout."""

from __future__ import annotations

import tempfile
import unittest
from itertools import pairwise
from typing import Any
from unittest.mock import MagicMock, patch

from src.api.app import create_app
from src.api.blueprint_stage import shorter_plans, write_blueprint
from src.api.run_progress import shortened
from src.api.schemas import CompileResponse
from src.api.service import DocumentStudioService
from src.prompts.strategy_rules import CulturalStandard
from src.utils.company_profile import CompanyProfile
from src.utils.content_fit import shorter_choices, what_changed
from src.utils.data_sanitizer import sanitize_professional_data
from src.utils.pdf_compiler import PDFCompiler
from src.utils.resume_content import ResumeChoice, ResumeContent, build_resume_content
from src.utils.shared_selection import EarlierResume, SharedSelection
from src.utils.strategy_resolution import StrategyResolution
from tests.shared_fixtures import LocalClient, choice_answer, rich_profile, sse_events
from tests.test_shared_selection import job_for, stub_reasoner

REFS = (
    *("exp-1", "proj-1", "proj-3", "exp-2", "exp-3", "proj-2", "edu-1"),
    *("award-2", "award-1", "int-1", "int-2"),
)
DETAILS = tuple(f"{number} detail, told in as many words as it takes." * 3
                for number in ("First", "Second", "Third"))
CHOICE = ResumeChoice(
    refs=REFS,
    target_matches=frozenset({"exp-1", "proj-1"}),
    bullets={"proj-1": DETAILS},
    summary="Engineer.",
)


def _content(choice: ResumeChoice, standard: CulturalStandard = "continental") -> ResumeContent:
    data = sanitize_professional_data(rich_profile(), "targeted_resume", target_language="en")
    return build_resume_content(
        data, choice, language="en", strategy="targeted_resume", cultural_standard=standard
    )


def _steps(choice: ResumeChoice) -> list[ResumeChoice]:
    brief = ResumeChoice(refs=choice.refs, summary=choice.summary)
    return list(shorter_choices(choice, _content(choice), _content(brief)))


class ShorterChoicesTest(unittest.TestCase):
    """The least relevant goes first, one step at a time."""

    def test_details_go_before_entries(self) -> None:
        """First to two details, then to the brief text, the less relevant match first."""
        steps = _steps(CHOICE)
        self.assertEqual(steps[0].bullets["proj-1"], DETAILS[:2])
        self.assertEqual(steps[0].refs, REFS)
        shown = [
            {ref: len(step.bullets.get(ref, ("", "", ""))) for ref in ("proj-1", "exp-1")}
            for step in steps[:4]
        ]
        self.assertEqual(
            shown,
            [
                {"proj-1": 2, "exp-1": 3},
                {"proj-1": 2, "exp-1": 2},
                {"proj-1": 1, "exp-1": 2},
                {"proj-1": 1, "exp-1": 1},
            ],
        )
        self.assertTrue(all(step.target_matches == CHOICE.target_matches for step in steps))

    def test_then_the_least_relevant_entries_take_turns(self) -> None:
        """An interest, a job or project, an achievement; two of each kind of work stay."""
        refs = [step.refs for step in _steps(CHOICE)[3:]]
        gone = [
            next(iter(set(before) - set(after)))
            for before, after in pairwise(refs)
        ]
        self.assertEqual(gone, ["int-2", "proj-2", "award-1", "exp-3"])
        for kind, left in (("proj", 2), ("exp", 2), ("award", 1), ("int", 1), ("edu", 1)):
            self.assertEqual(sum(ref.startswith(kind) for ref in refs[-1]), left)

    def test_a_target_match_is_never_left_out(self) -> None:
        """Even when it was named last."""
        choice = ResumeChoice(
            refs=("proj-1", "proj-2", "proj-3"), target_matches=frozenset({"proj-3"})
        )
        self.assertEqual(_steps(choice)[-1].refs, ("proj-1", "proj-3"))

    def test_a_short_resume_has_nothing_to_leave_out(self) -> None:
        """An entry that is no longer stored costs nothing either."""
        choice = ResumeChoice(refs=("proj-2", "proj-9"), target_matches=frozenset({"proj-9"}))
        self.assertEqual(_steps(choice), [])

    def test_the_user_reads_what_is_gone(self) -> None:
        """One sentence, in the words people know the entries by."""
        full = _content(CHOICE)
        changes = [what_changed(full, _content(step)) for step in _steps(CHOICE)]
        titles = {entry.ref: entry.title for name in ("projects", "experiences", "achievements")
                  for entry in full.section(name).entries}
        self.assertEqual(changes[0], f"says less about {titles['proj-1']}")
        self.assertEqual(
            changes[1], f"says less about {titles['proj-1']} and {titles['exp-1']}"
        )
        interest = full.section("interests").lines[1].label
        self.assertTrue(changes[4].startswith(f"leaves out {interest} and says less about "))
        self.assertIn(f"{titles['proj-2']}, ", changes[-1])
        self.assertEqual(
            shortened(None, "leaves out Chess"),
            "To fit on one page, the resume leaves out Chess. The plan says what the page "
            "shows now.",
        )
        self.assertTrue(shortened(2, "leaves out Chess").startswith("To fit on 2 pages, the"))


class KeptResumeTest(unittest.TestCase):
    """The user asked for exactly the entries of the last resume."""

    def test_its_entries_are_never_left_out(self) -> None:
        """The same run without an earlier resume has shorter plans to offer."""
        chosen = choice_answer(dict.fromkeys(REFS, "Fits."), "Engineer.", targets=["exp-1"])
        job = job_for(
            stub_reasoner(chosen), "en", strategy="targeted_resume", profile=rich_profile()
        )
        shared = SharedSelection()
        write_blueprint(job, shared)
        self.assertTrue(list(shorter_plans(job, shared)))
        shared.earlier = EarlierResume(saved_at="", entries=())
        self.assertEqual(list(shorter_plans(job, shared)), [])


class ShorterPageTest(unittest.TestCase):
    """The whole run, with a page that has room for a number of lines."""

    def setUp(self) -> None:
        self.lines_that_fit = 0
        self.built: list[int] = []
        self.reasoner = MagicMock(model_name="m")
        self.reasoner.analyze_and_filter.return_value = choice_answer(
            {ref: "Fits." for ref in REFS}, "Engineer.", targets=["exp-1", "proj-1"]
        )
        self.reasoner.translate_blueprint.return_value = '{"summary": "Ingénieure."}'
        self.coder = MagicMock(model_name="m")
        self.coder.fix_latex.side_effect = RuntimeError("Not asked in these tests.")

    def _compile(self, latex: str) -> CompileResponse:
        lines = latex.count(r"\item") + latex.count(r"\resumeAchievement{")
        self.built.append(lines)
        is_long = lines > self.lines_that_fit
        return CompileResponse(
            success=True,
            pdf_path="a.pdf",
            tex_path="a.tex",
            sanitized_latex=latex,
            log_output="",
            diagnostics=[],
            page_count=1 + is_long,
            page_overflow=is_long,
            max_pages=1,
        )

    def _run(self, **request: Any) -> list[tuple[str, dict[str, Any]]]:
        database, research = MagicMock(), MagicMock()
        database.get_professional_data.return_value = rich_profile()
        database.get_historical_documents.return_value = []
        research.resolve_strategy.side_effect = lambda **asked: StrategyResolution(
            strategy=asked["requested_strategy"],
            cultural_standard="anglo_saxon",
            resolved_language=asked["language"],
            rationale="",
            company_profile=CompanyProfile(),
        )
        body = {
            "strategy": "targeted_resume",
            "document_mode": "resume",
            "language": "en",
            "provider": "ollama",
            "role": "Engineer",
            "company": "Acme",
            "country": "Ireland",
            "job_description": "Embedded systems.",
            **request,
        }
        with (
            tempfile.TemporaryDirectory() as folder,
            patch.object(
                DocumentStudioService, "_compiler_for", lambda *_args: self._compile
            ),
        ):
            studio = DocumentStudioService(
                db_factory=lambda: database,
                reasoner_factory=lambda: self.reasoner,
                coder_factory=lambda: self.coder,
                compiler=PDFCompiler(output_dir=folder),
                company_research_client=research,
            )
            response = LocalClient(create_app(studio)).post("/api/pipeline/stream", json=body)
        self.assertEqual(response.status_code, 200, response.text)
        return sse_events(response.text)

    @staticmethod
    def _last(events: list[tuple[str, dict[str, Any]]], name: str) -> dict[str, Any]:
        return [data for event, data in events if event == name][-1]

    def _lines(self) -> int:
        """How many lines the page takes with everything on it."""
        self.lines_that_fit = 99
        self._run()
        lines = self.built[-1]
        self.built.clear()
        return lines

    def test_the_plan_and_the_page_say_what_is_left(self) -> None:
        """Without a model, and with the plan sent again before the page."""
        self.lines_that_fit = self._lines() - 1
        events = self._run()
        names = [name for name, _ in events if name != "status"]
        self.assertEqual(
            names,
            ["strategy", "blueprint", "latex", "latex", "blueprint", "latex", "compiled", "done"],
        )
        first, second = [data["blueprint"] for name, data in events if name == "blueprint"]
        self.assertEqual(len(first.splitlines()) - len(second.splitlines()), 1)
        compiled = self._last(events, "compiled")
        self.assertFalse(compiled["page_overflow"])
        self.assertIn("To fit on one page, the resume says less about ", compiled["left_out"])
        self.assertEqual(self._last(events, "latex")["latex_code"], compiled["sanitized_latex"])
        details = [data["detail"] for name, data in events if name == "status"]
        self.assertIn("least relevant parts are being left out", details[-1])
        self.coder.fix_latex.assert_not_called()
        self.coder.generate_latex.assert_not_called()

    def test_the_letter_is_written_from_the_shorter_resume(self) -> None:
        """It tells the same story as the page that is sent with it."""
        self.lines_that_fit = self._lines() - 5
        self.coder.generate_latex.return_value = "Dear team,"
        events = self._run(document_mode="both")
        shorter = [data for name, data in events if name == "blueprint"][1]["blueprint"]
        asked = self.reasoner.analyze_and_filter.call_args.kwargs
        self.assertEqual(asked["document_type"], "cover_letter")
        self.assertIn(shorter, asked["job_description"])

    def test_a_page_that_nothing_makes_fit_is_repaired_as_before(self) -> None:
        """The plan stays whole, and the model shortens the text."""
        self.lines_that_fit = 1
        events = self._run()
        self.assertEqual(sum(name == "blueprint" for name, _ in events), 1)
        self.assertGreater(len(self.built), 10)
        self.coder.fix_latex.assert_called_once()
        self.assertEqual(self._last(events, "compiled")["left_out"], "")

    def test_a_plan_that_someone_read_is_never_shortened(self) -> None:
        """It may have been edited since, so what it says is what is printed."""
        self.lines_that_fit = self._lines()
        plan = self._last(self._run(), "blueprint")["blueprint"]
        self.lines_that_fit -= 1
        finished = {"documents": [{"language": "en", "blueprint": plan, "is_written": False}]}
        events = self._run(finished=finished)
        self.assertNotIn("blueprint", [name for name, _ in events])
        self.coder.fix_latex.assert_called_once()

    def test_languages_never_lose_an_entry_of_their_own(self) -> None:
        """They all show the same ones, so the model shortens the texts instead."""
        general = {"strategy": "generalist_online_resume", "company": "", "role": ""}
        for languages, plans in ((["en", "fr"], 2), (["en"], 2)):
            with self.subTest(languages=languages):
                self.coder.fix_latex.reset_mock()
                self.lines_that_fit = 99
                self._run(**general, languages=languages)
                self.lines_that_fit = self.built[-1] - 1
                events = self._run(**general, languages=languages)
                self.assertEqual(sum(name == "blueprint" for name, _ in events), plans)
                self.assertEqual(self.coder.fix_latex.called, len(languages) > 1)
        # The ids that a saved resume remembers are those of the page.
        first, second = [data["entry_ids"] for name, data in events if name == "blueprint"]
        self.assertEqual(len(set(first) - set(second)), 1)


if __name__ == "__main__":
    unittest.main()
