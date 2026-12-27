"""Tests for the claims of a resume's summary: each needs a source of the right kind."""

from __future__ import annotations

import unittest

from src.utils.fact_checks import shortening_problem
from src.utils.summary_facts import FactSources

OWN = """Student building calibrated ML and C++ systems, tested on 4,000+ rows.
Engineer at Acme Systems, Paris, 2024-01. Two years of tutoring. 2 years of experience in C++.
Machine Learning, Python. Lives in Brazil. Degree expected in 2027-06."""
ASKED = """Quant Analyst internship at Vexillo Capital. 5 years of experience with Rust and
Kubernetes. Starts in September 2027, for 6 months. Context: 3 teams of 40 people.
Who we look for
- Motivated people who know Python"""


class SummaryFactsTest(unittest.TestCase):
    """The posting says what is asked for, and never what the person did."""

    def _claim(self, text: str, language: str = "en") -> str:
        return FactSources(OWN, ASKED, language).unsupported(text)

    def test_what_the_person_did_and_looks_for_is_supported(self) -> None:
        """Own facts anywhere; the posting's facts where the person says what they seek."""
        for text in (
            "Engineer of **calibrated** ML systems, tested on 4,000+ rows.",
            "Builds C++ tools at Acme Systems. I am Brazilian.",
            "C++ engineer with 2 years of experience in Python.",
            "Seeking a 6-month Quant Analyst internship at Vexillo Capital from September 2027.",
            "ML engineer looking for a role with Rust and Kubernetes.",
            "Available for 6 months from Sept 2027, with experience in Python.",
            # The posting opens a line with this word, which makes it no name.
            "Motivated engineer of ML systems.",
            "Python engineer of ML systems.",
        ):
            with self.subTest(text=text):
                self.assertEqual(self._claim(text), "")

    def test_what_only_the_posting_says_is_no_experience(self) -> None:
        """A tool, a number or a company of the posting does not become the person's own."""
        for text, claim in (
            ("Engineer skilled in Rust.", "Rust"),
            ("Seeking an internship, with experience in Kubernetes.", "Kubernetes"),
            ("Built trading tools with Vexillo Capital.", "Vexillo"),
            ("Led 40 people.", "40"),
            ("Engineer with 5 years of experience.", "5"),
            ("Rust engineer of calibrated systems.", "Rust"),
            ("Engineer of ML systems. **Rust** specialist.", "Rust"),
        ):
            with self.subTest(text=text):
                self.assertEqual(self._claim(text), claim)

    def test_what_nobody_says_is_refused_everywhere(self) -> None:
        """Also in the part of a sentence about what the person looks for."""
        for text, claim in (
            ("Seeking an internship at Initech.", "Initech"),
            ("Available from March 2027.", "March"),
            ("Seeking a 9-month internship.", "9"),
            ("Expert in Python.", "Expert"),
            ("Student of Machine Learning with 4 years of experience.", "4"),
        ):
            with self.subTest(text=text):
                self.assertEqual(self._claim(text).lower(), claim.lower())

    def test_years_of_experience_need_their_own_sentence(self) -> None:
        """A 4 somewhere in the profile is no "4 years of experience"."""
        sources = FactSources("Team of 4. Python.", "")
        self.assertIn("4 years of exp", sources.unsupported("4 years of experience in Python."))
        self.assertIn("4 years", sources.unsupported("Experience of 4 years in Python."))
        self.assertEqual(FactSources("4 years of Python").unsupported("4 years of experience."), "")

    def test_a_start_date_is_the_one_that_is_asked_for(self) -> None:
        """The person's past has other months in it; a month alone may be a verb."""
        self.assertEqual(self._claim("Seeking a role from June 2027."), "June")
        self.assertEqual(self._claim("Degree expected in June 2027."), "")
        self.assertEqual(self._claim("I may start with Python."), "")
        dated = FactSources("Python", "Start: 01/07/2027 or 2027-08")
        self.assertEqual(dated.unsupported("Available from July or August 2027."), "")
        self.assertEqual(dated.unsupported("Available from June 2027."), "June")

    def test_french_and_portuguese_say_it_their_way(self) -> None:
        """The words that open and close a wish are those of the language."""
        for language, text, claim in (
            ("fr", "Recherche un stage de 6 mois chez Vexillo Capital dès septembre 2027.", ""),
            ("fr", "Ingénieure expérimentée en Rust.", "Rust"),
            ("fr", "Disponible à partir de juin 2027.", "juin"),
            ("fr", "Recherche un stage, avec une solide maîtrise de Kubernetes.", "Kubernetes"),
            ("pt-br", "Busco um estágio na Vexillo Capital a partir de setembro de 2027.", ""),
            ("pt-br", "Experiência com Kubernetes.", "Kubernetes"),
            ("de", "Seeking a role at Vexillo Capital.", ""),
        ):
            with self.subTest(text=text):
                self.assertEqual(self._claim(text, language), claim)

    def test_the_sentences_with_a_source_can_stay(self) -> None:
        """For a profile that has no summary of its own to fall back on."""
        sources = FactSources(OWN, ASKED)
        text = "Builds C++ tools. Skilled in Rust. Tested on 4,000+ rows."
        self.assertEqual(sources.supported_part(text), "Builds C++ tools. Tested on 4,000+ rows.")


class ShorteningTest(unittest.TestCase):
    """A shortened detail says less, never something else."""

    DETAIL = "Co-developed a **LightGBM** model, cutting errors by 12% and latency by 30 ms."

    def test_leaving_words_out_is_fine(self) -> None:
        """Small words may change, and the numbers stay with their tool."""
        for shorter in (
            "Co-developed a **LightGBM** model, cutting errors by 12%.",
            "Co-developed a LightGBM model that cut errors by 12%",
        ):
            with self.subTest(shorter=shorter):
                self.assertEqual(shortening_problem(self.DETAIL, shorter), "")

    def test_changes_of_the_facts_are_refused(self) -> None:
        """Each reason is told apart, for the log and for this test."""
        for shorter, problem in (
            (f"{self.DETAIL} Really.", "is not shorter"),
            ("Co-developed a LightGBM model for trading, 12% better.", "added a word"),
            ("Co-developed a LightGBM model, cutting errors by 13%.", "added a number"),
            ("Co-developed a LightGBM model, cutting errors to 12%.", "changed what a number says"),
            ("Led and co-developed a LightGBM model.", "changed a claim"),
            ("Developed a LightGBM model, cutting errors by 12%.", "dropped a limit"),
            ("Co-developed a model, by 12% on LightGBM.", "changed the order of its facts"),
            ("Co-developed a LightGBM model, latency by 30 ms.", "changed the order of its facts"),
        ):
            with self.subTest(shorter=shorter):
                self.assertEqual(shortening_problem(self.DETAIL, shorter), problem)
        limited = "Reached nearly 90% accuracy, without any labeled data."
        self.assertEqual(
            shortening_problem(limited, "Reached 90% accuracy."), "dropped a limit"
        )


if __name__ == "__main__":
    unittest.main()
