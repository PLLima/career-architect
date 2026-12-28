"""Tests for a resume made again with the entries of the last one saved."""

from __future__ import annotations

import copy
import json
import tempfile
import unittest
from datetime import UTC, datetime, timedelta
from typing import Any
from unittest.mock import MagicMock, patch

from bson import ObjectId

from src.api.app import create_app
from src.api.blueprint_stage import go_on_from
from src.api.pipeline_helpers import persist_compiled_document
from src.api.run_progress import RunDocument, planning
from src.api.schemas import FinishedDocument, SaveDocumentRequest
from src.api.service import DocumentStudioService
from src.db.client import DatabaseClient
from src.utils.kept_entries import (
    KEEPING_STRATEGY,
    WrittenResume,
    choice_to_store,
    read_earlier_resume,
    shown_entries,
    written_choice,
)
from src.utils.pdf_compiler import PDFCompiler
from src.utils.plan_text import WHY_LINK_RE, summary_of
from src.utils.resume_plan import read_plan
from src.utils.shared_selection import KeptEntry, SavedPlan, SharedSelection
from tests.fake_mongo import FakeDB
from tests.shared_fixtures import LocalClient, choice_answer, sse_events
from tests.test_shared_selection import REASONS, SUMMARY, job_for, profile_with_choices

LANGUAGES = ("en", "fr", "pt-br")
PROFILE_ID = ObjectId()
SAVED_AT = datetime(2026, 12, 20, 9, tzinfo=UTC)
CORRECTED = "Forecasting demand across 4,000+ rows."
KEPT_IDS = ["proj-2", "exp-1", "ach-2"]


# What the model chooses, and a plan that it wrote by itself in an older version.
FIRST_CHOICE = choice_answer({**REASONS, "proj-3": "Python.", "proj-4": "Python."}, SUMMARY)
OLD_PLAN = """## Professional Summary
Engineer of calibrated ML systems, tested on 4,000+ rows.

## Education
### **CentraleSupélec**

## Skills
- **Languages:** C#, Python

## Technical Projects
### **UK Energy Forecasting** [TARGET MATCH] [Why?](#why "Shows forecasting.")
- Forecasting across 4,000+ rows.

## Experience
### **Acme Systems** | Software Engineer [SECONDARY ENTRY] [Why?](#why "Real users.")
- Reused the **Corrosion Model**.

## Achievements
- **Airbus & IBM Hackathon** [Why?](#why "Recent teamwork.")"""


def page_of(plan: str) -> str:
    """A LaTeX page that shows every line of a plan."""
    body = WHY_LINK_RE.sub("", plan).replace("&", r"\&").replace("#", "")
    return f"\\begin{{document}}\n{body}\n\\end{{document}}"


def written(plan: str, language: str = "en") -> WrittenResume:
    """A resume whose page shows what its plan says."""
    return WrittenResume(plan, page_of(plan), language)


def _profile() -> dict[str, Any]:
    profile = profile_with_choices()
    profile["_id"] = PROFILE_ID
    profile["projects"][0]["name"] = {"en": "Corrosion Model"}
    return profile


class Studio:
    """The whole service with stubbed models and a database in memory."""

    def __init__(self, profile: dict[str, Any]) -> None:
        self.db = FakeDB(professionals=[profile])
        self.profile = self.db.professionals.docs[0]
        self.client = DatabaseClient(db=self.db)
        self.reasoner = MagicMock(model_name="m")
        self.reasoner.analyze_and_filter.return_value = FIRST_CHOICE
        self.reasoner.translate_blueprint.return_value = json.dumps(
            {"summary": "Résumé court.", "reasons": {"exp-1": "Raison."}}
        )
        self.coder = MagicMock(model_name="m")
        self.coder.generate_latex.return_value = "\\section{Letter}\nOne page."

    def http(self, folder: str) -> LocalClient:
        """A client of the app."""
        return LocalClient(
            create_app(
                DocumentStudioService(
                    db_factory=lambda: self.client,
                    reasoner_factory=lambda: self.reasoner,
                    coder_factory=lambda: self.coder,
                    compiler=PDFCompiler(output_dir=folder),
                )
            )
        )

    def run(self, languages: tuple[str, ...] = LANGUAGES, **options: Any) -> dict[str, Any]:
        """The blueprint event of each language, and any error, of one run."""
        self.reasoner.reset_mock()
        # What is planned matters here, not its PDF.
        no_pdf = patch("src.api.document_stream.stream_compile_with_auto_repair", return_value=())
        with no_pdf, tempfile.TemporaryDirectory() as folder:
            response = self.http(folder).post(
                "/api/pipeline/stream",
                json={
                    "strategy": KEEPING_STRATEGY,
                    "languages": list(languages),
                    "language": languages[0],
                    "provider": "ollama",
                    **options,
                },
            )
        events: dict[str, Any] = {"status": []}
        for name, data in sse_events(response.text):
            if name == "blueprint":
                events[data["language"]] = data
            elif name == "error":
                events["error"] = data["message"]
            elif name == "status":
                events["status"].append(data.get("detail", ""))
        return events

    def save(self, events: dict[str, Any], languages: tuple[str, ...] = LANGUAGES) -> None:
        """Store the blueprints of a run as saving each document does."""
        for minutes, language in enumerate(languages):
            payload = events[language]
            self.client.save_resume(
                {
                    "professionalId": PROFILE_ID,
                    "metadata": {
                        "generatedAt": (SAVED_AT + timedelta(minutes=minutes)).isoformat(),
                        "targetLanguage": language,
                        "templateUsed": KEEPING_STRATEGY,
                    },
                    "finalOutput": {
                        "latexPromptContext": payload["blueprint"],
                        "pdfUrl": f"https://res.example/{language}.pdf",
                    },
                    "resumeChoice": choice_to_store(
                        self.profile,
                        KEEPING_STRATEGY,
                        written(payload["blueprint"], language),
                        payload["entry_ids"],
                    ),
                }
            )


