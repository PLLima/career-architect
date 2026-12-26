"""
Tests for a run that goes on after it was stopped, failed or lost its app.

Pressing Generate after Stop used to start the whole run again: the company research, the
choice of the entries and every text, although some documents were finished and paid for.
"""

from __future__ import annotations

import json
import tempfile
import unittest
from typing import Any
from unittest.mock import patch

from src.api.continued_run import documents_of_run
from src.api.run_progress import RunSteps
from src.api.schemas import FinishedDocument, GenerateRequest
from src.utils.kept_entries import KEEPING_STRATEGY
from tests.test_kept_entries import LANGUAGES, Studio, _profile

RESEARCH = {
    "strategy": "targeted_resume",
    "cultural_standard": "continental",
    "resolved_language": "fr",
    "company_type": "startup",
    "origin_country": "France",
    "rationale": "A French start-up.",
    "company_summary": "Acme builds analytical engines.",
    "sources": ["https://acme.example"],
    "researched_on": "2026-12-01",
}
APPLICATION = {
    "document_mode": "both",
    "strategy": "targeted_resume",
    "language": "auto",
    "role": "Engineer",
    "company": "Acme",
    "country": "France",
    "job_description": "Python engineer.",
    "provider": "ollama",
}


def _run(studio: Studio, request: dict[str, Any]) -> dict[str, list[dict[str, Any]]]:
    """Every event of one run, by its name."""
    studio.reasoner.reset_mock()
    studio.coder.reset_mock()
    no_pdf = patch("src.api.document_stream.stream_compile_with_auto_repair", return_value=())
    with no_pdf, tempfile.TemporaryDirectory() as folder:
        response = studio.http(folder).post("/api/pipeline/stream", json=request)
    assert response.status_code == 200, response.text
    events: dict[str, list[dict[str, Any]]] = {}
    for block in response.text.split("\n\n"):
        name, _, data = block.partition("\ndata: ")
        if name.startswith("event: "):
            events.setdefault(name.removeprefix("event: "), []).append(json.loads(data))
    return events


