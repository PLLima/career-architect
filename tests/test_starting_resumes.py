"""
Tests for a resume that starts from an earlier one: which are offered, and what a run makes of
the one somebody chose.
"""

from __future__ import annotations

import json
import tempfile
import unittest
from typing import Any
from unittest.mock import MagicMock, patch

from bson import ObjectId

from src.api.service import DocumentStudioService
from src.db.starting_resumes import CANNOT_START, MOST_OFFERED
from src.prompts.entry_choice_prompt import get_starting_entries_prompt
from src.utils.company_profile import CompanyProfile
from src.utils.strategy_resolution import StrategyResolution
from tests.fake_mongo import FakeCollection
from tests.shared_fixtures import rich_profile
from tests.test_continued_run import RESEARCH
from tests.test_document_standing import application
from tests.test_kept_entries import PROFILE_ID, Studio

POSITION = {"company": "Acme", "role": "Data Engineer", "country": "France"}
SENT = "documents/waiting"
SHOWN = (
    ("education", "edu-cs"),
    ("projects", "project-corrosion"),
    ("projects", "project-library"),
    ("experiences", "job-orbit"),
    ("achievements", "award-olympiad"),
)
# What the short call answers: an entry of its own, one twice, and one left out.
ANSWER = {
    "entries": [
        {"ref": "exp-2", "target": True, "why": "Real robots."},
        {"ref": "proj-1", "target": True},
        {"ref": "exp-2"},
    ],
    "summary": "Engineer of careful machines.",
}
RESEARCHED = StrategyResolution(
    strategy="targeted_resume",
    cultural_standard="anglo_saxon",
    resolved_language="en",
    rationale="A posting in English.",
    company_profile=CompanyProfile(company_type="unknown", origin_country="", summary=""),
)


class StartingStudio(Studio):
    """The service, with a person who has saved resumes."""

    def __init__(self) -> None:
        super().__init__(rich_profile() | {"_id": PROFILE_ID})
        self.reasoner.translate_blueprint.return_value = json.dumps(ANSWER)

    def saved(
        self, shown: Any = SHOWN, steps: Any = (), owner: Any = PROFILE_ID, **metadata: Any
    ) -> str:
        """The ID of a resume that shows these entries, and was sent when it has steps."""
        entries = [{"section": section, "id": i, "title": i} for section, i in shown]
        resume_id = ObjectId()
        self.db.resumes.docs.append(
            {
                "_id": resume_id,
                "professionalId": owner,
                "metadata": {
                    "templateUsed": "targeted_resume",
                    "targetRole": "Robotics Engineer",
                    "targetCompany": "Globex",
                    "targetCountry": "Germany",
                    "targetLanguage": "en",
                    "generatedAt": "2026-12-01T09:00:00+00:00",
                    **metadata,
                },
                "finalOutput": {"rawLatexCode": "x" * 100},
                "resumeChoice": {"entries": entries},
            }
        )
        if steps:
            self.db.applications.docs.append(
                application(*steps, professionalId=owner, resumeId=resume_id)
            )
        return str(resume_id)

    def offered(self, **position: Any) -> Any:
        """The answer to what a resume for a position can start from."""
        with tempfile.TemporaryDirectory() as folder:
            return self.http(folder).post("/api/pipeline/starting-resumes", json=position)


