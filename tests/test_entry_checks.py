"""What the entries of the Career Database hold is checked however it gets there."""

from __future__ import annotations

import json
import unittest
from pathlib import Path
from typing import Any

from pydantic import ValidationError

from src.api.http_errors import format_validation_error
from src.api.profile_schemas import (
    SECTION_MODEL_MAP,
    ProfessionalCoreUpdateRequest,
    ProfileSectionName,
    validate_draft_item,
    validate_section_item_payload,
)
from src.utils import entry_checks as checks
from tests.shared_fixtures import smallest_entry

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

    def test_a_written_month_is_read_and_a_year_alone_is_not_completed(self) -> None:
        """A draft keeps what it cannot read, so that the form can ask."""
        for typed, month in [
            *EXAMPLES["readMonth"], ("2025-09-15", "2025-09"), ("2025-09-15T08:00:00Z", "2025-09")
        ]:
            with self.subTest(typed=typed):
                self.assertEqual(checks.read_month(typed), month)
        for typed in ("2025", "soon", "2025-13", "13/2025", "Mars 2025", "20259", ""):
            with self.subTest(typed=typed):
                self.assertEqual(checks.read_month(typed), typed)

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
        skill = smallest_entry("skills")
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


class TextsTest(unittest.TestCase):
    """Names, descriptions and bullets, in the languages the app knows."""

    def test_a_text_loses_what_nobody_sees(self) -> None:
        """Characters that no field shows, and that the database may refuse."""
        self.assertEqual(checks.check_line("  Data\x00 \u200bEngineer\ud83d \n at  Acme "),
                         "Data Engineer at Acme")
        self.assertEqual(checks.check_line("Rôle\u00a0: chef"), "Rôle\u00a0: chef")
        self.assertEqual(checks.check_text("One\r\nTwo\n"), "One\nTwo")
        self.assertEqual(checks.check_line(2048), "2048")
        self.assertEqual(checks.check_bullets(["One", " ", None]), ["One"])
        self.assertEqual(checks.check_bullets("One"), ["One"])

    def test_a_text_has_a_limit_and_is_text(self) -> None:
        """A whole page pasted into a title is refused, and so is anything but text."""
        self.assertEqual(checks.check_line("a" * checks.MAX_LINE_CHARS), "a" * 300)
        for check, wrong, expected in (
            (checks.check_line, "a" * 301, "Use at most 300 characters."),
            (checks.check_text, "a" * 5_001, "Use at most 5,000 characters."),
            (checks.check_bullets, ["a" * 2_001], "Use at most 2,000 characters."),
            (checks.check_bullets, ["a"] * 51, "Use at most 50 bullets."),
            (checks.check_line, {"en": "a"}, "Enter this as text."),
            (checks.check_line, True, "Enter this as text."),
            (checks.check_bullets, {"en": "a"}, "Enter this as a list of texts."),
        ):
            with self.subTest(expected=expected), self.assertRaisesRegex(ValueError, expected):
                check(wrong)

    def test_a_text_has_one_name_for_each_language(self) -> None:
        """Another way to write a language is the same one, and others are refused."""
        self.assertEqual(
            checks.check_languages(
                {"EN-us": "Chess", "pt": "Xadrez", "pt_BR": "", "fr": None}, checks.check_line
            ),
            {"en": "Chess", "pt-br": "Xadrez", "fr": ""},
        )
        self.assertEqual(
            _refusal("interests", {"title": {"de": "Schach"}}),
            "Title: Texts are in English, French, Portuguese only.",
        )
        self.assertEqual(
            _refusal("projects", {"timeline": {"startDate": "2026-01"},
                                  "briefDescription": {"fr": "a" * 5_001}}),
            "Brief Description: Use at most 5,000 characters. (French)",
        )
        self.assertEqual(
            _refusal("interests", {"title": "Chess"}), "Title: Enter this once for each language."
        )

    def test_an_entry_needs_what_it_is_known_by(self) -> None:
        """In at least one language, and in every section."""
        for section, model in SECTION_MODEL_MAP.items():
            asked = [f"Enter {what}." for what in model.REQUIRED_TEXTS.values()]
            self.assertEqual(asked, EXAMPLES["required"][section])
            entry = smallest_entry(section)
            validate_section_item_payload(section, entry)
            for field, what in model.REQUIRED_TEXTS.items():
                for empty in ({}, {"en": " ", "fr": ""}):
                    with self.subTest(section=section, field=field, empty=empty):
                        self.assertEqual(
                            _refusal(section, {**entry, field: empty}), f"Enter {what}."
                        )
        self.assertEqual(
            _refusal("skills", {**smallest_entry("skills"), "subCategory": " "}),
            "Enter the sub-category.",
        )

    def test_a_choice_is_one_of_those_offered(self) -> None:
        """Whatever is sent instead of what the forms offer."""
        skill = smallest_entry("skills")
        for written, stored in (("Soft Skill", "soft_skill"), ("hard", "hard_skill")):
            item = validate_section_item_payload("skills", {**skill, "category": written})
            self.assertEqual(item["category"], stored)
        groups = {" tools &  environments ": "Tools & Environments", "Data tools": "Data tools"}
        for written, stored in groups.items():
            item = validate_section_item_payload("skills", {**skill, "subCategory": written})
            self.assertEqual(item["subCategory"], stored)
        _refusal("skills", {**skill, "category": "Languages"})
        _refusal("education", {**smallest_entry("education"), "metadata": {"type": "Master"}})
        _refusal("focusAreas", {**smallest_entry("focusAreas"), "icon": "<svg>"})
        core = {"name": "Ada", "contact": {"email": "ada@example.com"}}
        ProfessionalCoreUpdateRequest.model_validate(core)
        for wrong in ({"name": " "}, {"metadata": {"defaultLanguage": "de"}}):
            with self.subTest(wrong=wrong), self.assertRaises(ValidationError):
                ProfessionalCoreUpdateRequest.model_validate({**core, **wrong})


