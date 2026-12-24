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
