"""Tests for what a run says while people wait: numbered steps in plain words."""

import json
import re
import unittest
from typing import Any
from unittest.mock import MagicMock

from src.api.continued_run import documents_of_run
from src.api.latex_stage import (
    AutoRepairSpec,
    RepairTarget,
    Stage2RenderSpec,
    stream_compile_with_auto_repair,
    stream_stage2_latex,
)
from src.api.run_progress import (
    RunDocument,
    RunSteps,
    StepText,
    continuing,
    creating_pdf,
    fitting,
    planning,
    proofreading,
    reading_database,
    repairing,
    researching,
    writing,
)
from src.api.schemas import CompileResponse, DiagnosticSchema, GenerateRequest
from src.config import LLMProviderName
from src.utils.pii_shield import PIIShield

_RESUME = RunDocument("resume", "en", "targeted_resume")
_LETTER = RunDocument("cover_letter", "fr", "targeted_resume")
_MASTER = RunDocument("resume", "pt-br", "master_cv", from_database=True)
# Tools and inner names that only a developer knows.
_INNER_NAMES = re.compile(
    r"pdflatex|latex|mongo|token|coder|reasoner|blueprint|deterministic|stage|sse", re.IGNORECASE
)


def _compiled(**values: Any) -> CompileResponse:
    given = {
        "success": True,
        "pdf_path": "",
        "tex_path": "",
        "sanitized_latex": "TEX",
        "log_output": "",
        "diagnostics": [],
        "max_pages": 1,
    }
    return CompileResponse.model_validate(given | values)


def _statuses(events: list[str]) -> list[dict[str, Any]]:
    return [
        json.loads(event.split("data: ", 1)[1])
        for event in events
        if event.startswith("event: status")
    ]


class TestRunProgress(unittest.TestCase):
    """
    The texts named tools ("Compiling with pdflatex"), nothing said that a letter was being
    proofread, and nothing told how far a run was.
    """

    def test_a_run_counts_its_steps(self) -> None:
        """A letter has one more step in Cloud Mode, and a Master CV is not planned."""
        runs: tuple[tuple[str, list[RunDocument], LLMProviderName, int], ...] = (
            ("pair", [_RESUME, _LETTER], "gemini", 9),
            ("local pair", [_RESUME, _LETTER], "ollama", 8),
            ("Master CV in three languages", [_MASTER] * 3, "gemini", 8),
        )
        for name, documents, provider, count in runs:
            with self.subTest(run=name):
                self.assertEqual(RunSteps.of_run(documents, provider).count, count)
        self.assertEqual(RunSteps.from_blueprint(_LETTER, "gemini").count, 3)

    def test_the_documents_of_a_run_are_known_before_it_starts(self) -> None:
        """The number of steps does not change on the way."""
        for request, names in (
            ({"document_mode": "both", "language": "fr"}, ["resume (EN)", "cover letter (EN)"]),
            (
                {"strategy": "master_cv", "languages": ["en", "fr"]},
                ["Master CV (EN)", "Master CV (FR)"],
            ),
            ({"strategy": "generalist_online_resume", "languages": ["fr"]}, ["resume (FR)"]),
        ):
            with self.subTest(request=request):
                documents = documents_of_run(GenerateRequest.model_validate(request))
                self.assertEqual([document.name for document in documents], names)

    def test_every_text_is_plain_and_says_what_happens(self) -> None:
        """A message ends in "...", a detail is a sentence, and neither names a tool."""
        failed = _compiled(success=False, diagnostics=[DiagnosticSchema(message="Undefined")])
        texts: list[StepText] = [
            researching("Acme", "targeted_resume"),
            researching("", "networking_resume", reads_links=True),
            researching("", "master_cv"),
            reading_database(),
            fitting(_RESUME),
            repairing(_RESUME, failed, 1, 2),
            repairing(_LETTER, _compiled(page_count=2, page_overflow=True), 2, 2),
            planning(_MASTER, same_entries=True),
            continuing(),
            planning(RunDocument("resume", "en", "generalist_online_resume")),
            writing(_RESUME, from_plan=True),
            *(
                step(document)
                for step in (planning, writing, proofreading, creating_pdf)
                for document in (_RESUME, _LETTER, _MASTER)
            ),
        ]
        for text in texts:
            with self.subTest(text=text):
                self.assertTrue(text.message.endswith("..."))
                self.assertTrue(text.detail.endswith("."))
                self.assertIsNone(_INNER_NAMES.search(f"{text.message} {text.detail}"))
        self.assertEqual(texts[0].message, "Researching Acme...")
        self.assertEqual(texts[1].message, "Researching the company...")
        self.assertIn("because of 1 error in the document", texts[5].detail)
        self.assertIn("It has 2 pages and the limit is 1", texts[6].detail)
        self.assertIn("(attempt 2 of 2)", texts[6].detail)
        self.assertIn("in Portuguese", texts[7].detail)

    def test_a_letter_says_when_it_is_proofread(self) -> None:
        """Only in Cloud Mode, where a model does it."""
        written = "Writing the cover letter (FR)..."
        cases: tuple[tuple[LLMProviderName, list[str]], ...] = (
            ("gemini", [written, "Proofreading the cover letter (FR)..."]),
            ("ollama", [written]),
        )
        for provider, messages in cases:
            with self.subTest(provider=provider):
                coder = MagicMock(provider=provider)
                coder.generate_latex.return_value = "Bonjour"
                spec = Stage2RenderSpec(
                    provider=provider,
                    coder=coder,
                    shield=PIIShield(),
                    clean_fn=str,
                    target=RepairTarget("cover_letter", "fr", "targeted_resume", None),
                    sanitized_data={"name": "Ada Lovelace"},
                )
                steps = RunSteps.from_blueprint(_LETTER, provider)
                statuses = _statuses(list(stream_stage2_latex(spec, "PLAN", steps)))
                self.assertEqual([status["message"] for status in statuses], messages)
                self.assertEqual([status["step"] for status in statuses], [1, 2][: len(messages)])
                self.assertEqual(statuses[0]["document_type"], "cover_letter")
                self.assertEqual(statuses[0]["language"], "fr")

    def test_page_fitting_and_repairs_stay_in_the_step_of_the_pdf(self) -> None:
        """The run does not seem to go further, or back, while a document is corrected."""
        long = _compiled(page_count=2, page_overflow=True)
        coder = MagicMock()
        coder.fix_latex.return_value = "SHORTER"
        spec = AutoRepairSpec(
            coder=coder,
            shield=PIIShield(),
            compile_fn=MagicMock(side_effect=[long, _compiled(page_count=1)]),
            clean_fn=str,
            target=RepairTarget("resume", "en", "targeted_resume", None),
        )
        steps = RunSteps(count=5, number=4)
        statuses = _statuses(list(stream_compile_with_auto_repair(spec, "TEX", steps)))
        self.assertEqual(
            [status["stage"] for status in statuses], ["compiler", "fit", "repair", "compiler"]
        )
        self.assertEqual({(status["step"], status["step_count"]) for status in statuses}, {(5, 5)})


if __name__ == "__main__":
    unittest.main()
