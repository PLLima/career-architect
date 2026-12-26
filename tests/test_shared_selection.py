"""
Tests for resumes written in several languages: the entries are chosen once and
every language shows the same ones.
"""

from __future__ import annotations

import json
import tempfile
import unittest
from dataclasses import replace
from pathlib import Path
from typing import Any
from unittest.mock import MagicMock, patch

from src.agents.reasoner import ReasonerAgent
from src.api.app import create_app
from src.api.blueprint_stage import BlueprintJob, write_blueprint
from src.api.service import DocumentStudioService
from src.prompts.local_prompts import get_section_titles
from src.utils.blueprint_composer import (
    compose_blueprint,
    with_listed_achievements,
    with_results_first,
    without_told_achievements,
)
from src.utils.data_sanitizer import (
    compact_professional_data_for_llm,
    sanitize_professional_data,
)
from src.utils.pdf_compiler import PDFCompiler
from src.utils.pii_shield import PIIShield
from src.utils.shared_selection import (
    LeadBlueprint,
    SharedSelection,
    WrittenParts,
    check_written_parts,
    read_lead_blueprint,
    strip_selection_marks,
    with_entry_refs,
)
from tests.shared_fixtures import LocalClient, StubAgent, trilingual_profile

GENERALIST = "generalist_online_resume"
ONE_PAGE_TEX = "\\section{Resume}\nOne page."

LEAD_TEXT = """## Professional Summary
Engineer of calibrated ML systems, tested on 4,000+ rows.

## Technical & Language Skills
- **Languages:** C#, Python

## Technical Projects
### **UK Energy Forecasting** [TARGET MATCH] [Why?](#why "Shows forecasting.")
- Forecasting across 4,000+ rows.

## Experience
### **Acme Systems** | Software Engineer [SECONDARY ENTRY] [Why?](#why "Real users.")

## Achievements
- **Airbus & IBM Hackathon** [Why?](#why "Recent teamwork.")"""
LEAD_ANSWER = f"{LEAD_TEXT}\n\n<!-- selection: edu-1, proj-2, exp-1, award-1 -->"
# The first blueprint as shown: its achievements in the database's words, as in every language.
LEAD_SHOWN = LEAD_TEXT.replace(
    "\n- **Airbus & IBM Hackathon** [Why?]",
    "\n\n- **Airbus & IBM Hackathon** | *Top 10 Finalist* | Jun 2026 [Why?]",
)


def _candidate(
    language: str, strategy: str = GENERALIST, standard: str = "continental"
) -> tuple[dict[str, Any], dict[str, Any]]:
    """The full and the prepared (labelled) data of one language, as the pipeline builds them."""
    sanitized = sanitize_professional_data(
        trilingual_profile(), strategy, target_language=language
    )
    prepared = compact_professional_data_for_llm(
        with_entry_refs(sanitized), strategy, cultural_standard=standard
    )
    return sanitized, prepared


def _lead(answer: str = LEAD_ANSWER) -> LeadBlueprint:
    sanitized, prepared = _candidate("en", standard="anglo_saxon")
    return read_lead_blueprint(answer, prepared, sanitized, "en")


def _job(reasoner: Any, language: str) -> BlueprintJob:
    sanitized, prepared = _candidate(language)
    return BlueprintJob(
        reasoner=reasoner,
        shield=PIIShield.from_professional_data(sanitized),
        job_description="Generalist. Reach me at ada@example.com.",
        candidate=prepared,
        sanitized=sanitized,
        strategy=GENERALIST,
        document_type="resume",
        language=language,
    )


