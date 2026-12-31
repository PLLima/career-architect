"""The endpoints of the Job Digest, from a request to what is stored and shown."""

from __future__ import annotations

import datetime
import json
import threading
import time
import unittest
from collections.abc import Iterator
from contextlib import closing
from pathlib import Path
from typing import Any
from unittest.mock import patch

from bson.objectid import ObjectId
from pymongo.errors import ConnectionFailure

from src.api import digest_service
from src.api.app import create_app
from src.api.digest_schemas import MAX_SWITCHED, ApplicationRequest
from src.api.digest_service import JobDigest
from src.api.digest_wishes import (
    AGES,
    MAX_COUNTRIES,
    MAX_DURATION,
    MAX_EXPERIENCE,
    MAX_PAY,
    MAX_WORD_CHARS,
    MAX_WORDS,
    ONE_WORD_HINT,
    WORD_HINT,
)
from src.api.service import DocumentStudioService
from src.db.client import DatabaseClient
from src.utils import digest_sources
from src.utils.countries import COUNTRY_NAMES
from src.utils.job_harvest import NOT_A_LIST, NOT_ALLOWED
from src.utils.job_sources import SECTORS
from src.utils.job_terms import CURRENCIES
from src.utils.looks_under_way import LooksUnderWay
from src.utils.open_jobs import Harvest
from src.utils.page_reader import ReadPage
from src.utils.site_answers import (
    BROWSER_ONLY,
    GONE,
    NOT_PUBLIC,
    NOT_REACHED,
    TOO_OFTEN,
    UnreadablePageError,
)
from tests.digest_fixtures import (
    QUANT_TEXT,
    FakeReader,
    employer,
    harvest,
    opening,
    student,
)
from tests.fake_mongo import FakeDB
from tests.shared_fixtures import LocalClient

ACME, GLOBEX = employer("acme"), employer("globex", "Globex Trading")
ENGINEER = opening("Software Engineering Intern", "acme.example.com/j/engineer")
TRADER = opening("Quantitative Trading Intern", "globex.example.com/j/trader", text=QUANT_TEXT)
SELLER = opening("Sales Intern", "acme.example.com/j/seller")
MANAGER = opening("Senior Software Engineer", "acme.example.com/j/senior", text=QUANT_TEXT * 2)
WORDS: dict[str, Any] = json.loads(
    Path(__file__).with_name("digest_words_examples.json").read_text(encoding="utf-8")
)
WISHES: dict[str, Any] = json.loads(
    Path(__file__).with_name("digest_wishes_examples.json").read_text(encoding="utf-8")
)
SETTINGS: dict[str, Any] = {
    "fields": None,
    "levels": None,
    "places": [],
    "workplaces": [],
    "posted_within": None,
    "also": [],
    "never": [],
    "not_at": [],
    "contracts": [],
    "hours": [],
    "pay": None,
    "starts": None,
    "lasts": None,
    "experience": None,
    "only_my_languages": False,
    "needs_permit": False,
}
ITALY = {"country": "Italy", "regions": []}


class DigestApiTest(unittest.TestCase):
    """A person, two invented employers, and a service without the internet."""

    def setUp(self) -> None:
        self.profile = student()
        self.db = FakeDB([self.profile])
        self.db_client = DatabaseClient(db=self.db)
        studio = DocumentStudioService(db_factory=lambda: self.db_client)
        self.client = LocalClient(create_app(studio))
        self.reader = FakeReader(
            {
                ACME.url: harvest(ENGINEER, SELLER, MANAGER),
                GLOBEX.url: harvest(TRADER),
            },
            {ENGINEER.url: "Write software in Python and Rust. " * 20},
        )
        for target, name, value in (
            ("src.api.digest_view", "SOURCES", (ACME, GLOBEX)),
            ("src.api.digest_service", "JobReader", lambda: self.reader),
            ("src.api.digest_service", "LOOKS", LooksUnderWay(ends_within=0.2)),
        ):
            patcher = patch(f"{target}.{name}", value)
            patcher.start()
            self.addCleanup(patcher.stop)

    def _digest(self) -> dict[str, Any]:
        answer = self.client.get("/api/digest")
        self.assertEqual(answer.status_code, 200, answer.text)
        digest: dict[str, Any] = answer.json()
        return digest

    def _look(self, *, goes_on: bool = False) -> list[tuple[str, dict[str, Any]]]:
        answer = self.client.post("/api/digest/look", json={"goes_on": goes_on})
        self.assertEqual(answer.status_code, 200, answer.text)
        events = []
        for frame in answer.text.split("\n\n"):
            if frame.startswith("event: "):
                name, data = frame.split("\n", 1)
                events.append((name.removeprefix("event: "), json.loads(data[6:])))
        return events

    def _sources(self) -> dict[str, dict[str, Any]]:
        """The lists by their keys."""
        answer = self.client.get("/api/digest/sources")
        self.assertEqual(answer.status_code, 200, answer.text)
        return {source["key"]: source for source in answer.json()["sources"]}

    def _writes(self) -> int:
        """How often something about the digest was stored."""
        stored = (self.db.jobDigests, self.db.foundJobs, self.db.digestSources)
        return sum(one.writes for one in stored)

    def _refused(
        self, method: str, path: str, body: Any = None, *, status: int = 422, writes: int = 0
    ) -> str:
        """The sentence of a refusal, which stores nothing, but for what a check found out."""
        before = self._writes()
        answer = self.client.request(method, f"/api/digest{path}", json=body)
        self.assertEqual(answer.status_code, status, answer.text)
        self.assertEqual(self._writes(), before + writes)
        detail = answer.json()["detail"]
        # The checks of a form name the field, too (`describeError` of the interface).
        return detail if isinstance(detail, str) else f"{detail[0]['loc'][-1]}: {detail[0]['msg']}"

    def _save(self, **changed: Any) -> dict[str, Any]:
        answer = self.client.put("/api/digest/settings", json={**SETTINGS, **changed})
        self.assertEqual(answer.status_code, 200, answer.text)
        digest: dict[str, Any] = answer.json()
        return digest

    def _job(self, title: str) -> dict[str, Any]:
        return next(job for job in self._digest()["jobs"] if job["title"] == title)


