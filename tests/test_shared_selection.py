"""
Tests for resumes written in several languages: the entries are chosen once and
every language shows the same ones.
"""

from __future__ import annotations

import json
import tempfile
import unittest
from dataclasses import replace
from typing import Any
from unittest.mock import MagicMock, patch

from src.agents.reasoner import ReasonerAgent
from src.api.app import create_app
from src.api.blueprint_stage import BlueprintJob, write_blueprint
from src.api.http_errors import describe_error
from src.api.service import DocumentStudioService
from src.prompts.local_prompts import get_section_titles
from src.utils.data_sanitizer import (
    compact_professional_data_for_llm,
    sanitize_professional_data,
)
from src.utils.entry_choice import EntryChoiceError
from src.utils.entry_refs import with_entry_refs
from src.utils.pdf_compiler import PDFCompiler
from src.utils.pii_shield import PIIShield
from src.utils.resume_content import ResumeChoice
from src.utils.shared_selection import LeadBlueprint, SharedSelection, translated_choice
from tests.shared_fixtures import (
    LocalClient,
    StubAgent,
    choice_answer,
    sse_events,
    trilingual_profile,
)

GENERALIST = "generalist_online_resume"
SUMMARY = "Engineer of calibrated ML systems, tested on 4,000+ rows."
REASONS = {
    "proj-2": "Shows forecasting.",
    "exp-1": "Real users.",
    "award-1": "Recent teamwork.",
}
LEAD_ANSWER = choice_answer(REASONS, SUMMARY)

LEAD_TEXT = """## Professional Summary

Engineer of calibrated ML systems, tested on 4,000+ rows.

## Education

### [**CentraleSupélec**](https://centralesupelec.fr)
**Role:** Master of Engineering | **Location:** France | **Date:** Expected: Jun 2027
- Awarded **BRAFITEC** scholarship (100% merit).

## Technical & Language Skills

- **Languages:** C#, Python
- **Spoken Languages:** English (Native), French (Fluent – C1)

## Technical Projects

### [**UK Energy Forecasting**](https://github.com/ada/energy) [Why?](#why "Shows forecasting.")
**Date:** Nov 2025 -- Jan 2026
- Forecasting across 4,000+ rows.

## Experience

### [**Acme Systems**](https://acme.test) [Why?](#why "Real users.")
**Role:** Software Engineer | **Location:** France | **Date:** Jan 2024 -- Present
- Served 120+ cases.

## Achievements

- **Airbus & IBM Hackathon** | *Top 10 Finalist* | Jun 2026 [Why?](#why "Recent teamwork.")"""


def profile_with_choices() -> dict[str, Any]:
    """The fictional career, with more projects than one page has room for."""
    profile = trilingual_profile()
    profile["experiences"][0]["briefDescription"] = {"en": "Served 120+ cases."}
    profile["projects"] += [
        {
            "_id": f"proj-{number}",
            "name": {"en": name},
            "timeline": {"startDate": f"{year}-01", "endDate": f"{year}-03"},
            "briefDescription": {"en": f"{name} in Python."},
        }
        for number, name, year in ((3, "Chess", 2023), (4, "Chess Engine", 2022))
    ]
    return profile


def job_for(
    reasoner: Any,
    language: str,
    *,
    strategy: str = GENERALIST,
    standard: str = "anglo_saxon",
    profile: dict[str, Any] | None = None,
    **changes: Any,
) -> BlueprintJob:
    """The job of one document, as the pipeline builds it."""
    sanitized = sanitize_professional_data(
        profile or trilingual_profile(), strategy, target_language=language
    )
    return replace(
        BlueprintJob(
            reasoner=reasoner,
            shield=PIIShield.from_professional_data(sanitized),
            job_description="Generalist. Reach me at ada@example.com.",
            candidate=compact_professional_data_for_llm(
                with_entry_refs(sanitized), strategy, cultural_standard=standard
            ),
            sanitized=sanitized,
            strategy=strategy,
            document_type="resume",
            language=language,
            cultural_standard=standard,
        ),
        **changes,
    )


