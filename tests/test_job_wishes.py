"""Whether a job is what somebody looks for, why it is not, and what it leaves open."""

from __future__ import annotations

import unittest
from dataclasses import replace
from typing import Any, Final

from src.utils.job_places import Where
from src.utils.job_terms import AT_ONCE, Months
from src.utils.job_text import read_facts
from src.utils.job_wishes import (
    SeenJob,
    Wanted,
    WantedPay,
    WantedPlace,
    judge,
)

WANTED = Wanted(frozenset({"quant", "software", "machine_learning"}), frozenset({"internship"}))
_LOOKED_FOR = "Software Engineering Intern"


class JudgmentTest(unittest.TestCase):
    """Whether a job is shown, and why it is not."""

    def _reason(self, job: SeenJob, wanted: Wanted = WANTED) -> str:
        return judge(job, wanted).left_out

    def test_a_job_that_is_looked_for(self) -> None:
        """Its fields are named, and its title says so."""
        judged = judge(SeenJob("Quantitative Developer Intern", places=("Paris",)), WANTED)
        self.assertEqual(judged.fields, ("Software Engineering", "Quantitative Finance"))
        self.assertTrue(judged.is_in_title)
        self.assertEqual(judged.levels, ("internship",))
        self.assertEqual(judged.where, (Where("France", "Île-de-France"),))
        self.assertEqual((judged.left_out, judged.needs_text), ("", False))

    def test_every_reason_to_leave_a_job_out(self) -> None:
        """The level, the field, the country and the words of the person."""
        in_france = replace(WANTED, places=(WantedPlace("France"),))
        never = replace(WANTED, never=("Défense",))
        self.assertEqual(self._reason(SeenJob("Software Engineer")), "level")
        self.assertEqual(self._reason(SeenJob("HR Intern")), "field")
        self.assertEqual(self._reason(SeenJob("Data Engineer Intern")), "field")
        intern = "Software Intern"
        self.assertEqual(self._reason(SeenJob(intern, places=("Berlin",)), in_france), "country")
        self.assertEqual(self._reason(SeenJob(f"{intern} - Defense"), never), "word")

    def test_nothing_is_left_out_in_doubt(self) -> None:
        """A place that is not known, a remote job, and a title that says nothing."""
        in_france = replace(WANTED, places=(WantedPlace("France"),))
        for places in ((), ("Hybrid",), ("Remote - Germany",), ("Berlin; Paris",)):
            with self.subTest(places=places):
                self.assertEqual(
                    self._reason(SeenJob("Software Intern", places=places), in_france),
                    "",
                )
        vague = judge(SeenJob("Summer Analyst Program 2027"), WANTED)
        self.assertEqual((vague.left_out, vague.needs_text), ("", True))
        unclear = judge(SeenJob("Quant Trading Program 2027"), WANTED)
        self.assertEqual((unclear.levels, unclear.left_out), (("unclear",), ""))

    def test_the_text_decides_when_the_title_says_nothing(self) -> None:
        """Then the field is only known from the text."""
        text = "You will write software with our traders. "
        judged = judge(SeenJob("Intern 2027", says=read_facts(text)), WANTED)
        self.assertEqual(judged.fields, ("Software Engineering", "Quantitative Finance"))
        self.assertFalse(judged.is_in_title)
        about_shoes = SeenJob("Intern 2027", says=read_facts("You sell shoes."))
        self.assertEqual(self._reason(about_shoes), "field")
        by_department = judge(SeenJob("Intern 2027", department="Software"), WANTED)
        self.assertEqual(
            (by_department.fields, by_department.needs_text),
            (("Software Engineering",), False),
        )

    def test_the_text_settles_the_level(self) -> None:
        """A program for students is an internship, and then one word about the field is enough."""
        text = "During this internship, you will write software."
        judged = judge(SeenJob("Launchpad Program 2027", says=read_facts(text)), WANTED)
        self.assertEqual(judged.levels, ("internship",))
        self.assertEqual(judged.fields, ("Software Engineering",))
        unclear = judge(SeenJob("Launchpad Program 2027", says=read_facts("Our software.")), WANTED)
        self.assertEqual((unclear.levels, unclear.left_out), (("unclear",), "field"))

    def test_own_words_and_own_focus_areas(self) -> None:
        """They can bring a job back that no field of the app names."""
        wanted = Wanted(
            frozenset(), frozenset({"internship"}),
            own_fields=(("Bioinformatics", ("bioinformatics", "genomics")),), also=("chess",),
        )  # fmt: skip
        self.assertEqual(judge(SeenJob("Genomics Intern"), wanted).fields, ("Bioinformatics",))
        by_word = judge(SeenJob("Chess Academy Intern"), wanted)
        self.assertEqual((by_word.fields, by_word.is_in_title, by_word.left_out), ((), True, ""))


