"""The jobs that are kept: the same one twice, what is stored about them, and the counted looks."""

from __future__ import annotations

import datetime
import threading
import unittest
from typing import Any
from unittest.mock import patch

from bson.objectid import ObjectId
from pymongo.errors import BulkWriteError, ConnectionFailure, OperationFailure

from src.api.digest_wishes import DigestRoutine, DigestSettings, WishedPlace
from src.db.digest_states import LeftOut, SourceState
from src.db.found_jobs import FoundJobStore
from src.db.job_digest import (
    MAX_OWN_SOURCES,
    DigestStore,
    LookOvertakenError,
    OwnSource,
)
from src.db.professional_crud import ProfileBusyError, ProfileItemNotFoundError
from src.utils.found_jobs import (
    FoundJob,
    KnownJobs,
    found_job,
    identity_of,
    seen_again,
    with_page,
)
from src.utils.open_jobs import OpenJob
from tests.digest_fixtures import QUANT_TEXT, opening
from tests.fake_mongo import FakeDB, StrictCollection

NOW = datetime.datetime(2026, 12, 29, 9, 30, tzinfo=datetime.UTC)
OWNER = ObjectId()


def found(title: str, url: str, *, days: int = 0, **said: Any) -> FoundJob:
    """A job as it is kept, found some days later."""
    listed = opening(title, "x", **said)
    job = found_job(
        OpenJob(**{**vars(listed), "url": url}),
        source="acme",
        now=NOW + datetime.timedelta(days=days),
    )
    assert job is not None
    return job


class IdentityTest(unittest.TestCase):
    """How a job is known again, whatever its address looks like."""

    def test_the_number_at_its_job_system(self) -> None:
        """The page of an employer, and the one of its job system, are of one job."""
        greenhouse = "https://job-boards.greenhouse.io/acme/jobs/7700100200"
        for url in (
            "https://boards.greenhouse.io/acme/jobs/7700100200?gh_src=abc",
            "https://www.acme.example.com/careers/engineer?gh_jid=7700100200&utm_source=x",
        ):
            self.assertEqual(identity_of(url), identity_of(greenhouse))
        self.assertEqual(
            identity_of("https://www.linkedin.com/jobs/view/intern-at-acme-4012345678/?trk=x"),
            identity_of("https://fr.linkedin.com/jobs/search/?currentJobId=4012345678&geoId=1"),
        )
        self.assertEqual(
            identity_of("https://fr.indeed.com/viewjob?jk=0123456789abcdef&from=serp"),
            identity_of("https://www.indeed.com/jobs?q=data&vjk=0123456789ABCDEF"),
        )

    def test_the_address_without_what_differs(self) -> None:
        """Where somebody found it says nothing about the job, and its other parts do."""
        first = "https://www.acme.example.com/jobs/engineer/"
        self.assertEqual(
            identity_of(first), identity_of("http://acme.example.com/jobs/engineer?utm_medium=m")
        )
        self.assertNotEqual(identity_of(f"{first}?id=1"), identity_of(f"{first}?id=2"))
        self.assertEqual(len(identity_of(f"{first}{'x' * 1_000}")), 64)


