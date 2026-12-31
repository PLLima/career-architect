"""A look for new jobs: what it keeps, what it leaves out, and that it can end anywhere."""

from __future__ import annotations

import datetime
import threading
import unittest
from collections.abc import Callable, Sequence
from dataclasses import replace
from typing import Any
from unittest.mock import patch

from pymongo.errors import ConnectionFailure

from src.api.digest_schemas import LookProgress
from src.db.found_jobs import FoundJobStore
from src.db.job_digest import DigestStore, LookOvertakenError, StoredDigest
from src.utils import digest_look, digest_sources
from src.utils.digest_fit import JobJudge
from src.utils.digest_look import Look, LookEnd, LookPlan, OfflineError
from src.utils.digest_person import read_person
from src.utils.digest_relevance import Followed, Relevance
from src.utils.found_jobs import FoundJob
from src.utils.job_harvest import NOT_A_LIST, NOT_ALLOWED
from src.utils.job_sources import Source
from src.utils.job_wishes import WantedPlace
from src.utils.open_jobs import Harvest, OpenJob
from src.utils.running_work import RunStoppedError, raise_if_stopped, stoppable_run
from src.utils.site_answers import GONE, LOGIN, TOO_OFTEN, UnreadablePageError
from tests.digest_fixtures import (
    QUANT_TEXT,
    SALES_TEXT,
    FakeReader,
    employer,
    harvest,
    opening,
    student,
)
from tests.fake_mongo import FakeDB, StrictCollection

ACME, GLOBEX, INITECH = employer("acme"), employer("globex"), employer("initech")
ENGINEER = opening("Software Engineering Intern", "acme.example.com/j/engineer")
TRADER = opening("Quantitative Trading Intern", "globex.example.com/j/trader", text=QUANT_TEXT)
UNCLEAR = opening("Summer Analyst 2027", "initech.example.com/j/analyst")
SELLER = opening("Sales Intern", "acme.example.com/j/seller")
# As the database returns it, which does not say that it is in UTC.
LONG_AGO = datetime.datetime.fromisoformat("2026-01-01T09:00:00")
MANAGER = opening("Senior Software Engineer", "acme.example.com/j/senior")


class Digest:
    """The stored digest of one person, and the looks for it."""

    def __init__(self, *sources: Source, **wanted: Any) -> None:
        self.sources = sources
        self.db = FakeDB([])
        profile = student()
        self.person = read_person(profile, "2026-12")
        self.digests = DigestStore(self.db, profile["_id"])
        self.store = FoundJobStore(self.db, profile["_id"])
        self.wanted = self.person.wanted(
            wanted.pop("fields", self.person.default_fields),
            wanted.pop("levels", self.person.default_levels),
            **wanted,
        )
        self.day = 0

    def begin(self) -> None:
        """A look of another day begins."""
        self.day += 1
        self.digests.begin_look(f"2026-12-{self.day:02}")

    def look(self, reader: FakeReader, end: LookEnd | None = None) -> Look:
        """The rest of the last look."""
        stored = self.stored
        assert stored.look is not None
        keys = frozenset(source.key for source in self.sources)
        relevance = Relevance(JobJudge(self.person, self.wanted), keys, Followed())
        return Look(
            LookPlan(stored.look, stored, self.sources),
            relevance,
            self.digests,
            self.store,
            reader=reader,  # type: ignore[arg-type]
            end=end or LookEnd(),
        )

    def run(self, reader: FakeReader, *, goes_on: bool = False) -> list[LookProgress]:
        """A whole look, long after the one before."""
        if not goes_on:
            self.begin()
        with patch.object(digest_sources, "FRESH_FOR", datetime.timedelta()):
            return list(self.look(reader).run())

    @property
    def stored(self) -> StoredDigest:
        """What is stored besides the jobs."""
        return self.digests.read(is_brief=False)

    @property
    def jobs(self) -> dict[str, FoundJob]:
        """The stored jobs by their titles."""
        return {job.title: job for job in self.store.every(with_texts=True)}


def _lists(**jobs: Sequence[OpenJob] | Harvest | Exception) -> dict[str, Any]:
    """What the lists of some employers say."""
    return {
        employer(key).url: harvest(*said) if isinstance(said, (list, tuple)) else said
        for key, said in jobs.items()
    }


