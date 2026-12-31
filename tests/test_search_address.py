"""The address of a search at a site."""

from __future__ import annotations

import unittest

from src.utils.search_address import filled, joined_by_hyphens, leaves_open


class SearchAddressTest(unittest.TestCase):
    """What is looked for is a value in an address, and nothing else."""

    def test_the_ways_to_write_words(self) -> None:
        """Encoded, joined by hyphens, or with plus signs."""
        words = {"words": "Chef de projet", "place": "Île-de-France"}
        for form, address in {
            "https://a.example/jobs?q={words}&l={place}":
                "https://a.example/jobs?q=Chef+de+projet&l=%C3%8Ele-de-France",
            "https://a.example/{words-}/jobs": "https://a.example/chef-de-projet/jobs",
            "https://a.example/{words}": "https://a.example/Chef%20de%20projet",
            "https://a.example/{words+}": "https://a.example/Chef+de+projet",
            "https://a.example/jobs#q={words}": "https://a.example/jobs#q=Chef%20de%20projet",
        }.items():  # fmt: skip
            with self.subTest(form=form):
                self.assertEqual(filled(form, words), address)

    def test_a_part_without_a_value_is_left_out(self) -> None:
        """Many sites find nothing for an empty place."""
        form = "https://a.example/jobs?sort=new&q={words}&l={place}#in={place}"
        self.assertEqual(filled(form, {}), "https://a.example/jobs?sort=new")
        self.assertEqual(filled("https://a.example/?q={words}", {}), "https://a.example/")

    def test_words_cannot_change_where_an_address_leads(self) -> None:
        """Neither to another site nor to another question."""
        words = {"words": "../..//b.example?x=1&y=2#z"}
        for form in ("https://a.example/{words}/", "https://a.example/?q={words}"):
            with self.subTest(form=form):
                address = filled(form, words)
                self.assertTrue(address.startswith("https://a.example/"), address)
                self.assertNotIn("&y", address)
                self.assertNotIn("#", address)
                self.assertNotIn("//b", address)

    def test_other_alphabets(self) -> None:
        """They have no accents to lose."""
        self.assertEqual(joined_by_hyphens("Élève-ingénieur / BTP"), "eleve-ingenieur-btp")
        self.assertEqual(joined_by_hyphens("数据 分析"), "数据-分析")

    def test_what_a_form_leaves_open(self) -> None:
        """By name, however it is to be written."""
        self.assertEqual(leaves_open("/{words-}/{place}?q={words}"), {"words", "place"})


if __name__ == "__main__":
    unittest.main()
