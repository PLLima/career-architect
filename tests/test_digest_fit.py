"""How well the found jobs fit, what is stored for it, and what is worked out again."""

from __future__ import annotations

import time
import unittest
from collections.abc import Iterable
from typing import Any
from unittest.mock import patch

from bson.objectid import ObjectId

from src.db.found_jobs import FoundJobStore
from src.utils import digest_fit, found_jobs, job_text
from src.utils.digest_fit import FittingJob, JobJudge, Memory
from src.utils.digest_person import read_person
from src.utils.found_jobs import FoundJob, found_job
from src.utils.job_text import FIT_VERSION
from src.utils.job_wishes import WantedPlace
from src.utils.local_time import stored_now
from tests.digest_fixtures import QUANT_TEXT, SALES_TEXT, opening, student
from tests.fake_mongo import FakeDB
from tests.shared_fixtures import python_skill

UNCLEAR = opening("Summer Analyst 2027", "acme.example.com/j/analyst", text=QUANT_TEXT)
SELLER = opening("Summer Associate 2027", "acme.example.com/j/seller", text=SALES_TEXT)


def _skill(name: str) -> dict[str, Any]:
    return {**python_skill(ObjectId()), "name": {"en": name}}


class FittingTest(unittest.TestCase):
    """The stored jobs of one person, compared with what they look for."""

    def setUp(self) -> None:
        self.profile = student(skills=[_skill("Python"), _skill("C++")])
        self.store = FoundJobStore(FakeDB([]), self.profile["_id"])
        self.asked: list[int] = []
        for name in ("_JUDGED", "_SAID", "_FACTS", "_PROVEN"):
            self._put(digest_fit, name, Memory())

    def _put(self, module: Any, name: str, value: Any) -> None:
        patcher = patch.object(module, name, value)
        patcher.start()
        self.addCleanup(patcher.stop)

    def _new_version(self) -> None:
        """An app that finds something else in a text."""
        for module in (job_text, found_jobs):
            self._put(module, "FIT_VERSION", FIT_VERSION + 1)
        job_text.read_facts.cache_clear()
        self.addCleanup(job_text.read_facts.cache_clear)

    def _add(self, *listed: Any) -> list[FoundJob]:
        found = (found_job(one, source="acme", now=stored_now()) for one in listed)
        return self.store.add([job for job in found if job])

    def _texts_of(self, jobs: Iterable[FoundJob]) -> dict[Any, str]:
        texts = self.store.texts_of(jobs)
        self.asked.append(len(texts))
        return texts

    def _compare(self, **wanted: Any) -> dict[str, FittingJob]:
        person = read_person(self.profile, "2026-12")
        judge = JobJudge(
            person, person.wanted(person.default_fields, person.default_levels, **wanted)
        )
        return {one.job.title: one for one in judge.compare(self.store.every(), self._texts_of)}

    def test_what_a_text_says_is_stored_with_it(self) -> None:
        """So no text is read to show the list, whatever is looked for."""
        jobs = self._add(UNCLEAR, SELLER)
        self.assertTrue(all(job.is_text_read for job in jobs))
        shown = self._compare()
        self.assertEqual(set(shown), {UNCLEAR.title})
        skills = shown[UNCLEAR.title].fit.parts[1]
        self.assertEqual(skills.met, ("Python", "C++"))
        self.assertEqual(skills.missing, ("Probability", "Statistics", "Machine Learning"))
        self.assertEqual(self._compare(places=(WantedPlace("Germany"),)), {})
        self.assertEqual(self.asked, [])

    def test_nothing_about_the_person_is_stored(self) -> None:
        """A skill that the app does not know is looked for when the list is shown."""
        text = f"{QUANT_TEXT} You know knowledge graphs."
        self._add(opening("Quant Intern", "acme.example.com/j/graphs", text=text), SELLER)
        self.profile["skills"].append(_skill("Knowledge Graphs"))
        for _ in range(2):
            fitting = self._compare()["Quant Intern"]
            self.assertIn("Knowledge Graphs", fitting.fit.parts[1].met)
        self.assertEqual(self.asked, [1], "once, and only for the job that is shown")
        self.assertNotIn("Knowledge Graphs", str(self.store.every()[0].facts))

    def test_a_newer_app_reads_the_texts_again(self) -> None:
        """What an older one found is not shown, and replaced when the job is stored again."""
        job = self._add(UNCLEAR)[0]
        self._add(SELLER)
        self._new_version()
        for _ in range(2):
            self.assertEqual(set(self._compare()), {UNCLEAR.title})
        self.assertEqual(self.asked[0], 2)
        self.store.change(self.store.read(str(job.id)), job.model_copy(update={"company": "Acme"}))
        stored = self.store.read(str(job.id))
        self.assertTrue(stored.is_text_read)
        self.assertEqual((stored.company, stored.text), ("Acme", job.text))

    def test_a_job_without_its_text_is_judged_by_its_list(self) -> None:
        """A text that was not loaded, or that is gone, is not taken for an empty one."""
        self._add(UNCLEAR)
        self._new_version()
        person = read_person(self.profile, "2026-12")
        judge = JobJudge(person, person.wanted(person.default_fields, person.default_levels))
        job = self.store.every()[0]
        self.assertTrue(judge.judge(job).needs_text)
        self.assertTrue(judge.compare([job], lambda _jobs: {})[0].judged.needs_text)
        # Once the text is there, it counts.
        self.assertEqual(set(self._compare()), {UNCLEAR.title})
        self.assertFalse(self._compare()[UNCLEAR.title].judged.needs_text)

    def test_the_memory_forgets_the_oldest(self) -> None:
        """It never grows without an end."""
        memory: Memory[int] = Memory(most=2)
        for number in range(3):
            memory.put(number, number)
        self.assertEqual([memory.get(number) for number in range(3)], [None, 1, 2])

    def test_a_thousand_jobs_are_shown_at_once(self) -> None:
        """Without the stored answers, their texts alone take several seconds."""
        self._add(*(
            opening(f"Quant Intern {n}", f"acme.example.com/j/{n}", text=f"{QUANT_TEXT}{n}",
                    company=f"Employer {n}")
            for n in range(1_000)
        ))  # fmt: skip
        with patch.object(digest_fit, "read_facts", side_effect=AssertionError):
            begin = time.perf_counter()
            self.assertEqual(len(self._compare()), 1_000)
        # About 0.2 seconds; a computer that is busy with other tests takes longer.
        self.assertLess(time.perf_counter() - begin, 3)


if __name__ == "__main__":
    unittest.main()