class DraftsTest(unittest.TestCase):
    """What a model drafted is shown as it is, and never stored unchecked."""

    def test_a_draft_keeps_what_somebody_can_correct(self) -> None:
        """An open date stays open, instead of meaning that it goes on."""
        draft = validate_draft_item(
            "education",
            {
                "institutionUrl": "my school",
                "timeline": {"startDate": "2025", "endDate": "", "courseworkEndDate": "soon"},
                "country": {"en": "Atlantis"},
                "degree": {"en": "a" * 301},
            },
        )
        self.assertEqual(draft["institutionUrl"], "my school")
        self.assertEqual(
            draft["timeline"], {"startDate": "2025", "endDate": "", "courseworkEndDate": "soon"}
        )
        self.assertEqual(draft["country"], {"en": "Atlantis"})
        self.assertEqual((len(draft["degree"]["en"]), draft["institution"]), (301, {}))
        self.assertEqual(validate_draft_item("achievements", {})["dateIssued"], [])
        with self.assertRaises(ValidationError):
            validate_section_item_payload("education", draft)

    def test_a_draft_leaves_out_what_no_field_shows(self) -> None:
        """One wrong value does not cost the rest of the answer."""
        draft = validate_draft_item(
            "skills",
            {
                **smallest_entry("skills"),
                "proficiencyLevel": 4.5,
                "metadata": {"displayOrder": "first"},
            },
        )
        self.assertEqual(draft["name"], {"en": "Rust"})
        self.assertEqual((draft["metadata"], "proficiencyLevel" in draft),
                         ({"displayOrder": 0}, False))
        project = validate_draft_item(
            "projects",
            {
                **smallest_entry("projects"),
                "metadata": {"showOnWebsite": "maybe", "priorityScore": 7},
                "briefDescription": {"en": ["not a text"]},
                "timeline": {"startDate": ["2026-01"], "endDate": None},
            },
        )
        self.assertEqual(project["metadata"], {"showOnWebsite": True, "priorityScore": 7})
        self.assertEqual(project["briefDescription"], {})
        self.assertEqual(project["timeline"], {"startDate": "", "endDate": None})
        with self.assertRaises(ValidationError):
            validate_draft_item("projects", {"name": {"en": "Engine"}})