class FirstLookTest(DigestApiTest):
    """What somebody sees before and after they look for jobs the first time."""

    def test_before_the_first_look(self) -> None:
        """The choices follow the Career Database, and nothing is asked of any site."""
        digest = self._digest()
        self.assertEqual(digest["settings"], SETTINGS)
        self.assertEqual(
            digest["defaults"], {"fields": ["software", "quant"], "levels": ["internship"]}
        )
        origins = {field["name"]: field["from"] for field in digest["fields"]}
        self.assertEqual(origins["Software Engineering"], "focus_area")
        self.assertEqual(origins["Quantitative Finance"], "extra")
        self.assertEqual(digest["look"]["state"], "never")
        look = digest["look"]
        self.assertEqual((look["is_due"], look["starts_by_itself"]), (False, True))
        self.assertEqual((look["lists"], look["lists_on"], look["problems"]), (2, 2, 0))
        self.assertEqual({source["status"] for source in self._sources().values()}, {"never"})
        self.assertEqual((digest["jobs"], self.reader.asked), ([], []))
        self.assertEqual(self.db.jobDigests.docs, [])

    def test_a_look_tells_how_far_it_is_and_ends_with_the_digest(self) -> None:
        """Every number is shown, and what was left out can be looked at."""
        events = self._look()
        self.assertEqual({name for name, _ in events[:-1]}, {"progress"})
        lists = [step for _, step in events[:-1] if step["phase"] == "lists"]
        self.assertEqual((lists[0]["done"], lists[0]["total"]), (0, 2))
        self.assertEqual((lists[-1]["done"], lists[-1]["read_jobs"]), (2, 4))
        texts = {"phase": "texts", "done": 1, "total": 1, "read_jobs": 4, "new_jobs": 2}
        self.assertEqual(events[-2][1], {**texts, "source": "Acme"})
        name, data = events[-1]
        self.assertEqual(name, "done")
        digest = data["digest"]
        self.assertEqual(digest, self._digest())
        self.assertEqual(digest["look"]["state"], "finished")
        self.assertEqual(
            {k: digest["look"][k] for k in ("waiting_pages", "read_jobs", "is_due")},
            {"waiting_pages": 0, "read_jobs": 4, "is_due": False},
        )
        self.assertEqual(digest["not_kept"], 0)
        acme = self._sources()["acme"]
        self.assertEqual((acme["status"], acme["message"]), ("read", ""))
        self.assertEqual(
            acme["left_out"], [{"title": SELLER.title, "url": SELLER.url, "why": "field"}]
        )
        job = next(job for job in digest["jobs"] if job["title"] == ENGINEER.title)
        self.assertEqual(
            {k: job[k] for k in ("company", "level", "fields", "countries", "sources")},
            {
                "company": "Acme",
                "level": "internship",
                "fields": ["Software Engineering"],
                "countries": ["France"],
                "sources": ["Acme"],
            },
        )
        self.assertEqual((job["is_new"], job["is_closed"], job["has_text"]), (True, False, True))
        self.assertEqual(job["where"], [{"country": "France", "region": "Île-de-France"}])
        self.assertEqual((job["works"], job["pay"], job["open"]), (None, None, []))
        self.assertNotIn("text", job)

    def test_there_can_be_many_looks_on_one_day(self) -> None:
        """They cost no money. Lists that were read a moment ago are not asked again."""
        for _ in range(4):
            self.assertEqual(self._look()[-1][0], "done")
        self.assertEqual(sorted(self.reader.asked), [ACME.url, GLOBEX.url])
        look = self._digest()["look"]
        self.assertEqual((look["state"], look["read_jobs"]), ("finished", 4))

    def test_the_first_opening_of_a_day_begins_a_look(self) -> None:
        """The day is the one of the person, and a job stays new until the next look."""
        self._look()
        tomorrow = datetime.datetime.now().astimezone() + datetime.timedelta(days=1)
        with patch.object(digest_service, "local_now", return_value=tomorrow):
            look = self._digest()["look"]
            self.assertEqual((look["state"], look["is_due"]), ("finished", True))
            routine = {"starts_by_itself": False, "reads_all": False}
            look = self.client.put("/api/digest/routine", json=routine).json()["look"]
            self.assertEqual((look["starts_by_itself"], look["is_due"]), (False, False))
            self.client.put("/api/digest/routine", json={**routine, "starts_by_itself": True})
            self.assertEqual(self._look()[-1][0], "done")
            digest = self._digest()
            self.assertFalse(digest["look"]["is_due"])
            self.assertFalse(any(job["is_new"] for job in digest["jobs"]))

    def test_a_look_for_nothing_is_refused(self) -> None:
        """Nobody knows what to look for, so nothing is counted or asked of a site."""
        self.db.professionals.docs[0]["focusAreas"] = []
        look = self._digest()["look"]
        self.assertEqual((look["needs_wish"], look["is_due"]), (True, False))
        refused = self._refused("POST", "/look", {"goes_on": False}, status=409)
        self.assertIn("Choose at least one field of work under What You Look For", refused)
        self.assertEqual(self.db.jobDigests.docs, [])
        self._save(also=["nurse"])
        self.assertFalse(self._digest()["look"]["needs_wish"])

    def test_going_on_before_the_first_look(self) -> None:
        """There is nothing to go on with."""
        self.assertIn(
            "look for jobs first", self._refused("POST", "/look", {"goes_on": True}, status=409)
        )
        self.assertIn("goes_on", self._refused("POST", "/look", {"goes_on": "maybe"}))

    def test_without_a_connection_the_look_says_so(self) -> None:
        """It is unfinished, and can go on."""
        lists, self.reader.lists = self.reader.lists, {}
        [*_, (name, data)] = self._look()
        self.assertEqual(name, "error")
        self.assertIn("Check your internet connection", data["message"])
        self.assertEqual(self._digest()["look"]["state"], "unfinished")
        self.reader.lists = lists
        look = self._look(goes_on=True)[-1][1]["digest"]["look"]
        self.assertEqual((look["state"], look["problems"]), ("finished", 0))

    def test_a_database_that_fails_in_the_middle(self) -> None:
        """One sentence, and what was stored stays."""
        with patch(
            "src.db.job_digest.DigestStore.finish_look", side_effect=ConnectionFailure("secret")
        ):
            [*_, (name, data)] = self._look()
        self.assertEqual(name, "error")
        self.assertIn("Career Database could not be reached", data["message"])
        self.assertNotIn("secret", data["message"])
        digest = self._digest()
        self.assertEqual((digest["look"]["state"], len(digest["jobs"])), ("unfinished", 2))

    def test_a_list_that_was_chosen_since_is_read_by_the_next_look(self) -> None:
        """Which costs only that list, because the others were read a moment ago."""
        self.client.put("/api/digest/sources", json={"keys": ["globex"], "is_on": False})
        look = self._look()[-1][1]["digest"]["look"]
        self.assertEqual((look["state"], look["lists_on"]), ("finished", 1))
        self.assertEqual(self.reader.asked, [ACME.url])
        self.client.put("/api/digest/sources", json={"keys": ["globex"], "is_on": True})
        self._look()
        self.assertEqual(self.reader.asked, [ACME.url, GLOBEX.url])

    def test_a_profile_that_is_not_there(self) -> None:
        """Every endpoint says it in the same way."""
        self.db.professionals.docs.clear()
        self.assertIn("No career profile", self._refused("GET", "", status=404))