class LookTest(unittest.TestCase):
    """What a look finds."""

    def test_the_jobs_that_fit_are_kept_with_their_texts(self) -> None:
        """A page is opened for a job that fits, or that only its text can tell about."""
        digest = Digest(ACME, GLOBEX, INITECH)
        reader = FakeReader(
            _lists(acme=[ENGINEER, SELLER, MANAGER], globex=[TRADER], initech=[UNCLEAR]),
            {ENGINEER.url: "Write Python." * 40, UNCLEAR.url: QUANT_TEXT},
        )
        steps = digest.run(reader)
        jobs = digest.jobs
        self.assertEqual(set(jobs), {ENGINEER.title, TRADER.title, UNCLEAR.title})
        self.assertEqual(set(reader.opened), {ENGINEER.url, UNCLEAR.url})
        self.assertEqual(jobs[ENGINEER.title].company, "Acme")
        self.assertEqual(jobs[ENGINEER.title].countries, ("France",))
        self.assertTrue(all(job.text for job in jobs.values()))
        self.assertEqual((steps[0].phase, steps[0].done, steps[0].total), ("lists", 0, 3))
        lists = [step for step in steps if step.phase == "lists"][-1]
        self.assertEqual((lists.done, lists.read_jobs, lists.new_jobs), (3, 5, 2), lists)
        last = steps[-1]
        self.assertEqual((last.phase, last.done, last.total), ("texts", 2, 2))
        self.assertEqual((last.read_jobs, last.new_jobs), (5, 3), last)
        self.assertIsNotNone(digest.stored.look and digest.stored.look.finished_at)
        acme = digest.stored.states["acme"]
        self.assertEqual((acme.status, acme.total, acme.read, acme.fitting), ("read", 3, 3, 1))
        self.assertEqual([(job.title, job.why) for job in acme.left_out], [(SELLER.title, "field")])

    def test_a_job_whose_text_is_about_something_else_is_not_asked_for_again(self) -> None:
        """It is remembered, so that no look opens its page twice."""
        digest = Digest(INITECH)
        reader = FakeReader(_lists(initech=[UNCLEAR]), {UNCLEAR.url: SALES_TEXT})
        self.assertEqual(digest.run(reader)[-1].new_jobs, 0)
        digest.run(reader)
        self.assertEqual(digest.stored.states["initech"].left_out[0].why, "field")
        self.assertEqual(reader.opened, [UNCLEAR.url])

    def test_a_second_look_finds_only_what_is_new(self) -> None:
        """What is known stays as it was found first, and says that it is still there."""
        digest = Digest(ACME)
        reader = FakeReader(_lists(acme=[ENGINEER]), {ENGINEER.url: QUANT_TEXT})
        digest.run(reader)
        digest.db.foundJobs.docs[0]["lastSeenAt"] = LONG_AGO
        before = digest.jobs[ENGINEER.title]
        self.assertEqual(digest.run(reader)[-1].new_jobs, 0)
        after = digest.jobs[ENGINEER.title]
        self.assertGreater(after.last_seen_at, before.last_seen_at)
        self.assertEqual(after.model_copy(update={"last_seen_at": before.last_seen_at}), before)

    def test_what_changes_in_a_list_changes_the_job_and_not_the_decision(self) -> None:
        """The person decided about it meanwhile."""
        digest = Digest(ACME)
        reader = FakeReader(_lists(acme=[ENGINEER]), {ENGINEER.url: QUANT_TEXT})
        digest.run(reader)
        digest.store.decide(str(digest.jobs[ENGINEER.title].id), "saved")
        moved = opening(ENGINEER.title, "acme.example.com/j/engineer", places=("Lyon, France",))
        reader.lists |= _lists(acme=[moved])
        digest.run(reader)
        job = digest.jobs[ENGINEER.title]
        self.assertEqual((job.places, job.decision), (("Lyon, France",), "saved"))
        self.assertEqual(len(digest.db.foundJobs.docs), 1)

    def test_a_page_that_fails_is_tried_twice(self) -> None:
        """The job is there without its text, and no look tries for ever."""
        digest = Digest(ACME)
        reader = FakeReader(_lists(acme=[ENGINEER]))
        for _ in range(3):
            digest.run(reader)
        self.assertEqual(len(reader.opened), 2)
        self.assertEqual(digest.jobs[ENGINEER.title].text, "")

    def test_an_error_nobody_expected_on_a_page_costs_only_its_text(self) -> None:
        """The other jobs are read."""
        digest = Digest(ACME)
        other = opening("Backend Developer Intern", "acme.example.com/j/backend")
        reader = FakeReader(
            _lists(acme=[ENGINEER, other]), {ENGINEER.url: KeyError("x"), other.url: QUANT_TEXT}
        )
        with self.assertLogs("src.utils.digest_look", "WARNING"):
            digest.run(reader)
        self.assertTrue(digest.jobs[other.title].text)

    def test_a_dismissed_job_costs_no_page(self) -> None:
        """Nobody reads it."""
        digest = Digest(ACME)
        reader = FakeReader(_lists(acme=[ENGINEER]))
        digest.run(reader)
        digest.store.decide(str(digest.jobs[ENGINEER.title].id), "dismissed")
        digest.run(reader)
        self.assertEqual(len(reader.opened), 1)

    def test_only_so_many_pages_are_opened(self) -> None:
        """The rest waits for the next look, which opens it."""
        jobs = [opening(f"Summer Analyst {n}", f"acme.example.com/j/{n}") for n in range(5)]
        digest = Digest(ACME)
        reader = FakeReader(_lists(acme=jobs), {job.url: QUANT_TEXT + job.title for job in jobs})
        with patch.object(digest_look, "MAX_PAGES", 2):
            digest.run(reader)
            self.assertEqual(digest.stored.states["acme"].waiting, 3)
            self.assertEqual(len(digest.jobs), 2)
            digest.run(reader)
        self.assertEqual(digest.stored.states["acme"].waiting, 1)
        self.assertEqual(len(digest.jobs), 4)

    def test_a_site_that_wants_a_pause_is_not_blamed_on_its_jobs(self) -> None:
        """Their pages wait, and count as not tried."""
        digest = Digest(ACME)
        pause = UnreadablePageError(TOO_OFTEN, 429)
        reader = FakeReader(
            _lists(acme=[ENGINEER, UNCLEAR]), dict.fromkeys([ENGINEER.url, UNCLEAR.url], pause)
        )
        digest.run(reader)
        self.assertEqual(digest.stored.states["acme"].waiting, 2)
        self.assertEqual(digest.jobs[ENGINEER.title].page_tries, 0)

    def test_unknown_company_and_place_come_from_the_page(self) -> None:
        """A list of many employers does not always say them."""
        site = Source("board", "Board", "https://board.example.com", is_employer=False)
        job = opening("Data Science Intern", "board.example.com/j/1", places=())
        page = OpenJob(job.title, job.url, "Umbrella", ("Rome, Italy",), text=QUANT_TEXT)
        digest = Digest(site, fields=["data"])
        digest.run(FakeReader({site.url: harvest(job)}, {job.url: page}))
        found = digest.jobs[job.title]
        self.assertEqual((found.company, found.countries), ("Umbrella", ("Italy",)))

    def test_a_job_that_can_be_anywhere_waits_for_its_page(self) -> None:
        """Whoever looks in one country is not shown jobs that are most likely elsewhere."""
        jobs = [
            opening(f"Software Intern {n}", f"acme.example.com/j/{n}", places=()) for n in "abc"
        ]
        pages = {
            jobs[0].url: replace(jobs[0], places=("Lyon, France",), text=QUANT_TEXT),
            jobs[1].url: replace(jobs[1], places=("Pune, India",), text=QUANT_TEXT + "b"),
        }
        digest = Digest(ACME, places=(WantedPlace("France"),))
        reader = FakeReader(_lists(acme=jobs), pages)
        with patch.object(digest_look, "MAX_PAGES", 0):
            digest.run(reader)
            self.assertEqual(digest.jobs, {})
            self.assertEqual(digest.stored.states["acme"].waiting, 3)
        digest.run(reader)
        judge = JobJudge(digest.person, digest.wanted)
        shown = {title for title, job in digest.jobs.items() if not judge.judge(job).left_out}
        # The page of the last one cannot be read, so nobody knows it.
        self.assertEqual(shown, {jobs[0].title, jobs[2].title})
        # Without a country, nothing has to be known.
        anywhere = Digest(ACME)
        with patch.object(digest_look, "MAX_PAGES", 0):
            anywhere.run(FakeReader(_lists(acme=jobs)))
        self.assertEqual(len(anywhere.jobs), 3)

    def test_pages_that_take_too_long_wait_for_the_next_look(self) -> None:
        """A site can ask for ten seconds between two of them."""
        digest = Digest(ACME)
        reader = FakeReader(_lists(acme=[ENGINEER]), {ENGINEER.url: QUANT_TEXT})
        with patch.object(digest_look, "MAX_PAGE_SECONDS", -1.0):
            steps = digest.run(reader)
        self.assertEqual((steps[-1].done, steps[-1].total, reader.opened), (1, 1, []))
        self.assertIsNotNone(digest.stored.look and digest.stored.look.finished_at)
        self.assertEqual(digest.stored.states["acme"].waiting, 1)
        digest.run(reader)
        self.assertTrue(digest.jobs[ENGINEER.title].text)

    def test_a_list_that_names_no_place(self) -> None:
        """An employer in one country looks for people there."""
        bakery = employer("bakery", "Bakery · パン屋", home="JP")
        digest = Digest(bakery, fields=["hospitality"])
        digest.run(FakeReader(_lists(bakery=[opening("Barista Intern", "x/1", places=())])))
        [job] = digest.jobs.values()
        self.assertEqual((job.company, job.countries), ("Bakery", ("Japan",)))

    def test_many_lists_are_remembered_in_a_few_writes(self) -> None:
        """One question for each of thousands of lists would take longer than reading them."""
        sources = [employer(f"site{number}") for number in range(45)]
        digest = Digest(*sources)
        reader = FakeReader({source.url: harvest() for source in sources})
        digest.run(reader)
        self.assertEqual(len(digest.stored.states), 45)
        self.assertLessEqual(digest.db.digestSources.writes, 4)