class ReadingTheChoiceTest(unittest.TestCase):
    """The entries a blueprint shows, and what a saved resume remembers of them."""

    def test_entries_are_read_from_their_title_lines(self) -> None:
        """A name in a bullet is not an entry, whatever its emphasis."""
        shown = shown_entries(OLD_PLAN, _profile(), "en")
        self.assertEqual(set(shown), {"edu-cs", *KEPT_IDS})
        self.assertNotIn("proj-1", shown)
        self.assertEqual(shown["exp-1"][0], "experiences")

    def test_the_longest_name_on_a_line_wins(self) -> None:
        """ "Forecasting" is not the entry of a line titled "UK Energy Forecasting"."""
        profile = _profile()
        profile["projects"].append({"_id": "proj-3", "name": {"en": "Energy Forecasting"}})
        self.assertNotIn("proj-3", shown_entries(OLD_PLAN, profile, "en"))

    def test_positions_at_one_company_are_told_apart(self) -> None:
        """The title under the company says which one is shown."""
        profile = _profile()
        profile["experiences"].append(
            {"_id": "exp-2", "company": {"en": "Acme Systems"}, "title": {"en": "Intern"}}
        )
        shown = shown_entries(OLD_PLAN, profile, "en")
        self.assertIn("exp-1", shown)
        self.assertNotIn("exp-2", shown)

    def test_the_choice_holds_ids_and_the_about_text(self) -> None:
        """The run's own ids count; without them, the blueprint is read."""
        profile = _profile()
        french = written(OLD_PLAN, "fr")
        given = choice_to_store(profile, KEEPING_STRATEGY, french, ["proj-1", "gone"])
        self.assertEqual([entry["id"] for entry in given["entries"]], ["proj-1"])
        self.assertEqual(given["about"], profile["i18n_strings"]["about"]["fr"])
        read = choice_to_store(profile, KEEPING_STRATEGY, written(OLD_PLAN))
        self.assertLessEqual(set(KEPT_IDS), {entry["id"] for entry in read["entries"]})
        self.assertIn(
            {"section": "experiences", "id": "exp-1", "title": "Acme Systems"}, read["entries"]
        )