class OneLookAtATimeTest(DigestApiTest):
    """Two windows, and a page that went away."""

    def setUp(self) -> None:
        super().setUp()
        self.asked, self.answers = threading.Event(), threading.Event()

        def slow() -> Harvest:
            self.asked.set()
            self.answers.wait(30)
            return harvest(ENGINEER)

        self.reader.lists[ACME.url] = slow

    def _events(self) -> Iterator[str]:
        return JobDigest(self.db_client).start_look(goes_on=False)

    def test_a_second_window_waits_for_the_first(self) -> None:
        """Its look is refused, and the first one goes on."""
        finished: list[Any] = []
        first = threading.Thread(target=lambda: finished.extend(self._look()))
        first.start()
        self.assertTrue(self.asked.wait(30))
        look = self._digest()["look"]
        self.assertEqual((look["state"], look["is_due"]), ("running", False))
        for goes_on in (False, True):
            self.assertIn(
                "looking for new jobs already",
                self._refused("POST", "/look", {"goes_on": goes_on}, status=409),
            )
        self.answers.set()
        first.join(30)
        self.assertEqual(finished[-1][0], "done")
        self.assertEqual(self._digest()["look"]["state"], "finished")

    def test_a_look_nobody_waits_for_makes_room(self) -> None:
        """Stopped, it is unfinished at once, and another one begins when its threads ended."""
        with closing(self._events()) as events:  # type: ignore[type-var]
            next(events)
            next(events)
            self.assertTrue(self.asked.wait(30))
            self.assertEqual(self._digest()["look"]["state"], "running")
            threading.Timer(0.1, self.answers.set).start()
        self.assertEqual(self._digest()["look"]["state"], "unfinished")
        self.assertEqual(self._look(goes_on=True)[-1][0], "done")

    def test_a_look_whose_page_never_asked_for_it_makes_room(self) -> None:
        """The answer was never read, so the look never began to read anything."""
        events = self._events()
        self.assertEqual(self._digest()["look"]["state"], "running")
        del events
        self.answers.set()
        self.assertEqual(self._digest()["look"]["state"], "unfinished")
        self.assertEqual(self._look(goes_on=True)[-1][0], "done")

    def test_a_look_that_does_not_end(self) -> None:
        """The next one does not wait for ever."""
        looks = LooksUnderWay(ends_within=0.05)
        end = looks.begin("ada")
        end.set()
        self.assertFalse(looks.is_running("ada"))
        begun = time.monotonic()
        with self.assertRaisesRegex(RuntimeError, "already"):
            looks.begin("ada")
        self.assertLess(time.monotonic() - begun, 10)
        looks.ended("ada", looks.begin("grace"))
        with self.assertRaises(RuntimeError):
            looks.begin("ada")
        looks.ended("ada", end)
        self.assertIsNot(looks.begin("ada"), end)


