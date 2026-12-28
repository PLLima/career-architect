"""Tests for telling the posting of a job from another page. Every text here is invented."""

import unittest

from src.utils.posting_signs import looks_like_posting

SITE = "https://acme.example"
PROSE = "We build engines for small rockets, and we look for people who like to measure things."


class TestPostingSigns(unittest.TestCase):
    """What a posting says about itself, and other pages do not."""

    def test_the_parts_of_a_posting(self) -> None:
        """Its tasks and its profile, in the languages of the app and a few more."""
        for tasks, profile in (
            ("Responsibilities", "Minimum Qualifications:"),
            ("What you'll do", "What we’re looking for"),
            ("## About the role", "Your profile"),
            ("Missions principales", "Profil recherché"),
            ("Description du poste", "Compétences requises"),
            ("Deine Aufgaben:", "Dein Profil"),
            ("Responsabilidades", "Requisitos"),
            ("DESCRIÇÃO DA VAGA", "Qualificações"),
        ):
            with self.subTest(tasks=tasks):
                text = f"Test Engineer\n\n{tasks}\n\n{PROSE}\n\n{profile}\n\n- {PROSE}"
                self.assertTrue(looks_like_posting(text, f"{SITE}/a"))
                self.assertFalse(looks_like_posting(text.replace(profile, ""), f"{SITE}/a"))

    def test_the_facts_of_a_posting(self) -> None:
        """One of them is enough, on a line of its own."""
        for fact in (
            "Job ID: 4200", "Requisition Number 7", "Employment type", "Contract Type: Internship",
            "Posted on December 1, 2026", "Réf. 2026-42", "Type de contrat : Stage", "Full-time",
            "Publiée le 1 décembre", "Application deadline: January 31", "Vollzeit", "* CDI",
        ):  # fmt: skip
            with self.subTest(fact=fact):
                self.assertTrue(looks_like_posting(f"{PROSE}\n{fact}\n{PROSE}", f"{SITE}/a"))
                self.assertFalse(looks_like_posting(f"{PROSE} {fact}, {PROSE}", f"{SITE}/a"))

    def test_an_address_that_names_a_job(self) -> None:
        """It needs one more sign, except at a job system, whose addresses are known."""
        for sign in ("Apply now", "Postuler maintenant", "Benefits", "Your background"):
            with self.subTest(sign=sign):
                text = f"{PROSE}\n{sign}"
                self.assertTrue(looks_like_posting(text, f"{SITE}/jobs/42"))
                self.assertFalse(looks_like_posting(text, f"{SITE}/careers/students"))
        self.assertFalse(looks_like_posting(PROSE, f"{SITE}/jobs/42"))
        self.assertTrue(looks_like_posting(PROSE, "https://acme.teamtailor.com/jobs/42-raketter"))

    def test_pages_about_something_else(self) -> None:
        """Working at a company, what a team built, and nothing at all."""
        for text in (
            f"Internships at Acme\n\n{PROSE}\n\nWhat we offer\n\n{PROSE}\n\nApply now",
            f"Our mission\n\n{PROSE}\n\nOur story\n\n{PROSE}",
            f"Rocket Simulator\n\n{PROSE}\n\nInstallation\n\npip install rocket",
            "",
        ):
            with self.subTest(text=text[:20]):
                self.assertFalse(looks_like_posting(text, f"{SITE}/careers/students"))


if __name__ == "__main__":
    unittest.main()