class EntriesOnThePageTest(unittest.TestCase):
    """What is stored is what the page shows, also when its LaTeX was changed after the plan."""

    def _stored(self, page: str, plan: str = OLD_PLAN, **profile: Any) -> set[str]:
        """The entries stored for a resume whose plan was chosen as it stands."""
        data = _profile() | profile
        ids = list(shown_entries(plan, data, "en"))
        resume = WrittenResume(plan, page, "en")
        choice = choice_to_store(data, "targeted_resume", resume, ids)
        return {entry["id"] for entry in choice["entries"]}

    def test_an_entry_taken_off_the_page_is_not_stored(self) -> None:
        """A model that makes a page fit drops whole entries, which nobody has seen then."""
        kept, _, _ = OLD_PLAN.partition("## Achievements")
        self.assertEqual(self._stored(page_of(OLD_PLAN)), {"edu-cs", *KEPT_IDS})
        self.assertEqual(self._stored(page_of(kept)), {"edu-cs", "proj-2", "exp-1"})

    def test_a_title_is_found_however_latex_writes_it(self) -> None:
        """Symbols, accents, dashes and emphasis are written in more than one way."""
        page = r"""\begin{document}
\textbf{Centrale\-Sup\'elec}
\textbf{UK \textit{Energy} Forecasting}
\resumeEntry{Acme~Systems}{Software Engineer}
\item \textbf{Airbus \& IBM Hackathon}
\end{document}"""
        self.assertEqual(self._stored(page), {"edu-cs", *KEPT_IDS})

    def test_one_of_two_positions_at_a_company_can_go(self) -> None:
        """Their company alone does not say which of them is on the page."""
        jobs = [
            {"_id": f"exp-{number}", "company": {"en": "Acme Systems"}, "title": {"en": title}}
            for number, title in enumerate(("Software Engineer", "Intern"), start=1)
        ]
        first = "## Experience\n### **Acme Systems** | Software Engineer\n- Built it."
        both = f"{first}\n\n### **Acme Systems** | Intern\n- Learned it."
        self.assertEqual(self._stored(page_of(both), both, experiences=jobs), {"exp-1", "exp-2"})
        self.assertEqual(self._stored(page_of(first), both, experiences=jobs), {"exp-1"})

    def test_an_entry_renamed_since_its_plan_stays(self) -> None:
        """Neither the plan nor the page has its new title, so nothing says that it is gone."""
        profile = _profile()
        renamed = [{**entry} for entry in profile["projects"]]
        next(e for e in renamed if e["_id"] == "proj-2")["name"] = {"en": "Demand Forecasts"}
        choice = choice_to_store(
            profile | {"projects": renamed}, "targeted_resume", written(OLD_PLAN), KEPT_IDS
        )
        self.assertEqual({entry["id"] for entry in choice["entries"]}, set(KEPT_IDS))


class SavedEntriesTest(unittest.TestCase):
    """Every saved one-page resume says which entries it shows."""

    def setUp(self) -> None:
        self.studio = Studio(_profile())

    def _saved(self, strategy: str, blueprint: str, **changes: Any) -> dict[str, Any]:
        """The record that saving a document of the profile leaves."""
        request = SaveDocumentRequest.model_validate(
            {
                "strategy": strategy,
                "blueprint": blueprint,
                "latex_code": page_of(blueprint),
                "artifact_id": "a",
                "company": "Acme",
                "role": "Engineer",
                "country": "France",
                **changes,
            }
        )
        offline = MagicMock()
        offline.is_configured.return_value = False
        persist_compiled_document(
            request,
            pdf_path="/tmp/resume.pdf",
            db_client=self.studio.client,
            cloudinary=offline,
            github_deploy=offline,
        )
        is_letter = request.document_type == "cover_letter"
        store = self.studio.db.coverLetters if is_letter else self.studio.db.resumes
        return dict(store.docs[-1])

    def test_a_resume_for_a_posting_or_an_event_stores_its_entries(self) -> None:
        """In stored order, and without the About text that only a kept resume compares."""
        for strategy in ("targeted_resume", "networking_resume"):
            with self.subTest(strategy=strategy):
                self.studio.db.resumes.docs = []
                event = self.studio.run(("en",), strategy=strategy)["en"]
                self.assertLessEqual({"proj-2", "exp-1"}, set(event["entry_ids"]))
                saved = self._saved(
                    strategy,
                    event["blueprint"],
                    entry_ids=event["entry_ids"],
                    professional_id=str(PROFILE_ID),
                )
                self.assertEqual(set(saved["resumeChoice"]), {"entries"})
                stored = [entry["id"] for entry in saved["resumeChoice"]["entries"]]
                self.assertEqual(sorted(stored), sorted(event["entry_ids"]))

    def test_a_plan_edited_by_hand_says_itself_what_it_shows(self) -> None:
        """The ids of the first choice are gone then, so the titles count."""
        saved = self._saved("targeted_resume", OLD_PLAN)
        stored = {entry["id"] for entry in saved["resumeChoice"]["entries"]}
        self.assertEqual(stored, {"edu-cs", *KEPT_IDS})

    def test_what_a_repair_took_off_the_page_is_not_saved(self) -> None:
        """The page counts, although the run still names the entries it chose."""
        event = self.studio.run(("en",), strategy="targeted_resume")["en"]
        shorter, _, _ = event["blueprint"].partition("## Experience")
        saved = self._saved(
            "targeted_resume",
            event["blueprint"],
            entry_ids=event["entry_ids"],
            latex_code=page_of(shorter),
        )
        self.assertIn("exp-1", event["entry_ids"])
        stored = {entry["id"] for entry in saved["resumeChoice"]["entries"]}
        self.assertIn("proj-2", stored)
        self.assertNotIn("exp-1", stored)

    def test_a_letter_and_a_master_cv_store_no_choice(self) -> None:
        """A letter shows no entry, and a Master CV shows them all."""
        letter = self._saved("targeted_resume", OLD_PLAN, document_type="cover_letter")
        self.assertNotIn("resumeChoice", letter)
        self.assertNotIn("resumeChoice", self._saved("master_cv", OLD_PLAN))

    def test_only_the_resume_of_an_application_names_entries(self) -> None:
        """The plan of its letter comes with none, although both share one choice."""
        with patch(
            "src.api.document_stream.stream_compile_with_auto_repair", return_value=()
        ), tempfile.TemporaryDirectory() as folder:
            response = self.studio.http(folder).post(
                "/api/pipeline/stream",
                json={
                    "document_mode": "both",
                    "strategy": "targeted_resume",
                    "language": "en",
                    "provider": "ollama",
                },
            )
        named = {
            data["document_type"]: bool(data["entry_ids"])
            for name, data in sse_events(response.text)
            if name == "blueprint"
        }
        self.assertEqual(named, {"resume": True, "cover_letter": False})