class SettingsTest(DigestApiTest):
    """What somebody looks for."""

    def _titles(self, digest: dict[str, Any]) -> set[str]:
        return {job["title"] for job in digest["jobs"]}

    def test_what_does_not_fit_any_more_is_hidden_until_it_does(self) -> None:
        """Nothing has to be looked for again."""
        self._look()
        both = {ENGINEER.title, TRADER.title}
        self.assertEqual(self._titles(self._save(fields=["software"])), {ENGINEER.title})
        self.assertEqual(self._titles(self._save(never=["Trading"])), {ENGINEER.title})
        self.assertEqual(self._titles(self._save(places=[ITALY])), set())
        self.assertEqual(self._titles(self._save(levels=["regular"])), set())
        self.assertEqual(self._titles(self._save()), both)
        self.client.put("/api/digest/sources", json={"keys": ["acme"], "is_on": False})
        self.assertEqual(self._titles(self._digest()), {TRADER.title})

    def test_a_job_that_only_misses_a_detail_is_kept(self) -> None:
        """It is counted, and there as soon as the wish changes, without another look."""
        normandy = [{"country": "France", "regions": ["Normandy"]}]
        self._save(places=normandy, never=["Trading"])
        self._look()
        digest = self._digest()
        self.assertEqual(digest["jobs"], [])
        self.assertEqual(digest["hidden"], [{"why": "region", "count": 1}])
        self.assertEqual(digest["look"]["read_jobs"], 4)
        digest = self._save(places=[{"country": "France"}], never=["Trading"])
        self.assertEqual((self._titles(digest), digest["hidden"]), ({ENGINEER.title}, []))
        job = self._job(ENGINEER.title)
        self.client.put(f"/api/digest/jobs/{job['id']}/decision", json={"decision": "dismissed"})
        self.assertEqual(self._save(places=normandy)["hidden"], [])

    def test_what_the_person_kept_is_always_shown(self) -> None:
        """With the number that it has."""
        self._look()
        job = self._job(ENGINEER.title)
        path = f"/api/digest/jobs/{job['id']}/decision"
        saved = self.client.put(path, json={"decision": "saved"}).json()
        self.assertEqual(saved, {**job, "decision": "saved"})
        [shown] = self._save(places=[ITALY], levels=["regular"], fields=["quant"])["jobs"]
        self.assertEqual((shown["title"], shown["level"]), (ENGINEER.title, "internship"))
        self.assertEqual(self._save(places=[ITALY])["jobs"][0]["fit"], job["fit"])

    def test_the_settings_come_back_as_they_were_chosen(self) -> None:
        """Only their form changes."""
        chosen = {
            **SETTINGS,
            "fields": ["quant", "data"], "levels": ["graduate"],
            "places": [{"country": "France", "regions": ["Normandy"]}, ITALY],
            "also": ["C++"], "never": ["night shift"],
        }  # fmt: skip
        self.assertEqual(self._save(**chosen)["settings"], chosen)
        self.assertEqual(
            self._save(**{**chosen, "also": [" C++  17 "]})["settings"]["also"], ["C++ 17"]
        )
        named = self._save(places=[{"country": "italie"}])["settings"]["places"]
        self.assertEqual(named, [ITALY])

    def test_wishes_follow_the_examples_of_both_sides(self) -> None:
        """`tests/digest_wishes_examples.json` is read by the interface, too."""
        self.assertEqual(WISHES["currencies"], list(CURRENCIES))
        self.assertEqual(
            WISHES["limits"],
            {
                "countries": MAX_COUNTRIES, "pay": MAX_PAY, "duration": MAX_DURATION,
                "experience": MAX_EXPERIENCE, "ages": list(AGES),
            },
        )  # fmt: skip
        for wishes in WISHES["valid"]:
            with self.subTest(wishes=wishes):
                self.assertEqual(self._save(**wishes)["settings"], {**SETTINGS, **wishes})
        for wrong in WISHES["invalid"]:
            with self.subTest(wrong=wrong):
                body = {**SETTINGS, **wrong["wishes"]}
                self.assertIn(wrong["error"], self._refused("PUT", "/settings", body))
        self.assertEqual(self._digest()["settings"], {**SETTINGS, **WISHES["valid"][-1]})

    def test_too_many_places(self) -> None:
        """The last country that fits, and the first one that does not."""
        names = [name for name, *_ in COUNTRY_NAMES.values()][: MAX_COUNTRIES + 1]
        places = [{"country": name, "regions": []} for name in names]
        self.assertEqual(len(self._save(places=places[:-1])["settings"]["places"]), MAX_COUNTRIES)
        body = {**SETTINGS, "places": places}
        self.assertIn("Use at most 50 countries.", self._refused("PUT", "/settings", body))
        body = {**SETTINGS, "places": "France"}
        self.assertIn("Enter the countries as a list.", self._refused("PUT", "/settings", body))

    def test_the_regions_of_a_country(self) -> None:
        """What can be chosen, and nothing for a country that has none or that nobody knows."""
        for country, name, count in (("france", "France", 13), ("Singapore", "Singapore", 0)):
            answer = self.client.get("/api/digest/regions", params={"country": country}).json()
            self.assertEqual((answer["country"], len(answer["regions"])), (name, count))
        answer = self.client.get("/api/digest/regions", params={"country": "Atlantis"})
        self.assertEqual(answer.json(), {"country": "Atlantis", "regions": []})
        answer = self.client.get("/api/digest/regions", params={"country": "x" * 101})
        self.assertEqual(answer.status_code, 422)

    def test_places_that_an_older_version_does_not_know(self) -> None:
        """It finds the countries, and what it stored itself keeps its meaning."""
        france = {"country": "France", "regions": ["Normandy"]}
        self._save(places=[france, ITALY])
        [stored] = self.db.jobDigests.docs
        self.assertEqual(stored["settings"]["countries"], ["France", "Italy"])
        # A region that is no longer there leaves the country, and not everywhere.
        stored["settings"]["places"][0]["regions"].append("Lower Normandy")
        stored["settings"]["places"].append("Spain")
        self.assertEqual(self._digest()["settings"]["places"], [])
        stored["settings"]["places"].pop()
        self.assertEqual(self._digest()["settings"]["places"], [france, ITALY])
        del stored["settings"]["places"]
        whole = {"country": "France", "regions": []}
        self.assertEqual(self._digest()["settings"]["places"], [whole, ITALY])

    def test_kinds_of_jobs_that_an_older_version_does_not_know(self) -> None:
        """It finds those that it knows, and what it stored itself keeps its meaning."""
        self._save(levels=["senior", "volunteering"])
        [stored] = self.db.jobDigests.docs
        self.assertEqual(stored["settings"]["levels"], ["regular"])
        self.assertEqual(self._digest()["settings"]["levels"], ["senior", "volunteering"])
        del stored["settings"]["kinds"]
        self.assertEqual(self._digest()["settings"]["levels"], ["regular", "senior", "lead"])

    def test_a_focus_area_that_is_gone_is_not_looked_for(self) -> None:
        """Without another choice, the settings follow the Career Database again."""
        area = {"_id": ObjectId(), "title": {"en": "Underwater Basketry"}}
        self.db.professionals.docs[0]["focusAreas"].append(area)
        key = f"focus-{area['_id']}"
        self.assertIn(key, self._digest()["defaults"]["fields"])
        self._save(fields=[key])
        self.db.professionals.docs[0]["focusAreas"].pop()
        self.assertIsNone(self._digest()["settings"]["fields"])

    def test_wrong_settings_are_refused_with_what_to_do(self) -> None:
        """Nothing of them is stored."""
        for changed, sentence in (
            ({"fields": ["alchemy"]}, "Choose the fields from the list."),
            ({"fields": [5]}, "Choose the fields from the list."),
            ({"fields": []}, "Choose at least one field"),
            ({"fields": "quant"}, "Enter the fields as a list."),
            ({"levels": []}, "Choose at least one kind of job."),
            ({"levels": ["unclear"]}, "Choose the kinds of jobs from the list."),
            ({"places": [{"country": 7}]}, "country"),
            ({"also": "quant"}, "Enter the words as a list."),
            ({"needs_permit": "yes"}, "needs_permit"),
        ):
            with self.subTest(changed=changed):
                self.assertIn(sentence, self._refused("PUT", "/settings", {**SETTINGS, **changed}))

    def test_own_words_follow_the_examples_of_both_sides(self) -> None:
        """`tests/digest_words_examples.json` is read by the interface, too."""
        limits = WORDS["limits"]
        self.assertEqual((limits["words"], limits["characters"]), (MAX_WORDS, MAX_WORD_CHARS))
        for typed, stored in WORDS["valid"]:
            with self.subTest(typed=typed):
                self.assertEqual(self._save(also=typed)["settings"]["also"], stored)
                self.assertEqual(self._save(never=typed)["settings"]["never"], stored)
        hints = {"comma": ONE_WORD_HINT, "letters": WORD_HINT, "twice": "is there twice"}
        for wrong in WORDS["invalid"]:
            for name in ("also", "never"):
                with self.subTest(wrong=wrong, name=name):
                    body = {**SETTINGS, name: wrong["words"]}
                    self.assertIn(hints[wrong["error"]], self._refused("PUT", "/settings", body))
        for word in WORDS["empty"]:
            body = {**SETTINGS, "also": ["quant", word]}
            self.assertIn(WORD_HINT, self._refused("PUT", "/settings", body))
        for pair in WORDS["bothLists"]:
            words = {"also": pair["also"], "never": pair["never"]}
            with self.subTest(words=words):
                if pair["isRefused"]:
                    refusal = self._refused("PUT", "/settings", {**SETTINGS, **words})
                    self.assertIn("in both lists of words", refusal)
                else:
                    self.assertEqual(self._save(**words)["settings"]["also"], pair["also"])

    def test_the_limits_of_own_words(self) -> None:
        """The last one that fits, and the first one that does not."""
        words = [f"word {n}" for n in range(MAX_WORDS)]
        self.assertEqual(self._save(also=words)["settings"]["also"], words)
        body = {**SETTINGS, "also": [*words, "one more"]}
        self.assertIn("Use at most 30 words", self._refused("PUT", "/settings", body))
        self._save(also=["x" * MAX_WORD_CHARS])
        body = {**SETTINGS, "also": ["x" * (MAX_WORD_CHARS + 1)]}
        self.assertIn("Use at most 60 characters", self._refused("PUT", "/settings", body))

    def test_when_and_how_much_is_read(self) -> None:
        """A setting of its own, because it is nothing that a job has."""
        for wrong in ({"reads_all": "yes"}, {"starts_by_itself": 1}, {"reads_all": None}):
            with self.subTest(wrong=wrong):
                self._refused("PUT", "/routine", wrong)
        self._save(places=[ITALY])
        chosen = {"starts_by_itself": False, "reads_all": True}
        digest = self.client.put("/api/digest/routine", json=chosen).json()
        self.assertEqual({name: digest["look"][name] for name in chosen}, chosen)
        self.assertEqual(digest["settings"]["places"], [ITALY])
        # The other settings do not touch it.
        self.assertEqual({name: self._save()["look"][name] for name in chosen}, chosen)