# A wish, what a text says, and why the job is left out, or what it leaves open.
_WISHES: Final[tuple[tuple[dict[str, Any], str, str, str], ...]] = (
    ({"workplaces": {"remote"}}, "This role is fully remote.", "", ""),
    ({"workplaces": {"remote"}}, "Two days a week in the office.", "workplace", ""),
    ({"workplaces": {"remote", "hybrid"}}, "Two days a week in the office.", "", ""),
    ({"workplaces": {"remote"}}, "You like people.", "", "workplace"),
    ({"contracts": {"permanent"}}, "CDI", "", ""),
    ({"contracts": {"permanent"}}, "CDD", "contract", ""),
    ({"contracts": {"permanent"}}, "You like people.", "", "contract"),
    ({"hours": {"part_time"}}, "Full-time or part-time", "", ""),
    ({"hours": {"part_time"}}, "Full-time", "hours", ""),
    ({"hours": {"part_time"}}, "You like people.", "", "hours"),
    ({"pay": WantedPay(1_000, "EUR", "month")}, "Salary: €900 - €1,100 per month", "", ""),
    ({"pay": WantedPay(1_000, "EUR", "month")}, "Salary: €900 per month", "pay", ""),
    ({"pay": WantedPay(1_000, "EUR", "month")}, "Salary: €30,000 per year", "", ""),
    ({"pay": WantedPay(1_000, "EUR", "month")}, "Salary: €9,000 per year", "pay", ""),
    ({"pay": WantedPay(1_000, "EUR", "month")}, "Salary: $900 per month", "", "currency"),
    ({"pay": WantedPay(1_000, "EUR", "month")}, "You like people.", "", "pay"),
    ({"starts": ("2027-03", "2027-06")}, "Start date: March 2027", "", ""),
    ({"starts": ("2027-03", "2027-06")}, "Start date: July 2027", "start", ""),
    ({"starts": ("2027-03", "")}, "Start date: July 2027", "", ""),
    ({"starts": ("", "2027-06")}, "Start date: July 2027", "start", ""),
    ({"starts": ("2027-03", "")}, "Start date: asap", "start", ""),
    ({"starts": ("", "2027-06")}, "Start date: asap", "", ""),
    # Its text is from another year.
    ({"starts": ("2027-03", "")}, "Start date: March 2026", "", "start"),
    ({"starts": ("2027-03", "")}, "You like people.", "", "start"),
    ({"lasts": Months(least=5, most=7)}, "An internship of 4 to 6 months", "", ""),
    ({"lasts": Months(least=5, most=7)}, "An internship of 3 months", "duration", ""),
    ({"lasts": Months(least=5, most=7)}, "You like people.", "", "duration"),
    ({"experience": 2}, "2 years of experience", "", ""),
    ({"experience": 2}, "3 years of experience", "experience", ""),
    ({"experience": 2}, "You like people.", "", "experience"),
    ({"languages": {"English"}}, "Fluent German is required.", "language", ""),
    ({"languages": {"English", "German"}}, "Fluent German is required.", "", ""),
    ({"needs_permit": True}, "We cannot sponsor a visa.", "permit", ""),
    ({"needs_permit": True}, "You like people.", "", ""),
)