class KeepingTheEntriesTest(unittest.TestCase):
    """The next run shows the same entries, with the texts of the Career Database."""

    def setUp(self) -> None:
        self.studio = Studio(_profile())
        self.first = self.studio.run()
        self.studio.save(self.first)

    def test_only_a_corrected_text_changes_and_no_model_plans(self) -> None:
        """Entries, summary and reasons stay as saved, in every language."""
        self.studio.profile["projects"][1]["briefDescription"] = {"en": CORRECTED}
        # The model would now choose something else.
        other = choice_answer({"proj-1": "New."}, "Other.")
        self.studio.reasoner.analyze_and_filter.return_value = other
        again = self.studio.run(keep_entries=True)
        self.studio.reasoner.analyze_and_filter.assert_not_called()
        self.studio.reasoner.translate_blueprint.assert_not_called()
        for language in ("fr", "pt-br"):
            before, after = self.first[language]["blueprint"], again[language]["blueprint"]
            self.assertEqual(
                before.replace("Forecasting across 4,000+ rows.", CORRECTED), after
            )
        english = again["en"]["blueprint"]
        self.assertIn(CORRECTED, english)
        self.assertIn("Engineer of calibrated ML systems", english)
        self.assertIn('[Why?](#why "Shows forecasting.")', english)
        self.assertEqual(again["en"]["entry_ids"], self.first["en"]["entry_ids"])
        self.assertLessEqual(set(KEPT_IDS), set(again["fr"]["entry_ids"]))
        self.assertIn(
            "Your last saved resume gives the entries and the summary, without an AI model.",
            again["status"],
        )

    def test_a_new_position_in_the_list_does_not_change_the_entries(self) -> None:
        """A newer project moves the others down, and the same ones are still shown."""
        self.studio.profile["projects"].insert(
            0,
            {
                "_id": "proj-9",
                "name": {"en": "Newest Project"},
                "timeline": {"startDate": "2026-10", "endDate": "2026-11"},
            },
        )
        again = self.studio.run(keep_entries=True)
        self.assertEqual(again["fr"]["entry_ids"], self.first["fr"]["entry_ids"])
        self.assertNotIn("Newest Project", again["fr"]["blueprint"])

    def test_a_changed_about_has_its_summary_corrected_then_translated(self) -> None:
        """One short call corrects the first summary, without choosing entries."""
        self.studio.profile["i18n_strings"]["about"]["en"] = "Engineer, now of robots."
        self.studio.reasoner.translate_blueprint.side_effect = [
            json.dumps({"summary": "Engineer of robots."}),
            json.dumps({"summary": "Ingénieure en robotique."}),
        ]
        again = self.studio.run(("en", "fr"), keep_entries=True)
        self.studio.reasoner.analyze_and_filter.assert_not_called()
        correction = self.studio.reasoner.translate_blueprint.call_args_list[0].args[0]
        self.assertIn("Engineer of calibrated ML systems", correction)
        self.assertIn("now of robots", correction)
        self.assertIn("Engineer of robots.", again["en"]["blueprint"])
        self.assertIn('[Why?](#why "Shows forecasting.")', again["en"]["blueprint"])
        self.assertIn("Ingénieure en robotique.", again["fr"]["blueprint"])
        self.assertIn("The AI model is writing the same entries in French.", again["status"])

    def test_a_number_that_changed_is_not_kept_in_the_summary(self) -> None:
        """The saved summary names 4,000 rows, which no entry says any more."""
        for project in self.studio.profile["projects"]:
            project["briefDescription"] = {"en": "Forecasting across 5,000 rows."}
        self.studio.reasoner.translate_blueprint.return_value = "not JSON"
        again = self.studio.run(("en",), keep_entries=True)
        self.assertNotIn("4,000", again["en"]["blueprint"])
        # The profile's own About text stands in for an answer nobody can read.
        self.assertIn("**calibrated** ML & C# systems.", again["en"]["blueprint"])

    def test_a_language_never_saved_is_translated(self) -> None:
        """The saved languages keep their text; the missing one follows the first."""
        self.studio.db.resumes.docs = [
            doc
            for doc in self.studio.db.resumes.docs
            if doc["metadata"]["targetLanguage"] == "en"
        ]
        again = self.studio.run(("en", "fr"), keep_entries=True)
        self.assertEqual(self.studio.reasoner.translate_blueprint.call_count, 1)
        self.assertIn("Résumé court.", again["fr"]["blueprint"])

        alone = self.studio.run(("fr",), keep_entries=True)
        self.assertEqual(self.studio.reasoner.translate_blueprint.call_count, 1)
        self.assertIn("Résumé court.", alone["fr"]["blueprint"])
        self.assertIn(
            "Your last saved resume gives the entries. The AI model is checking its summary.",
            alone["status"],
        )

    def test_nothing_to_keep_is_said_before_any_model_call(self) -> None:
        """A run asked to keep entries never chooses others on its own."""
        self.studio.db.resumes.docs = []
        events = self.studio.run(keep_entries=True)
        self.assertIn("No saved Generalist Online Resume", events["error"])
        self.studio.reasoner.analyze_and_filter.assert_not_called()
        with tempfile.TemporaryDirectory() as folder:
            client = self.studio.http(folder)
            body = {"strategy": KEEPING_STRATEGY, "provider": "ollama", "keep_entries": True}
            self.assertEqual(client.post("/api/pipeline/blueprint", json=body).status_code, 400)
            body["strategy"] = "master_cv"
            self.assertEqual(client.post("/api/pipeline/blueprint", json=body).status_code, 422)

    def test_the_blueprint_alone_keeps_the_entries_too(self) -> None:
        """The separate planning endpoint follows the same resume."""
        with tempfile.TemporaryDirectory() as folder:
            response = self.studio.http(folder).post(
                "/api/pipeline/blueprint",
                json={
                    "strategy": KEEPING_STRATEGY,
                    "provider": "ollama",
                    "language": "en",
                    "keep_entries": True,
                },
            )
        self.assertEqual(response.json()["entry_ids"], self.first["en"]["entry_ids"])