class SameJobTest(unittest.TestCase):
    """Which jobs are one."""

    def _are_same(self, one: FoundJob, other: FoundJob) -> bool:
        return KnownJobs([one]).find(other) is one

    def test_company_title_and_country(self) -> None:
        """The place in a title is where it is, not what it is."""
        first = found("Quant Intern", "https://a.example.com/1", company="Acme")
        same = found("Quant Intern - Paris", "https://b.example.com/1", company="ACME")
        self.assertTrue(self._are_same(first, same))
        abroad = found(
            "Quant Intern", "https://b.example.com/2", company="Acme", places=("Rome, Italy",)
        )
        self.assertFalse(self._are_same(first, abroad))
        elsewhere = found("Quant Intern", "https://b.example.com/3", company="Globex")
        self.assertFalse(self._are_same(first, elsewhere))
        nameless = found("Quant Intern", "https://b.example.com/4")
        self.assertFalse(self._are_same(first, nameless))

    def test_one_company_in_several_spellings(self) -> None:
        """The same job on two lists that write its company and its title in their own way."""
        first = found("Data Analyst H/F", "https://a.example/1", company="Acme Robotics")
        known = KnownJobs([first])
        for company, title in (
            ("ACME-ROBOTICS SAS", "Data Analyst (m/w/d)"),
            ("Acme Robotics - CDD/Stage/Alternance", "Data Analyst"),
        ):
            again = found(title, "https://b.example/2", company=company)
            with self.subTest(company):
                self.assertEqual(known.find(again), first)
        # A branch can have a job of its own with the same title.
        branch = found("Data Analyst", "https://b.example/3", company="Acme Robotics Energy")
        self.assertIsNone(known.find(branch))

    def test_a_count_in_the_place_of_a_company(self) -> None:
        """It is not stored, and the page of the job can say the name."""
        job = found("Data Analyst", "https://a.example/1", company="121 offres")
        self.assertEqual(job.company, "")
        stored = job.model_copy(update={"company": "121 offres"})
        page = OpenJob("Data Analyst", job.url, "Acme", text="You read data.")
        self.assertEqual(with_page(stored, page).company, "Acme")

    def test_two_letters_are_no_place(self) -> None:
        """AI, ML and IT are codes of countries, too."""
        first = found("Intern - AI", "https://a.example.com/1", company="Acme")
        other = found("Intern - ML", "https://a.example.com/2", company="Acme")
        self.assertFalse(self._are_same(first, other))
        in_uk = found("Intern (UK)", "https://a.example.com/3", company="Acme")
        plain = found("Intern", "https://a.example.com/4", company="Acme")
        self.assertTrue(self._are_same(in_uk, plain))

    def test_the_same_text_in_another_country(self) -> None:
        """Only for one title at one company: a page that fails says the same about every job."""
        first = found("Intern", "https://a.example.com/1", company="Acme", text=QUANT_TEXT)
        rome: dict[str, Any] = {"company": "Acme", "places": ("Rome, Italy",)}
        same = found("Intern", "https://a.example.com/2", text=QUANT_TEXT.upper(), **rome)
        self.assertTrue(self._are_same(first, same))
        other = found("Data Intern", "https://a.example.com/3", text=QUANT_TEXT, **rome)
        self.assertFalse(self._are_same(first, other))
        short = found("Intern", "https://a.example.com/4", company="Acme", text="Loading")
        self.assertFalse(
            self._are_same(
                short, found("Intern", "https://a.example.com/5", text="Loading", **rome)
            )
        )

    def test_the_first_one_stays_and_learns(self) -> None:
        """Another page adds its places, and what the first one does not say."""
        first = found("Intern", "https://a.example.com/1", company="Acme")
        later = found(
            "Intern – Rome", "https://b.example.com/1", days=3, places=("Rome, Italy",),
            contract="Full time", text=QUANT_TEXT,
        )  # fmt: skip
        both = seen_again(first, later)
        self.assertEqual((both.title, both.url), (first.title, first.url))
        self.assertEqual(both.countries, ("France", "Italy"))
        self.assertEqual((both.contract, both.text), ("Full time", QUANT_TEXT.strip()))
        self.assertEqual((both.first_seen_at, both.last_seen_at), (NOW, later.last_seen_at))
        known = KnownJobs([both])
        self.assertIs(known.find(later), both)
        self.assertIsNone(known.find(later, but=both.identity))
        known.forget(both)
        self.assertIsNone(known.find(later))

    def test_a_text_that_only_looks_different_stays(self) -> None:
        """With what was found in it, so nothing is written for a space more."""
        known = found("Intern", "https://a.example.com/1", text=QUANT_TEXT).with_facts()
        again = found("Intern", "https://a.example.com/1", text=f"  {QUANT_TEXT.upper()}  ")
        both = seen_again(known, again)
        self.assertEqual((both.text, both.facts), (known.text, known.facts))
        other = found("Intern", "https://a.example.com/1", text=f"{QUANT_TEXT} In Rust.")
        both = seen_again(known, other)
        self.assertEqual((both.text, both.facts), (other.text, None))
        self.assertIn("Rust", str(both.with_facts().facts))

    def test_what_cannot_be_kept(self) -> None:
        """No title, no page, or an address that is too long."""
        for title, url in (
            ("", "https://a.example.com/1"),
            ("Intern", "javascript:alert(1)"),
            ("Intern", f"https://a.example.com/{'x' * 2_000}"),
            ("Intern", "https://[a"),
        ):
            with self.subTest(url=url[:30]):
                self.assertIsNone(found_job(OpenJob(title, url), source="acme", now=NOW))

    def test_odd_days_and_characters_are_left_out(self) -> None:
        """A site can write anything."""
        job = found(
            "Intern\x00\n(m/f)", "https://a.example.com/1", posted_at="2026-02-30",
            closes_at="2026-12-28",
        )  # fmt: skip
        self.assertEqual((job.title, job.posted_at), ("Intern (m/f)", ""))
        self.assertTrue(job.is_closed("2026-12-29"))
        self.assertFalse(job.is_closed("2026-12-28"))

    def test_its_page_says_what_its_list_did_not(self) -> None:
        """What the list says stays."""
        job = found("Intern", "https://a.example.com/1", places=())
        page = OpenJob(
            "Other", "https://b.example.com", "Acme", ("Rome, Italy",),
            contract="Internship", text=QUANT_TEXT,
        )  # fmt: skip
        read = with_page(job, page)
        self.assertEqual((read.title, read.url), (job.title, job.url))
        self.assertEqual((read.company, read.countries), ("Acme", ("Italy",)))
        self.assertTrue(read.text_hash)
        kept = with_page(read, OpenJob("", "", "Globex", ("Oslo",), contract="x", text="y"))
        self.assertEqual((kept.company, kept.contract, kept.text), ("Acme", "Internship", "y"))