def stub_reasoner(answer: str = LEAD_ANSWER) -> MagicMock:
    """A model that chooses what `answer` says and translates in two words."""
    reasoner = MagicMock()
    reasoner.analyze_and_filter.return_value = answer
    reasoner.translate_blueprint.return_value = json.dumps(
        {"summary": "Écrivez à CANDIDATEEMAILTOKEN.", "reasons": {"exp-1": "Vrais utilisateurs."}}
    )
    return reasoner


class TestLabels(unittest.TestCase):
    """The refs a model answers with."""

    def test_refs_point_to_the_same_entries_in_every_language(self) -> None:
        """Labels follow the stored order, whatever the language or the trimming."""
        for language in ("en", "fr", "pt-br"):
            prepared = job_for(None, language).candidate
            self.assertEqual([p["ref"] for p in prepared["projects"]], ["proj-1", "proj-2"])
            self.assertEqual([e["ref"] for e in prepared["education"]], ["edu-1"])
            by_event = {a["event"]: a["ref"] for a in prepared["achievements"]}
            self.assertEqual(by_event["Airbus & IBM Hackathon"], "award-1")
        self.assertEqual(with_entry_refs({"projects": ["text"]})["projects"], ["text"])


class TestTranslatedParts(unittest.TestCase):
    """What a translation may change: the words, never the choice or a fact."""

    def test_a_new_number_is_not_used(self) -> None:
        """A reason or a summary with a number the first language does not state is left out."""
        choice = ResumeChoice(
            refs=("proj-2", "exp-1"),
            reasons={"proj-2": "Forecasting.", "exp-1": "Used by 120 people."},
            bullets={"proj-2": ("Shortened in English.",)},
            summary=SUMMARY,
        )
        answer = {
            "summary": "Testé sur 4 000+ lignes.",
            "reasons": {"proj-2": "Prévision.", "exp-1": "Utilisé par 9 999 personnes.", "x": 3},
        }
        translated = translated_choice(answer, choice, "Référence.")
        self.assertEqual(translated.summary, "Testé sur 4 000+ lignes.")
        self.assertEqual(translated.reasons, {"proj-2": "Prévision."})
        self.assertEqual((translated.refs, translated.bullets), (choice.refs, {}))
        for unusable in ({}, {"summary": "12 prix", "reasons": []}, {"summary": 3}):
            fallback = translated_choice(unusable, choice, "Référence.")
            self.assertEqual((fallback.summary, fallback.reasons), ("Référence.", {}))


