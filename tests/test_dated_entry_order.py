"""
Tests for the order of dated entries: the latest first, and entries with the same
date in the order of their English titles, the same in every language.
"""

import unittest

from src.utils.data_sanitizer import (
    compact_professional_data_for_llm,
    sanitize_professional_data,
)


class TestOneOrderInEveryLanguage(unittest.TestCase):
    """Entries with the same dates are listed in one order, whatever the language."""

    @staticmethod
    def _profile() -> dict:
        def project(entry_id: str, titles: tuple[str, str, str]) -> dict:
            return {
                "_id": entry_id,
                "name": dict(zip(("en", "fr", "pt-br"), titles)),
                "timeline": {"startDate": "2025-11", "endDate": "2025-11"},
            }

        def award(entry_id: str, titles: tuple[str, str, str]) -> dict:
            return {
                "_id": entry_id,
                "event": dict(zip(("en", "fr", "pt-br"), titles)),
                "dateIssued": ["2024-06"],
            }

        return {
            "projects": [
                project("p-station", ("Weather Station", "Abri météo", "Estação meteorológica")),
                project("p-rover", ("Lunar Rover", "Rover lunaire", "Rover lunar")),
                {
                    **project("p-new", ("Zeta", "Zeta", "Zeta")),
                    "timeline": {"startDate": "2026-01"},
                },
            ],
            "achievements": [
                award("a-wings", ("Wings Cup", "Coupe des ailes", "Copa das Asas")),
                award("a-bridge", ("Bridge Prize", "Prix du pont", "Prêmio da Ponte")),
            ],
            "interests": ["not a dict", {"name": {"en": "Chess"}}],
        }

    def test_the_english_titles_break_ties_before_translations_are_removed(self) -> None:
        """French and Portuguese sort as English does; the ongoing project comes first."""
        for language in ("en", "fr", "pt-br"):
            with self.subTest(language=language):
                data = sanitize_professional_data(
                    self._profile(), "master_cv", target_language=language
                )
                self.assertEqual(
                    [entry["_id"] for entry in data["projects"]],
                    ["p-new", "p-rover", "p-station"],
                )
                self.assertEqual(
                    [entry["_id"] for entry in data["achievements"]], ["a-bridge", "a-wings"]
                )
                compact = compact_professional_data_for_llm(data, "master_cv")
                self.assertEqual(
                    [entry["event"] for entry in compact["achievements"]],
                    [award["event"][language] for award in data["achievements"]],
                )

    def test_a_section_with_odd_entries_is_left_as_it_is(self) -> None:
        """Only lists of entries are reordered."""
        data = sanitize_professional_data(self._profile(), "master_cv")
        self.assertEqual(data["interests"][0], "not a dict")


if __name__ == "__main__":
    unittest.main()
