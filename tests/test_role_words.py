"""Which job titles are for similar work, in the three languages of the app."""

from __future__ import annotations

import unittest

from src.utils.role_words import is_similar_role, role_words


class RoleWordsTest(unittest.TestCase):
    """The level and the contract are not the work."""

    def test_only_words_about_the_work_are_left(self) -> None:
        """Accents, plurals, "H/F" and the kind of contract make no difference."""
        for role, words in (
            ("Stage - Data Scientist H/F", {"data"}),
            ("Ingénieur Systèmes Embarqués", {"systeme", "embarque"}),
            ("Embedded Software Engineer (m/f/d)", {"embedded", "software"}),
            ("Estágio em Ciência de Dados", {"ciencia", "dado"}),
            ("AI Research Intern, 6 months", {"ai", "research"}),
            ("C++ Developer", {"c++"}),
            ("Off-cycle Internship", set()),
            ("", set()),
        ):
            with self.subTest(role):
                self.assertEqual(role_words(role), words)

    def test_similar_roles_share_a_word_about_the_work(self) -> None:
        """"Engineer" alone is none. Two titles that say nothing are only alike when equal."""
        for one, other, expected in (
            ("Software Engineer", "Embedded Software Intern", True),
            ("Ingénieur Système", "Ingénieur Systèmes Embarqués", True),
            ("Data Engineer", "Mechanical Engineer", False),
            ("C++ Developer", "C# Developer", False),
            ("Intern", "Engineer", False),
            ("Intern", " intern ", True),
            ("", "", True),
            ("", "Data Engineer", False),
        ):
            with self.subTest((one, other)):
                self.assertEqual(is_similar_role(one, other), expected)
                self.assertEqual(is_similar_role(other, one), expected)


if __name__ == "__main__":
    unittest.main()