class FoundJobStoreTest(unittest.TestCase):
    """The records of the jobs."""

    def setUp(self) -> None:
        self.db = FakeDB([])
        self.store = FoundJobStore(self.db, OWNER)
        self.store.prepare()
        [self.job] = self.store.add(
            [found("Intern", "https://a.example.com/1", company="Acme", text=QUANT_TEXT)]
        )

    def test_a_job_is_the_same_after_it_was_stored(self) -> None:
        """Every field comes back, and the text only where it is asked for."""
        read = self.store.read(str(self.job.id))
        self.assertEqual(read, self.job)
        [listed] = self.store.every()
        self.assertEqual(listed, self.job.model_copy(update={"text": ""}))
        self.assertEqual(self.store.texts_of([listed]), {self.job.id: self.job.text})
        self.assertEqual(self.store.texts_of([]), {})
        self.assertNotIn("closedAt", self.db.foundJobs.docs[0])

    def test_a_job_is_stored_once(self) -> None:
        """Whoever writes it: the database refuses the second one, and keeps the others."""
        new = found("Other", "https://a.example.com/2", company="Acme")
        self.store.add([self.job, new])
        self.assertEqual(len(self.db.foundJobs.docs), 2)
        self.assertEqual(self.store.add([]), [])
        problem = BulkWriteError({"writeErrors": [{"code": 121}]})
        with (
            patch.object(StrictCollection, "insert_many", side_effect=problem),
            self.assertRaises(BulkWriteError),
        ):
            self.store.add([new])

    def test_a_text_and_what_it_says_are_one_write(self) -> None:
        """Whatever stops the app, a text is never there with the answers of another one."""
        self.assertIn("Python", self.db.foundJobs.docs[0]["facts"]["tools"])
        writes = self.db.foundJobs.writes
        changed = self.store.change(self.job, self.job.with_text("You write Rust."))
        self.assertEqual(self.db.foundJobs.writes, writes + 1)
        self.assertEqual(self.store.read(str(self.job.id)), changed)
        self.assertEqual(self.db.foundJobs.docs[0]["facts"]["tools"], ["Rust"])
        self.store.change(changed, changed.with_text(""))
        self.assertNotIn("facts", self.db.foundJobs.docs[0])

    def test_a_change_leaves_what_the_person_did_meanwhile(self) -> None:
        """Only what is different is written, and nothing when nothing is."""
        self.store.decide(str(self.job.id), "saved")
        closed = self.job.model_copy(update={"closed_at": NOW, "company": "Acme Ltd"})
        self.store.change(self.job, closed)
        self.store.change(closed, closed.model_copy(update={"closed_at": None}))
        writes = self.db.foundJobs.writes
        self.store.change(closed, closed)
        self.store.saw([], NOW)
        self.assertEqual(self.db.foundJobs.writes, writes)
        read = self.store.read(str(self.job.id))
        self.assertEqual((read.decision, read.company, read.closed_at), ("saved", "Acme Ltd", None))

    def test_nothing_that_the_person_did_is_deleted(self) -> None:
        """Also when they did it after the look had decided."""
        jobs = self.store.add([
            found(f"Job {n}", f"https://a.example.com/x{n}", company="Acme") for n in range(3)
        ])  # fmt: skip
        self.store.decide(str(jobs[0].id), "saved")
        self.store.link(jobs[1], str(ObjectId()))
        self.assertEqual(self.store.remove([self.job, *jobs]), 2)
        self.assertEqual(self.store.remove([]), 0)
        self.assertEqual({job.title for job in self.store.every()}, {"Job 0", "Job 1"})

    def test_a_job_that_is_gone(self) -> None:
        """Another window deleted it, or it is somebody else's."""
        for job_id in ("nonsense", str(ObjectId())):
            with self.assertRaisesRegex(ProfileItemNotFoundError, "no longer there"):
                self.store.read(job_id)
        with self.assertRaises(ProfileItemNotFoundError):
            FoundJobStore(self.db, ObjectId()).read(str(self.job.id))
        self.db.foundJobs.docs.clear()
        with self.assertRaises(ProfileItemNotFoundError):
            self.store.link(self.job, str(ObjectId()))

    def test_a_record_that_nobody_can_read_is_left_out(self) -> None:
        """The rest is shown."""
        self.db.foundJobs.docs.append({"_id": 1, "professionalId": OWNER, "title": 5})
        with self.assertLogs("src.db.found_jobs", "WARNING"):
            self.assertEqual(len(self.store.every()), 1)

    def test_a_database_that_refuses_the_index(self) -> None:
        """The look goes on without it."""
        with (
            patch.object(StrictCollection, "create_index", side_effect=OperationFailure("no")),
            self.assertLogs("src.db.found_jobs", "WARNING"),
        ):
            self.store.prepare()