class SameJobTest(unittest.TestCase):
    """One job on several lists, and once for each of its places."""

    def test_one_record_gets_every_place_and_source(self) -> None:
        """The first one that was found stays."""
        there = opening(
            ENGINEER.title, "globex.example.com/j/77", company="Acme", places=("Nice, France",)
        )
        twice = opening(ENGINEER.title, "acme.example.com/j/other", places=("Lyon, France",))
        digest = Digest(ACME, GLOBEX)
        reader = FakeReader(_lists(acme=[ENGINEER, twice], globex=[]), {ENGINEER.url: QUANT_TEXT})
        digest.run(reader)
        reader.lists |= _lists(globex=[there])
        self.assertEqual(digest.run(reader)[-1].new_jobs, 0)
        [job] = digest.jobs.values()
        self.assertEqual(job.places, ("Paris, France", "Lyon, France", "Nice, France"))
        self.assertEqual(job.sources, ("acme", "globex"))
        self.assertEqual(job.url, ENGINEER.url)

    def test_the_same_text_in_another_country(self) -> None:
        """Only its page shows it, so the later record goes, after the first one got its place."""
        berlin = opening(ENGINEER.title, "acme.example.com/j/berlin", places=("Berlin, Germany",))
        digest = Digest(ACME)
        reader = FakeReader(
            _lists(acme=[ENGINEER, berlin]), dict.fromkeys([ENGINEER.url, berlin.url], QUANT_TEXT)
        )
        digest.run(reader)
        [job] = digest.jobs.values()
        self.assertEqual(job.countries, ("France", "Germany"))
        # The next look knows it by its other address.
        self.assertEqual(digest.run(reader)[-1].new_jobs, 0)
        self.assertEqual((len(digest.db.foundJobs.docs), len(reader.opened)), (1, 2))


