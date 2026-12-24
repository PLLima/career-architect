"""A country is chosen from one list, and written in one way."""

from __future__ import annotations

import json
import unittest
from pathlib import Path
from typing import Any

from pydantic import ValidationError

from src.api.http_errors import format_validation_error
from src.api.profile_schemas import validate_section_item_payload
from src.api.schemas import GenerateRequest, SaveDocumentRequest
from src.utils.countries import (
    COUNTRY_HINT,
    check_country_names,
    check_job_country,
    country_name,
    find_country,
)
from src.utils.country_names import COUNTRY_ALIASES, COUNTRY_NAMES

ROOT = Path(__file__).resolve().parents[1]
FRANCE = {"en": "France", "fr": "France", "pt-br": "França"}


def _studies(country: Any) -> dict[str, Any]:
    return {
        "timeline": {"startDate": "2025-09"},
        "degree": {"en": "MSc"},
        "institution": {"en": "Example University"},
        "country": country,
    }


class CountriesTest(unittest.TestCase):
    """The list, and every place that takes a country."""

    def test_the_interface_has_the_same_list(self) -> None:
        """Both stacks understand the same names."""
        listed = json.loads(
            (ROOT / "frontend/src/utils/countryNames.json").read_text(encoding="utf-8")
        )
        self.assertEqual(listed["names"], {k: list(v) for k, v in COUNTRY_NAMES.items()})
        self.assertEqual(listed["aliases"], {k: list(v) for k, v in COUNTRY_ALIASES.items()})

    def test_every_name_means_one_country(self) -> None:
        """No name of one country is taken for another one."""
        for code, names in COUNTRY_NAMES.items():
            for name in (code, *names, *COUNTRY_ALIASES.get(code, ())):
                with self.subTest(name=name):
                    self.assertTrue(name.strip())
                    self.assertEqual(find_country(name), code)

    def test_the_names_people_write_are_understood(self) -> None:
        """Other names, another case, no accents, and the city in front."""
        for text, expected in (
            ("uk", "United Kingdom"),
            ("U.S.A.", "United States"),
            ("BRESIL", "Brazil"),
            ("Paris, France", "France"),
            ("France (Remote)", "France"),
            ("Cote d'Ivoire", "Ivory Coast"),
        ):
            with self.subTest(text=text):
                self.assertEqual(country_name(text), expected)
        self.assertEqual(country_name(" Remote "), "Remote")

    def test_studies_have_their_country_in_every_language(self) -> None:
        """From any language, or none at all; anything else is refused."""
        for given in ({"en": "France"}, {"fr": "FRANCE"}, {"en": "Gaul", "pt-br": "França"}):
            with self.subTest(given=given):
                self.assertEqual(check_country_names(given), FRANCE)
                self.assertEqual(
                    validate_section_item_payload("education", _studies(given))["country"], FRANCE
                )
        self.assertEqual(check_country_names({"en": " "}), {})
        with self.assertRaises(ValidationError) as caught:
            validate_section_item_payload("education", _studies({"en": "Atlantis"}))
        self.assertEqual(format_validation_error(caught.exception), COUNTRY_HINT)

    def test_a_new_document_needs_a_country_of_the_list(self) -> None:
        """One that exists keeps what was typed, so that it can still be published."""
        self.assertEqual(check_job_country("unknown-country"), "unknown-country")
        self.assertEqual(GenerateRequest(country="UK").country, "United Kingdom")
        with self.assertRaisesRegex(ValidationError, COUNTRY_HINT):
            GenerateRequest(country="Atlantis")
        saved = {"latex_code": "x", "artifact_id": "a", "document_type": "resume"}
        for typed, stored in (("Allemagne", "Germany"), ("Atlantis", "Atlantis")):
            request = SaveDocumentRequest.model_validate({**saved, "country": typed})
            self.assertEqual(request.country, stored)
