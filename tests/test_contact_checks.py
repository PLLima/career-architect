"""Emails, phone numbers and links are checked however they reach the Career Database."""

from __future__ import annotations

import json
import time
import unittest
from collections.abc import Callable
from pathlib import Path
from typing import Any, ClassVar

from pydantic import ValidationError

from src.api.http_errors import format_validation_error
from src.api.profile_schemas import (
    LINK_FIELDS,
    ProfessionalCoreUpdateRequest,
    ProfileSectionName,
    validate_section_item_payload,
)
from src.utils import contact_checks as checks
from src.utils.career_intake import IntakeEntryDraft, parse_and_normalize_intake_draft
from src.utils.link_sources import KnownLinks
from tests.shared_fixtures import smallest_entry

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
ENGINE = "https://github.com/ada/engine"


def _core(**contact: str) -> dict[str, Any]:
    return {"name": "Ada", "contact": {"email": "ada@example.com", **contact}}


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
        """A profile without a phone number, website or social links stores none."""
        contact = ProfessionalCoreUpdateRequest.model_validate(
            _core(phone=" ", website=" ", linkedin=" ", github=" ")
        ).contact
        self.assertIsNone(contact.phone)
        self.assertIsNone(contact.website)
        self.assertIsNone(contact.linkedin)
        self.assertIsNone(contact.github)
        minimal = ProfessionalCoreUpdateRequest.model_validate(_core()).contact
        self.assertEqual(
            (minimal.phone, minimal.website, minimal.linkedin, minimal.github),
            (None, None, None, None),
        )

    def test_entries_store_a_link_that_opens(self) -> None:
        """The website uses an entry's link as it is, so it keeps its `https://`."""
        for section, field in LINK_FIELDS.items():
            with self.subTest(section=section):
                item = validate_section_item_payload(
                    section, {**smallest_entry(section), field: " example.com/a "}
                )
                self.assertEqual(item[field], "https://example.com/a")
                without = validate_section_item_payload(section, smallest_entry(section))
                self.assertEqual(without[field], "")
                with self.assertRaises(ValidationError) as caught:
                    validate_section_item_payload(
                        section, {**smallest_entry(section), field: "javascript:alert(1)"}
                    )
                self.assertEqual(format_validation_error(caught.exception), checks.LINK_HINT)

    def test_other_errors_still_say_where_they_are(self) -> None:
        """An error of the format names its field, without the validator's own words."""
        with self.assertRaises(ValidationError) as caught:
            validate_section_item_payload("projects", {"timeline": {"startDate": 2026}})
        self.assertEqual(
            format_validation_error(caught.exception),
            "timeline.startDate: Input should be a valid string",
        )


class KnownLinksTest(unittest.TestCase):
    """Which links the candidate's own text and profile name."""

    TEXT = (
        f"My [engine]({ENGINE}), see also www.hack-nation.ai/2025?team=1. "
        "Cloned from https://github.com/ada/tool.git (https://en.example.org/Ada_(name)). "
        "Write to jane.doe@airbus.example! [https://a.example/x](https://a.example/y)"
    )

    def test_links_of_the_text_are_known(self) -> None:
        """Whatever surrounds them, with or without what makes no difference."""
        known = KnownLinks(self.TEXT)
        for link in (
            ENGINE,
            f"{ENGINE}/",
            "http://www.github.com/ada/tool",
            "https://hack-nation.ai/2025?team=1",
            "https://hack-nation.ai/2025",
            "https://hack-nation.ai",
            "https://en.example.org/Ada_(name)",
            "https://www.airbus.example/",
            "https://a.example/x",
            "https://a.example/y",
        ):
            self.assertIn(link, known, link)

    def test_links_that_only_look_alike_are_not(self) -> None:
        """Another page, another query, a longer name, and the start page of a shared site."""
        known = KnownLinks(self.TEXT)
        for link in (
            f"{ENGINE}-pro",
            "https://github.com/ada/eng",
            "https://github.com/ada",
            "https://github.com",
            "https://hack-nation.ai/2025?team=2",
            "https://hack-nation.ai/2026",
            "https://airbus.example.com",
            "https://example.com",
        ):
            self.assertNotIn(link, known, link)
        self.assertNotIn(ENGINE, KnownLinks())

    def test_links_of_the_profile_are_known(self) -> None:
        """An achievement may take the link of the project that won it."""
        known = KnownLinks(
            "",
            {
                "contact": {"github": "github.com/ada", "phone": None},
                "projects": [{"url": ENGINE}, {"url": None}, "broken"],
                "education": None,
            },
        )
        self.assertIn(ENGINE, known)
        self.assertIn("https://github.com/ada", known)
        self.assertNotIn("https://github.com/bob", known)

    def test_a_long_text_is_read_quickly(self) -> None:
        """Long attachments do not hold up a draft."""
        started = time.monotonic()
        KnownLinks("a.b-c. " * 60_000 + "a" * 200_000 + "." * 200_000)
        self.assertLess(time.monotonic() - started, 5)


