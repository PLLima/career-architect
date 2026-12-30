"""What postings say about their terms: workplace, contract, hours, pay, start and length."""

from __future__ import annotations

import unittest
from typing import Any, Final

from src.utils.job_terms import (
    AT_ONCE,
    NO_TERMS,
    JobTerms,
    Months,
    Pay,
    contracts_in,
    hours_in,
    starts_in,
    terms_in,
    terms_in_lines,
    workplace_in,
)

# A sentence of a posting, and what it says that a job pays: from, to, currency, period.
_PAID: Final[dict[str, tuple[float, float, str, str]]] = {
    "The base salary range is $120,000 - $165,000 per year.": (120_000, 165_000, "USD", "year"),
    "Salary: £45k–£60k": (45_000, 60_000, "GBP", "year"),
    "Compensation: USD 95,000 to 130,000 annually": (95_000, 130_000, "USD", "year"),
    "Pay: $18.50/hour": (18.5, 18.5, "USD", "hour"),
    "Hourly pay between $22 and $31 per hour": (22, 31, "USD", "hour"),
    "Gratification : 1 200 € brut par mois": (1_200, 1_200, "EUR", "month"),
    "Salaire : entre 38 000 € et 45 000 € par an": (38_000, 45_000, "EUR", "year"),
    "Rémunération : 12,50 € de l'heure": (12.5, 12.5, "EUR", "hour"),
    "Gehalt: 2.800 – 3.400 € brutto pro Monat": (2_800, 3_400, "EUR", "month"),
    "Vergütung: 15,50 € pro Stunde": (15.5, 15.5, "EUR", "hour"),
    "Salário: R$ 3.500,00 por mês": (3_500, 3_500, "BRL", "month"),
    "Salario: MXN 18,000 mensuales": (18_000, 18_000, "MXN", "month"),
    "Freelance, day rate €400/day": (400, 400, "EUR", "day"),
    "A weekly stipend of $2,100 is paid, per week": (2_100, 2_100, "USD", "week"),
    "We raised $20M last year. Salary: $90,000 per year": (90_000, 90_000, "USD", "year"),
    # Without a period, an amount that only fits one.
    "Salary: €1,400": (1_400, 1_400, "EUR", "month"),
    "Salary: €52,000": (52_000, 52_000, "EUR", "year"),
    # A range says more than the bonus or the amount before it.
    "Salary: $80,000 per year. Pay range: $75,000 - $95,000 per year": (
        75_000, 95_000, "USD", "year",
    ),
}  # fmt: skip
_NOT_PAID: Final = (
    "We raised $20 million to change how salaries are paid.",
    "A learning budget of €1,000 per year on top of your salary.",
    "Our customers paid $3 billion in revenue.",
    "Salary: competitive.",
    "The pay is 100 % performance based.",
    "A referral bonus of $5,000 is paid per year.",
    # Nobody earns that much in an hour, or so little in a year.
    "Salary: $90,000 per hour",
    "Salary: $300 per year",
    # In rupees, what the number is for cannot be told.
    "Salary: ₹9,000",
)
_STARTS: Final = {
    "Start date: September 2027": "2027-09",
    "Starting in January or February 2027": "2027-01",
    "Début : mars 2027": "2027-03",
    "À partir du 1er avril 2027": "2027-04",
    "Beginn: 01.10.2027": "2027-10",
    "Início em 02/2027": "2027-02",
    "The role starts 2027-06-15": "2027-06",
    "Start: Summer 2027": "2027-06",
    "Eintritt ab sofort": AT_ONCE,
    "Start date: as soon as possible": AT_ONCE,
    "Dès que possible": AT_ONCE,
    "Applications close in March 2027.": "",
    "Founded in May 2021.": "",
}
_LASTS: Final = {
    "Internship of 6 months": (6, 6),
    "Stage de 4 à 6 mois": (4, 6),
    "Contract: 12-month fixed term": (12, 12),
    "Praktikum, Dauer: 3-6 Monate": (3, 6),
    "A 10-12 week internship": (2, 3),
    "Alternance de 2 ans": (24, 24),
    "Estágio, duração: 1 ano": (12, 12),
    "You have 6 months of experience from an internship.": None,
    "Probation period of 6 months for this contract": None,
    "Our contract with the city was signed 90 years ago": None,
}
_EXPERIENCE: Final = {
    "At least 3 years of experience in sales": 3,
    "5+ years of professional experience": 5,
    "Minimum two years' experience": 2,
    "Vous avez 2 à 4 ans d'expérience": 2,
    "Mindestens drei Jahre Berufserfahrung": 3,
    "Experiência de 2 anos na área": 2,
    "No experience needed": 0,
    "Débutant accepté": 0,
    "Quereinsteiger willkommen": 0,
    "With our 25 years of experience, we lead the market.": None,
    "The company is 10 years old.": None,
    "We look for experience.": None,
}
_WORKPLACES: Final = {
    "This role is fully remote.": "remote",
    "Work from anywhere in the world.": "remote",
    "Télétravail total": "remote",
    "100 % Home-Office": "remote",
    "Trabalho remoto": "remote",
    "Three days a week in the office": "hybrid",
    "2 jours de télétravail": "hybrid",
    "Mobiles Arbeiten ist möglich": "hybrid",
    "Remote work two days per week from home, hybrid role; remote position on request": "hybrid",
    "This position is on-site.": "on_site",
    "Five days a week in our office": "on_site",
    "You build hybrid cloud systems.": None,
    "Remote sensing of forests": None,
    "Our remote teams are friendly.": None,
}
_CONTRACTS: Final[dict[str, tuple[str, ...]]] = {
    "Contrat : CDI, temps plein": ("permanent",),
    "Unbefristeter Vertrag": ("permanent",),
    "CDD de 6 mois": ("fixed_term",),
    "Maternity cover": ("fixed_term",),
    "Seasonal work": ("temporary",),
    "Mission d'intérim": ("temporary",),
    "On a freelance basis": ("freelance",),
    "CDI ou CDD": ("permanent", "fixed_term"),
    # That is about the company, and not about one job.
    "We offer CDI, CDD and seasonal jobs": (),
    "A contract like every other.": (),
}