class TestWriteBlueprint(unittest.TestCase):
    """One choice, then translations; and what happens when something is missing."""

    def setUp(self) -> None:
        self.reasoner = stub_reasoner()
        self.profile = profile_with_choices()
        # Only one project fits the answer below; the others would fill the page.
        self.profile["projects"] = self.profile["projects"][1:2]
        self.profile["skills"] = self.profile["skills"][:2]

    def _write(self, language: str, shared: SharedSelection | None = None, **changes: Any) -> str:
        return write_blueprint(
            job_for(self.reasoner, language, profile=self.profile, **changes), shared
        )

    def test_the_plan_is_written_from_the_database(self) -> None:
        """The model gives refs, reasons and a summary; everything else is stored."""
        self.reasoner.analyze_and_filter.return_value = LEAD_ANSWER.replace("proj-2", "proj-1")
        self.profile["projects"][0]["techStackRefs"] = ["sk-1", "sk-2"]
        self.assertEqual(self._write("en"), LEAD_TEXT)
        call = self.reasoner.analyze_and_filter.call_args.kwargs
        self.assertNotIn("ada@example.com", call["job_description"])
        self.assertEqual(call["cultural_standard"], "anglo_saxon")

    def test_the_first_language_chooses_and_the_next_one_translates(self) -> None:
        """One selection call, one short translation call, contact data masked in both."""
        shared = SharedSelection()
        self._write("en", shared)
        assert shared.lead is not None
        with_mail = replace(shared.lead.choice, summary="Write to ada@example.com.")
        shared.lead = replace(shared.lead, choice=with_mail)
        french = self._write("fr", shared, standard="continental")
        self.assertIn("## Profil professionnel\n\nÉcrivez à ada@example.com.", french)
        self.assertIn("UK Energy Forecasting", french)
        self.assertIn('[Why?](#why "Vrais utilisateurs.")', french)
        prompt = self.reasoner.translate_blueprint.call_args.args[0]
        self.assertIn("CANDIDATEEMAILTOKEN", prompt)
        self.assertNotIn("ada@example.com", prompt)
        self.assertIn('"exp-1": "Real users."', prompt)
        self.assertIn("Étudiante en **ingénierie informatique**", prompt)
        self.assertEqual(self.reasoner.analyze_and_filter.call_count, 1)

    def test_an_unreadable_translation_keeps_the_entries(self) -> None:
        """The profile's own summary stands in; the entries stay the same."""
        shared = SharedSelection()
        self._write("en", shared)
        self.reasoner.translate_blueprint.return_value = "Sorry, I cannot do that."
        text = self._write("fr", shared)
        self.assertIn("Étudiante en **ingénierie informatique**", text)
        self.assertIn("UK Energy Forecasting", text)
        self.assertEqual(self.reasoner.analyze_and_filter.call_count, 1)

    def test_without_a_known_choice_the_next_language_gets_the_first_plan(self) -> None:
        """The model then chooses again, tied to the entries of the first plan."""
        chosen = SharedSelection()
        self._write("en", chosen)
        for lead in (LeadBlueprint("en", "A text of my own"), chosen.lead):
            assert lead is not None
            self.reasoner.analyze_and_filter.reset_mock()
            job = job_for(self.reasoner, "fr", profile=self.profile)
            job.sanitized.pop("i18n_strings")
            self.reasoner.translate_blueprint.return_value = "{}"
            text = write_blueprint(job, SharedSelection(lead))
            self.assertIn("UK Energy Forecasting", text)
            context = self.reasoner.analyze_and_filter.call_args.kwargs["job_description"]
            self.assertIn("SAME ENTRIES", context)
            self.assertIn(lead.text, context)

    def test_an_answer_without_entries_is_asked_for_once_more(self) -> None:
        """The second answer counts; two without any end in a sentence people understand."""
        self.reasoner.analyze_and_filter.side_effect = ["I would show the forecasts.", LEAD_ANSWER]
        self.assertIn("UK Energy Forecasting", self._write("en"))
        first, second = self.reasoner.analyze_and_filter.call_args_list
        self.assertNotIn("YOUR LAST ANSWER", first.kwargs["job_description"])
        self.assertIn("YOUR LAST ANSWER NAMED NO", second.kwargs["job_description"])
        self.reasoner.analyze_and_filter.side_effect = ["", '{"entries": []}']
        with self.assertRaises(EntryChoiceError) as refused:
            self._write("en")
        self.assertEqual(
            describe_error(refused.exception),
            "The AI model did not say which entries to show. Generate the resume again, or "
            "switch to another model.",
        )

    def test_an_empty_database_asks_no_model(self) -> None:
        """There is nothing to choose from, and the text says what to add."""
        with self.assertRaisesRegex(EntryChoiceError, "Add your education, experiences"):
            write_blueprint(job_for(self.reasoner, "en", profile={"name": "Ada"}))
        self.reasoner.analyze_and_filter.assert_not_called()

    def test_a_summary_the_plan_cannot_hold_gives_way_to_the_stored_one(self) -> None:
        """Python must know its own plan again, so that no model has to lay it out."""
        # A handout's first line in bold is its headline.
        self.reasoner.analyze_and_filter.return_value = choice_answer(REASONS, "**Engineer**")
        text = self._write("en", strategy="networking_resume")
        self.assertNotIn("\n**Engineer**\n", text)
        self.assertIn("student building **calibrated** ML & C# systems.", text)

    def test_a_letter_and_a_master_cv_are_written_by_the_model(self) -> None:
        """Both answers are texts; a Master CV lists its achievements as they are stored."""
        self.reasoner.analyze_and_filter.return_value = "Dear team,"
        self.assertEqual(self._write("en", document_type="cover_letter"), "Dear team,")
        self.reasoner.analyze_and_filter.return_value = (
            "## Summary\nEngineer.\n\n## Projects\n### UK Energy Forecasting [TARGET MATCH]\n\n"
            '## Achievements\n- Airbus & IBM Hackathon, a prize [Why?](#why "Teamwork.")\n\n## End'
        )
        shared = SharedSelection()
        text = self._write("en", shared, strategy="master_cv")
        self.assertIn(
            '- **Airbus & IBM Hackathon** | *Top 10 Finalist* | Jun 2026 [Why?](#why "Teamwork.")',
            text,
        )
        self.assertIn("BRAFITEC Excellence Scholarship", text)
        self.assertNotIn("a prize", text)
        self.assertTrue(text.startswith("## Summary") and text.endswith("## End"))
        french = self._write("fr", shared, strategy="master_cv")
        volunteering = get_section_titles("fr", master=True)["volunteering"]
        for kept in (volunteering, "Student Outreach", "[TARGET MATCH]"):
            self.assertIn(kept, french)
        without_section = "## Summary\nEngineer."
        self.reasoner.analyze_and_filter.return_value = without_section
        self.assertEqual(self._write("en", strategy="master_cv"), without_section)

    def test_the_translation_is_a_short_call_without_thinking(self) -> None:
        """The Reasoner's own model translates, with no extended thinking."""
        stub = StubAgent("{}")
        with patch("src.agents.reasoner.AgentFactory.create_agent", return_value=stub):
            reasoner = ReasonerAgent(model_name="m", provider="ollama")
        self.assertEqual(reasoner.translate_blueprint("Translate", keep_alive="5m"), "{}")
        call = stub.calls[0]
        self.assertEqual((call["model_name"], call["think"]), ("m", False))
        self.assertEqual((call["keep_alive"], call["json_answer"]), ("5m", True))