class OfferTest(unittest.TestCase):
    """Which earlier resumes somebody can choose."""

    def setUp(self) -> None:
        self.studio = StartingStudio()
        self.studio.db.applications = FakeCollection()

    def _ids(self, **position: Any) -> list[str]:
        response = self.studio.offered(**position)
        self.assertEqual(response.status_code, 200, response.text)
        return [resume["id"] for resume in response.json()["resumes"]]

    def test_each_says_what_it_was_for_and_how_far_it_got(self) -> None:
        """Those that got further come first, and the rejected ones are there, too."""
        gone = (("projects", "project-library"), ("projects", "gone"), ("achievements", "gone"))
        rejected = self.studio.saved(SHOWN, (SENT, "documents/rejected"), targetRole="Data Analyst")
        invited = self.studio.saved(gone, (SENT, "interview/rejected"), targetLanguage="fr")
        never_sent = self.studio.saved()
        answer = self.studio.offered(**POSITION).json()["resumes"]
        self.assertEqual([resume["id"] for resume in answer], [invited, never_sent, rejected])
        self.assertEqual(
            answer[0],
            {
                "id": invited,
                "role": "Robotics Engineer",
                "company": "Globex",
                "language": "fr",
                "saved_at": "2026-12-01T09:00:00+00:00",
                "outcome": "interview",
                "removed": 2,
            },
        )
        self.assertEqual(
            [(resume["outcome"], resume["removed"]) for resume in answer[1:]],
            [("unknown", 0), ("rejected", 0)],
        )

    def test_among_equals_the_most_alike_comes_first(self) -> None:
        """What the form says so far decides, and it may say nothing yet."""
        other = self.studio.saved()
        same_country = self.studio.saved(targetCountry="France")
        same_work = self.studio.saved(targetRole="Data Scientist")
        same_company = self.studio.saved(targetCompany="Acme")
        self.assertEqual(self._ids(**POSITION), [same_company, same_work, same_country, other])
        self.assertEqual(len(self._ids()), 4)

    def test_only_what_a_run_can_start_from_is_offered(self) -> None:
        """A resume for a position, of this person, that has work left to show."""
        self.studio.saved(templateUsed="networking_resume")
        self.studio.saved(templateUsed="generalist_online_resume")
        self.studio.saved((("projects", "gone"), ("education", "edu-cs")))
        self.studio.saved(())
        self.studio.saved(owner=ObjectId())
        self.assertEqual(self._ids(**POSITION), [])
        listed = self.studio.saved()
        record = self.studio.db.resumes.docs[-1]
        del record["resumeChoice"]
        record["contentRefs"] = {
            "includedProjectIds": ["project-flight", ObjectId()],
            "includedInterestIds": [ObjectId()],
        }
        [oldest] = self.studio.offered(**POSITION).json()["resumes"]
        self.assertEqual((oldest["id"], oldest["removed"]), (listed, 2))

    def test_the_list_ends_somewhere(self) -> None:
        """The best twenty of them."""
        for _ in range(MOST_OFFERED):
            self.studio.saved()
        best = self.studio.saved(SHOWN, (SENT, "offer/accepted"))
        found = self._ids(**POSITION)
        self.assertEqual((len(found), found[0]), (MOST_OFFERED, best))

    def test_it_only_reads_and_leaves_the_pages_in_the_database(self) -> None:
        """The LaTeX of every resume would be most of what is sent."""
        self.studio.saved()
        self._ids(**POSITION)
        self.assertEqual(self.studio.db.resumes.writes + self.studio.db.applications.writes, 0)
        read = self.studio.db.resumes.find_projections
        self.assertEqual(len(read), 1)
        self.assertNotIn("finalOutput.rawLatexCode", read[0] or {})
        self.assertEqual(self.studio.db.coverLetters.find_projections, [])

    def test_a_wrong_position_is_refused(self) -> None:
        """The same rules as for the form of a run."""
        for wrong in (
            {"country": "Atlantis"},
            {"role": "x" * 201},
            {"company": 3},
            {"professional_id": "x" * 65},
        ):
            with self.subTest(wrong):
                self.assertEqual(self.studio.offered(**wrong).status_code, 422)

    def test_without_a_profile_there_is_none(self) -> None:
        """Nor for one that says nobody, to whom every resume would belong."""
        self.studio.saved()
        del self.studio.profile["_id"]
        self.assertEqual(self._ids(), [])
        self.studio.db.professionals.docs = []
        self.assertEqual(self._ids(), [])


