"""Tests for the checks on text written by a model."""

from __future__ import annotations

import unittest

from src.utils.fact_checks import same_numbers, unsourced_numbers


class UnsourcedNumbersTest(unittest.TestCase):
    """Only numbers the source never mentions are reported."""

    def test_notation_does_not_matter(self) -> None:
        """Decimal commas, thousands separators and units are the same number."""
        source = "40.82 ms over 10,000 rules in a 36h sprint with 100+ builders"
        self.assertEqual(unsourced_numbers("40,82 ms, 10 000 règles, 36 heures, 100+", source), [])
        self.assertEqual(unsourced_numbers("10\u202f000 and 10,000", "10 000"), [])

    def test_new_numbers_are_listed_once(self) -> None:
        """A number is reported once; names such as 3D are not quantities."""
        self.assertEqual(unsourced_numbers("3D, 99 and 99, then 1.5", "nothing"), ["99", "1.5"])

    def test_translations_give_the_same_numbers(self) -> None:
        """Each language writes its numbers its own way and in its own order."""
        self.assertTrue(same_numbers("40.82 in 10,000 runs", "10 000 essais : 40,82"))
        self.assertFalse(same_numbers("1st of 20 teams", "1er de 30 équipes"))


if __name__ == "__main__":
    unittest.main()