class ClosedTest(unittest.TestCase):
    """When a job is gone, and when nobody can say it."""

    def setUp(self) -> None:
        self.digest = Digest(ACME)
        self.reader = FakeReader(_lists(acme=[ENGINEER, TRADER]), {ENGINEER.url: QUANT_TEXT * 2})
        self.digest.run(self.reader)

    def _closed(self) -> set[str]:
        return {title for title, job in self.digest.jobs.items() if job.closed_at}

    def _after(self, answer: Any) -> tuple[str, str]:
        self.reader.lists |= _lists(acme=answer)
        self.digest.run(self.reader)
        state = self.digest.stored.states["acme"]
        return state.status, state.message

    def test_a_job_that_a_whole_list_does_not_have_is_closed(self) -> None:
        """It is open again once the list has it again."""
        self._after([TRADER])
        self.assertEqual(self._closed(), {ENGINEER.title})
        self._after([TRADER, ENGINEER])
        self.assertEqual(self._closed(), set())

    def test_an_empty_list_closes_all_of_a_few(self) -> None:
        """So few jobs can be gone from one day to the next."""
        self.assertEqual(self._after([])[0], "read")
        self.assertEqual(self._closed(), {ENGINEER.title, TRADER.title})

    def test_a_site_that_does_not_show_its_list_says_nothing(self) -> None:
        """Its jobs stay, with the numbers of the look that read them."""
        for problem, status in (
            (UnreadablePageError(NOT_ALLOWED), "refused"),
            (UnreadablePageError(LOGIN, 403), "refused"),
            (UnreadablePageError(TOO_OFTEN, 429), "refused"),
            (UnreadablePageError(GONE, 404), "gone"),
            (UnreadablePageError(NOT_A_LIST), "failed"),
            (UnreadablePageError("An odd answer.", 500), "failed"),
            (RuntimeError("secret"), "failed"),
        ):
            with self.subTest(problem=problem):
                found, message = self._after(problem)
                self.assertEqual(found, status)
                self.assertNotIn("paste the text", message)
                self.assertNotIn("secret", message)
                self.assertEqual(self._closed(), set())
                self.assertEqual(self.digest.stored.states["acme"].read, 2)

    def test_a_list_that_was_read_in_part_closes_nothing(self) -> None:
        """The missing job may be in the other part."""
        status, message = self._after(harvest(TRADER, total=1_400, is_whole=False))
        self.assertEqual((status, message), ("partly", "The app could read 1 of 1,400 jobs."))
        self.assertEqual(self._closed(), set())
        _, message = self._after(harvest(TRADER, is_whole=False))
        self.assertEqual(message, "The app could not read this list to its end.")

    def test_a_list_that_is_suddenly_much_shorter_counts_the_second_time(self) -> None:
        """A changed site looks just like that."""
        many = [opening(f"Software Intern {n}", f"acme.example.com/j/{n}", text=QUANT_TEXT + str(n))
                for n in range(12)]  # fmt: skip
        self._after(many)
        before = self._closed()
        status, message = self._after(many[:3])
        self.assertEqual(status, "partly")
        self.assertIn("far fewer jobs than before", message)
        self.assertEqual(self._closed(), before)
        self.assertEqual(self._after(many[:3]), ("read", ""))
        self.assertEqual(self._closed() - before, {job.title for job in many[3:]})

    def test_the_own_page_of_a_job_says_that_it_is_gone(self) -> None:
        """An unseen job whose page is gone disappears; one seen before or saved stays closed."""
        gone = UnreadablePageError(GONE, 410)
        digest = Digest(ACME)
        reader = FakeReader(
            _lists(acme=[ENGINEER, UNCLEAR]), dict.fromkeys([ENGINEER.url, UNCLEAR.url], gone)
        )
        steps = digest.run(reader)
        self.assertEqual(digest.jobs, {})
        self.assertEqual(digest.stored.states["acme"].fitting, 0)
        self.assertEqual(steps[-1].new_jobs, 0)

        # Saved while the look was still running: stays and is marked closed.
        def saved_then_gone() -> OpenJob:
            digest.store.decide(str(digest.jobs[ENGINEER.title].id), "saved")
            raise UnreadablePageError(GONE, 404)

        digest.run(FakeReader(_lists(acme=[ENGINEER]), {ENGINEER.url: saved_then_gone}))
        kept = digest.jobs[ENGINEER.title]
        self.assertEqual(kept.decision, "saved")
        self.assertIsNotNone(kept.closed_at)

        # Seen in an earlier look before its page was opened: marked closed on the next look.
        seen_before = Digest(ACME)
        with patch.object(digest_look, "MAX_PAGES", 0):
            seen_before.run(FakeReader(_lists(acme=[ENGINEER])))
        seen_before.db.foundJobs.docs[0]["firstSeenAt"] = LONG_AGO
        seen_before.run(FakeReader(_lists(acme=[ENGINEER]), {ENGINEER.url: gone}))
        self.assertIsNotNone(seen_before.jobs[ENGINEER.title].closed_at)

    def test_an_unseen_gone_job_stays_removed_after_a_stop(self) -> None:
        """Resuming the same look still removes a brand-new job whose page answers 404."""
        digest = Digest(ACME)
        reader = FakeReader(_lists(acme=[ENGINEER]), {ENGINEER.url: UnreadablePageError(GONE, 404)})
        digest.begin()
        with (
            patch.object(DigestStore, "save_states", side_effect=ConnectionFailure("gone")),
            self.assertRaises(ConnectionFailure),
        ):
            list(digest.look(reader).run())
        self.assertIn(ENGINEER.title, digest.jobs)
        digest.run(reader, goes_on=True)
        self.assertEqual(digest.jobs, {})

    def test_closed_jobs_are_deleted_after_sixty_days(self) -> None:
        """Those that the person saved stay for ever, and open ones, too."""
        self._after([])
        docs = self.digest.db.foundJobs.docs
        docs[0]["decision"] = "saved"
        self._after([])
        self.assertEqual(len(self.digest.jobs), 2)
        for doc in docs:
            doc["lastSeenAt"] = doc["closedAt"] = LONG_AGO
        self._after([])
        self.assertEqual([job.decision for job in self.digest.jobs.values()], ["saved"])

    def test_jobs_of_copied_pages_are_deleted_after_sixty_days(self) -> None:
        """No list says when they close. One that was saved stays, and so does a new one."""
        docs = self.digest.db.foundJobs.docs
        for doc in docs:
            doc.update(sources=["copied:Example"], lists=[])
        self._after([])
        self.assertEqual((len(self.digest.jobs), self._closed()), (2, set()))
        docs[0]["decision"] = "saved"
        for doc in docs:
            doc["lastSeenAt"] = LONG_AGO
        self._after([])
        self.assertEqual([job.decision for job in self.digest.jobs.values()], ["saved"])


