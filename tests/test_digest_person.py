"""What the Career Database says about the jobs that somebody looks for."""

from __future__ import annotations

import unittest
from typing import Any

from src.utils.digest_person import FieldChoice, Person, read_person
from tests.digest_fixtures import student

MONTH = "2026-12"


def _area(name: str, description: str = "", **more: Any) -> dict[str, Any]:
    about = {"en": description} if description else None
    return {"_id": name.casefold(), "title": {"en": name}, "description": about, **more}


def _studies(degree: str, begin: str = "2025-09", end: str = "", **about: Any) -> dict[str, Any]:
    return {
        "degree": {"en": degree},
        "timeline": {"startDate": begin, "endDate": end},
        "metadata": about,
    }


class PersonTest(unittest.TestCase):
    """The defaults of the Job Digest, and what can rule a job out."""

    def _person(self, **sections: Any) -> Person:
        return read_person(student(**sections), MONTH)

    def test_fields_come_from_the_focus_areas(self) -> None:
        """The known ones by their names, and an own one by its words."""
        person = self._person(
            focusAreas=[
                _area("Machine Learning"),
                _area("Origami & Tarot"),
                _area("Web Pages", metadata={"isActive": False}),
                _area(""),
                "nonsense",
            ]
        )
        own = "focus-origami & tarot"
        self.assertEqual(person.default_fields, ("machine_learning", "data", own, "quant"))
        choices = {choice.key: choice for choice in person.choices}
        self.assertEqual(choices["data"].origin, "focus_area")
        self.assertEqual(choices["quant"].origin, "extra")
        self.assertEqual(choices["security"].origin, "extra")
        self.assertEqual(
            choices[own],
            FieldChoice(own, "Origami & Tarot", "focus_area", ("Origami", "Tarot")),
        )
        wanted = person.wanted(["quant", own], ["internship"], never=["chess"])
        self.assertEqual(wanted.fields, {"quant"})
        self.assertEqual(wanted.own_fields, (("Origami & Tarot", ("Origami", "Tarot")),))

    def test_an_area_that_the_app_knows_by_now(self) -> None:
        """Settings of an older version name the area itself, and keep what they meant."""
        person = self._person(focusAreas=[_area("Nursing"), _area("Origami")])
        kept = person.fields_now(["focus-nursing", "quant", "health_care", "focus-origami"])
        self.assertEqual(kept, ["health_care", "quant", "focus-origami"])
        self.assertEqual(person.fields_now(["focus-gone", "nonsense"]), [])

    def test_quant_is_for_those_who_do_similar_work(self) -> None:
        """Once for somebody whose focus area it is, and never for a nurse."""
        for area, fields in (
            ("Quantitative Finance", ("quant",)),
            ("Software Engineering", ("software", "quant")),
            ("Nursing", ("health_care",)),
        ):
            with self.subTest(area):
                self.assertEqual(self._person(focusAreas=[_area(area)]).default_fields, fields)
        self.assertEqual(self._person(focusAreas=[]).default_fields, ())

    def test_internships_while_somebody_studies(self) -> None:
        """A degree that goes on this month, and not a course or one that is over."""
        for studies, level in (
            (_studies("MSc", end="2027-06"), "internship"),
            (_studies("MSc", ongoing=True), "internship"),
            (_studies("MSc", ongoing=False), "regular"),
            (_studies("MSc", end="2026-11"), "regular"),
            (_studies("MSc", begin="2027-09"), "regular"),
            (_studies("Python course", end="2027-06", type="course"), "regular"),
            ({}, "internship"),
        ):
            with self.subTest(studies=studies):
                person = self._person(education=[studies])
                self.assertIn(level, person.default_levels)
        self.assertEqual(
            self._person(education=None).default_levels, ("regular", "senior", "lead")
        )

    def test_languages_that_are_spoken_well(self) -> None:
        """By a level of the framework, or by words. Without a level, it counts."""
        named = (
            ("Francês", "B2"),
            ("Deutsch", "B1 (fluent soon)"),
            ("Spanish", "Notions"),
            ("Klingon", "Native"),
            ("Portuguese", ""),
        )
        languages = [{"language": {"en": name}, "level": {"en": level}} for name, level in named]
        self.assertEqual(
            self._person(languages=languages).spoken, {"French", "Klingon", "Portuguese"}
        )

    def test_a_doctorate_in_any_language(self) -> None:
        """Finished or not: whoever works on one may apply where one is asked for."""
        for degree, has_one in (
            ("PhD in Physics", True),
            ("Doctorat en informatique", True),
            ("Doutorado", True),
            ("MSc", False),
        ):
            with self.subTest(degree=degree):
                self.assertEqual(self._person(education=[_studies(degree)]).has_doctorate, has_one)


if __name__ == "__main__":
    unittest.main()