class TestReadingTheChoice(unittest.TestCase):
    """The first blueprint says which entries it chose."""

    def test_refs_point_to_the_same_entries_in_every_language(self) -> None:
        """Labels follow the stored order, whatever the language or the trimming."""
        for language in ("en", "fr", "pt-br"):
            _, prepared = _candidate(language)
            self.assertEqual([p["ref"] for p in prepared["projects"]], ["proj-1", "proj-2"])
            self.assertEqual([e["ref"] for e in prepared["education"]], ["edu-1"])
            by_event = {a["event"]: a["ref"] for a in prepared["achievements"]}
            self.assertEqual(by_event["Airbus & IBM Hackathon"], "award-1")
        self.assertEqual(with_entry_refs({"projects": ["text"]})["projects"], ["text"])

    def test_the_record_is_read_and_never_shown(self) -> None:
        """The hidden line gives the entries; no ref is left in the text people read."""
        lead = _lead()
        self.assertEqual(lead.refs, ("edu-1", "proj-2", "exp-1", "award-1"))
        self.assertEqual(lead.text, LEAD_TEXT)
        self.assertEqual(lead.titles["exp-1"], "Acme Systems | Software Engineer")
        self.assertEqual(lead.skill_ids, {"sk-1", "sk-2"})
        for line in (
            "**selection:** `edu-1`, `proj-2`",
            "<!-- Selection: EDU-1 , PROJ-2 -->",
            "selection: edu-1 proj-2",
        ):
            self.assertEqual(_lead(f"Text\n{line}").refs[:2], ("edu-1", "proj-2"), line)
            self.assertEqual(strip_selection_marks(f"Text\n{line}"), "Text")
        self.assertEqual(strip_selection_marks("**A** (`proj-2`) [ref: exp-1] B"), "**A** B")
        # A language level or a product name is not a ref.
        self.assertEqual(strip_selection_marks("German (A1), INT-8 (x)"), "German (A1), INT-8 (x)")

    def test_unknown_refs_are_ignored_and_titles_complete_the_record(self) -> None:
        """Entries with a reason next to their title count, even when the record forgets them."""
        forgetful = LEAD_ANSWER.replace("exp-1, award-1", "exp-9")
        self.assertEqual(_lead(forgetful).refs, ("edu-1", "proj-2", "exp-1", "award-1"))
        without_record = _lead(f"{LEAD_TEXT}\nStudies at CentraleSupélec, Master of Engineering.")
        self.assertEqual(without_record.refs, ("edu-1", "proj-2", "exp-1", "award-1"))
        # A title named inside another entry's reason is not a choice.
        self.assertNotIn("proj-1", _lead(LEAD_ANSWER.replace(
            "Shows forecasting.", "Better than Aircraft Corrosion Risk Model."
        )).refs)

    def test_a_title_inside_a_longer_one_is_not_chosen(self) -> None:
        """One title line is one entry: the longest title that fits it."""
        data = {"projects": [{"name": "Chess"}, {"name": "Chess Engine"}]}
        lead = read_lead_blueprint(
            '### Chess Engine [Why?](#why "Strong.")', with_entry_refs(data), data, "en"
        )
        self.assertEqual(lead.refs, ("proj-2",))

    def test_no_choice_is_reported_when_none_is_found(self) -> None:
        """Without any project or experience there is nothing to share."""
        self.assertEqual(_lead("A text about nothing in particular.").refs, ())

    def test_entries_are_ordered_newest_first(self) -> None:
        """The order comes from the stored dates, so ties are the same in every language."""
        lead = _lead("<!-- selection: proj-2, proj-1, award-2, award-1, exp-1 -->")
        self.assertEqual(lead.refs, ("proj-1", "proj-2", "exp-1", "award-2", "award-1"))