class DraftedLinksTest(unittest.TestCase):
    """A model's link reaches an entry only when the candidate's text or profile names it."""

    STORED: ClassVar[dict[str, Any]] = {
        "_id": "p1",
        "url": "https://old.example/engine",
        "timeline": {"startDate": "2025-01"},
        "name": {"en": "Engine"},
    }

    def _draft(
        self,
        link: str,
        *,
        text: str = "",
        section: ProfileSectionName = "projects",
        stored: dict[str, Any] | None = None,
    ) -> IntakeEntryDraft:
        entry: dict[str, Any] = {
            "section": section,
            "item": {**smallest_entry(section), LINK_FIELDS[section]: link},
        }
        if stored is not None:
            entry |= {"action": "update", "item_id": stored["_id"]}
        drafts = parse_and_normalize_intake_draft(
            json.dumps({"entries": [entry]}),
            existing_skills=[],
            profile={section: [stored]} if stored else {},
            source_text=text,
        )
        self.assertEqual(len(drafts), 1)
        return drafts[0]

    def test_a_link_of_the_notes_is_kept(self) -> None:
        """It gets its `https://` when the notes leave it out."""
        draft = self._draft("github.com/ada/engine", text="The code is at github.com/ada/engine.")
        self.assertEqual((draft.item["url"], draft.left_out_link), (ENGINE, ""))

    def test_a_link_the_model_made_up_is_left_out_and_shown(self) -> None:
        """In every section that has a link."""
        for section, field in LINK_FIELDS.items():
            with self.subTest(section=section):
                draft = self._draft(ENGINE, text="I built an engine.", section=section)
                self.assertEqual((draft.item[field], draft.left_out_link), ("", ENGINE))

    def test_something_that_is_no_link_does_not_lose_the_draft(self) -> None:
        """The rest of the paid answer stays, and the text is shown, cut when very long."""
        draft = self._draft("not provided", text="I built an engine.")
        self.assertEqual((draft.item["url"], draft.left_out_link), ("", "not provided"))
        self.assertEqual(len(self._draft("x " * 5_000).left_out_link), checks.MAX_LINK_CHARS)

    def test_an_update_keeps_the_stored_link_instead_of_a_made_up_one(self) -> None:
        """Only a link of the notes replaces it."""
        made_up = self._draft(ENGINE, text="Update the engine.", stored=self.STORED)
        self.assertEqual(
            (made_up.item["url"], made_up.left_out_link), (self.STORED["url"], ENGINE)
        )
        given = self._draft(ENGINE, text=f"It moved to {ENGINE}", stored=self.STORED)
        self.assertEqual((given.item["url"], given.left_out_link), (ENGINE, ""))
        untouched = self._draft("", text="Update the engine.", stored=self.STORED)
        self.assertEqual(
            (untouched.item["url"], untouched.left_out_link), (self.STORED["url"], "")
        )

    def test_a_wrong_stored_link_does_not_stop_an_update(self) -> None:
        """An entry saved before links were checked can still be changed."""
        broken = {**self.STORED, "url": "my site"}
        draft = self._draft("", text="Update the engine.", stored=broken)
        self.assertEqual((draft.item["url"], draft.left_out_link), ("", "my site"))
        draft = self._draft(ENGINE, text="Update the engine.", stored=broken)
        self.assertEqual((draft.item["url"], draft.left_out_link), ("", ENGINE))


if __name__ == "__main__":
    unittest.main()