class SourcesTest(DigestApiTest):
    """Where jobs are looked for."""

    def test_the_lists_say_what_they_are_about(self) -> None:
        """In words that a person knows, and whether they can have a job for the person."""
        bakery = employer("bakery", countries=("FR", "*"), fields=("hospitality",))
        with patch("src.api.digest_view.SOURCES", (ACME, bakery)):
            answer = self.client.get("/api/digest/sources").json()
            self.assertEqual(answer["sectors"], [{"key": "software", "name": SECTORS["software"]}])
            sources = {source["key"]: source for source in answer["sources"]}
            about = {
                "url": bakery.url, "sector": "software", "countries": ["France"],
                "is_everywhere": True, "fields": ["Hotels, Restaurants and Travel"],
                "is_on": True, "is_wanted": False, "status": "never",
            }  # fmt: skip
            self.assertEqual({name: sources["bakery"][name] for name in about}, about)
            self.assertTrue(sources["acme"]["is_wanted"])
            look = self._digest()["look"]
            self.assertEqual((look["lists"], look["lists_on"]), (2, 2))

    def test_a_chapter_is_switched_in_one_write(self) -> None:
        """Once more changes nothing."""
        self._digest()
        for is_on in (False, False, True):
            writes = self.db.jobDigests.writes
            answer = self.client.put(
                "/api/digest/sources", json={"keys": ["acme", "globex", "acme"], "is_on": is_on}
            )
            self.assertEqual({one["is_on"] for one in answer.json()["sources"]}, {is_on})
            self.assertLessEqual(self.db.jobDigests.writes - writes, 2)
            self.assertEqual(len(self.db.jobDigests.docs), 1)

    def test_a_list_that_nobody_knows_is_refused_with_the_others(self) -> None:
        """All of them or none."""
        for keys, sentence in (
            (["acme", "initech"], "no longer there"),
            ([], "Choose the lists again"),
            ([""], "Choose the lists again"),
            ([5], "Choose the lists again"),
            ("acme", "Choose the lists again"),
            ([f"k{n}" for n in range(MAX_SWITCHED + 1)], "Choose the lists again"),
        ):
            with self.subTest(keys=str(keys)[:40]):
                body = {"keys": keys, "is_on": False}
                self.assertIn(sentence, self._refused("PUT", "/sources", body))
        self._refused("PUT", "/sources", {"keys": ["acme"], "is_on": "no"})
        self._refused("PUT", "/sources", {"keys": ["acme"]})

    def _add(self, url: str, name: str = "") -> dict[str, Any]:
        answer = self.client.post("/api/digest/sources", json={"url": url, "name": name})
        self.assertEqual(answer.status_code, 200, answer.text)
        source: dict[str, Any] = next(
            one for one in reversed(answer.json()["sources"]) if one["sector"] == "own"
        )
        return source

    def test_a_list_is_read_before_it_is_added(self) -> None:
        """It gets the name that the person gives it, or else that of its employer or site."""
        board = "https://jobs.lever.co/umbrella"
        page = "https://www.initech.example.com/careers?team=data"
        self.reader.lists |= {
            board: harvest(opening("Data Intern", "lever.co/umbrella/1", company="Umbrella")),
            page: harvest(opening("Data Intern", "initech.example.com/1", company="Initech")),
        }
        added = self._add(board)
        self.assertEqual(
            (added["name"], added["url"], added["is_on"], added["status"]),
            ("Umbrella", board, True, "never"),
        )
        self.assertEqual(self._add(f"{page}#top")["name"], "initech.example.com")
        self.assertEqual(self.db.foundJobs.docs, [])
        for again in (board, f"{board}/", ACME.url, page.replace("www.", "")):
            body = {"url": again, "name": "Twice"}
            self.assertIn("already", self._refused("POST", "/sources", body))
        self.assertEqual(self._sources()[added["key"]]["name"], "Umbrella")
        gone = self.client.delete(f"/api/digest/sources/{added['key']}").json()
        own = [one["name"] for one in gone["sources"] if one["sector"] == "own"]
        self.assertEqual(own, ["initech.example.com"])
        for key in (added["key"], "acme"):
            self.assertIn("no longer there", self._refused("DELETE", f"/sources/{key}", status=404))

    def test_a_list_that_cannot_be_read_is_refused_with_the_reason(self) -> None:
        """Nobody is told to paste anything, because there is nothing to paste here."""
        url = "https://careers.initech.example.com/jobs"
        for problem, sentence in (
            (UnreadablePageError(NOT_ALLOWED), "does not allow programs"),
            (UnreadablePageError(BROWSER_ONLY, 403), "only in a browser"),
            (UnreadablePageError(TOO_OFTEN, 429), "asks for a pause. Try again later."),
            (UnreadablePageError(GONE, 404), "There is no list at this address any more."),
            (UnreadablePageError(NOT_A_LIST), "finds no list of jobs"),
            (UnreadablePageError(NOT_PUBLIC), "not on the public internet"),
            (UnreadablePageError(NOT_REACHED), "could not be reached. Try again later."),
            (UnreadablePageError("Odd", 500), "did not show its list. Try again later."),
        ):
            with self.subTest(sentence=sentence):
                self.reader.lists[url] = problem
                for path in ("/sources", "/sources/check"):
                    detail = self._refused("POST", path, {"url": url})
                    self.assertIn(sentence, detail)
                    self.assertNotIn("next look", detail)
                    self.assertNotIn("paste the text", detail)

    def test_a_list_is_checked_before_somebody_adds_it(self) -> None:
        """How many jobs it has, which of them fit, and what it is called. Nothing is stored."""
        board = "https://jobs.lever.co/umbrella"
        jobs = [
            opening(title, f"lever.co/umbrella/{n}", company="Umbrella", text=text)
            for n, (title, text) in enumerate(
                (("Chef", ""), ("Data Intern", ""), ("Software Intern", QUANT_TEXT))
            )
        ]
        self.reader.lists[board] = harvest(*jobs, total=40, is_whole=False)
        before = self._writes()
        answer = self.client.post("/api/digest/sources/check", json={"url": board})
        self.assertEqual(answer.status_code, 200, answer.text)
        found = answer.json()
        self.assertEqual(
            {name: found[name] for name in ("name", "total", "read", "is_whole", "has_texts")},
            {"name": "Umbrella", "total": 40, "read": 3, "is_whole": False, "has_texts": False},
        )
        self.assertEqual((found["fitting"], found["titles"][0]), (1, "Software Intern"))
        self.assertIn("could read 3 of 40 jobs", found["message"])
        self.assertEqual(self._writes(), before)

    def test_a_list_with_a_problem_is_checked_again(self) -> None:
        """What it says now is stored, whether it can be read or not."""
        self.reader.lists[ACME.url] = UnreadablePageError(TOO_OFTEN, 429)
        self.assertEqual(self._look()[-1][1]["digest"]["look"]["problems"], 1)
        detail = self._refused("POST", "/sources/acme/check", writes=1)
        self.assertIn("asks for a pause. Try again later.", detail)
        self.reader.lists[ACME.url] = harvest(ENGINEER)
        found = self.client.post("/api/digest/sources/acme/check").json()
        self.assertEqual((found["name"], found["fitting"]), ("Acme", 1))
        self.assertEqual(self._digest()["look"]["problems"], 0)
        self.assertEqual(self._sources()["acme"]["status"], "read")
        self.assertIn("no longer", self._refused("POST", "/sources/zenith/check", status=404))
        # Its jobs come with the next look.
        self.assertNotIn(ENGINEER.title, {job["title"] for job in self._digest()["jobs"]})
        self._look()
        self.assertIn(ENGINEER.title, {job["title"] for job in self._digest()["jobs"]})

    def test_only_the_address_of_a_page(self) -> None:
        """Nothing is asked for anything else."""
        for url in (
            "", "   ", "acme.example.com/jobs", "ftp://acme.example.com", "https://",
            "https://localhost/jobs", "https://[acme", "javascript:alert(1)",
            "https://ada:secret@acme.example.com/jobs", f"https://acme.example.com/{'x' * 2_000}",
        ):  # fmt: skip
            with self.subTest(url=url[:40]):
                self._refused("POST", "/sources", {"url": url})
        self._refused("POST", "/sources", {"url": "https://a.example.com", "name": "x" * 101})
        self.assertEqual(self.reader.asked, [])

    def test_only_so_many_own_lists(self) -> None:
        """The last one is not even read."""
        with patch.object(digest_service, "MAX_OWN_SOURCES", 1):
            self.reader.lists["https://one.example.com/jobs"] = harvest(ENGINEER)
            self._add("https://one.example.com/jobs", "One")
            body = {"url": "https://two.example.com/jobs"}
            self.assertIn("lists of your own", self._refused("POST", "/sources", body))
        self.assertNotIn("https://two.example.com/jobs", self.reader.asked)

    def test_what_an_own_list_found_belongs_to_it(self) -> None:
        """Once it is removed, so are its jobs, but for those that the person kept."""
        url = "https://careers.initech.example.com/jobs"
        saved = opening("Software Intern", "initech.example.com/1", company="Initech")
        other = opening("Backend Intern", "initech.example.com/2", company="Initech")
        self.reader.lists[url] = harvest(saved, other)
        key = self._add(url, "Initech")["key"]
        self._look()
        self.assertEqual(self._job(other.title)["sources"], ["Initech"])
        path = f"/api/digest/jobs/{self._job(saved.title)['id']}/decision"
        self.client.put(path, json={"decision": "saved"})
        self.client.delete(f"/api/digest/sources/{key}")
        titles = {job["title"] for job in self._digest()["jobs"]}
        self.assertEqual(titles, {ENGINEER.title, TRADER.title, saved.title})

    def test_a_list_that_fails_later_says_from_when_its_jobs_are(self) -> None:
        """The jobs of the look before stay."""
        self._look()
        self.reader.lists[ACME.url] = UnreadablePageError(TOO_OFTEN, 429)
        with patch.object(digest_sources, "FRESH_FOR", datetime.timedelta()):
            self._look()
        acme = self._sources()["acme"]
        today = datetime.datetime.now().astimezone()
        paused = "The site asks for a pause. The next look tries again."
        self.assertEqual(
            (acme["status"], acme["message"]),
            (
                "refused",
                f"{paused} Its jobs are from {today:%B} {today.day}, {today.year}.",
            ),
        )
        self.assertIn(ENGINEER.title, {job["title"] for job in self._digest()["jobs"]})