class RenamedEntriesTest(unittest.TestCase):
    """An entry that was renamed since keeps the reason next to it, and never gets another's."""

    def setUp(self) -> None:
        self.studio = Studio(_profile())
        # One name for each language; the other projects have one name for all of them.
        self._rename("proj-2", en="UK Energy Forecasting", fr="Prévision énergétique")
        self._rename("proj-3", en="Chess", fr="Échecs")
        french = {"proj-2": "Prévisions.", "proj-3": "Jeu.", "proj-4": "Moteur.", "exp-1": "Vrai."}
        self.studio.reasoner.translate_blueprint.return_value = json.dumps(
            {"summary": "Résumé court.", "reasons": french}
        )
        self.first = self.studio.run(("en", "fr"))
        self.studio.save(self.first, ("en", "fr"))

    def _rename(self, entry_id: str, **name: str) -> None:
        projects = self.studio.profile["projects"]
        next(entry for entry in projects if entry["_id"] == entry_id)["name"] = name

    def _again(self) -> list[str]:
        """The plans of the resume made again, in English and French."""
        again = self.studio.run(("en", "fr"), keep_entries=True)
        self.studio.reasoner.analyze_and_filter.assert_not_called()
        self.studio.reasoner.translate_blueprint.assert_not_called()
        return [again[language]["blueprint"] for language in ("en", "fr")]

    def _reasons(self, plan: str) -> dict[str, str]:
        """The reason next to each project of a plan, by its title."""
        content = read_plan(plan, strategy=KEEPING_STRATEGY, language="en")
        assert content is not None
        return {entry.title: entry.reason for entry in content.section("projects").entries}

    def test_nothing_but_the_name_changes(self) -> None:
        """Also in French, whose old name is saved nowhere but in the plan itself."""
        english, french = (self.first[language]["blueprint"] for language in ("en", "fr"))
        self.assertEqual(self._reasons(french)["Prévision énergétique"], "Prévisions.")
        self._rename("proj-2", en="Demand Models", fr="Modèles de demande")
        self.assertEqual(
            self._again(),
            [
                english.replace("**UK Energy Forecasting**", "**Demand Models**"),
                french.replace("**Prévision énergétique**", "**Modèles de demande**"),
            ],
        )

    def test_a_reason_that_could_be_of_two_entries_is_left_out(self) -> None:
        """Two new names in one section: only the saved names say which is which."""
        self._rename("proj-2", en="Demand Models", fr="Modèles de demande")
        self._rename("proj-3", en="Board Games", fr="Jeux de société")
        english, french = map(self._reasons, self._again())
        self.assertEqual(english["Demand Models"], "Shows forecasting.")
        self.assertEqual(english["Board Games"], "Python.")
        self.assertEqual((french["Modèles de demande"], french["Jeux de société"]), ("", ""))
        self.assertEqual(french["Chess Engine"], "Moteur.")

    def test_the_reason_of_a_deleted_entry_goes_with_it(self) -> None:
        """Its line is still on the saved plan, next to the one of the renamed entry."""
        projects = self.studio.profile["projects"]
        projects[:] = [entry for entry in projects if entry["_id"] != "proj-3"]
        self._rename("proj-2", en="Demand Models", fr="Modèles de demande")
        english, french = map(self._reasons, self._again())
        self.assertEqual(
            english, {"Demand Models": "Shows forecasting.", "Chess Engine": "Python."}
        )
        self.assertEqual(french, {"Modèles de demande": "", "Chess Engine": "Moteur."})

    def test_an_entry_typed_into_the_plan_gives_its_reason_to_nobody(self) -> None:
        """It is in no database, so its line looks like that of a renamed entry."""
        next_line = "### **Chess Engine**"
        typed = f'### **By Hand** [Why?](#why "Typed.")\n\n{next_line}'
        for doc in self.studio.db.resumes.docs:
            output = doc["finalOutput"]
            output["latexPromptContext"] = output["latexPromptContext"].replace(next_line, typed)
        self._rename("proj-2", en="Demand Models", fr="Modèles de demande")
        english, french = map(self._reasons, self._again())
        self.assertEqual(english["Demand Models"], "Shows forecasting.")
        self.assertEqual(french["Modèles de demande"], "")

    def test_a_new_entry_with_the_old_name_does_not_take_the_reason(self) -> None:
        """The saved name belongs to the entry that had it then."""
        self._rename("proj-2", en="Demand Models", fr="Modèles de demande")
        added = {"_id": "proj-9", "name": {"en": "UK Energy Forecasting"}}
        for position in (0, len(self.studio.profile["projects"])):
            with self.subTest(position=position):
                self.studio.profile["projects"].insert(position, added)
                english, _ = map(self._reasons, self._again())
                self.studio.profile["projects"].remove(added)
                self.assertEqual(english["Demand Models"], "Shows forecasting.")
                self.assertNotIn("UK Energy Forecasting", english)

    def test_each_language_was_saved_with_its_own_names(self) -> None:
        """One that was saved again after the change has the new name, the other the old one."""
        self._rename("proj-2", en="Demand Models", fr="Modèles de demande")
        self._rename("proj-3", en="Board Games", fr="Jeux de société")
        self.studio.save(self.studio.run(("fr",), keep_entries=True), ("fr",))
        for doc in self.studio.db.resumes.docs:
            if doc["metadata"]["targetLanguage"] == "fr":
                doc["metadata"]["generatedAt"] = (SAVED_AT + timedelta(days=1)).isoformat()
        english, _ = map(self._reasons, self._again())
        self.assertEqual(english["Demand Models"], "Shows forecasting.")
        self.assertEqual(english["Board Games"], "Python.")

    def test_a_name_that_went_to_another_entry_leads_to_the_one_that_had_it(self) -> None:
        """ "Chess" is called "Chess Engine" now, and the project of that name something else."""
        plan = """## Projects
### **Chess Engine** [Why?](#why "Of the engine.")
### **Chess** [Why?](#why "Of the game.")"""
        saved = (
            KeptEntry("proj-3", "projects", "Chess"),
            KeptEntry("proj-4", "projects", "Chess Engine"),
        )
        self._rename("proj-3", en="Chess Engine")
        self._rename("proj-4", en="Board Games")
        refs = {entry.entry_id: entry.entry_id for entry in saved}
        choice = written_choice(SavedPlan(plan, saved), self.studio.profile, "en", refs)
        self.assertEqual(choice.reasons, {"proj-3": "Of the game.", "proj-4": "Of the engine."})

    def test_a_position_with_a_new_title_keeps_its_reason(self) -> None:
        """Two positions at one company are told apart by their titles, and one has changed."""
        jobs = self.studio.profile["experiences"]
        jobs.append({**jobs[0], "_id": "exp-2", "title": {"en": "Intern"}})
        plan = """## Experience
### **Acme Systems** [Why?](#why "Real users.")
**Role:** Software Engineer
### **Acme Systems** [Why?](#why "First steps.")
**Role:** Intern"""
        jobs[0]["title"] = {"en": "Senior Engineer"}
        refs = {"exp-1": "exp-1", "exp-2": "exp-2"}
        shown = tuple(KeptEntry(ref, "experiences", "Acme Systems") for ref in refs)
        for entries, first in ((shown, {"exp-1": "Real users."}), ((), {})):
            choice = written_choice(SavedPlan(plan, entries), self.studio.profile, "en", refs)
            self.assertEqual(choice.reasons, {**first, "exp-2": "First steps."})

    def test_a_run_that_goes_on_keeps_the_reason_too(self) -> None:
        """An entry renamed after Stop is still the one that the first document shows."""
        self._rename("proj-2", en="Demand Models", fr="Modèles de demande")
        english = self.first["en"]
        finished = FinishedDocument(
            document_type="resume",
            language="en",
            blueprint=english["blueprint"],
            entry_ids=english["entry_ids"],
        )
        job = job_for(MagicMock(), "en", profile=self.studio.profile)
        shared = SharedSelection()
        go_on_from(job, finished, shared)
        assert shared.lead is not None
        self.assertIn("Shows forecasting.", shared.lead.choice.reasons.values())
        # With one of its entries deleted, nobody can tell whose reason it is.
        projects = self.studio.profile["projects"]
        projects[:] = [entry for entry in projects if entry["_id"] != "proj-3"]
        shared = SharedSelection()
        go_on_from(job_for(MagicMock(), "en", profile=self.studio.profile), finished, shared)
        assert shared.lead is not None
        self.assertNotIn("Shows forecasting.", shared.lead.choice.reasons.values())


