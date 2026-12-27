"""A company is looked up once: what was found is kept, checked, and used for the next documents."""

from __future__ import annotations

import datetime
import json
import unittest
from typing import Any
from unittest.mock import MagicMock, patch

from bson.objectid import ObjectId

from src.api.app import create_app
from src.api.company_lookup import Position, look_up_company, recall_company
from src.api.service import DocumentStudioService
from src.config import Config
from src.db.client import DatabaseClient
from src.db.companies import MAX_AGE, look_up_again, read_company, store_company
from src.utils.company_profile import CompanyProfile, names_a_company
from src.utils.company_research import CompanyResearchClient
from src.utils.gemini_research import GeminiCompanyResearcher
from src.utils.local_time import local_now, stored_now
from src.utils.strategy_resolution import StrategyResolution
from tests.fake_mongo import FakeDB
from tests.shared_fixtures import LocalClient

SUMMARY = "Thales is a French group that builds electronics for aerospace, defense and security."
FOCUS = "Its embedded software runs radars, avionics and satellites."
PROFILE = CompanyProfile(
    company_type="multinational",
    origin_country="FR",
    summary=SUMMARY,
    engineering_focus=FOCUS,
    sources=("https://www.thalesgroup.com/en",),
    is_searched=True,
)
ROLE = "Embedded Software Engineer"
ANSWER = {
    "company_type": "multinational",
    "origin_country": "FR",
    "resolved_language": "fr",
    "cultural_standard": "continental",
    "rationale": "A French group.",
    "company_summary": SUMMARY,
    "engineering_focus": FOCUS,
    "sources": ["https://www.thalesgroup.com/en"],
}
FRENCH_POSTING = "Nous recherchons un ingénieur pour rejoindre notre équipe. Expérience en C++."


def position(**changes: Any) -> Position:
    """Where Ada applies."""
    usual = {
        "company": "Thales", "role": ROLE, "country": "France", "job_description": "",
        "requested_strategy": "targeted_resume", "language": "auto",
    }  # fmt: skip
    return Position(**(usual | changes))