class TestOtherLanguages(unittest.TestCase):
    """The other languages get the chosen entries from the database."""

    def test_compose_uses_the_stored_texts_of_the_chosen_entries(self) -> None:
        """Titles, dates, links and bullets come from the profile, in its own words."""
        sanitized, prepared = _candidate("fr")
        written = WrittenParts(
            summary="Ingénieure en systèmes ML.",
            reasons={"proj-2": 'Prévision "réelle".'},
            target_matches=frozenset({"proj-2"}),
        )
        text = compose_blueprint(
            _lead(), written, prepared, sanitized, language="fr", strategy=GENERALIST
        )
        self.assertIn("## Profil professionnel\n\nIngénieure en systèmes ML.", text)
        self.assertIn(
            "### [**UK Energy Forecasting**](https://github.com/ada/energy) [TARGET MATCH] "
            "[Why?](#why \"Prévision 'réelle'.\")\n**Date\u00a0:** Nov. 2025 -- Janv. 2026",
            text,
        )
        self.assertIn("**Intitulé\u00a0:** Diplôme d'Ingénieur", text)
        self.assertIn("- Lauréate **BRAFITEC** : sélection nationale.", text)
        self.assertIn("- **Langages de programmation\u00a0:** C#, Python", text)
        self.assertIn("Anglais (Langue maternelle), Français (Courant – C1)", text)
        self.assertIn("- **Airbus & IBM Hackathon** | *Top 10 Finalist* | Juin 2026", text)
        for left_out in ("Corrosion", "React", "Leadership", "Scholarship", "proj-"):
            self.assertNotIn(left_out, text)
        # The first language shows no interests by rule, so the first stored ones are used.
        self.assertIn("- **Échecs\u00a0:** Tactique de tournoi", text)

    def test_the_first_language_lists_its_achievements_from_the_database(self) -> None:
        """Each keeps the reason on its own line; a project naming the event lends none."""
        sanitized, prepared = _candidate("en", standard="anglo_saxon")
        blueprint = LEAD_TEXT.replace(
            "- Forecasting across 4,000+ rows.",
            '- Built for the Airbus & IBM Hackathon [Why?](#why "Not this one.")',
        )
        shown = with_listed_achievements(
            blueprint, ("proj-2", "award-1"), prepared, sanitized, "en"
        )
        self.assertIn(
            '- **Airbus & IBM Hackathon** | *Top 10 Finalist* | Jun 2026 [Why?](#why "Recent',
            shown,
        )
        self.assertEqual(shown.count("Not this one."), 1)
        self.assertNotIn("**Airbus & IBM Hackathon** [Why?]", shown)
        without_reason = LEAD_TEXT.replace(' [Why?](#why "Recent teamwork.")', "")
        self.assertTrue(
            with_listed_achievements(
                without_reason, ("award-1",), prepared, sanitized, "en"
            ).endswith("| Jun 2026")
        )
        no_section = LEAD_TEXT.split("## Achievements", maxsplit=1)[0].strip()
        self.assertEqual(
            with_listed_achievements(no_section, ("award-1",), prepared, sanitized, "en"),
            no_section,
        )
        unchosen = with_listed_achievements(LEAD_TEXT, ("proj-2",), prepared, sanitized, "en")
        self.assertEqual(unchosen, LEAD_TEXT)

    def test_compose_covers_the_master_cv_sections(self) -> None:
        """A Master CV written by the model keeps volunteering, details and soft skills."""
        sanitized, prepared = _candidate("pt-br", "master_cv")
        lead = LeadBlueprint(
            language="en",
            text="",
            refs=("edu-1", "edu-2", "proj-1", "exp-1", "vol-1", "award-2", "int-1"),
            sections_offered=frozenset({"interests"}),
        )
        text = compose_blueprint(
            lead,
            WrittenParts("Resumo."),
            prepared,
            sanitized,
            language="pt-br",
            strategy="master_cv",
        )
        titles = [line[3:] for line in text.splitlines() if line.startswith("## ")]
        expected = get_section_titles("pt-br", master=True)
        self.assertEqual(titles[1], expected["skills"])
        self.assertIn(expected["volunteering"], titles)
        self.assertIn("Liderança", text)
        self.assertIn("- Desenvolvi pipeline **XGBoost** atingindo Brier score **0,18266**.", text)
        self.assertIn("- 2º lugar entre 26 candidatos.", text)
        self.assertIn("Concluído: Jun de 2022", text)
        self.assertIn("| CAPES & CDEFI | 2025 & 2026", text)

    def test_education_dates_name_the_next_milestone(self) -> None:
        """An ongoing degree shows what comes next, and missing dates are left out."""
        def _date(**entry: Any) -> str:
            data = {"education": [{"ref": "edu-1", "institution": "Uni", **entry}]}
            return compose_blueprint(
                LeadBlueprint("en", "", ("edu-1",)), WrittenParts("S"), data, data,
                language="en", strategy=GENERALIST,
            )

        ongoing = {"ongoing": True}
        past_then_far = {"courseworkEndDate": "2001-06", "endDate": "2999-12"}
        self.assertIn("Expected: Dec 2999", _date(metadata=ongoing, timeline=past_then_far))
        all_past = {"endDate": "2001-06"}
        self.assertIn("Expected: Jun 2001", _date(metadata=ongoing, timeline=all_past))
        self.assertNotIn("Date:", _date(timeline={}))
        self.assertNotIn("Date:", _date())

    def test_written_parts_never_bring_a_new_number(self) -> None:
        """A reason or a summary with a number the sources do not state is not used."""
        answer = {
            "summary": "Testé sur 4 000+ lignes.",
            "reasons": {"proj-2": "Prévision.", "exp-1": "Utilisé par 9 999 personnes.", "x": 3},
            "target_matches": ["proj-2", 4],
        }
        written = check_written_parts(answer, _lead(), "Référence.")
        self.assertEqual(written.summary, "Testé sur 4 000+ lignes.")
        self.assertEqual(written.reasons, {"proj-2": "Prévision."})
        self.assertEqual(written.target_matches, {"proj-2"})
        for unusable in ({}, {"summary": "12 prix", "reasons": [], "target_matches": "all"}):
            fallback = check_written_parts(unusable, _lead(), "Référence.")
            self.assertEqual(fallback.summary, "Référence.")