class StartTest(unittest.TestCase):
    """What a run writes from the entries of a chosen resume."""

    def setUp(self) -> None:
        self.studio = StartingStudio()
        self.chosen = self.studio.saved()
        research = patch.object(DocumentStudioService, "_look_up_company", return_value=RESEARCHED)
        self.look_up: MagicMock = research.start()
        self.addCleanup(research.stop)

    def _run(self, **options: Any) -> dict[str, Any]:
        """The events of a run for a position that starts from the chosen resume."""
        request = {
            "strategy": "targeted_resume",
            "start_from_resume": self.chosen,
            "job_description": "Robots in Rust.",
            **POSITION,
            **options,
        }
        return self.studio.run(("en",), **request)

    def test_the_entries_are_those_of_the_chosen_resume(self) -> None:
        """With their texts of today, a summary for this position, and no other call."""
        projects = self.studio.profile["projects"]
        projects[3]["name"]["en"] = "Library of the Quarter"
        events = self._run()
        self.studio.reasoner.analyze_and_filter.assert_not_called()
        self.assertEqual(self.studio.reasoner.translate_blueprint.call_count, 1)
        event = events["en"]
        self.assertEqual(sorted(event["entry_ids"]), sorted(entry_id for _, entry_id in SHOWN))
        plan = event["blueprint"]
        self.assertIn("Engineer of careful machines.", plan)
        self.assertIn("Library of the Quarter", plan)
        self.assertNotIn("Flight Computer", plan)
        # The answer flagged one that is not of this resume.
        self.assertEqual(plan.count("[TARGET MATCH]"), 1)
        self.assertIn('[TARGET MATCH] [Why?](#why "Real robots.")', plan)
        self.assertIn(
            "The resume you chose gives the entries. The AI model is writing the summary for "
            "this position.",
            events["status"],
        )

    def test_the_model_sees_only_those_entries(self) -> None:
        """The position is asked for, and the budget of a small model leaves none out."""
        self._run()
        prompt = self.studio.reasoner.translate_blueprint.call_args.args[0]
        self.assertIn("Robots in Rust.", prompt)
        self.assertIn("Neighborhood Library Catalog", prompt)
        for left_out in ("Flight Computer", "Campus Observatory", "Airbus", "ada@example.com"):
            self.assertNotIn(left_out, prompt)

    def test_a_summary_without_a_source_gives_way_to_the_stored_one(self) -> None:
        """What the posting asks for proves nothing, and an unreadable answer costs no entry."""
        about = "Engineer of machines that people can trust."
        self.studio.profile["i18n_strings"] = {"about": {"en": about}}
        for answer in (
            json.dumps(ANSWER | {"summary": "Rust engineer with 9 years at Acme."}),
            "I cannot do that.",
        ):
            with self.subTest(answer):
                self.studio.reasoner.translate_blueprint.return_value = answer
                event = self._run()["en"]
                self.assertIn(about, event["blueprint"])
                self.assertEqual(len(event["entry_ids"]), len(SHOWN))

    def test_a_resume_that_is_gone_stops_the_run_before_any_model(self) -> None:
        """So does one that has no work left, or is no resume for a position."""
        empty = self.studio.saved((("projects", "gone"),))
        others = self.studio.saved(owner=ObjectId())
        handout = self.studio.saved(templateUsed="networking_resume")
        unread = self.studio.saved()
        self.studio.db.resumes.docs[-1]["metadata"] = None
        for resume_id in (str(ObjectId()), "gone", empty, others, handout, unread):
            with self.subTest(resume_id):
                events = self._run(start_from_resume=resume_id)
                self.assertEqual(events["error"], CANNOT_START)
        self.look_up.assert_not_called()
        self.studio.reasoner.translate_blueprint.assert_not_called()
        with tempfile.TemporaryDirectory() as folder:
            alone = self.studio.http(folder).post(
                "/api/pipeline/blueprint",
                json={"strategy": "targeted_resume", "start_from_resume": empty},
            )
        self.assertEqual((alone.status_code, alone.json()["detail"]), (400, CANNOT_START))
        self.look_up.assert_not_called()

    def test_a_plan_written_alone_starts_from_it_too(self) -> None:
        """The same plan, whichever way it is asked for."""
        request = {"strategy": "targeted_resume", "job_description": "Robots in Rust.", **POSITION}
        with tempfile.TemporaryDirectory() as folder:
            response = self.studio.http(folder).post(
                "/api/pipeline/blueprint",
                json={**request, "provider": "ollama", "start_from_resume": self.chosen},
            )
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json()["blueprint"], self._run()["en"]["blueprint"])

    def test_only_a_resume_for_a_position_can(self) -> None:
        """Every other document says so instead of leaving the choice out in silence."""
        with tempfile.TemporaryDirectory() as folder:
            client = self.studio.http(folder)
            for wrong in (
                {"strategy": "networking_resume"},
                {"strategy": "generalist_online_resume"},
                {"strategy": "auto"},
                {"strategy": "targeted_resume", "document_mode": "cover_letter"},
                {"strategy": "targeted_resume", "start_from_resume": "../x"},
                {"strategy": "targeted_resume", "start_from_resume": "x" * 65},
                {"strategy": "targeted_resume", "start_from_resume": {"$ne": ""}},
            ):
                with self.subTest(wrong):
                    request = {"start_from_resume": self.chosen, **wrong}
                    response = client.post("/api/pipeline/stream", json=request)
                    self.assertEqual(response.status_code, 422)

    def test_the_letter_of_the_same_run_is_planned_as_always(self) -> None:
        """It gets the plan of the resume, and says nothing about a chosen one."""
        self.studio.reasoner.analyze_and_filter.return_value = "## Opening\nRobots."
        events = self._run(document_mode="both")
        asked = self.studio.reasoner.analyze_and_filter.call_args.kwargs
        self.assertEqual(asked["document_type"], "cover_letter")
        self.assertIn("Neighborhood Library Catalog", asked["job_description"])
        planned = [detail for detail in events["status"] if "resume you chose" in detail]
        self.assertEqual(len(planned), 1)

    def test_a_continued_run_keeps_the_entries_of_its_plan(self) -> None:
        """Even when the chosen resume was deleted since; without a plan it is needed."""
        event = self._run()["en"]
        self.studio.db.resumes.docs = []
        finished = {"language": "en", "blueprint": event["blueprint"], "is_written": False}
        again = self._run(
            document_mode="both",
            finished={
                "strategy_resolution": RESEARCH | {"resolved_language": "en"},
                "documents": [finished | {"entry_ids": event["entry_ids"]}],
            },
        )
        self.assertNotIn("error", again)
        self.studio.reasoner.translate_blueprint.assert_not_called()
        letter = self.studio.reasoner.analyze_and_filter.call_args.kwargs["job_description"]
        self.assertIn("Neighborhood Library Catalog", letter)
        research_only = {"strategy_resolution": RESEARCH | {"resolved_language": "en"}}
        self.assertEqual(self._run(finished=research_only)["error"], CANNOT_START)