class WishTest(unittest.TestCase):
    """What matters to somebody besides the field and the kind of job."""

    def test_what_a_text_says_about_each_wish(self) -> None:
        """A job is left out for what it says, and shown with a note for what it does not."""
        for wish, text, left_out, is_open in _WISHES:
            with self.subTest(wish=wish, text=text):
                wanted = replace(WANTED, this_month="2026-12", **wish)
                judged = judge(SeenJob(_LOOKED_FOR, says=read_facts(text)), wanted)
                self.assertEqual(judged.left_out, left_out)
                self.assertEqual(judged.open, (is_open,) if is_open else ())

    def test_a_text_that_was_not_read_leaves_everything_open(self) -> None:
        """Also what only a text can say."""
        wanted = replace(
            WANTED, languages=frozenset({"English"}), needs_permit=True, experience=1,
            workplaces=frozenset({"remote"}),
        )  # fmt: skip
        self.assertEqual(judge(SeenJob(_LOOKED_FOR), wanted).open, ("workplace", "experience"))
        listed = SeenJob(_LOOKED_FOR, workplace="Remote")
        self.assertEqual(judge(listed, wanted).open, ("experience",))

    def test_regions_of_a_country_next_to_whole_countries(self) -> None:
        """A job in the country, whose region is not known, stays with a note."""
        wanted = replace(
            WANTED,
            places=(
                WantedPlace("Canada", frozenset({"Quebec", "Ontario"})),
                WantedPlace("Brazil"),
            ),
        )
        for places, left_out, is_open in (
            (("Montréal",), "", ()),
            (("São Paulo",), "", ()),
            (("Vancouver, BC",), "region", ()),
            (("Vancouver, BC", "Toronto"), "", ()),
            (("Canada",), "", ("region",)),
            (("Vancouver, BC", "Canada"), "", ("region",)),
            (("Berlin",), "country", ()),
            (("Remote - Germany",), "", ("remote_from",)),
            (("Remote",), "", ("country", "region")),
            ((), "", ("country", "region")),
        ):
            with self.subTest(places=places):
                judged = judge(SeenJob(_LOOKED_FOR, places=places), wanted)
                self.assertEqual((judged.left_out, judged.open), (left_out, is_open))
        self.assertEqual(wanted.countries, {"Canada", "Brazil"})
        whole_only = replace(WANTED, places=(WantedPlace("France"),))
        self.assertEqual(judge(SeenJob(_LOOKED_FOR), whole_only).open, ("country",))
        two_regions = replace(
            WANTED,
            places=(
                WantedPlace("Canada", frozenset({"Quebec"})),
                WantedPlace("France", frozenset({"Île-de-France"})),
            ),
        )
        self.assertEqual(judge(SeenJob(_LOOKED_FOR), two_regions).open, ("country", "region"))

    def test_how_old_a_job_is(self) -> None:
        """The day that it was found says how old it is at least."""
        wanted = replace(WANTED, posted_since="2026-12-16")
        for posted, seen, left_out, is_open in (
            ("2026-12-16", "2026-12-30", "", ()),
            ("2026-12-15", "2026-12-30", "age", ()),
            ("", "2026-12-15", "age", ()),
            ("", "2026-12-30", "", ("age",)),
            ("", "", "", ("age",)),
        ):
            with self.subTest(posted=posted, seen=seen):
                judged = judge(SeenJob(_LOOKED_FOR, posted_at=posted, seen_at=seen), wanted)
                self.assertEqual((judged.left_out, judged.open), (left_out, is_open))

    def test_companies_that_nobody_wants_to_see(self) -> None:
        """By a whole word of their name."""
        wanted = replace(WANTED, not_at=("Acmé",))
        acme, acmeon = (SeenJob(_LOOKED_FOR, company=name) for name in ("ACME Ltd.", "Acmeon"))
        self.assertEqual(judge(acme, wanted).left_out, "company")
        self.assertEqual(judge(acmeon, wanted).left_out, "")

    def test_what_is_known_is_told_whatever_was_asked(self) -> None:
        """The list shows it, and the title comes before the text."""
        text = "Start date: asap. Salary: €1,200 per month. Full-time."
        judged = judge(SeenJob(f"{_LOOKED_FOR}, part-time", says=read_facts(text)), WANTED)
        self.assertEqual(judged.terms.hours, ("part_time",))
        self.assertEqual(judged.terms.starts, AT_ONCE)
        self.assertEqual(judged.terms.pay and judged.terms.pay.most, 1_200)
        self.assertEqual(judged.open, ())


if __name__ == "__main__":
    unittest.main()