class StoredCompaniesTest(unittest.TestCase):
    """What is kept about a company, and when it can be used."""

    def setUp(self) -> None:
        self.db = FakeDB(professionals=[])

    def known(self, name: str = "Thales") -> Any:
        """What is known about a company now."""
        return read_company(self.db, name)

    def test_public_facts_are_kept_under_the_name(self) -> None:
        """However it is typed, and nothing says who asked."""
        store_company(self.db, " Thalès  Group ", ROLE, PROFILE)
        stored = self.db.companies.docs[0]
        self.assertEqual(
            {name: value for name, value in stored.items() if name not in ("_id", "researchedAt")},
            {
                "nameKey": "thales group", "name": "Thalès Group", "type": "multinational",
                "originCountry": "France", "summary": SUMMARY,
                "sources": ["https://www.thalesgroup.com/en"],
                "focus": {"role": ROLE, "text": FOCUS},
            },
        )  # fmt: skip
        known = self.known("THALES GROUP")
        self.assertEqual((known.profile.summary, known.focus_role), (SUMMARY, ROLE))
        self.assertEqual(known.profile.origin_country, "France")
        # Only the same name is the same company.
        for other in ("Thales", "Thales Group Alenia Space", ""):
            self.assertIsNone(self.known(other), other)

    def test_new_facts_replace_the_old_ones_in_one_write(self) -> None:
        """Being stopped leaves the old ones or the new ones."""
        store_company(self.db, "Thales", ROLE, PROFILE)
        newer = CompanyProfile(company_type="scaleup", summary="Another summary.")
        writes = self.db.companies.writes
        store_company(self.db, "THALES", "Data Engineer", newer)
        self.assertEqual(self.db.companies.writes, writes + 1)
        self.assertEqual(len(self.db.companies.docs), 1)
        self.assertEqual(self.known().profile.summary, "Another summary.")
        self.assertEqual(self.known().focus_role, "Data Engineer")

    def test_a_company_nobody_names_is_never_kept(self) -> None:
        """Neither is one without facts, nor a text that is too long to be some."""
        for name in ("", " ", "unknown-company", "Unknown Company", "none", "N/A", "Confidential"):
            with self.subTest(name), self.assertRaises(ValueError):
                self.assertFalse(names_a_company(name))
                store_company(self.db, name, ROLE, PROFILE)
        for summary in ("", " \n", "x" * 3_001):
            with self.subTest(len(summary)), self.assertRaises(ValueError):
                store_company(self.db, "Thales", ROLE, CompanyProfile(summary=summary))
        self.assertEqual(self.db.companies.docs, [])

    def test_only_links_that_last_are_kept(self) -> None:
        """Google's links to the pages it read stop working after a month."""
        links = (
            "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AbC",
            "javascript:alert(1)", "https://a.example", "http://b.example",
        )  # fmt: skip
        store_company(self.db, "Thales", ROLE, CompanyProfile(summary=SUMMARY, sources=links))
        self.assertEqual(self.known().profile.sources, ("https://a.example", "http://b.example"))

    def test_facts_are_used_for_90_days(self) -> None:
        """The database returns a moment without its time zone."""
        store_company(self.db, "Thales", ROLE, PROFILE)
        minute = datetime.timedelta(minutes=1)
        for age, expected in (
            (MAX_AGE - minute, True), (MAX_AGE + minute, False),
            (-minute, True), (-datetime.timedelta(days=400), False),
        ):  # fmt: skip
            for zone in (datetime.UTC, None):
                with self.subTest(age=age, zone=zone):
                    moment = (stored_now() - age).replace(tzinfo=zone)
                    self.db.companies.docs[0]["researchedAt"] = moment
                    self.assertEqual(self.known() is not None, expected)

    def test_a_record_of_another_shape_is_ignored(self) -> None:
        """The company is looked up again then, and nothing fails."""
        store_company(self.db, "Thales", ROLE, PROFILE)
        whole = dict(self.db.companies.docs[0])
        for change in (
            {"type": "empire"}, {"type": ["multinational"]}, {"focus": None}, {"focus": "radars"},
            {"focus": {"role": ["x"], "text": FOCUS}}, {"summary": ""}, {"summary": 5 * [SUMMARY]},
            {"summary": None}, {"researchedAt": None}, {"researchedAt": "2026-12-01"},
            {"originCountry": {"en": "France"}},
        ):  # fmt: skip
            with self.subTest(change):
                self.db.companies.docs[0] = whole | change
                self.assertIsNone(self.known())
        self.db.companies.docs[0] = whole | {"sources": "https://a.example", "focus": {}}
        self.assertEqual(self.known().profile.sources, ())
        self.assertEqual(self.known().focus_role, "")


