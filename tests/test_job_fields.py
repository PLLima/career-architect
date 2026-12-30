"""Which field of work the title of a job names, for every kind of work and in many languages."""

from __future__ import annotations

import json
import unittest
from collections import Counter
from pathlib import Path
from typing import Final

from src.utils.job_fields import (
    FIELDS,
    NAMED_POINTS,
    fields_in,
    fields_in_text,
    fields_of_focus,
)

EXAMPLES: Final = json.loads(
    (Path(__file__).parent / "job_fields_examples.json").read_text(encoding="utf-8")
)


class FieldTest(unittest.TestCase):
    """Which field of work a title names."""

    def test_titles_of_every_field(self) -> None:
        """The same work in the languages in which it is offered."""
        for key, titles in EXAMPLES["fields"].items():
            for title in titles:
                with self.subTest(field=key, title=title):
                    self.assertIn(key, fields_in(title).fields)
        self.assertEqual(set(EXAMPLES["fields"]), set(FIELDS))

    def test_titles_that_name_no_field(self) -> None:
        """They can be anything, and only their text tells."""
        for title in EXAMPLES["none"]:
            with self.subTest(title=title):
                self.assertTrue(fields_in(title).says_nothing, fields_in(title).fields)

    def test_words_that_are_about_something_else(self) -> None:
        """Titles that looks over real lists put into the wrong field, with invented ones."""
        for title, wrong in EXAMPLES["wrong"]:
            with self.subTest(title=title):
                self.assertNotIn(wrong, fields_in(title).fields)

    def test_what_somebody_does_counts_more_than_what_it_is_about(self) -> None:
        """Somebody who writes software for the marketing team writes software."""
        for title, fields in (
            ("Software Engineer, Marketing", ("software",)),
            ("Accountant, City Hospital", ("finance",)),
            ("Cloud Sales Executive", ("sales",)),
            # In technology and trading, the second one is part of the work.
            ("Software Engineer, Quantitative Trading", ("software", "quant")),
            # Whoever leads a project knows what it is about.
            ("Project Manager, Construction", ("project", "civil")),
        ):
            with self.subTest(title=title):
                self.assertEqual(fields_in(title).fields, fields)

    def test_every_field_has_a_name_and_a_group(self) -> None:
        """The groups are those of the list that people choose from, each in one piece."""
        self.assertEqual(len({one.name for one in FIELDS.values()}), len(FIELDS))
        chapters = [one.chapter for one in FIELDS.values()]
        self.assertEqual(sorted(chapters, key=chapters.index), chapters)
        self.assertGreater(min(Counter(chapters).values()), 2)

    def test_the_text_tells_the_field_by_what_it_repeats(self) -> None:
        """One word in passing is not enough, unless in doubt. The subject of a degree is none."""
        text = "You write software. Our software developers work with other developers."
        self.assertEqual(fields_in_text(text), ("software",))
        passing = "You help our nurses. You have a degree in physics, chemistry or economics."
        self.assertEqual(fields_in_text(passing), ())
        self.assertEqual(fields_in_text(passing, NAMED_POINTS), ("health_care",))

    def test_what_every_company_writes_about_itself(self) -> None:
        """Customers, benefits and health insurance do not make a job one of health care."""
        text = "Our customers, our people and our communities. Health, benefits and training. "
        self.assertEqual(fields_in_text(text * 5, 1), ())

    def test_focus_areas_lead_to_fields(self) -> None:
        """By their name in any language, or else by what they are about."""
        self.assertEqual(
            fields_of_focus(["Machine Learning"], "Predictive modeling"),
            ("machine_learning", "data"),
        )
        self.assertEqual(fields_of_focus(["Génie logiciel"], ""), ("software",))
        self.assertIn("low_level", fields_of_focus(["Low-Level Systems"], "C/C++"))
        self.assertEqual(fields_of_focus(["My Passion"], "Quantitative research"), ("quant",))
        self.assertEqual(fields_of_focus(["Origami"], "Tarot"), ())


if __name__ == "__main__":
    unittest.main()
