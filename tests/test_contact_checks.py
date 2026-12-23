"""Emails, phone numbers and links are checked however they reach the Career Database."""

from __future__ import annotations

import json
import time
import unittest
from collections.abc import Callable
from pathlib import Path
from typing import Any

from pydantic import ValidationError

from src.api.http_errors import format_validation_error
from src.api.profile_schemas import (
    LINK_FIELDS,
    ProfessionalCoreUpdateRequest,
    validate_section_item_payload,
)
from src.utils import contact_checks as checks

EXAMPLES = json.loads(
    (Path(__file__).with_name("contact_examples.json")).read_text(encoding="utf-8")
)
CHECKS: dict[str, Callable[[str], str]] = {
    "email": checks.check_email,
    "phone": checks.check_phone,
    "link": checks.check_link,
    "picture": checks.check_picture_link,
    "website": checks.check_website,
    "linkedin": checks.check_linkedin,
    "github": checks.check_github,
}


def _core(**contact: str) -> dict[str, Any]:
    return {"name": "Ada", "contact": {"email": "ada@example.com", **contact}}


def _entry(section: str) -> dict[str, Any]:
    dates: dict[str, Any] = (
        {"dateIssued": ["2026-01"]}
        if section == "achievements"
        else {"timeline": {"startDate": "2026-01"}}
    )
    return dates


class ContactChecksTest(unittest.TestCase):
    """The rules themselves, on the examples the interface is tested with too."""

    def test_the_examples_cover_every_check(self) -> None:
        """A new check needs examples, so both sides stay alike."""
        self.assertEqual(set(EXAMPLES), set(CHECKS))

    def test_valid_values_are_stored_in_one_form(self) -> None:
        """What is stored stays the same when it is checked again."""
        for kind, check in CHECKS.items():
            for typed, stored in EXAMPLES[kind]["valid"]:
                with self.subTest(kind=kind, typed=typed):
                    self.assertEqual(check(typed), stored)
                    self.assertEqual(check(stored), stored)

    def test_other_values_are_refused_with_what_to_enter(self) -> None:
        """Every message names an example of what is expected."""
        for kind, check in CHECKS.items():
            for typed in EXAMPLES[kind]["invalid"]:
                with self.subTest(kind=kind, typed=typed), self.assertRaisesRegex(
                    ValueError, r"^Enter .+, such as .+\.$"
                ):
                    check(typed)

    def test_long_values_are_refused_quickly(self) -> None:
        """No text makes a check hang, and none is stored without an end."""
        started = time.monotonic()
        for check in CHECKS.values():
            for text in ("a" * 50_000, "a." * 25_000, "a-" * 25_000, "https://" + "a.b/" * 9_000):
                with self.assertRaises(ValueError):
                    check(text)
        self.assertLess(time.monotonic() - started, 5)


class CheckedProfileTest(unittest.TestCase):
    """What the API takes for the profile and its entries."""

    def test_profile_core_refuses_each_wrong_address(self) -> None:
        """The message says what to enter, without names of fields or of error types."""
        wrong = {
            "email": checks.EMAIL_HINT,
            "phone": checks.PHONE_HINT,
            "website": checks.LINK_HINT,
            "linkedin": checks.LINKEDIN_HINT,
            "github": checks.GITHUB_HINT,
        }
        for field, hint in wrong.items():
            with self.subTest(field=field), self.assertRaises(ValidationError) as caught:
                ProfessionalCoreUpdateRequest.model_validate(_core(**{field: "not one!"}))
            self.assertEqual(format_validation_error(caught.exception), hint)
        with self.assertRaises(ValidationError) as caught:
            ProfessionalCoreUpdateRequest.model_validate(_core(email=" "))
        self.assertEqual(
            format_validation_error(caught.exception), "Enter your email address."
        )
        with self.assertRaises(ValidationError) as caught:
            ProfessionalCoreUpdateRequest.model_validate(
                {**_core(), "metadata": {"profilePicturePath": "ProfilePhoto.jpg"}}
            )
        self.assertEqual(format_validation_error(caught.exception), checks.PICTURE_HINT)

    def test_everything_but_the_email_is_optional(self) -> None:
        """A profile without a phone number stores none."""
        contact = ProfessionalCoreUpdateRequest.model_validate(_core(phone=" ")).contact
        self.assertIsNone(contact.phone)
        self.assertEqual((contact.website, contact.linkedin, contact.github), ("", "", ""))

    def test_entries_store_a_link_that_opens(self) -> None:
        """The website uses an entry's link as it is, so it keeps its `https://`."""
        for section, field in LINK_FIELDS.items():
            with self.subTest(section=section):
                item = validate_section_item_payload(
                    section, {**_entry(section), field: " example.com/a "}
                )
                self.assertEqual(item[field], "https://example.com/a")
                self.assertEqual(validate_section_item_payload(section, _entry(section))[field], "")
                with self.assertRaises(ValidationError) as caught:
                    validate_section_item_payload(
                        section, {**_entry(section), field: "javascript:alert(1)"}
                    )
                self.assertEqual(format_validation_error(caught.exception), checks.LINK_HINT)

    def test_other_errors_still_say_where_they_are(self) -> None:
        """A wrong date names its field, without the validator's own words."""
        with self.assertRaises(ValidationError) as caught:
            validate_section_item_payload("projects", {"timeline": {"startDate": "2026"}})
        self.assertEqual(
            format_validation_error(caught.exception),
            "timeline.startDate: Invalid YearMonth '2026'; expected YYYY-MM.",
        )


if __name__ == "__main__":
    unittest.main()
