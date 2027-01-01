"""The titles of jobs without what is shown next to them."""

from __future__ import annotations

import unittest

from src.utils.job_titles import short_title, without_genders


class ShortTitleTest(unittest.TestCase):
    """What a list says, and what a card shows."""

    def _shows(
        self, examples: dict[str, str], places: tuple[str, ...] = (), company: str = "Acme"
    ) -> None:
        for said, shown in examples.items():
            with self.subTest(said):
                self.assertEqual(short_title(said, (company,), places), shown)

    def test_everything_at_once(self) -> None:
        """The kind of job, the level of study, the place, the company and "H/F"."""
        self._shows(
            {
                "Stage DevOps - Docker, Kubernetes et CI/CD (niveau bac +3/4) - La Defense,"
                " Ile de France, France - ACME": "DevOps - Docker, Kubernetes et CI/CD",
                "Stage - Ingénieur /e Développement C# / React - Défense & Sécurité - Paris H/F":
                    "Ingénieur/e Développement C# / React - Défense & Sécurité",
                "Stage Logiciel Conception d'Un Outil d'Interface H/F":
                    "Logiciel Conception d'un Outil d'Interface",
            },
            places=("Paris",),
        )  # fmt: skip

    def test_words_for_men_and_women(self) -> None:
        """They say nothing about the job. The endings of its words stay."""
        self._shows(
            {
                "Data Engineer H/F": "Data Engineer",
                "Data Engineer (m/w/d)": "Data Engineer",
                "Data Engineer (all genders)": "Data Engineer",
                "Data Engineer F/H/X+": "Data Engineer",
                "Koch (mwd)": "Koch",
                "Verkäufer (m/w/d), Teilzeit": "Verkäufer",
                "Ingénieur(e) Systèmes H/F": "Ingénieur(e) Systèmes",
                "Ingénieur·e Systèmes F/H": "Ingénieur·e Systèmes",
                "Mitarbeiter:in Labor (w/m/d)": "Mitarbeiter:in Labor",
                "Agent d'entretien polyvalent (H/F).": "Agent d'entretien polyvalent",
            }
        )
        self.assertEqual(without_genders("Data Engineer A/B Testing"), "Data Engineer A/B Testing")

    def test_the_kind_of_job(self) -> None:
        """It is shown next to the title, in whatever language and place the title names it."""
        self._shows(
            {
                "[STAGE] AI Engineer": "AI Engineer",
                "Stage de Fin d'Études (PFE) - Assistant Chargé de Projet":
                    "Assistant Chargé de Projet",
                "Stage 6 mois Data Analyst": "Data Analyst",
                "Software Engineer Intern": "Software Engineer",
                "Research Intern (PhD), AI Safety": "Research Intern, AI Safety",
                "Werkstudent Embedded Systems (m/w/d)": "Embedded Systems",
                "Internship or Graduate, FPGA Engineering": "FPGA Engineering",
                "Stagiair(e) Passenger Services": "Passenger Services",
                "Working Student - Data Platform": "Data Platform",
            }
        )  # fmt: skip

    def test_a_title_keeps_its_meaning(self) -> None:
        """Too little would be left, or the word belongs to something else."""
        for title in (
            "Marketing Intern", "Stage de découverte IA appliquée", "Stage Manager",
            "Jovem Aprendiz", "Duales Studium Informatik oder Ausbildung Fachinformatiker",
            "Stage ou alternance Data Engineer", "Early-stage Investor", "Koch",
            "(Associate) Director, Legal", "Senior Analyst - II", "Head of Security (CISO) - SaaS",
            "Vesihuolto- ja hulevesisuunnittelija",
        ):  # fmt: skip
            with self.subTest(title):
                self.assertEqual(short_title(title, ("Acme",)), title)

    def test_places_that_are_shown(self) -> None:
        """A place in the same region goes. Any other one is news, and stays."""
        self._shows(
            {
                "Data Engineer - Toulouse": "Data Engineer",
                "Data Engineer | Colomiers, France": "Data Engineer",
                "Data Engineer (Occitanie)": "Data Engineer",
                "Data Engineer - Lyon": "Data Engineer - Lyon",
                "Director Marketing, Magic: The Gathering France":
                    "Director Marketing, Magic: The Gathering France",
            },
            places=("Toulouse",),
        )  # fmt: skip
        self._shows(
            {
                "Dental Hygienist | Austin, TX": "Dental Hygienist",
                "Nurse, Night Shift, Austin": "Nurse, Night Shift",
                "Data Engineer (Remote)": "Data Engineer",
            },
            places=("Austin, TX", "Remote"),
        )
        self._shows({"Développeur Java - Biot": "Développeur Java"}, places=("Biot",))
        self._shows(
            {"Ingénieur Test - Le Plessis-Robinson/Rungis": "Ingénieur Test"},
            places=("Le-Plessis-Robinson",),
        )

    def test_the_company_and_its_parts(self) -> None:
        """Its name goes from the end, and is a part of a program in front."""
        self._shows(
            {
                "AI Engineer - Acme Data & AI": "AI Engineer",
                "Data Engineer (Acme)": "Data Engineer",
                "Acme Fellows Program, AI Safety": "Acme Fellows Program, AI Safety",
            }
        )

    def test_time_and_references(self) -> None:
        """A length and a month are shown. A year alone is not, so it stays."""
        self._shows(
            {
                "Stage Assistant Marketing - Janvier 2027 - 6 mois": "Assistant Marketing",
                "Summer 2027 Software Engineering Internship": "Software Engineering",
                "PFE 2027 - Optimiser la Performance": "Optimiser la Performance (2027)",
                "Full Stack Engineer - A26378": "Full Stack Engineer",
                "Project Manager (Réf.: LU492)": "Project Manager",
                "Accountant (6-Month Contract)": "Accountant",
                "Pilot, 3 weeks balanced roster": "Pilot, 3 weeks balanced roster",
            }
        )

    def test_capitals(self) -> None:
        """A title in capitals is written as usual, and a short form stays."""
        self._shows(
            {
                "STAGE - DEVELOPPEMENT BRIQUES SUR FPGA H/F": "Développement Briques sur FPGA",
                "VERKÄUFERIN (M/W/D)": "Verkäuferin",
                "STAGE - Assistant data manager": "Assistant data manager",
                "issuance growth lead": "Issuance growth lead",
                "EPC本部 副本部長": "EPC本部 副本部長",
            }
        )

    def test_a_title_that_stands_alone(self) -> None:
        """An application shows no kind of job next to it, so the title says it."""
        for said, shown in {
            "Stage - Data Engineer - Toulouse H/F": "Stage - Data Engineer",
            "Software Engineer Intern - Acme": "Software Engineer Intern",
            "Praktikum Marketing (m/w/d)": "Praktikum Marketing",
        }.items():
            with self.subTest(said):
                named = short_title(said, ("Acme",), ("Toulouse",), with_kind=True)
                self.assertEqual(named, shown)

    def test_quotes_and_repeated_phrases(self) -> None:
        """Outer quotes, repeated trailing/leading phrases, and glued tails are removed."""
        self._shows(
            {
                'stage "Développement d\'une solution Moving Target Defense pour une plateforme'
                ' Kubernetes" F/H':
                    "Développement d'une solution Moving Target Defense pour une plateforme"
                    " Kubernetes",
                "Offre de Stage : « Développement d’un système embarqué « wearable » pour le"
                " retour sensoriel » - de 4 à 6 mois (H/F)":
                    "Développement d’un système embarqué « wearable » pour le retour sensoriel",
                "2027 Data Center Engineering Operations Technician Intern,"
                " Data Center Engineering Operations":
                    "2027 Data Center Engineering Operations Technician",
                "Senior Channel Marketing Specialist, Channel Marketing":
                    "Senior Channel Marketing Specialist",
                "Software Development Engineer, AWS ElastiCache, ElastiCache":
                    "Software Development Engineer, AWS ElastiCache",
                "Compliance - Compliance Marketing Review - Associate":
                    "Compliance Marketing Review - Associate",
                "Stagiaire PMO Data/ IA Factory F/H Nanterre, Ile-de-France, France"
                " Nanterre, Ile-de-France, France ENGINEERING / DESIGN":
                    "PMO Data/ IA Factory",
                'Ingénieur IA : modèles "System One" / "Jev" (F/H)':
                    'Ingénieur IA: modèles "System One" / "Jev"',
                "C++, C - Lead Developer": "C++, C - Lead Developer",
            },
            places=("Nanterre, Ile-de-France, France",),
        )
        self.assertEqual(
            short_title(
                'stage "Développement plateforme Kubernetes" F/H',
                ("Acme",),
                ("Paris",),
                with_kind=True,
            ),
            "Stage Développement plateforme Kubernetes",
        )
        self.assertEqual(
            short_title(
                "2027 Data Center Engineering Operations Technician Intern,"
                " Data Center Engineering Operations",
                ("Acme",),
                ("Paris, FRA",),
                with_kind=True,
            ),
            "2027 Data Center Engineering Operations Technician Intern",
        )

    def test_nothing_to_read(self) -> None:
        """Whatever a list has as a title comes back."""
        for title in ("", "-", "H/F", "2027", "()"):
            with self.subTest(title):
                self.assertEqual(short_title(title), title)


if __name__ == "__main__":
    unittest.main()
