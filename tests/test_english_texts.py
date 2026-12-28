"""Job postings in one standard form, and translations that keep the facts."""

from __future__ import annotations

import unittest
from typing import Any

from src.utils.english_texts import EnglishTexts, basis_of, is_english, write_in_english
from tests.shared_fixtures import JsonStubAgent

PROFILE = {"name": "Ada Lovelace", "contact": {"email": "ada@example.com"}}


def _write(
    answer: dict[str, Any], posting: str = "", texts: dict[str, str] | None = None
) -> tuple[EnglishTexts, JsonStubAgent]:
    agent = JsonStubAgent(answer)
    written, _ = write_in_english(
        posting, texts or {}, professional_data=PROFILE, provider="ollama", agent=agent
    )
    return written, agent


class IsEnglishTest(unittest.TestCase):
    """What is offered for translation."""

    def test_sentences_are_told_apart(self) -> None:
        """In any language the postings of Europe are written in."""
        for text in (
            "Quel stage recherchez-vous ?",
            "Un stage de césure de 5 à 6 mois à partir de juillet 2027.",
            "Por que você quer esta vaga?",
            "¿Por qué quiere trabajar con nosotros en el equipo de datos?",
            "Warum möchten Sie bei uns arbeiten? Ich bin Ingenieurin.",
            "Perché vuole lavorare con noi? Il ruolo è nella sede di Milano.",
            "データ分析の仕事です",
        ):
            with self.subTest(text):
                self.assertFalse(is_english(text))

    def test_names_do_not_make_a_text_foreign(self) -> None:
        """Nor do a list of tools and an empty text."""
        for text in (
            "",
            "Python, C++, Rust",
            "They met me at the Forum CentraleSupélec in Paris, Porte de Versailles.",
            "I asked the Direction de la Recherche for the results of my test.",
        ):
            with self.subTest(text):
                self.assertTrue(is_english(text))


class BasisTest(unittest.TestCase):
    """Which changes of a posting make its standard form out of date."""

    def test_only_what_can_be_seen_counts(self) -> None:
        """Not how lines end, nor white space at the ends of the text and of its lines."""
        text = "Build engines.\n\n  In Paris."
        for same in (
            f"\n {text}\t\n\n",
            text.replace("\n", "\r\n"),
            text.replace("\n", "\r"),
            text.replace(".\n", ". \u00a0\n"),
        ):
            with self.subTest(same):
                self.assertEqual(basis_of(same), basis_of(text))
        for other in ("Build engines. In Paris.", text.lower(), text.replace("\n\n", "\n"), ""):
            with self.subTest(other):
                self.assertNotEqual(basis_of(other), basis_of(text))


class StandardFormTest(unittest.TestCase):
    """The parts of a posting."""

    POSTING = "Stage de six mois à Paris, début le 01/09/2027, 1 400 € par mois. Python exigé."

    def test_the_facts_are_sorted_into_parts(self) -> None:
        """Bullet signs, empty lines and repetitions go; other notations of a number stay."""
        written, agent = _write(
            {
                "brief": {
                    "summary": "A 6-month internship in Paris.",
                    "conditions": ["- Starts on September 1, 2027", "€1,400 per month", " ", None],
                    "tools": ["Python", "Python"],
                    "unknown": ["?"],
                    "other": 5,
                }
            },
            self.POSTING,
        )
        self.assertIn(self.POSTING, agent.prompt)
        self.assertNotIn("OTHER TEXTS", agent.prompt)
        self.assertEqual(
            written.brief,
            {
                "summary": ["A 6-month internship in Paris."],
                "tools": ["Python"],
                "conditions": ["Starts on September 1, 2027", "€1,400 per month"],
            },
        )
        self.assertEqual(written.left_out, [])

    def test_an_invented_number_is_left_out_and_said(self) -> None:
        """The rest of the posting is kept."""
        written, _ = _write(
            {"brief": {"requirements": ["Python", "3 years of experience"]}}, self.POSTING
        )
        self.assertEqual(written.brief, {"requirements": ["Python"]})
        self.assertEqual(len(written.left_out), 1)
        self.assertIn("“3 years of experience”", written.left_out[0])

    def test_a_list_of_jobs_is_named_and_not_copied(self) -> None:
        """The notes of a handout can hold hundreds of jobs that nobody applied for."""
        quote = "[Page: https://a.example/jobs]\n[List of 3 jobs, all read]\n- Buyer\n[End of page]"
        _, agent = _write({"brief": {"summary": ["Notes."]}}, f"My notes\n\n{quote}")
        self.assertIn("My notes\n\n[Page: https://a.example/jobs]", agent.prompt)
        self.assertIn("[List of 3 jobs, all read]\n[End of page]", agent.prompt)
        self.assertNotIn("Buyer", agent.prompt)

    def test_an_answer_without_the_posting_is_an_error(self) -> None:
        """It would look finished otherwise."""
        answers: list[dict[str, Any]] = [{}, {"brief": []}, {"brief": {"summary": ["99 people"]}}]
        for answer in answers:
            with self.subTest(answer), self.assertRaisesRegex(ValueError, "empty answer"):
                _write(answer, self.POSTING)


class TranslationTest(unittest.TestCase):
    """The company summary, the answers and the notes."""

    def test_a_translation_keeps_its_numbers(self) -> None:
        """One that loses, changes or adds a number is not used, and neither is a missing one."""
        texts = {
            "kept": "Un stage de cinq à 6 mois.",
            "changed": "J'ai 3 ans d'expérience avec une équipe internationale à Paris et à Lyon.",
            "lost": "Le 2 mars.",
            "missing": "Bonjour.",
            "untranslated": "Pourquoi voulez-vous ce poste ?",
        }
        written, agent = _write(
            {
                "texts": {
                    "kept": "An internship of 5 to 6 months.",
                    "changed": "I have 5 years of experience.",
                    "lost": "In March.",
                    "untranslated": "Pourquoi vous voulez ce poste ?",
                }
            },
            texts=texts,
        )
        self.assertNotIn("JOB POSTING", agent.prompt)
        self.assertEqual(written.texts, {"kept": "An internship of 5 to 6 months."})
        self.assertEqual(len(written.left_out), 4)
        start = "“J'ai 3 ans d'expérience avec une équipe internationale à…”"
        self.assertIn(start, written.left_out[0])

    def test_nothing_to_write_asks_no_model(self) -> None:
        """It costs nothing."""
        written, agent = _write({}, " ")
        self.assertEqual((written, agent.calls), (EnglishTexts(), []))


if __name__ == "__main__":
    unittest.main()