class TestWriteBlueprint(unittest.TestCase):
    """One choice, then translations; and what happens when something is missing."""

    def setUp(self) -> None:
        self.reasoner = MagicMock()
        self.reasoner.analyze_and_filter.return_value = LEAD_ANSWER
        self.reasoner.translate_blueprint.return_value = json.dumps(
            {"summary": "Écrivez à CANDIDATEEMAILTOKEN.", "reasons": {}, "target_matches": []}
        )

    def test_the_first_language_chooses_and_the_next_one_translates(self) -> None:
        """One selection call, one short translation call, contact data masked in both."""
        shared = SharedSelection()
        self.assertEqual(write_blueprint(_job(self.reasoner, "en"), shared), LEAD_SHOWN)
        lead_call = self.reasoner.analyze_and_filter.call_args.kwargs
        self.assertIn("SELECTION RECORD", lead_call["job_description"])
        self.assertNotIn("ada@example.com", lead_call["job_description"])

        assert shared.lead is not None
        shared.lead = LeadBlueprint(
            "en", f"{LEAD_TEXT}\nada@example.com", shared.lead.refs, shared.lead.titles
        )
        french = write_blueprint(_job(self.reasoner, "fr"), shared)
        self.assertIn("Écrivez à ada@example.com.", french)
        self.assertIn("UK Energy Forecasting", french)
        prompt = self.reasoner.translate_blueprint.call_args.args[0]
        self.assertIn("CANDIDATEEMAILTOKEN", prompt)
        self.assertNotIn("ada@example.com", prompt)
        self.assertIn('"proj-2": "UK Energy Forecasting"', prompt)
        self.assertIn("Étudiante en **ingénierie informatique**", prompt)
        self.assertEqual(self.reasoner.analyze_and_filter.call_count, 1)

    def test_an_unreadable_translation_keeps_the_entries(self) -> None:
        """The profile's own summary stands in; the entries stay the same."""
        self.reasoner.translate_blueprint.return_value = "Sorry, I cannot do that."
        text = write_blueprint(_job(self.reasoner, "fr"), SharedSelection(_lead()))
        self.assertIn("Étudiante en **ingénierie informatique**", text)
        self.assertIn("UK Energy Forecasting", text)
        self.assertEqual(self.reasoner.analyze_and_filter.call_count, 0)

    def test_without_a_known_choice_the_next_language_gets_the_first_blueprint(self) -> None:
        """The Reasoner then runs again, tied to the entries of the first blueprint."""
        self.reasoner.analyze_and_filter.return_value = "Texte (`proj-2`)"
        for lead in (LeadBlueprint("en", "Vague text", ()), _lead()):
            job = _job(self.reasoner, "fr")
            job.sanitized.pop("i18n_strings")
            self.reasoner.translate_blueprint.return_value = "{}"
            self.assertEqual(write_blueprint(job, SharedSelection(lead)), "Texte")
            context = self.reasoner.analyze_and_filter.call_args.kwargs["job_description"]
            self.assertIn("SAME ENTRIES", context)
            self.assertIn(lead.text, context)

    def test_a_single_language_also_says_what_it_chose(self) -> None:
        """The record names the entries shown, which decide the skills; a letter needs none."""
        self.assertEqual(write_blueprint(_job(self.reasoner, "en")), LEAD_SHOWN)
        context = self.reasoner.analyze_and_filter.call_args.kwargs["job_description"]
        self.assertIn("SELECTION RECORD", context)
        letter = replace(_job(self.reasoner, "en"), document_type="cover_letter")
        self.assertEqual(write_blueprint(letter), LEAD_ANSWER)
        context = self.reasoner.analyze_and_filter.call_args.kwargs["job_description"]
        self.assertNotIn("SELECTION RECORD", context)

    def test_the_translation_is_a_short_call_without_thinking(self) -> None:
        """The Reasoner's own model translates, with no extended thinking."""
        stub = StubAgent("{}")
        with patch("src.agents.reasoner.AgentFactory.create_agent", return_value=stub):
            reasoner = ReasonerAgent(model_name="m", provider="ollama")
        self.assertEqual(reasoner.translate_blueprint("Translate", keep_alive="5m"), "{}")
        call = stub.calls[0]
        self.assertEqual((call["model_name"], call["think"]), ("m", False))
        self.assertEqual(call["keep_alive"], "5m")