class InterruptedLookTest(unittest.TestCase):
    """A look that ends in the middle of anything, and goes on."""

    def setUp(self) -> None:
        self.digest = Digest(ACME, GLOBEX, INITECH)
        self.reader = FakeReader(
            _lists(acme=[ENGINEER], globex=[TRADER], initech=[UNCLEAR]),
            {ENGINEER.url: QUANT_TEXT * 2, UNCLEAR.url: QUANT_TEXT},
        )

    def _expect_everything(self) -> None:
        self.assertEqual(set(self.digest.jobs), {ENGINEER.title, TRADER.title, UNCLEAR.title})
        self.assertEqual(len(self.digest.db.foundJobs.docs), 3)
        self.assertTrue(all(job.text for job in self.digest.jobs.values()))
        stored = self.digest.stored
        assert stored.look is not None
        self.assertIsNotNone(stored.look.finished_at)
        self.assertEqual({state.status for state in stored.states.values()}, {"read"})

    def _one_at_a_time(self) -> Any:
        return patch.object(digest_look, "SITES_AT_ONCE", 1)

    def test_every_write_can_be_the_last_one(self) -> None:
        """
        Whichever write the power goes at, going on finds the same as a look that was never
        interrupted, and nothing twice.
        """
        for killed_at in range(1, 12):
            self.setUp()
            left = [killed_at]

            def dies(write: Callable[..., Any], left: list[int]) -> Callable[..., Any]:
                def call(*args: Any, **named: Any) -> Any:
                    left[0] -= 1
                    if left[0] < 0:
                        raise ConnectionFailure("The database is gone.")
                    return write(*args, **named)

                return call

            self.digest.begin()
            writes = ("insert_one", "update_one", "update_many", "delete_many", "bulk_write")
            dying: dict[str, Any] = {
                name: dies(getattr(StrictCollection, name), left) for name in writes
            }
            with (
                self._one_at_a_time(),
                patch.multiple(StrictCollection, **dying),
            ):
                try:
                    list(self.digest.look(self.reader).run())
                except ConnectionFailure:
                    stored = self.digest.stored
                    assert stored.look is not None
                    self.assertIsNone(stored.look.finished_at)
            with self.subTest(killed_at=killed_at):
                steps = self.digest.run(self.reader, goes_on=True)
                self._expect_everything()
                self.assertEqual((steps[-1].done, steps[-1].read_jobs), (steps[-1].total, 3))

    def test_the_jobs_of_a_source_are_there_before_its_state(self) -> None:
        """Killed in between, the source is read once more, and its jobs are there once."""
        self.digest.begin()
        with (
            patch.object(DigestStore, "save_states", side_effect=ConnectionFailure("gone")),
            self.assertRaises(ConnectionFailure),
        ):
            list(self.digest.look(self.reader).run())
        self.assertTrue(self.digest.jobs)
        self.assertEqual(self.digest.stored.states, {})
        self.digest.run(self.reader, goes_on=True)
        self._expect_everything()

    def test_a_stopped_look_goes_on_with_what_is_left(self) -> None:
        """What was read is not read again, unless its new jobs still need their texts."""
        whole = replace(ENGINEER, text=QUANT_TEXT * 2)
        self.reader.lists |= _lists(acme=[whole])
        self.digest.begin()
        stop = threading.Event()

        def answers_after_the_stop() -> Harvest:
            stop.wait(30)
            raise_if_stopped()
            return harvest(TRADER)

        self.reader.lists[GLOBEX.url] = answers_after_the_stop
        with self._one_at_a_time(), stoppable_run(stop), self.assertRaises(RunStoppedError):
            for step in self.digest.look(self.reader).run():
                if step.done == 1:
                    stop.set()
        self.assertIn(ACME.url, self.reader.asked)
        done = {key for key in self.digest.stored.states if self.digest.stored.is_done(key)}
        self.assertEqual(done, {"acme"})
        self.reader.asked.clear()
        self.digest.run(self.reader, goes_on=True)
        self.assertNotIn(ACME.url, self.reader.asked)
        self._expect_everything()

    def test_a_closed_page_ends_the_threads(self) -> None:
        """The run is closed between two steps, while a site takes its time to answer."""
        asked, answers = threading.Event(), threading.Event()

        def slow() -> Harvest:
            asked.set()
            answers.wait(30)
            return harvest(ENGINEER)

        self.reader.lists[ACME.url] = slow
        self.digest.begin()
        end = LookEnd()
        with self._one_at_a_time():
            steps = self.digest.look(self.reader, end).run()
            next(steps)
            self.assertEqual(next(steps).source, "Acme")
            self.assertTrue(asked.wait(30))
            threading.Timer(0.05, answers.set).start()
            steps.close()
        self.assertTrue(end.is_stopped)
        self.assertEqual(self.reader.asked, [ACME.url])
        self.assertFalse([t for t in threading.enumerate() if t.name.startswith("job-digest")])

    def test_a_look_that_takes_too_long_stays_unfinished(self) -> None:
        """It ends by itself, without an error, and can go on."""
        self.digest.begin()
        steps = list(self.digest.look(self.reader, LookEnd(-1)).run())
        self.assertLess(steps[-1].done, 3)
        stored = self.digest.stored
        self.assertIsNone(stored.look and stored.look.finished_at)
        self.digest.run(self.reader, goes_on=True)
        self._expect_everything()

    def test_pages_count_for_the_whole_look(self) -> None:
        """Going on does not open 200 more."""
        with patch.object(digest_look, "MAX_PAGES", 1):
            self.digest.begin()
            stop = threading.Event()
            with self._one_at_a_time(), stoppable_run(stop), self.assertRaises(RunStoppedError):
                for step in self.digest.look(self.reader).run():
                    if step.done == 1:
                        stop.set()
            self.digest.run(self.reader, goes_on=True)
        self.assertEqual(self.reader.opened, [ENGINEER.url])
        self.assertEqual(self.digest.stored.states["initech"].waiting, 1)

    def test_a_look_on_another_computer_ends_this_one(self) -> None:
        """Two of them would tell each other wrong."""
        self.digest.begin()
        look = self.digest.look(self.reader)
        self.digest.begin()
        with self.assertRaisesRegex(LookOvertakenError, "Another look for new jobs began"):
            list(look.run())
        self.assertEqual(self.digest.stored.states, {})

    def test_without_a_connection_no_source_is_to_blame(self) -> None:
        """Nothing is stored, and the person hears once what is wrong."""
        self.digest.begin()
        with self.assertRaisesRegex(OfflineError, "Check your internet connection"):
            list(self.digest.look(FakeReader()).run())
        self.assertEqual(self.digest.stored.states, {})
        self.digest.run(self.reader, goes_on=True)
        self._expect_everything()

    def test_a_missing_connection_is_noticed_before_all_sites_were_asked(self) -> None:
        """Thousands of sites that nobody can reach would take a long time."""
        sites = [employer(f"site{number}") for number in range(60)]
        digest = Digest(*sites)
        digest.begin()
        reader = FakeReader()
        with self._one_at_a_time(), self.assertRaises(OfflineError):
            list(digest.look(reader).run())
        self.assertEqual(len(reader.asked), 12)

    def test_one_site_without_an_answer_is_told_and_done(self) -> None:
        """The others were reached, so the connection is there."""
        del self.reader.lists[ACME.url]
        self.digest.run(self.reader)
        self.assertEqual(self.digest.stored.states["acme"].status, "failed")
        self.assertIn("The next look tries again.", self.digest.stored.states["acme"].message)
        # The same when it is the only one that is left.
        self.digest.begin()
        self.digest.sources = (GLOBEX,)
        list(self.digest.look(self.reader).run())
        self.digest.sources = (GLOBEX, ACME)
        list(self.digest.look(self.reader).run())
        self.assertEqual(self.digest.stored.states["acme"].status, "failed")

    def test_nothing_left_to_read(self) -> None:
        """Going on with a finished look finishes at once."""
        self.digest.run(self.reader)
        self.reader.asked.clear()
        [step] = self.digest.run(self.reader, goes_on=True)
        self.assertEqual((step.done, step.read_jobs, step.new_jobs), (3, 3, 3))
        self.assertEqual(self.reader.asked, [])