class RecallCompanyTest(unittest.TestCase):
    """What a run takes from the facts, and what it adds to them."""

    def setUp(self) -> None:
        self.db = FakeDB(professionals=[])
        self.client = DatabaseClient(db=self.db)

    def look_up(self, asked: Position, **changes: Any) -> StrategyResolution:
        """Have a search find a profile for this position."""
        found = StrategyResolution(
            strategy="targeted_resume",
            cultural_standard="continental",
            resolved_language="fr",
            rationale="Found.",
            company_profile=CompanyProfile(**(vars(PROFILE) | changes)),
        )
        return look_up_company(self.client, asked, lambda **_: found)

    def test_the_rules_decide_what_the_model_decided(self) -> None:
        """The language and the format of the cases that the research tests know."""
        english = "We are looking for an engineering intern to work with our team."
        for case, kind, origin, asked, standard, language in (
            ("a French group", "multinational", "FR", {}, "continental", "fr"),
            ("a French bank", "multinational", "France", {"job_description": FRENCH_POSTING},
             "continental", "fr"),
            ("a French scaleup", "scaleup", "FR", {"job_description": FRENCH_POSTING},
             "continental", "fr"),
            ("one that works in English", "scaleup", "FR", {"job_description": english},
             "anglo_saxon", "en"),
            ("an American group abroad", "multinational", "US", {"country": "Germany"},
             "anglo_saxon", "en"),
            ("a British one", "multinational", "GB", {"job_description": FRENCH_POSTING},
             "anglo_saxon", "fr"),
            ("a fund in Paris", "quant_ib", "", {}, "anglo_saxon", "en"),
            ("a consultancy", "consulting", "US", {"company": "McKinsey & Company"},
             "anglo_saxon", "en"),
            ("a laboratory", "research_lab", "France", {}, "continental", "fr"),
            ("a Brazilian bank", "local_corporate", "BR", {"country": "Brazil"},
             "continental", "pt-br"),
            ("a French group in London", "multinational", "FR", {"country": "United Kingdom"},
             "anglo_saxon", "en"),
            ("a language that was chosen", "multinational", "US",
             {"country": "Brazil", "language": "pt-br", "job_description": english},
             "anglo_saxon", "pt-br"),
        ):  # fmt: skip
            with self.subTest(case):
                options: dict[str, Any] = asked  # type: ignore[assignment]
                self.look_up(position(**options), company_type=kind, origin_country=origin)
                recalled = recall_company(self.client, position(**options))
                assert recalled is not None
                decided = (recalled.cultural_standard, recalled.resolved_language)
                self.assertEqual(decided, (standard, language))
                self.assertEqual(recalled.company_summary, SUMMARY)

    def test_the_facts_are_used_for_similar_work_only(self) -> None:
        """What a company builds was described for one role."""
        today = local_now().date().isoformat()
        self.assertEqual(self.look_up(position()).researched_on, today)
        for role in ("Embedded Systems Intern", "Software Engineer", ROLE.upper()):
            recalled = recall_company(self.client, position(role=role))
            assert recalled is not None
            self.assertEqual(recalled.researched_on, today)
            self.assertEqual(recalled.strategy, "targeted_resume")
        for role in ("Data Engineer", "Engineer", ""):
            self.assertIsNone(recall_company(self.client, position(role=role)), role)
        self.look_up(position(role="Data Engineer"))
        self.assertEqual(len(self.db.companies.docs), 1)
        self.assertIsNone(recall_company(self.client, position()))

    def test_a_baseline_resume_is_about_no_company(self) -> None:
        """Its form still has the company of the last application."""
        self.look_up(position())
        for strategy in ("master_cv", "generalist_online_resume"):
            asked = position(requested_strategy=strategy)
            self.assertIsNone(recall_company(self.client, asked))

    def test_what_is_doubtful_or_private_is_used_once(self) -> None:
        """An encyclopedia can mean another company, and a posting can be a private message."""
        message = f"Hello Ada, {FOCUS.lower()} Would you like to talk?"
        for case, asked, changes in (
            ("an encyclopedia", position(), {"is_searched": False}),
            ("no page", position(), {"sources": ()}),
            ("no text", position(), {"summary": ""}),
            ("not in English", position(), {
                "summary": "Thales est un groupe français qui conçoit des systèmes pour la défense."
            }),
            ("a quotation", position(job_description=message), {}),
        ):  # fmt: skip
            with self.subTest(case):
                self.assertEqual(self.look_up(asked, **changes).researched_on, "")
                self.assertEqual(self.db.companies.docs, [])

    def test_a_database_that_fails_only_means_looking_it_up(self) -> None:
        """Before the research and after it."""
        broken_db = MagicMock()
        broken_db.companies.find_one.side_effect = RuntimeError("no connection")
        broken_db.companies.replace_one.side_effect = RuntimeError("no connection")
        broken = self.client = DatabaseClient(db=broken_db)
        with self.assertLogs("src.api.company_lookup", "WARNING") as logs:
            self.assertIsNone(recall_company(broken, position()))
            self.assertEqual(self.look_up(position()).researched_on, "")
        self.assertEqual(len(logs.output), 2)