TOLD = "- Top 10 at the *2026 AIRBUS & IBM Hackathon*."


def _told(answer: str = LEAD_ANSWER, bullet: str = TOLD) -> str:
    """The answer whose project bullet is `bullet`."""
    return answer.replace("- Forecasting across 4,000+ rows.", bullet)


class TestToldAchievements(unittest.TestCase):
    """A one-page resume does not list again an achievement that one of its entries tells."""

    def setUp(self) -> None:
        self.sanitized, self.prepared = _candidate("en", standard="anglo_saxon")

    def test_an_event_a_project_names_leaves_the_achievements(self) -> None:
        """Years, case and emphasis aside; with none left the section goes too."""
        lead = without_told_achievements(_lead(_told()), self.prepared, "en")
        self.assertEqual(lead.refs, ("edu-1", "proj-2", "exp-1"))
        self.assertNotIn("award-1", lead.titles)
        self.assertNotIn("## Achievements", lead.text)
        self.assertTrue(lead.text.endswith('[Why?](#why "Real users.")'))

    def test_the_other_achievements_stay(self) -> None:
        """Only the told one goes; the rest are listed from the database as before."""
        both = _told(LEAD_ANSWER.replace("award-1 -->", "award-1, award-2 -->"))
        lead = without_told_achievements(_lead(both), self.prepared, "en")
        self.assertEqual(lead.refs[-1], "award-2")
        shown = with_listed_achievements(lead.text, lead.refs, self.prepared, self.sanitized, "en")
        self.assertIn("- [**BRAFITEC Excellence Scholarship**](https://brafitec.test)", shown)
        self.assertNotIn("Top 10 Finalist", shown)

    def test_a_reason_or_a_part_of_the_name_tells_nothing(self) -> None:
        """Readers never see a reason, and a degree naming BRAFITEC alone keeps the award."""
        both = LEAD_ANSWER.replace("award-1 -->", "award-1, award-2 -->")
        for bullet in (
            '- Rows. [Why?](#why "Like the Airbus & IBM Hackathon.")',
            "- Built for the Airbus & IBM Hackathons league.",
            "- Awarded the BRAFITEC scholarship.",
        ):
            with self.subTest(bullet=bullet):
                lead = _lead(_told(both, bullet))
                self.assertIs(without_told_achievements(lead, self.prepared, "en"), lead)

    def test_without_a_section_only_the_choice_changes(self) -> None:
        """The other languages then leave the achievement out as well."""
        answer = _told().replace(
            '## Achievements\n- **Airbus & IBM Hackathon** [Why?](#why "Recent teamwork.")', ""
        )
        lead = _lead(answer)
        self.assertIn("award-1", lead.refs)
        trimmed = without_told_achievements(lead, self.prepared, "en")
        self.assertEqual((trimmed.text, trimmed.refs[-1]), (lead.text, "exp-1"))

    def _with_role(self, ref: str, role: str = "Participant", outcome: str = "") -> None:
        """Change what one offered achievement says about its result."""
        for entry in self.prepared["achievements"]:
            if entry["ref"] == ref:
                entry["awardOrRole"] = role
                entry["metadata"] = {"outcome": outcome}

    def test_a_result_takes_the_place_of_a_plain_participation(self) -> None:
        """An older medal or scholarship goes before a recent "Participant"."""
        self._with_role("award-1")
        lead = with_results_first(_lead(), self.prepared, "en")
        self.assertEqual(lead.refs, ("edu-1", "proj-2", "exp-1", "award-2"))
        self.assertEqual(lead.titles["award-2"], "BRAFITEC Excellence Scholarship")
        self.assertNotIn("award-1", lead.titles)
        shown = with_listed_achievements(lead.text, lead.refs, self.prepared, self.sanitized, "en")
        self.assertIn("BRAFITEC", shown)
        self.assertNotIn("Airbus & IBM Hackathon", shown)

    def test_the_outcome_field_decides_before_the_words(self) -> None:
        """A selection is a result, and the owner's choice counts more than the text."""
        for role, outcome, stays in (
            ("Selected Participant (100+ Builders)", "", True),
            ("Participant", "result", True),
            ("Team Member", "participation", False),
            ("Participação 2026", "", False),
        ):
            with self.subTest(role=role, outcome=outcome):
                self._with_role("award-1", role, outcome)
                lead = with_results_first(_lead(), self.prepared, "en")
                self.assertIs("award-1" in lead.refs, stays)

    def test_the_list_of_achievements_judges_the_words_the_same_way(self) -> None:
        """The interface filters and labels them by the same examples."""
        examples = json.loads(
            Path(__file__).with_name("entry_examples.json").read_text(encoding="utf-8")
        )["tookPart"]
        for stays, roles in ((False, examples["yes"]), (True, examples["no"])):
            for role in roles:
                with self.subTest(role=role):
                    self._with_role("award-1", role)
                    lead = with_results_first(_lead(), self.prepared, "en")
                    self.assertIs("award-1" in lead.refs, stays)

    def test_a_participation_fills_a_place_that_would_stay_empty(self) -> None:
        """It stays when every result is shown already, or told by another entry."""
        self._with_role("award-1")
        both = _lead(LEAD_ANSWER.replace("award-1 -->", "award-1, award-2 -->"))
        self.assertIs(with_results_first(both, self.prepared, "en"), both)
        told = _lead(_told(bullet="- Won the BRAFITEC Excellence Scholarship."))
        self.assertIs(with_results_first(told, self.prepared, "en"), told)

    def test_every_language_of_a_one_page_resume_leaves_it_out(self) -> None:
        """The first blueprint and the next languages lose it; a Master CV keeps it."""
        reasoner = MagicMock()
        reasoner.analyze_and_filter.return_value = _told()
        reasoner.translate_blueprint.return_value = json.dumps({"summary": "Résumé."})
        shared = SharedSelection()
        english = write_blueprint(_job(reasoner, "en"), shared)
        french = write_blueprint(_job(reasoner, "fr"), shared)
        self.assertIn("AIRBUS & IBM Hackathon", english)
        self.assertNotIn("## Achievements", english)
        self.assertNotIn("Top 10 Finalist", french)
        self.assertNotIn(get_section_titles("fr")["achievements"], french)
        master = replace(_job(reasoner, "en"), strategy="master_cv")
        self.assertIn("| *Top 10 Finalist* |", write_blueprint(master))