class FreshListTest(unittest.TestCase):
    """A look right after another one, which is allowed at any time."""

    def setUp(self) -> None:
        self.digest = Digest(ACME, GLOBEX)
        self.reader = FakeReader(_lists(acme=[ENGINEER], globex=[TRADER]), {ENGINEER.url: "?"})

    def _asked_again(self) -> list[str]:
        self.reader.asked.clear()
        self.digest.begin()
        steps = list(self.digest.look(self.reader).run())
        self.assertEqual(steps[-1].read_jobs, 2)
        return self.reader.asked

    def test_a_list_that_was_just_read_is_not_asked_again(self) -> None:
        """It counts as read by the new look, too, so that going on does not read it, either."""
        self.digest.run(self.reader)
        self.assertEqual(self._asked_again(), [])
        self.assertTrue(all(self.digest.stored.is_done(key) for key in ("acme", "globex")))

    def test_other_wishes_read_it_again(self) -> None:
        """The site was asked for something else then."""
        self.digest.run(self.reader)
        self.digest.wanted = replace(self.digest.wanted, posted_since="2026-01-01")
        self.assertEqual(self._asked_again(), [ACME.url, GLOBEX.url])

    def test_a_list_that_had_a_problem_is_asked_again(self) -> None:
        """That is why somebody looks once more."""
        self.reader.lists |= _lists(globex=UnreadablePageError(TOO_OFTEN, 429))
        self.digest.run(self.reader)
        self.reader.lists |= _lists(globex=[TRADER])
        self.assertEqual(self._asked_again(), [GLOBEX.url])