class LookUpOnceTest(unittest.TestCase):
    """The Studio's requests, with a search that answers from a script."""

    def setUp(self) -> None:
        self.db = FakeDB(professionals=[{"_id": ObjectId(), "name": "Ada Lovelace"}])
        self.search = MagicMock()
        self.search.generate_with_search.return_value = (json.dumps(ANSWER), ())
        self.encyclopedia = MagicMock(spec=CompanyResearchClient)
        self.encyclopedia.resolve_strategy.return_value = StrategyResolution(
            strategy="targeted_resume",
            cultural_standard="continental",
            resolved_language="fr",
            rationale="An encyclopedia.",
            company_profile=CompanyProfile(summary="Thales of Miletus was a philosopher."),
        )
        self.models = MagicMock(side_effect=RuntimeError("no model in this test"))
        service = DocumentStudioService(
            db_factory=lambda: DatabaseClient(db=self.db),
            reasoner_factory=self.models,
            company_research_client=self.encyclopedia,
            gemini_research_client=GeminiCompanyResearcher(
                fallback_client=self.encyclopedia, agent_factory=lambda: self.search
            ),
        )
        self.client = LocalClient(create_app(service))
        search_is_on = patch.object(Config, "GEMINI_USE_GOOGLE_SEARCH", True)
        search_is_on.start()
        self.addCleanup(search_is_on.stop)

    def ask(self, path: str, **changes: Any) -> Any:
        """A request about the position at Thales."""
        about = {
            "company": "Thales", "role": ROLE, "country": "France",
            "strategy": "targeted_resume", "provider": "gemini",
        }  # fmt: skip
        return self.client.post(path, json=about | changes)

    def resolve(self, **changes: Any) -> dict[str, Any]:
        """The strategy for the position."""
        response = self.ask("/api/strategy/resolve", **changes)
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()

    def run_document(self, **changes: Any) -> tuple[list[dict[str, Any]], dict[str, Any]]:
        """The steps of a run and its strategy, up to where it needs a model."""
        with self.assertLogs("src.api.service", "ERROR"):
            text = self.ask("/api/pipeline/stream", **changes).text
        events = [
            (block.partition("\n")[0].removeprefix("event: "), block.partition("\ndata: ")[2])
            for block in text.split("\n\n")
        ]
        steps = [json.loads(data) for name, data in events if name == "status"]
        return steps, json.loads(next(data for name, data in events if name == "strategy"))

    @property
    def searches(self) -> int:
        """How many paid searches were made."""
        return self.search.generate_with_search.call_count

    def test_a_second_run_searches_nothing_and_says_so(self) -> None:
        """Also when a local model writes it."""
        steps, strategy = self.run_document()
        messages = [step["message"] for step in steps]
        self.assertEqual(
            messages, ["Researching Thales...", "Reading your Career Database..."]
        )
        self.assertEqual(strategy["researched_on"], local_now().date().isoformat())
        self.db.companies.docs[0]["researchedAt"] = datetime.datetime(
            2026, 12, 1, 12, tzinfo=datetime.UTC
        )
        noon = datetime.datetime(2026, 12, 20, 12, tzinfo=datetime.UTC)
        for provider in ("gemini", "ollama"):
            with (
                self.subTest(provider),
                patch("src.db.companies.stored_now", return_value=noon),
            ):
                steps, strategy = self.run_document(
                    provider=provider, document_type="cover_letter", role="Software Intern"
                )
                self.assertEqual(
                    [(step["message"], step["step"]) for step in steps],
                    [
                        ("Researching Thales...", 1),
                        ("Using what was found about Thales on December 1, 2026...", 1),
                        ("Reading your Career Database...", 2),
                    ],
                )
                self.assertEqual(strategy["company_summary"], SUMMARY)
                self.assertEqual(strategy["researched_on"], "2026-12-01")
        self.assertEqual(self.searches, 1)
        self.encyclopedia.resolve_strategy.assert_not_called()

    def test_every_way_to_start_uses_the_facts(self) -> None:
        """The preview of the strategy, and a plan without its document."""
        self.resolve()
        self.assertEqual(self.resolve()["researched_on"], local_now().date().isoformat())
        with self.assertRaises(RuntimeError):
            LocalClient.post(self.client, "/api/pipeline/blueprint", json={
                "company": "Thales", "role": ROLE, "country": "France", "provider": "gemini",
            })  # fmt: skip
        self.assertEqual(self.searches, 1)

    def test_an_encyclopedia_answers_for_one_run_only(self) -> None:
        """The search failed, so the next run tries it again."""
        self.search.generate_with_search.side_effect = RuntimeError("429")
        for _ in range(2):
            with self.assertLogs("src.utils.gemini_research", "WARNING"):
                self.assertEqual(self.resolve()["researched_on"], "")
        self.assertEqual((self.searches, self.db.companies.docs), (2, []))

    def test_a_person_can_have_it_looked_up_again(self) -> None:
        """Until that worked, the old facts are still there."""
        self.resolve()
        response = self.client.post("/api/companies/look-up-again", json={"company": "THALES"})
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(self.db.companies.docs[0]["summary"], SUMMARY)
        self.search.generate_with_search.side_effect = RuntimeError("429")
        with self.assertLogs("src.utils.gemini_research", "WARNING"):
            self.resolve()
        self.assertEqual(self.db.companies.docs[0]["summary"], SUMMARY)
        answer = ANSWER | {"company_summary": "Thales also makes space telescopes."}
        self.search.generate_with_search.side_effect = None
        self.search.generate_with_search.return_value = (json.dumps(answer), ())
        for _ in range(2):
            self.assertEqual(
                self.resolve()["company_summary"], "Thales also makes space telescopes."
            )
        self.assertEqual((self.searches, len(self.db.companies.docs)), (3, 1))

    def test_asking_again_needs_a_company(self) -> None:
        """One that was never looked up is fine: the next run does it anyway."""
        for company, status in (
            ("unknown-company", 422), ("", 422), ("x" * 201, 422), ("Airbus", 200),
        ):  # fmt: skip
            with self.subTest(company[:20]):
                response = self.client.post(
                    "/api/companies/look-up-again", json={"company": company}
                )
                self.assertEqual(response.status_code, status, response.text)
        self.assertEqual(self.db.companies.docs, [])
        look_up_again(self.db, "Airbus")

    def test_a_run_that_goes_on_keeps_its_own_research(self) -> None:
        """What the earlier run found is what its documents say."""
        self.resolve()
        research = {
            "strategy": "targeted_resume", "cultural_standard": "continental",
            "resolved_language": "fr", "rationale": "Kept.", "company_summary": "Of that run.",
        }  # fmt: skip
        steps, strategy = self.run_document(finished={"strategy_resolution": research})
        self.assertEqual(strategy["company_summary"], "Of that run.")
        self.assertEqual(steps[0]["message"], "Continuing...")
        self.assertEqual(self.searches, 1)

    def test_the_search_is_asked_for_public_facts_in_english(self) -> None:
        """The posting only helps to find the right company."""
        self.resolve(job_description=FRENCH_POSTING)
        prompt = self.search.generate_with_search.call_args.kwargs["prompt"]
        self.assertIn("Write every text in English, whatever the language", prompt)
        self.assertIn("never quote, translate, or summarize it", prompt)


if __name__ == "__main__":
    unittest.main()
