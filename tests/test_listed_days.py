"""The day that a list says a job is from, in the many ways in which sites write it."""

from __future__ import annotations

import datetime
import unittest
from typing import Any

from src.utils.listed_days import day_listed

TODAY = datetime.date(2026, 12, 31)


class ListedDayTest(unittest.TestCase):
    """Days as they stand in lists."""

    def _check(self, examples: dict[Any, str], order: str = "dmy") -> None:
        for value, day in examples.items():
            with self.subTest(value=value):
                self.assertEqual(day_listed(value, order, TODAY), day)

    def test_moments(self) -> None:
        """In seconds or thousandths of them, and as programs write them."""
        self._check(
            {
                1_798_588_800: "2026-12-30",
                1_798_588_800_000: "2026-12-30",
                "1798588800": "2026-12-30",
                "1798588800000": "2026-12-30",
                "2026-12-30T08:15:00Z": "2026-12-30",
                "Wed, 30 Dec 2026 08:15:00 +0000": "2026-12-30",
            }
        )
        self.assertEqual(day_listed(1_798_588_800.5), "2026-12-30")

    def test_a_day_that_stands_for_none(self) -> None:
        """A program that has to name a last day takes the last one that it knows."""
        self._check({253_402_214_400_000: "", "9999-12-31": ""})

    def test_numbers_in_the_order_of_the_site(self) -> None:
        """Nobody can tell from 05/12/2026 alone which part is the month."""
        self._check({"05/12/2026": "2026-12-05", "Posted: 5.12.26": "2026-12-05"})
        self._check({"05/12/2026": "2026-05-12"}, "mdy")
        self._check({"2026/12/5": "2026-12-05", "31-12-2026": "2026-12-31"})
        self._check({"32/12/2026": "", "12/31/2026": ""})

    def test_names_of_months(self) -> None:
        """In the language of the site, with the day before or behind."""
        self._check(
            {
                "30 Dec 2026": "2026-12-30",
                "December 30th, 2026": "2026-12-30",
                "30 de diciembre de 2026": "2026-12-30",
                "1er juillet 2026": "2026-07-01",
                "1 juin 2026": "2026-06-01",
                "30. März 2026": "2026-03-30",
                "15 août 2026": "2026-08-15",
                "3 października 2026": "2026-10-03",
                "3 Aralık 2026": "2026-12-03",
                "31 Δεκεμβρίου 2026": "2026-12-31",
                "1 Ιουλίου 2026": "2026-07-01",
                "1 Ιουνίου 2026": "2026-06-01",
                "29 Μαΐου 2026": "2026-05-29",
                "31 декабря 2026": "2026-12-31",
                "9 мая 2026": "2026-05-09",
                "29 грудня 2026": "2026-12-29",
                "31 Foo 2026": "",
                "31 February 2026": "",
            }
        )

    def test_a_day_without_a_year_is_the_last_one(self) -> None:
        """A list of today can have jobs of the last weeks, but none of the next months."""
        self._check({"31 Dec": "2026-12-31", "Dec 3": "2026-12-03"})
        self.assertEqual(day_listed("30 Dec", today=datetime.date(2027, 1, 2)), "2026-12-30")

    def test_east_asian_days(self) -> None:
        """They name the year, the month and the day."""
        self._check({"2026年12月30日": "2026-12-30", "2026년 12월 3일": "2026-12-03"})

    def test_ages(self) -> None:
        """Most sites say how old a job is, each in its own language."""
        self._check(
            {
                "Today": "2026-12-31",
                "วันนี้": "2026-12-31",
                "Aujourd'hui": "2026-12-31",
                "Yesterday": "2026-12-30",
                "gestern": "2026-12-30",
                "3 days ago": "2026-12-28",
                "Posted 2w ago": "2026-12-17",
                "30+ days ago": "2026-12-01",
                "5 hours ago": "2026-12-31",
                "hace 2 días": "2026-12-29",
                "há uma semana": "2026-12-24",
                "il y a 3 jours": "2026-12-28",
                "vor einem Monat": "2026-12-01",
                "a month ago": "2026-12-01",
                "πριν 3 ημέρες": "2026-12-28",
                "5 дней назад": "2026-12-26",
                "2 тижні тому": "2026-12-17",
                "вчера": "2026-12-30",
            }
        )

    def test_what_is_no_day(self) -> None:
        """A number of days is no age by itself."""
        self._check({"3 days a week": "", "": "", None: "", "Lyon": "", 0: "", "ago": ""})


if __name__ == "__main__":
    unittest.main()
