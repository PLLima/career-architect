"""What the entries of the Career Database hold is checked however it gets there."""

from __future__ import annotations

import json
import unittest
from pathlib import Path
from typing import Any

from pydantic import ValidationError

from src.api.http_errors import format_validation_error
from src.api.profile_schemas import ProfileSectionName, validate_section_item_payload
from src.utils import entry_checks as checks

EXAMPLES = json.loads(
    Path(__file__).with_name("entry_examples.json").read_text(encoding="utf-8")
)


def _refusal(section: ProfileSectionName, item: dict[str, Any]) -> str:
    """What somebody reads when `item` is not saved."""
    try:
        stored = validate_section_item_payload(section, item)
    except ValidationError as exc:
        return format_validation_error(exc)
    raise AssertionError(f"Saved as {stored}.")


class MonthsTest(unittest.TestCase):
    """The dates of entries, on the examples the interface is tested with too."""

    def test_months_have_one_form(self) -> None:
        """Four digits of a real year, and a month that exists."""
        for typed, stored in EXAMPLES["month"]["valid"]:
            with self.subTest(typed=typed):
                self.assertEqual(checks.check_month(typed, "hint"), stored)
        for typed in EXAMPLES["month"]["invalid"]:
            with self.subTest(typed=typed), self.assertRaisesRegex(ValueError, "^hint$"):
                checks.check_month(typed, "hint")

    def test_nothing_ends_before_it_starts(self) -> None:
        """An end can be missing, or in the month of the start."""
        for start, end in EXAMPLES["period"]["valid"]:
            checks.check_period(start, end)
        checks.check_period("2025-09", None)
        for start, end in EXAMPLES["period"]["invalid"]:
            with self.subTest(end=end), self.assertRaises(ValueError):
                checks.check_period(start, end)

    def test_whole_numbers_are_never_rounded(self) -> None:
        """A number in the range, also as JSON or a model writes it."""
        bounds = EXAMPLES["wholeNumber"]["minimum"], EXAMPLES["wholeNumber"]["maximum"]
        for typed, stored in [*EXAMPLES["wholeNumber"]["valid"], (4, 4), (4.0, 4)]:
            with self.subTest(typed=typed):
                self.assertEqual(checks.check_whole_number(typed, *bounds), stored)
        for typed in [*EXAMPLES["wholeNumber"]["invalid"], 4.5, True, None, [4], float("nan")]:
            with (
                self.subTest(typed=typed),
                self.assertRaisesRegex(ValueError, "^Enter a whole number from 1 to 50.$"),
            ):
                checks.check_whole_number(typed, *bounds)

    def test_an_entry_says_which_number_is_wrong(self) -> None:
        """By the name of its field."""
        skill = {"category": "hard_skill", "subCategory": "Languages", "name": {"en": "Rust"}}
        wrong: list[tuple[ProfileSectionName, dict[str, Any], str]] = [
            ("skills", {**skill, "proficiencyLevel": 4.5}, "Proficiency Level: Enter a whole"),
            ("skills", {**skill, "metadata": {"displayOrder": -1}}, "Display Order: Enter a"),
            (
                "projects",
                {"timeline": {"startDate": "2026-01"}, "metadata": {"priorityScore": 1000}},
                "Priority Score: Enter a whole number from 0 to 999.",
            ),
        ]
        for section, item, expected in wrong:
            with self.subTest(expected=expected):
                self.assertTrue(_refusal(section, item).startswith(expected))
        self.assertNotIn("proficiencyLevel", validate_section_item_payload("skills", skill))

    def test_an_entry_says_what_is_wrong_with_its_dates(self) -> None:
        """In words, without the names of the stored fields."""
        for timeline, expected in (
            ({}, checks.START_HINT),
            ({"startDate": "2026-13"}, checks.START_HINT),
            ({"startDate": "2026-01", "endDate": "soon"}, checks.END_HINT),
            ({"startDate": "2026-01", "endDate": "2025-12"}, checks.PERIOD_HINT),
            ({"startDate": "2026-01", "courseworkEndDate": "2026"}, checks.COURSEWORK_HINT),
            ({"startDate": "2026-01", "courseworkEndDate": "2025-01"}, checks.PERIOD_HINT),
        ):
            with self.subTest(timeline=timeline):
                self.assertEqual(_refusal("education", {"timeline": timeline}), expected)
        for dates in ([], [""], ["2026"], "soon"):
            with self.subTest(dates=dates):
                self.assertEqual(
                    _refusal("achievements", {"dateIssued": dates}), checks.ISSUED_HINT
                )