class ContinuedResumesTest(unittest.TestCase):
    """The same resume in three languages, stopped in the middle."""

    def setUp(self) -> None:
        self.studio = Studio(_profile())
        self.request = {
            "strategy": KEEPING_STRATEGY,
            "languages": list(LANGUAGES),
            "language": "en",
            "provider": "ollama",
        }
        whole = _run(self.studio, self.request)
        self.first = {event["language"]: event for event in whole["blueprint"]}
        self.steps = whole["status"][-1]["step_count"]
        # The model would now choose something else.
        self.studio.reasoner.analyze_and_filter.return_value = "## Technical Projects\nOther"

    def _finished(self, language: str, *, is_written: bool, **changes: Any) -> dict[str, Any]:
        event = self.first[language]
        return {
            "language": language,
            "blueprint": event["blueprint"],
            "entry_ids": event["entry_ids"],
            "is_written": is_written,
            **changes,
        }

    def _go_on(self, *documents: dict[str, Any], **options: Any) -> dict[str, Any]:
        return _run(
            self.studio, {**self.request, **options, "finished": {"documents": list(documents)}}
        )

    def test_only_what_is_missing_is_written(self) -> None:
        """English is finished, French is planned and Portuguese has nothing yet."""
        events = self._go_on(
            self._finished("en", is_written=True), self._finished("fr", is_written=False)
        )
        self.studio.reasoner.analyze_and_filter.assert_not_called()
        self.assertEqual(self.studio.reasoner.translate_blueprint.call_count, 1)
        self.assertEqual([event["language"] for event in events["blueprint"]], ["pt-br"])
        self.assertEqual([event["language"] for event in events["latex"]], ["fr", "pt-br"])
        self.assertEqual(events["blueprint"][0]["blueprint"], self.first["pt-br"]["blueprint"])
        self.assertEqual(events["blueprint"][0]["entry_ids"], self.first["pt-br"]["entry_ids"])
        self.assertIn(r"\section{Projets techniques}", events["latex"][0]["latex_code"])
        self.studio.coder.generate_latex.assert_not_called()
        self.assertTrue(events["done"][0]["success"])

    def test_the_steps_count_only_what_is_missing(self) -> None:
        """The bar does not stop halfway, and the first step says that the run goes on."""
        finished = [self._finished("en", is_written=True), self._finished("fr", is_written=False)]
        statuses = self._go_on(*finished)["status"]
        self.assertEqual(statuses[0]["message"], "Continuing...")
        self.assertEqual(statuses[0]["step_count"], self.steps - 3 - 1)
        request = GenerateRequest.model_validate(
            {**self.request, "finished": {"documents": finished}}
        )
        names = [document.name for document in documents_of_run(request)]
        self.assertEqual(names, ["resume (FR)", "resume (PT-BR)"])
        self.assertEqual(RunSteps.of_run(documents_of_run(request), "ollama").count, 2 + 2 + 3)

    def test_a_plan_corrected_by_hand_still_gives_the_entries(self) -> None:
        """An edited blueprint has no ids any more, so its own text says what it shows."""
        edited = self.first["en"]["blueprint"].replace("4,000+ rows", "4,000 rows")
        events = self._go_on(
            self._finished("en", is_written=False, blueprint=edited, entry_ids=[]),
            languages=["en", "fr"],
        )
        english = self.studio.coder.generate_latex.call_args_list[0].kwargs["filtered_content"]
        self.assertIn(edited, english)
        self.studio.reasoner.analyze_and_filter.assert_not_called()
        self.assertEqual(events["blueprint"][0]["entry_ids"], self.first["fr"]["entry_ids"])

    def test_a_resume_that_keeps_its_entries_goes_on_too(self) -> None:
        """The other languages keep what was saved for them."""
        self.studio.save(self.first)
        events = self._go_on(self._finished("en", is_written=True), keep_entries=True)
        self.studio.reasoner.translate_blueprint.assert_not_called()
        for event in events["blueprint"]:
            self.assertEqual(event["blueprint"], self.first[event["language"]]["blueprint"])

    def test_nothing_missing_asks_no_model(self) -> None:
        """Every text was there already."""
        events = self._go_on(
            *(self._finished(language, is_written=True) for language in LANGUAGES)
        )
        self.studio.reasoner.translate_blueprint.assert_not_called()
        self.studio.coder.generate_latex.assert_not_called()
        self.assertEqual(sorted(events), ["done", "status", "strategy"])

    def test_a_text_without_its_plan_is_not_written_again(self) -> None:
        """The plan was emptied by hand, so the next language chooses the entries."""
        events = self._go_on(
            self._finished("en", is_written=True, blueprint=""), languages=["en", "fr"]
        )
        self.assertEqual([event["language"] for event in events["latex"]], ["fr"])
        self.studio.reasoner.analyze_and_filter.assert_called_once()

    def test_a_plan_that_is_missing_is_refused(self) -> None:
        """Nothing would be left to write the document from."""
        with self.assertRaisesRegex(ValueError, "needs its blueprint"):
            FinishedDocument(language="en", blueprint=" ")

    def test_a_finished_master_cv_is_not_laid_out_again(self) -> None:
        """The other language is, straight from the Career Database."""
        events = self._go_on(
            {"language": "en", "blueprint": "# Plan", "is_written": True},
            strategy="master_cv",
            languages=["en", "fr"],
        )
        self.assertEqual([event["language"] for event in events["latex"]], ["fr"])


class ContinuedApplicationTest(unittest.TestCase):
    """A resume and its cover letter for one position."""

    def setUp(self) -> None:
        self.studio = Studio(_profile())
        research = patch(
            "src.api.service.DocumentStudioService._resolve_company_strategy",
            side_effect=AssertionError("The company was researched again."),
        )
        research.start()
        self.addCleanup(research.stop)

    def test_the_letter_is_written_from_the_finished_resume(self) -> None:
        """The research and the resume are kept, with the language they were made in."""
        resume = {"language": "fr", "blueprint": "# Plan du CV\nAcme Systems", "is_written": True}
        events = _run(
            self.studio,
            {**APPLICATION, "finished": {"strategy_resolution": RESEARCH, "documents": [resume]}},
        )
        self.assertEqual(events["strategy"][0] | RESEARCH, events["strategy"][0])
        self.assertEqual(
            [(event["document_type"], event["language"]) for event in events["latex"]],
            [("cover_letter", "fr")],
        )
        asked = self.studio.reasoner.analyze_and_filter.call_args.kwargs["job_description"]
        self.assertIn("# Plan du CV", asked)
        self.assertIn("Acme builds analytical engines.", asked)

    def test_a_run_stopped_after_the_research_keeps_it(self) -> None:
        """Nothing was planned yet, and the company is not looked up again."""
        events = _run(self.studio, {**APPLICATION, "finished": {"strategy_resolution": RESEARCH}})
        self.assertEqual(
            [event["document_type"] for event in events["latex"]], ["resume", "cover_letter"]
        )
        self.assertEqual({event["language"] for event in events["latex"]}, {"fr"})


if __name__ == "__main__":
    unittest.main()