class FoundJobTest(DigestApiTest):
    """What somebody does with one job."""

    def setUp(self) -> None:
        super().setUp()
        self._look()
        self.job = self._job(ENGINEER.title)
        self.path = f"/jobs/{self.job['id']}"

    def _post(self, path: str, body: Any = None) -> dict[str, Any]:
        answer = self.client.post(f"/api/digest{path}", json=body or {})
        self.assertEqual(answer.status_code, 200, answer.text)
        result: dict[str, Any] = answer.json()
        return result

    def test_its_text_and_the_reasons_for_its_number(self) -> None:
        """The same number as in the list."""
        details = self.client.get(f"/api/digest{self.path}").json()
        self.assertEqual({name: details[name] for name in self.job}, self.job)
        self.assertIn("Python and Rust", details["text"])
        [by_field, by_skills] = details["fit_parts"]
        self.assertEqual((by_field["name"], by_field["percent"]), ("field", 100))
        self.assertEqual((by_skills["met"], by_skills["missing"]), (["Python"], ["Rust"]))
        for path in ("/jobs/nonsense", f"/jobs/{ObjectId()}"):
            self.assertIn("no longer there", self._refused("GET", path, status=404))

    def test_a_decision_is_one_of_three(self) -> None:
        """Another one is refused."""
        path = f"{self.path}/decision"
        self._refused("PUT", path, {"decision": "perhaps"})
        self._refused("PUT", path, {})
        for decision in ("dismissed", "none"):
            answer = self.client.put(f"/api/digest{path}", json={"decision": decision}).json()
            self.assertEqual(answer["decision"], decision)

    def _read(self, page: ReadPage | Exception) -> Any:
        effect: dict[str, Any] = {
            "side_effect" if isinstance(page, Exception) else "return_value": page
        }
        return patch.object(digest_service, "read_page", **effect)

    def test_the_text_is_read_when_somebody_asks_for_it(self) -> None:
        """What its page says is kept, and nothing that the list said changes."""
        text = f"Company: Umbrella\nPlace: Rome\n\n{QUANT_TEXT}"
        with self._read(ReadPage(ENGINEER.url, "Engineer", text)) as read:
            details = self._post(f"{self.path}/text")
        read.assert_called_once_with(ENGINEER.url)
        self.assertIn("responsibilities", [part["part"] for part in details["form"]])
        self.assertIn("trading strategies", details["text"])
        self.assertEqual((details["company"], details["countries"]), ("Acme", ["France"]))
        self.assertEqual(self.client.get(f"/api/digest{self.path}").json(), details)

    def test_a_page_that_does_not_show_the_job(self) -> None:
        """Nothing is stored, and the person hears what to do."""
        for page, sentence in (
            (UnreadablePageError(BROWSER_ONLY, 999), "open its page in your browser"),
            (UnreadablePageError(TOO_OFTEN, 429), "in a few minutes"),
            (UnreadablePageError(NOT_REACHED), "could not be read"),
            (ReadPage(ENGINEER.url, "Home", "Welcome", has_no_posting=True), "open it in your"),
            (ReadPage(ENGINEER.url, "", " "), "open it in your"),
        ):
            with self.subTest(sentence=sentence), self._read(page):
                detail = self._refused("POST", f"{self.path}/text")
                self.assertIn(sentence, detail)
                self.assertNotIn("paste", detail)

    def test_a_page_that_is_gone_closes_the_job(self) -> None:
        """Only its own page can say it."""
        with self._read(UnreadablePageError(GONE, 404)):
            answer = self.client.post(f"/api/digest{self.path}/text")
        self.assertEqual(answer.status_code, 422)
        self.assertIn("no longer open", answer.json()["detail"])
        self.assertTrue(self._job(ENGINEER.title)["is_closed"])

    def test_it_is_added_to_applications(self) -> None:
        """With its text and its source, once, however often it is asked for."""
        application = self._post(f"{self.path}/application")
        posting = application["posting"]
        self.assertEqual(
            (posting["company"], posting["title"], posting["country"], posting["status"]),
            ("Acme", ENGINEER.title, "France", "open"),
        )
        self.assertIn("Python and Rust", posting["description"])
        self.assertEqual(application["source"], "job_digest")
        step = application["status"]
        self.assertEqual((step["stage"], step["state"]), ("preparation", "to_do"))
        self.assertTrue(step["date"])
        self.assertEqual(self._post(f"{self.path}/application")["id"], application["id"])
        self.assertEqual(self._job(ENGINEER.title)["application_id"], application["id"])
        # What became of it does not make it another one.
        path = f"/api/applications/{application['id']}/status"
        self.client.post(path, json={"stage": "documents", "state": "rejected"})
        self.assertEqual(self._post(f"{self.path}/application")["id"], application["id"])
        # Once it is deleted, the job is as it was.
        self.client.delete(f"/api/applications/{application['id']}")
        self.assertIsNone(self._job(ENGINEER.title)["application_id"])
        self.assertNotEqual(self._post(f"{self.path}/application")["id"], application["id"])

    def _track(self, state: str, country: str = "France") -> str:
        answer = self.client.post(
            "/api/applications",
            json={
                "posting": {"company": "ACME", "title": ENGINEER.title, "country": country},
                "step": {"stage": "documents", "state": state, "date": "2026-01-05"},
            },
        )
        self.assertEqual(answer.status_code, 200, answer.text)
        return str(answer.json()["id"])

    def test_a_position_that_is_followed_already_says_so(self) -> None:
        """The open application is the one, also when it names another country."""
        there = self._track("waiting", "Italy")
        self.assertEqual(self._job(ENGINEER.title)["application_id"], there)
        self.assertEqual(self._post(f"{self.path}/application")["id"], there)
        self.assertEqual(len(self.db.applications.docs), 1)
        self.assertEqual(str(self.db.foundJobs.docs[0]["applicationId"]), there)

    def test_an_application_that_is_over_is_not_opened_again(self) -> None:
        """The job is a new chance, and gets an application of its own."""
        over = self._track("rejected")
        self.assertEqual(self._job(ENGINEER.title)["application_id"], over)
        new = self._post(f"{self.path}/application")["id"]
        self.assertNotEqual(new, over)
        self.assertEqual(self._job(ENGINEER.title)["application_id"], new)

    def test_stopped_before_the_link_was_stored(self) -> None:
        """Doing it again finds the application."""
        add = JobDigest(self.db_client).add_to_applications
        with (
            patch("src.db.found_jobs.FoundJobStore.link", side_effect=KeyboardInterrupt),
            self.assertRaises(KeyboardInterrupt),
        ):
            add(self.job["id"], ApplicationRequest())
        [stored] = self.db.applications.docs
        self.assertEqual(self._post(f"{self.path}/application")["id"], str(stored["_id"]))
        self.assertEqual(len(self.db.jobPostings.docs), 1)

    def test_what_the_list_does_not_say(self) -> None:
        """Nobody invents a company or a country: the person can say it."""
        doc = next(d for d in self.db.foundJobs.docs if d["title"] == ENGINEER.title)
        doc |= {"company": "", "places": [], "countries": []}
        path = f"{self.path}/application"
        self.assertIn("which company", self._refused("POST", path, {}))
        self.assertIn("which country", self._refused("POST", path, {"company": "Acme"}))
        self._refused("POST", path, {"company": "Acme", "country": "Atlantis"})
        self.assertEqual(self.db.applications.docs, [])
        posting = self._post(path, {"company": "Acme", "country": "Italy"})["posting"]
        self.assertEqual((posting["company"], posting["country"]), ("Acme", "Italy"))

    def test_names_as_people_write_them(self) -> None:
        """What the list says stays, and the card and the application show it tidied."""
        doc = next(d for d in self.db.foundJobs.docs if d["title"] == ENGINEER.title)
        said = {"company": "VINCI Energies - CDD/Stage", "title": f"Stage - {ENGINEER.title} H/F"}
        doc |= said
        details = self.client.get(f"/api/digest{self.path}").json()
        self.assertEqual({name: details[name] for name in said}, said)
        shown = (details["shown_title"], details["shown_company"], details["company_group"])
        self.assertEqual(shown, ("Software Engineering", "Vinci Energies", "Vinci"))
        application = self._post(f"{self.path}/application")
        posting = application["posting"]
        self.assertEqual(
            (posting["company"], posting["title"]), ("Vinci Energies", f"Stage - {ENGINEER.title}")
        )
        # Without the link, the names still tell that it is the same position.
        linked = next(d for d in self.db.foundJobs.docs if d["title"] == said["title"])
        del linked["applicationId"]
        again = self.client.get(f"/api/digest{self.path}").json()
        self.assertEqual(again["application_id"], application["id"])

    def test_a_count_in_the_place_of_a_company(self) -> None:
        """The job is shown without one, and the person says which it is."""
        doc = next(d for d in self.db.foundJobs.docs if d["title"] == ENGINEER.title)
        doc["company"] = "121 offres"
        details = self.client.get(f"/api/digest{self.path}").json()
        self.assertEqual((details["shown_company"], details["company_group"]), ("", ""))
        path = f"{self.path}/application"
        self.assertIn("which company", self._refused("POST", path, {}))
        self.assertEqual(self._post(path, {"company": "Acme"})["posting"]["company"], "Acme")

    def test_the_country_that_somebody_looks_for_counts(self) -> None:
        """A job in several countries is one position."""
        doc = next(d for d in self.db.foundJobs.docs if d["title"] == ENGINEER.title)
        doc["countries"] = ["Italy", "France"]
        france = {**SETTINGS, "places": [{"country": "France"}]}
        self.client.put("/api/digest/settings", json=france)
        self.assertEqual(self._post(f"{self.path}/application")["posting"]["country"], "France")


if __name__ == "__main__":
    unittest.main()