class RoomTest(unittest.TestCase):
    """More jobs than anybody looks through."""

    def _found(self, digest: Digest, *days: int) -> set[str]:
        jobs = [
            opening(
                f"Software Intern {day}", f"acme.example.com/j/{day}",
                text=QUANT_TEXT + str(day), posted_at=f"2026-12-{day:02}",
            )
            for day in days
        ]  # fmt: skip
        with patch.object(digest_look, "MAX_JOBS", 3):
            digest.run(FakeReader(_lists(acme=jobs)))
        return {title.removeprefix("Software Intern ") for title in digest.jobs}

    def test_only_the_newest_jobs_are_kept(self) -> None:
        """How many were not is told."""
        digest = Digest(ACME)
        self.assertEqual(self._found(digest, 3, 9, 1, 7, 5, 2), {"9", "7", "5"})
        look = digest.stored.look
        self.assertEqual(look and look.not_kept, 3)

    def test_a_newer_job_takes_the_place_of_a_stored_one(self) -> None:
        """Jobs that the person saved are not part of the count, and never leave."""
        digest = Digest(ACME)
        self._found(digest, 3, 5, 7)
        digest.store.decide(str(digest.jobs["Software Intern 3"].id), "saved")
        self.assertEqual(self._found(digest, 3, 5, 7, 8, 9), {"3", "7", "8", "9"})

    def test_an_unseen_gone_job_gives_its_room_back(self) -> None:
        """Removing a 404 job frees its slot in the cap for newer jobs."""
        gone = opening("Software Intern 1", "acme.example.com/j/1", posted_at="2026-12-25")
        mid = opening("Summer Analyst 2", "acme.example.com/j/2", posted_at="2026-12-10")
        newest = opening("Summer Analyst 3", "acme.example.com/j/3", posted_at="2026-12-20")
        digest = Digest(ACME)
        reader = FakeReader(
            _lists(acme=[gone, mid, newest]),
            {
                gone.url: UnreadablePageError(GONE, 404),
                mid.url: QUANT_TEXT + "2",
                newest.url: QUANT_TEXT + "3",
            },
        )
        with patch.object(digest_look, "MAX_JOBS", 1):
            digest.run(reader)
        self.assertEqual(list(digest.jobs), [newest.title])
        look = digest.stored.look
        self.assertEqual(look and look.not_kept, 1)


class LongListTest(unittest.TestCase):
    """What the record can hold."""

    def test_only_some_jobs_that_were_left_out_are_named(self) -> None:
        """Those of another level are not, because nobody misses them."""
        jobs = [opening(f"Sales Intern {n}", f"acme.example.com/j/{n}") for n in range(40)]
        long = opening("Sales Intern", f"acme.example.com/j/{'x' * 600}")
        digest = Digest(ACME)
        digest.run(FakeReader(_lists(acme=[MANAGER, long, *jobs])))
        left_out = digest.stored.states["acme"].left_out
        self.assertEqual(len(left_out), 25)
        self.assertEqual(left_out[0].title, "Sales Intern 0")

    def test_an_address_that_nobody_can_open_costs_only_its_job(self) -> None:
        """A site can write anything."""
        odd = OpenJob("Software Intern", "https://[acme")
        digest = Digest(ACME)
        digest.run(FakeReader(_lists(acme=[odd, TRADER])))
        self.assertEqual(list(digest.jobs), [TRADER.title])


if __name__ == "__main__":
    unittest.main()