class TestMultiLanguageRun(unittest.TestCase):
    """The whole pipeline, with a model that would choose other entries in each language."""

    def _run(self, provider: str) -> tuple[MagicMock, list[str], str]:
        reasoner = MagicMock(model_name="m")
        reasoner.analyze_and_filter.side_effect = [
            LEAD_ANSWER,
            LEAD_ANSWER.replace("proj-2", "proj-1").replace("UK Energy Forecasting", "Other"),
        ]
        reasoner.translate_blueprint.return_value = json.dumps(
            {"summary": "Résumé.", "reasons": {"exp-1": "Raison."}, "target_matches": ["proj-2"]}
        )
        coder = MagicMock(model_name="m")
        coder.generate_latex.return_value = ONE_PAGE_TEX
        database = MagicMock()
        database.get_professional_data.return_value = trilingual_profile()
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
        pages = [
            json.loads(event.partition("\ndata: ")[2])["latex_code"]
            for event in response.text.split("\n\n")
            if event.startswith("event: latex")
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
                for page in pages[1:]:
                    for chosen in ("UK Energy", "Acme Systems", r"Airbus \& IBM Hackathon"):
                        self.assertIn(chosen, page)
                    for left_out in ("Corrosion", "BRAFITEC Excellence", "selection:", "proj-2"):
                        self.assertNotIn(left_out, page)
                self.assertIn("writing the same entries in French", stream)


if __name__ == "__main__":
    unittest.main()