class TestMultiLanguageRun(unittest.TestCase):
    """The whole pipeline, with a model that would choose other entries in each language."""

    def _run(self, provider: str) -> tuple[MagicMock, list[str], str]:
        reasoner = MagicMock(model_name="m")
        reasons = {"proj-2": "A.", "proj-3": "B.", "proj-4": "C.", "exp-1": "D.", "award-1": "E."}
        reasoner.analyze_and_filter.side_effect = [
            choice_answer(reasons, SUMMARY),
            choice_answer({"proj-1": "Other."}, SUMMARY),
        ]
        reasoner.translate_blueprint.return_value = json.dumps(
            {"summary": "Résumé.", "reasons": {"exp-1": "Raison."}}
        )
        coder = MagicMock(model_name="m")
        database = MagicMock()
        database.get_professional_data.return_value = profile_with_choices()
        database.get_historical_documents.return_value = []
        with tempfile.TemporaryDirectory() as folder:
            studio = DocumentStudioService(
                db_factory=lambda: database,
                reasoner_factory=lambda: reasoner,
                coder_factory=lambda: coder,
                compiler=PDFCompiler(output_dir=folder),
            )
            response = LocalClient(create_app(studio)).post(
                "/api/pipeline/stream",
                json={
                    "strategy": GENERALIST,
                    "languages": ["en", "fr", "pt-br"],
                    "language": "en",
                    "provider": provider,
                },
            )
        self.assertEqual(response.status_code, 200)
        coder.generate_latex.assert_not_called()
        pages = [
            data["latex_code"] for name, data in sse_events(response.text) if name == "latex"
        ]
        return reasoner, pages, response.text

    def test_every_language_shows_the_same_entries_after_one_choice(self) -> None:
        """The entries reach the page unchanged in the three languages."""
        for provider in ("gemini", "ollama"):
            with self.subTest(provider=provider):
                reasoner, pages, stream = self._run(provider)
                self.assertNotIn("event: error", stream)
                self.assertEqual(reasoner.analyze_and_filter.call_count, 1)
                self.assertEqual(reasoner.translate_blueprint.call_count, 2)
                self.assertEqual(len(pages), 3)
                for page in pages:
                    for chosen in ("UK Energy", "Chess Engine", "Acme Systems"):
                        self.assertIn(chosen, page)
                    self.assertIn(r"Airbus \& IBM Hackathon", page)
                    for left_out in ("Corrosion", "proj-2"):
                        self.assertNotIn(left_out, page)
                self.assertIn("writing the same entries in French", stream)


if __name__ == "__main__":
    unittest.main()