class StartingPromptTest(unittest.TestCase):
    """What the short call asks."""

    def test_it_asks_for_no_choice_and_for_few_words(self) -> None:
        """One text of each entry, and only as many targets as the page has room for."""
        data = {
            "projects": [
                {"ref": "proj-1", "briefDescription": "Brief.", "detailedDescription": ["Long."]},
                {"ref": "proj-2", "briefDescription": "Only brief."},
                {"ref": "proj-3", "briefDescription": "Not kept."},
            ],
            "skills": {"Languages": ["Rust"]},
            "contact": {"email": "ada@example.com"},
        }

        def prompt(standard: Any) -> str:
            return get_starting_entries_prompt(
                "Robots.",
                data,
                ["proj-1", "proj-2"],
                strategy="targeted_resume",
                target_language="en",
                cultural_standard=standard,
            )

        text = prompt("anglo_saxon")
        self.assertIn("Its entries are chosen already", text)
        self.assertIn("at most 2 in all", text)
        self.assertIn("at most 1 in all", prompt("continental"))
        self.assertIn('{"ref":"proj-1","detailedDescription":["Long."]}', text)
        self.assertIn("Only brief.", text)
        self.assertIn('"skills":{"Languages":["Rust"]}', text)
        for left_out in ("Not kept", '"Brief."', "ada@example.com"):
            self.assertNotIn(left_out, text)


if __name__ == "__main__":
    unittest.main()
