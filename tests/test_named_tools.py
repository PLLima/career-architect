"""Tools of a posting that are found by their name, without look-alikes."""

from __future__ import annotations

import unittest

from src.utils.named_tools import is_in_text, is_listed, is_on_line, spellings_of


class NamedToolsTest(unittest.TestCase):
    """A tool counts under its whole name, and in a sentence only when written as one."""

    def test_a_tool_is_not_found_in_another_one(self) -> None:
        """Names that are the start or a part of another name."""
        for tool, other in (
            ("Java", "JavaScript"), ("C", "C++"), ("C", "C#"), ("C++", "C"), ("R", "Rust"),
            ("Go", "Google Cloud"), ("SQL", "NoSQL"), ("Git", "GitHub"), (".NET", "Internet"),
            ("React", "Reactive Streams"), ("C", "Objective-C"), ("R", "R&D"),
        ):  # fmt: skip
            with self.subTest(tool=tool, other=other):
                self.assertFalse(is_listed(tool, [other]))
                self.assertFalse(is_in_text(tool, f"We worked with {other} every day."))
                self.assertFalse(is_on_line(tool, f"Experience with {other}"))

    def test_a_tool_is_found_however_it_is_written(self) -> None:
        """Versions, abbreviations, brackets, plurals, accents and alternatives."""
        for tool, name in (
            ("Python 3", "Python"), ("Python", "Python 3.12"), ("C++17", "C++"),
            ("React.js", "React"), ("Amazon Web Services (AWS)", "AWS"), ("REST APIs", "REST API"),
            ("C/C++", "C++"), ("POWER BI", "Power BI"), ("Jira (Atlassian)", "Jira"),
            ("Hydrodynamique", "hydrodynamique"), ("SQL", "SQL (PostgreSQL)"), ("R", "R"),
        ):  # fmt: skip
            with self.subTest(tool=tool, name=name):
                self.assertTrue(is_listed(tool, [name]))
                self.assertTrue(is_in_text(tool, f"Built it with {name}, then tested it."))

    def test_an_ordinary_word_is_no_tool(self) -> None:
        """Many tools are words, too; in a text they have to be written as a name."""
        for tool, text in (
            ("Excel", "I excel at chess."),
            ("Excel", "Excel at everything you do."),
            ("Go", "Wrote the plan to go to market."),
            ("Go", "Ran it. Go to the site."),
            ("Rust", "Removed rust from the hull."),
            ("Spark", "Meant to spark interest."),
            ("Agile", "An agile player."),
            ("go", "I go there daily."),
        ):
            with self.subTest(tool=tool, text=text):
                self.assertFalse(is_in_text(tool, text))
        for tool, text in (
            ("Excel", "Kept the books in Excel."),
            ("Go", "A server in Go, with tests."),
            ("Rust", "Wrote it in Rust."),
            ("statistics", "Taught statistics to beginners."),
            ("Machine Learning", "Applied machine learning to energy."),
            ("MATLAB", "MATLAB models of a wing."),
            ("Docker", "Docker images for every test."),
            ("Python", "Python Chess Engine\nPlays alone."),
            ("Statistics", "Taught statistics to beginners."),
        ):
            with self.subTest(tool=tool, text=text):
                self.assertTrue(is_in_text(tool, text))

    def test_half_of_a_name_is_only_a_name_when_it_looks_like_one(self) -> None:
        """ "C/C++" is either; "A/B testing" is neither A nor B."""
        self.assertEqual(spellings_of("C/C++")[:3], ["C/C++", "C", "C++"])
        self.assertNotIn("A", spellings_of("A/B testing"))
        self.assertFalse(is_listed("A/B testing", ["Vitamin A"]))
        self.assertIn("ISO 26262", spellings_of("ISO 26262"))
        self.assertNotIn("ISO", spellings_of("ISO 26262"))


if __name__ == "__main__":
    unittest.main()