class EarlierResumeTest(unittest.TestCase):
    """What the app says about the earlier resume before the run."""

    def setUp(self) -> None:
        self.studio = Studio(_profile())
        self.studio.save(self.studio.run())

    def _answer(self) -> Any:
        with tempfile.TemporaryDirectory() as folder:
            return self.studio.http(folder).get("/api/profile/earlier-resume")

    def test_it_names_the_entries_and_the_date(self) -> None:
        """The latest record gives the date; unchanged facts keep every summary."""
        answer = self._answer().json()
        self.assertEqual(answer["saved_at"], (SAVED_AT + timedelta(minutes=2)).isoformat())
        self.assertIn({"section": "projects", "title": "UK Energy Forecasting"}, answer["entries"])
        self.assertEqual((answer["removed"], answer["added"]), ([], []))
        self.assertEqual(answer["summary_languages"], ["en", "fr", "pt-br"])
        self.assertTrue(answer["summary_kept"])

    def test_a_summary_with_a_number_nothing_holds_is_refused(self) -> None:
        """One in any language is enough: they all have to be written again."""
        for language in LANGUAGES:
            with self.subTest(language=language):
                records = copy.deepcopy(self.studio.db.resumes.docs)
                for record in records:
                    if record["metadata"]["targetLanguage"] == language:
                        plan = record["finalOutput"]["latexPromptContext"]
                        summary = summary_of(plan)
                        record["finalOutput"]["latexPromptContext"] = plan.replace(
                            summary, "Engineer who served 777 people."
                        )
                earlier = read_earlier_resume(records, self.studio.profile)
                assert earlier is not None
                self.assertFalse(earlier.summary_kept)
        # Every summary has such a number: none is left that could be kept.
        self.studio.profile["projects"][1]["briefDescription"] = {"en": "No rows any more."}
        self.studio.db.resumes.docs = [
            doc for doc in self.studio.db.resumes.docs if "4,000" in summary_of(
                doc["finalOutput"]["latexPromptContext"])
        ]
        self.assertTrue(self.studio.db.resumes.docs)
        self.assertFalse(self._answer().json()["summary_kept"])

    def test_deleted_and_new_entries_are_named(self) -> None:
        """An entry's own id says when it was added."""
        profile = self.studio.profile
        profile["achievements"] = [a for a in profile["achievements"] if a["_id"] != "ach-2"]
        before, after = (
            ObjectId.from_datetime(SAVED_AT + timedelta(days=days)) for days in (-1, 1)
        )
        profile["projects"] += [
            {"_id": before, "name": {"en": "Left Out Then"}},
            {"_id": after, "name": {"en": "New Project"}},
        ]
        answer = self._answer().json()
        self.assertEqual(answer["removed"], ["Airbus & IBM Hackathon"])
        self.assertEqual(answer["added"], [{"section": "projects", "title": "New Project"}])

    def test_a_resume_saved_before_choices_were_kept_is_read_from_its_text(self) -> None:
        """Its entries are found by name, and its summary is checked by the model."""
        for doc in self.studio.db.resumes.docs:
            doc.pop("resumeChoice")
            doc["metadata"]["generatedAt"] = "2026-12-20 (evening)"
        answer = self._answer().json()
        titles = {entry["title"] for entry in answer["entries"]}
        self.assertLessEqual(
            {"UK Energy Forecasting", "Acme Systems", "Airbus & IBM Hackathon"}, titles
        )
        self.assertFalse(answer["summary_kept"])
        self.assertEqual(answer["added"], [])

    def test_the_oldest_resumes_list_their_entries_by_id(self) -> None:
        """They were saved without a plan, so nothing else says what they show."""
        profile = _profile()
        [project, *_], [job, *_] = profile["projects"], profile["experiences"]
        record = {
            "metadata": {"targetLanguage": "en", "generatedAt": SAVED_AT.isoformat()},
            "contentRefs": {
                "includedProjectIds": [ObjectId(), project["_id"]],
                "includedExperienceIds": [job["_id"]],
                "includedAchievementIds": None,
                # Something that is no list costs nothing else.
                "includedEducationIds": 7,
                "includedSkillIds": [ObjectId()],
            },
            "finalOutput": {"latexPromptContext": "Target Company: Example Robotics."},
        }
        earlier = read_earlier_resume([record], profile)
        assert earlier is not None
        self.assertEqual(
            [(entry.section, entry.entry_id) for entry in earlier.entries],
            [("projects", str(project["_id"])), ("experiences", str(job["_id"]))],
        )
        self.assertFalse(earlier.summary_kept)

    def test_the_lists_of_the_oldest_resumes_are_read_from_the_database(self) -> None:
        """Their last Generalist Online Resume can be made again with the same entries."""
        studio = Studio(_profile())
        studio.client.save_resume(
            {
                "professionalId": PROFILE_ID,
                "metadata": {"templateUsed": KEEPING_STRATEGY, "targetLanguage": "en"},
                "contentRefs": {"includedProjectIds": ["proj-2"]},
                "finalOutput": {"latexPromptContext": "Target Company: none."},
            }
        )
        with tempfile.TemporaryDirectory() as folder:
            answer = studio.http(folder).get("/api/profile/earlier-resume").json()
        self.assertEqual([entry["title"] for entry in answer["entries"]], ["UK Energy Forecasting"])

    def test_no_resume_or_no_entry_left_means_nothing_to_keep(self) -> None:
        """Without a project or an experience there is no resume to follow."""
        profile = self.studio.profile
        records = self.studio.client.get_baseline_resumes(KEEPING_STRATEGY, PROFILE_ID)
        self.assertIsNotNone(read_earlier_resume(records, profile))
        self.assertIsNone(
            read_earlier_resume(records, {**profile, "projects": [], "experiences": []})
        )
        self.studio.db.resumes.docs = []
        self.assertEqual(self._answer().json()["entries"], [])
        self.studio.db.professionals.docs = []
        self.assertEqual(self._answer().status_code, 404)


class PlanningTextTest(unittest.TestCase):
    """What people read while a run keeps its entries."""

    def test_the_step_says_what_is_kept(self) -> None:
        """With and without a model."""
        document = RunDocument("resume", "fr", KEEPING_STRATEGY)
        self.assertIn("without an AI model", planning(document, kept="all").detail)
        self.assertIn("checking its summary", planning(document, kept="entries").detail)
        self.assertIn(
            "the same entries in French",
            planning(document, same_entries=True, kept="entries").detail,
        )


if __name__ == "__main__":
    unittest.main()