class TextTest(unittest.TestCase):
    """What a whole text says."""

    def _check(self, name: str, expected: dict[str, Any]) -> None:
        for text, value in expected.items():
            with self.subTest(text):
                self.assertEqual(getattr(terms_in(text), name), value)

    def test_pay(self) -> None:
        """With its period and its currency, in the ways that people write amounts."""
        self._check(
            "pay",
            {
                text: Pay.model_validate(
                    {"least": least, "most": most, "currency": currency, "per": per}
                )
                for text, (least, most, currency, per) in _PAID.items()
            },
        )

    def test_amounts_that_are_no_pay(self) -> None:
        """Nor any that nobody could be paid."""
        self._check("pay", dict.fromkeys(_NOT_PAID))

    def test_the_beginning(self) -> None:
        """A month, or at once. Other days of a text are not taken for it."""
        self._check("starts", _STARTS)

    def test_the_length(self) -> None:
        """In months, and never the years that a person or a company has behind them."""
        self._check(
            "lasts",
            {
                text: span and Months(least=span[0], most=span[1])
                for text, span in _LASTS.items()
            },
        )

    def test_the_experience(self) -> None:
        """What is asked for at least, and 0 only when a text says that none is needed."""
        self._check("experience", _EXPERIENCE)

    def test_the_workplace(self) -> None:
        """Hybrid when a text names both, and nothing for a word that means something else."""
        self._check("workplace", _WORKPLACES)

    def test_contract_and_hours(self) -> None:
        """In several languages."""
        self._check("contracts", _CONTRACTS)
        self._check(
            "hours",
            {
                "Temps plein": ("full_time",),
                "Voll- oder Teilzeit": ("full_time", "part_time"),
                "Full-time or part-time": ("full_time", "part_time"),
                "All the time": (),
            },
        )

    def test_a_text_that_says_nothing(self) -> None:
        """Everything stays open."""
        self.assertEqual(terms_in("You like people. We like you."), NO_TERMS)


class LineTest(unittest.TestCase):
    """What a title and the labels of a list say."""

    def test_labels(self) -> None:
        """One word is enough there."""
        self.assertEqual(workplace_in("Remote - Europe"), "remote")
        self.assertEqual(workplace_in("Hybrid"), "hybrid")
        self.assertEqual(workplace_in("OnSite"), "on_site")
        self.assertIsNone(workplace_in("Remote Sensing Engineer"))
        self.assertEqual(contracts_in("Employee-Regular"), ("permanent",))
        self.assertEqual(contracts_in("FixedTerm"), ("fixed_term",))
        self.assertEqual(hours_in("FullTime"), ("full_time",))
        self.assertEqual(hours_in("PART_TIME"), ("part_time",))
        self.assertEqual(starts_in("Stage - Data - mars 2027"), "2027-03")
        self.assertEqual(starts_in("Data Analyst"), "")

    def test_the_title_comes_before_the_labels(self) -> None:
        """And a text only fills what both leave open."""
        lines = terms_in_lines("Nurse (part-time), 6 months", ("", "Full-time", "Remote"))
        self.assertEqual(lines.hours, ("part_time",))
        self.assertEqual(lines.workplace, "remote")
        self.assertEqual(lines.lasts, Months(least=6, most=6))
        text = JobTerms(workplace="on_site", hours=("full_time",), starts="2027-03", experience=0)
        whole = lines.filled_from(text)
        self.assertEqual((whole.hours, whole.workplace), (("part_time",), "remote"))
        self.assertEqual((whole.starts, whole.experience), ("2027-03", 0))


if __name__ == "__main__":
    unittest.main()
