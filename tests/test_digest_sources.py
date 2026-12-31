"""Which of the thousands of lists a look reads."""

from __future__ import annotations

import datetime
import unittest
from typing import Any
from unittest.mock import patch

from src.db.digest_states import SourceState
from src.utils import digest_sources
from src.utils.digest_person import read_person
from src.utils.digest_sources import ListChoice, is_fresh, sought_by
from src.utils.job_sources import EMPLOYERS, EVERYWHERE, MANY, OWN, Source
from src.utils.job_wishes import Wanted, WantedPlace
from tests.digest_fixtures import employer, student

NOW = datetime.datetime(2026, 12, 29, 9, 30, tzinfo=datetime.UTC)
FRANCE = (WantedPlace("France"),)


def wanted(*fields: str, **more: Any) -> Wanted:
    """What somebody looks for."""
    person = read_person(student(), "2026-12")
    return person.wanted(fields, more.pop("levels", ("regular",)), **more)


def state(**known: Any) -> SourceState:
    """What a look found at a list."""
    return SourceState(**{"look": "1", "status": "read", "read_at": NOW, "asked_at": NOW, **known})


def _keys(sources: list[Source]) -> list[str]:
    return [source.key for source in sources]


class SoughtTest(unittest.TestCase):
    """What a site is asked for."""

    def test_countries_regions_fields_and_kinds(self) -> None:
        """As far as a site can know them, and nothing about the person."""
        places = (WantedPlace("Canada", frozenset({"Quebec"})), WantedPlace("Brazil"))
        sought = sought_by(wanted("legal", places=places, levels=("graduate", "internship")))
        self.assertEqual(sought.countries, ("CA", "BR"))
        self.assertEqual([country for country, _ in sought.regions], ["CA"])
        self.assertEqual(sought.fields, ("legal",))
        self.assertEqual(sought.levels, ("internship", "graduate"))

    def test_own_words_name_fields_too(self) -> None:
        """So that a list for nurses is read for somebody who only added the word."""
        sought = sought_by(wanted("legal", also=("nurse",)))
        self.assertEqual(sought.fields, ("health_care", "legal"))


class ListChoiceTest(unittest.TestCase):
    """The lists of one look."""

    def setUp(self) -> None:
        self.hospital = employer("hospital", countries=("FR",), fields=("health_care",))
        self.firm = employer("firm", countries=("FR",), fields=("legal",))
        self.abroad = employer("abroad", countries=("US",), fields=("legal",))
        self.anywhere = employer("anywhere", countries=(EVERYWHERE, "US"), fields=("legal",))
        self.unknown = employer("unknown")
        self.own = Source("own", "Own", "https://own.example", sectors=(OWN,))
        self.all = [
            self.hospital, self.firm, self.abroad, self.anywhere, self.unknown, self.own,
        ]  # fmt: skip

    def test_only_lists_that_can_have_a_job_are_wanted(self) -> None:
        """Those of the person always are, and those that nobody knows much about."""
        choice = ListChoice(wanted("legal", places=FRANCE), {})
        self.assertEqual(choice.wanted_among(self.all), {"firm", "anywhere", "unknown", "own"})
        everything = ListChoice(wanted("legal", places=FRANCE), {}, reads_all=True)
        self.assertEqual(everything.among(self.all), self.all)
        # Reading everything does not make a list one that fits.
        self.assertEqual(everything.wanted_among(self.all), choice.wanted_among(self.all))

    def test_a_list_in_which_something_fit_once_is_read_again(self) -> None:
        """Whatever the catalog says about it."""
        choice = ListChoice(wanted("legal", places=FRANCE), {"hospital": state(fitting=1)})
        self.assertIn("hospital", choice.wanted_among(self.all))

    def test_a_word_without_a_field_can_be_anywhere(self) -> None:
        """So only the countries choose the lists then."""
        choice = ListChoice(wanted("legal", also=("zeppelin",), places=FRANCE), {})
        self.assertIn("hospital", choice.wanted_among(self.all))
        self.assertNotIn("abroad", choice.wanted_among(self.all))

    def test_some_of_the_others_are_read_in_turn(self) -> None:
        """An employer can have a job of a kind that it never had, but not in another country."""
        others = [employer(f"o{n}", countries=("FR",), fields=("arts",)) for n in range(5)]
        lists = [self.firm, self.abroad, *others]
        looking_for = wanted("legal", places=FRANCE)
        with patch.object(digest_sources, "OTHERS_PER_LOOK", 2):
            self.assertEqual(_keys(ListChoice(looking_for, {}).among(lists)), ["firm", "o0", "o1"])
            seen = {key: state(fitting=0) for key in ("firm", "o0", "o1")}
            again = ListChoice(looking_for, seen).among(lists)
            self.assertEqual(_keys(again), ["firm", "o2", "o3"])
            # A look that goes on keeps those that it has read already.
            goes_on = ListChoice(looking_for, seen, look="1").among(lists)
            self.assertEqual(_keys(goes_on), ["firm", "o0", "o1"])

    def test_employers_of_a_slow_system_take_turns(self) -> None:
        """Those that waited for the longest time come first."""
        slow = [employer(f"s{n}", system="workday", fields=("legal",)) for n in range(4)]
        day = datetime.timedelta(days=1)
        states = {f"s{n}": state(asked_at=NOW - n * day) for n in range(3)}
        with patch.object(digest_sources, "SLOW_PER_LOOK", 2):
            choice = ListChoice(wanted("legal"), states)
            self.assertEqual(_keys(choice.among([*slow, self.firm])), ["s3", "firm", "s2"])

    def test_a_site_with_many_employers_is_never_one_of_the_others(self) -> None:
        """It was asked for exactly what the person looks for, or it has nothing."""
        site = Source("site", "Site", "https://s.example", sectors=(MANY,), fields=("arts",))
        self.assertEqual(ListChoice(wanted("legal"), {}).among([site]), [])

    def test_the_catalog_gives_everybody_enough_and_not_too_much(self) -> None:
        """A look takes minutes, because it leaves out most of the lists."""
        for fields, country in (
            (("health_care",), "France"), (("trades", "manufacturing"), "Germany"),
            (("sales",), "Nigeria"), (("education",), "Brazil"), (("software", "data"), "Japan"),
        ):  # fmt: skip
            with self.subTest(fields=fields, country=country):
                looking_for = wanted(*fields, places=(WantedPlace(country),))
                count = len(ListChoice(looking_for, {}).among(EMPLOYERS))
                self.assertGreater(count, 40)
                self.assertLess(count, 900)


class FreshTest(unittest.TestCase):
    """Whether a list is asked again."""

    def test_only_a_list_that_was_just_read_to_its_end_is_not(self) -> None:
        """For the same wishes, and with nothing left to open."""
        later = NOW + datetime.timedelta(minutes=30)
        self.assertTrue(is_fresh(state(wishes="a"), "a", later))
        for other in (
            None, state(wishes="b"), state(wishes="a", waiting=1),
            state(wishes="a", status="partly"),
            state(wishes="a", status="refused"), state(wishes="a", read_at=None),
            state(wishes="a", read_at=NOW - datetime.timedelta(hours=2)),
        ):  # fmt: skip
            self.assertFalse(is_fresh(other, "a", later), other)


if __name__ == "__main__":
    unittest.main()