class DigestStoreTest(unittest.TestCase):
    """The one record of a person."""

    def setUp(self) -> None:
        self.db = FakeDB([])
        self.store = DigestStore(self.db, OWNER)

    def test_nothing_is_stored_yet(self) -> None:
        """To read it does not create it."""
        stored = self.store.read()
        self.assertEqual((stored.settings, stored.look), (DigestSettings(), None))
        self.assertEqual(self.db.jobDigests.docs, [])

    def test_settings_come_back(self) -> None:
        """In one record, with the names of the database."""
        settings = DigestSettings(
            fields=["quant"], levels=["internship"],
            places=[WishedPlace(country="France", regions=["Normandy"])],
            also=["C++"], never=["senior"],
        )  # fmt: skip
        self.store.save_settings(settings)
        self.store.switch(["acme", "globex"], is_on=False)
        self.store.switch(["acme"], is_on=False)
        self.store.switch(["globex", "initech"], is_on=True)
        stored = self.store.read()
        self.assertEqual((stored.settings, stored.sources_off), (settings, {"acme"}))
        [record] = self.db.jobDigests.docs
        self.assertEqual((record["_id"], record["professionalId"]), (OWNER, OWNER))
        self.assertNotIn("startsByItself", record["settings"])

    def test_when_and_how_much_is_read_comes_back(self) -> None:
        """The first part is where v3.2.0 has it, so that both read the same."""
        self.assertEqual(self.store.read().routine, DigestRoutine())
        self.store.save_settings(DigestSettings(fields=["quant"]))
        chosen = DigestRoutine(starts_by_itself=False, reads_all=True)
        self.store.save_routine(chosen)
        self.store.save_settings(DigestSettings(fields=["data"]))
        self.assertEqual(self.store.read().routine, chosen)
        [record] = self.db.jobDigests.docs
        self.assertIs(record["settings"]["startsByItself"], False)

    def test_what_cannot_be_read_counts_as_not_there(self) -> None:
        """One odd value never costs the others."""
        self.store.begin_look("2026-12-29")
        [record] = self.db.jobDigests.docs
        record |= {
            "settings": {"countries": ["Atlantis"], "levels": ["regular"], "fields": 5},
            "sourcesOff": "acme",
            "ownSources": [{"key": "own-1"}, {"key": "own-2", "name": "B", "url": "https://b"}],
            "sourceStates": {"a": 5, "b": {"key": "b", "look": "1", "status": "odd"}},
        }
        record["look"]["count"] = "many"
        with self.assertLogs("src.db.job_digest", "WARNING"):
            stored = self.store.read()
        self.assertEqual(stored.settings, DigestSettings(levels=["regular", "senior", "lead"]))
        self.assertEqual([own.key for own in stored.own_sources], ["own-2"])
        self.assertEqual((stored.states, stored.look), ({}, None))
        # The next look begins, whatever the last one was.
        self.assertEqual(self.store.begin_look("2026-12-29").count, 1)
        record = self.db.jobDigests.docs[0]
        record["settings"], record["sourceStates"] = [], []
        self.assertEqual(self.store.read().settings, DigestSettings())

    def test_the_looks_of_a_day_are_counted(self) -> None:
        """There can be any number of them, and the next day begins at midnight."""
        days = ("2026-12-29", "2026-12-29", "2026-12-29", "2026-12-30")
        self.assertEqual([self.store.begin_look(day).count for day in days], [1, 2, 3, 1])

    def test_windows_that_start_together_get_a_look_each(self) -> None:
        """Counted by the database, and only the last one that began can store something."""
        together, begun = threading.Barrier(4), []

        def begin() -> None:
            together.wait(30)
            begun.append(DigestStore(self.db, OWNER).begin_look("2026-12-29"))

        threads = [threading.Thread(target=begin) for _ in range(4)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(30)
        self.assertEqual(sorted(look.count for look in begun), [1, 2, 3, 4])
        last = max(begun, key=lambda look: look.count)
        for look in begun:
            if look is not last:
                with self.assertRaises(LookOvertakenError):
                    self.store.save_states(look.id, {})
        self.store.finish_look(last, 7)
        stored = self.store.read().look
        self.assertEqual(stored and stored.not_kept, 7)

    def test_a_record_that_always_changes(self) -> None:
        """It says so, instead of trying for ever."""
        with (
            patch.object(StrictCollection, "update_one") as change,
            self.assertRaises(ProfileBusyError),
        ):
            change.return_value.matched_count = 0
            self.store.begin_look("2026-12-29")

    def test_a_look_does_not_begin_when_the_database_fails(self) -> None:
        """It is one write: it is there, or it is not."""
        self.store.save_settings(DigestSettings())
        with (
            patch.object(StrictCollection, "update_one", side_effect=ConnectionFailure("gone")),
            self.assertRaises(ConnectionFailure),
        ):
            self.store.begin_look("2026-12-29")
        self.assertIsNone(self.store.read().look)

    def test_the_state_of_a_source_belongs_to_a_look(self) -> None:
        """An older look, which another computer overtook, does not write any more."""
        first = self.store.begin_look("2026-12-29")
        left_out = (LeftOut(title="Chef", url="https://a", why="field"),)
        state = SourceState(look=first.id, status="read", read_at=NOW, left_out=left_out)
        self.store.save_states(first.id, {"acme": state, "globex": state})
        stored = self.store.read()
        self.assertTrue(stored.is_done("acme"))
        # What only the view of the lists needs is not read each time.
        self.assertEqual(stored.states["acme"].left_out, ())
        self.assertEqual(self.store.read(is_brief=False).states["acme"].left_out, left_out)
        self.assertEqual(len(self.db.digestSources.docs), 2)
        self.store.finish_look(first)
        second = self.store.begin_look("2026-12-29")
        self.assertFalse(self.store.read().is_done("acme"))
        self.assertIsNone(self.store.read().look and second.finished_at)
        for late in (
            lambda: self.store.save_states(first.id, {"acme": state}),
            lambda: self.store.finish_look(first),
        ):
            with self.assertRaises(LookOvertakenError):
                late()

    def test_what_v3_2_0_knew_about_the_lists_counts_until_a_look_ended(self) -> None:
        """It kept all of it in the record, which is no place for thousands of lists."""
        look = self.store.begin_look("2026-12-29")
        old = SourceState(look="before", status="read", read=3).stored()
        self.db.jobDigests.docs[0]["sourceStates"] = {
            "a": {**old, "key": "acme"}, "b": {**old, "key": "globex"},
        }  # fmt: skip
        new = SourceState(look=look.id, status="read", read=5)
        self.store.save_states(look.id, {"acme": new})
        states = self.store.read().states
        self.assertEqual((states["acme"].read, states["globex"].read), (5, 3))
        self.store.finish_look(look)
        self.assertNotIn("sourceStates", self.db.jobDigests.docs[0])
        self.assertEqual(set(self.store.read().states), {"acme"})

    def test_a_state_that_cannot_be_read_counts_as_not_there(self) -> None:
        """The list is read once more, and gets a new one."""
        look = self.store.begin_look("2026-12-29")
        state = SourceState(look=look.id, status="read")
        self.store.save_states(look.id, {"acme": state})
        self.db.digestSources.docs[0]["status"] = "odd"
        self.assertEqual(self.store.read().states, {})
        self.store.save_states(look.id, {"acme": state})
        self.assertEqual(len(self.db.digestSources.docs), 1)
        self.assertTrue(self.store.read().is_done("acme"))

    def test_an_index_that_cannot_be_created(self) -> None:
        """The records are found without it, only more slowly."""
        refused = OperationFailure("not allowed")
        with (
            patch.object(StrictCollection, "create_index", side_effect=refused, create=True),
            self.assertLogs("src.db.digest_states", "WARNING"),
        ):
            self.store.states.prepare()

    def test_own_lists(self) -> None:
        """Each once, and only so many, which the same write checks."""
        own = [OwnSource(key=f"own-{n}", name=f"List {n}", url=f"https://{n}.example.com")
               for n in range(MAX_OWN_SOURCES + 1)]  # fmt: skip
        self.store.add_source(own[0])
        with self.assertRaisesRegex(ValueError, "one of your sources already"):
            self.store.add_source(own[0])
        for source in own[1:-1]:
            self.store.add_source(source)
        with self.assertRaisesRegex(ValueError, "You have 50 lists of your own"):
            self.store.add_source(own[-1])
        look = self.store.begin_look("2026-12-29")
        self.store.save_states(look.id, {"own-0": SourceState(look=look.id, status="read")})
        self.store.switch(["own-0"], is_on=False)
        self.store.remove_source("own-0")
        stored = self.store.read()
        self.assertEqual(len(stored.own_sources), MAX_OWN_SOURCES - 1)
        self.assertEqual((stored.states, stored.sources_off), ({}, frozenset()))


if __name__ == "__main__":
    unittest.main()
