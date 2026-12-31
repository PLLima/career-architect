"""The names of companies as people know them, and the group that a name belongs to."""

from __future__ import annotations

import unittest

from src.utils.capitals import in_small_letters, is_shouted
from src.utils.company_names import (
    GROUPS_FILE,
    CompanyNames,
    company_key,
    is_company,
    tidy_company,
)
from src.utils.job_sources import EMPLOYERS


class TidyNameTest(unittest.TestCase):
    """What a list says, and what a card shows."""

    def _shows(self, examples: dict[str, str]) -> None:
        for said, shown in examples.items():
            with self.subTest(said):
                self.assertEqual(tidy_company(said), shown)

    def test_what_is_no_company(self) -> None:
        """Lists have counts, buttons and labels in the place of a name."""
        for said in (
            "121 offres", "1 offre d'emploi", "12 open positions", "3 Stellenangebote", "45件",
            "See all jobs", "Voir toutes les offres", "Entreprise confidentielle", "Confidential",
            "7 vagas", "-", "'", "",
        ):  # fmt: skip
            with self.subTest(said):
                self.assertFalse(is_company(said))
                self.assertEqual(tidy_company(said), "")

    def test_numbers_that_belong_to_a_name(self) -> None:
        """Some companies have a number in their name."""
        for name in ("3M", "1Password", "23andMe", "42dot", "Studio 54"):
            with self.subTest(name):
                self.assertEqual(tidy_company(name), name)

    def test_signs_that_do_not_belong_to_it(self) -> None:
        """Signs around a name go, and those inside of it stay."""
        self._shows(
            {
                "Châteauform'": "Châteauform",
                " « Acme Robotics » ": "Acme Robotics",
                "Acme Robotics -": "Acme Robotics",
                "McDonald's": "McDonald's",
                "L'Oréal": "L'Oréal",
                "Yahoo!": "Yahoo!",
                "Acme (Robotics": "Acme Robotics",
                "Route France_Délégation IDFN": "Route France - Délégation IDFN",
                "Schiffs- und Yachtwerft Nord": "Schiffs- und Yachtwerft Nord",
            }
        )

    def test_what_is_about_its_jobs(self) -> None:
        """The kinds of contract and the word for careers are not a part of the company."""
        self._shows(
            {
                "Acme - CDD/Stage/Alternance": "Acme",
                "Acme Robotics – Careers": "Acme Robotics",
                "Acme Robotics | Recrutement": "Acme Robotics",
                "Praktikum & Werkstudenten - Acme": "Acme",
                "Stage - Alternance": "Stage - Alternance",
            }
        )

    def test_its_legal_form(self) -> None:
        """The legal form goes, but not a word that only looks like one."""
        self._shows(
            {
                "Acme Robotics SAS": "Acme Robotics",
                "Acme Robotics S.A.": "Acme Robotics",
                "Acme Robotics GmbH & Co. KG": "Acme Robotics",
                "Acme Robotics, Inc.": "Acme Robotics",
                "Acme Robotics Pvt. Ltd.": "Acme Robotics",
                "Visa": "Visa",
                "Casa": "Casa",
            }
        )

    def test_capitals(self) -> None:
        """Names in capitals or small letters only, with short forms as they are."""
        self._shows(
            {
                "SOCIETE GENERALE": "Société Générale",
                "AGENCE FRANCAISE DE DEVELOPPEMENT": "Agence Française de Développement",
                "caisse des dÉpÔts et consignations": "Caisse des Dépôts et Consignations",
                "COMPAGNIE DU PONT ROYAL": "Compagnie du Pont Royal",
                "JD SPORTS": "JD Sports",
                "RAZEL-BEC": "Razel-Bec",
                "LA DETECTION ELECTRONIQUE FRANCAISE": "La Détection Électronique Française",
                "AMF (AUTORITE DES MARCHES FINANCIERS)": "AMF (Autorité des Marchés Financiers)",
                "acme robotics": "Acme Robotics",
                "monday.com": "monday.com",
                "SNCF": "SNCF",
                # Five letters alone can be a short form that nobody here knows.
                "INRAE": "INRAE",
                "VINCI ENERGIES": "Vinci Energies",
                "NECネッツエスアイ株式会社": "NECネッツエスアイ株式会社",
            }
        )

    def test_a_name_stays_as_it_is(self) -> None:
        """The catalog has them as they are written: only a legal form goes from the end."""
        names = [source.employer for source in EMPLOYERS if source.employer]
        changed = [name for name in names if not name.startswith(tidy_company(name))]
        self.assertLess(len(changed), 10, changed)
        lost = [name for name in names if not tidy_company(name)]
        self.assertEqual(lost, [])


class ShownTogetherTest(unittest.TestCase):
    """Names that are worked out together with those of the other jobs."""

    def test_one_company_in_several_spellings(self) -> None:
        """All of them have one name, the best written one."""
        ways = ["ARPEGE LOGICIELS", "Arpège Logiciels", "Arpège-Logiciels", "Arpège Logiciels SA"]
        names = CompanyNames(ways)
        self.assertEqual({names.shown(way) for way in ways}, {"Arpège Logiciels"})
        self.assertEqual({names.group(way) for way in ways}, {"Arpège Logiciels"})

    def test_a_name_without_its_spaces(self) -> None:
        """"Spiebatignolles" is no company of its own."""
        names = CompanyNames(["Spiebatignolles"])
        self.assertEqual(names.shown("Spiebatignolles"), "SPIE batignolles")
        # Another company than "SPIE", which begins like it.
        self.assertEqual(names.group("Spiebatignolles"), "SPIE batignolles")

    def test_branches_regions_and_lines_of_business(self) -> None:
        """They belong to the company whose name they begin with."""
        groups = {
            "Crédit Agricole": [
                "Credit Agricole Nord Midi-Pyrenees", "Crédit Agricole Loire Haute-Loire",
                "Crédit Agricole d'Ille et Vilaine", "Crédit Agricole Assurances",
                "CREDIT AGRICOLE DU LANGUEDOC",
            ],
            "Vinci": [
                "Vinci Concessions", "VINCI Energies - Activité Nucléaire",
                "Vinci Construction France - Direction Opérationnelle Ouvrages Fonctionnels Neufs",
                "Vinci Construction Division Route France_Délégation IDFN",
                "VINCI ENERGIES FRANCE INFRAS SUD-OUEST ANTILLES GUYANE",
                "VCSP ROUTE FRANCE - Grand Est", "VEF Industrie Loire Rhône",
            ],
            "Veolia": [
                "VEOLIA EAU", "VEOLIA ENVIRONNEMENT", "Veolia Assainissement et Maintenance",
            ],
            "Eurovia": ["EUROVIA Délégation Centre - Est", "EUROVIA Délégation Centre - Ouest"],
            "Groupe ADP": ["GROUPE ADP", "Groupe ADP - Aéroport de Paris"],
            "Ortec Group": ["SOM - Ortec Group", "Sonovision - Ortec Group"],
            "Société Générale": ["SG", "SOCIETE GENERALE", "Société Générale Private Banking"],
        }  # fmt: skip
        names = CompanyNames([name for members in groups.values() for name in members])
        for group, members in groups.items():
            for member in members:
                with self.subTest(member):
                    self.assertEqual(names.group(member), group)

    def test_a_company_that_nobody_wrote_down(self) -> None:
        """The other names of a list say that one is the beginning of another."""
        names = CompanyNames(
            ["Zorglab", "ZORGLAB Ingénierie", "Zorglab France", "Zorglab (Lyon)", "Zorglab Kids"]
        )
        for part in ("ZORGLAB Ingénierie", "Zorglab France", "Zorglab (Lyon)"):
            self.assertEqual(names.group(part), "Zorglab")
        # Nobody knows whether this is the same company.
        self.assertEqual(names.group("Zorglab Kids"), "Zorglab Kids")

    def test_companies_that_only_begin_alike(self) -> None:
        """An ordinary first word, a place or an own company say nothing."""
        every = [
            "Centre Hospitalier de Lyon", "Centre Hospitalier de Nantes", "Banque de France",
            "Banque de Bretagne", "Air France", "Air Caraïbes", "Paris Games", "Paris Musées",
            "Siemens", "Siemens Energy", "Renault", "Renault Trucks", "Emirates", "Emirates NBD",
            "A24", "A24 Group", "Honda (North America)",
        ]  # fmt: skip
        names = CompanyNames(every)
        groups = {name: names.group(name) for name in every}
        self.assertEqual(groups.pop("Honda (North America)"), "Honda")
        self.assertEqual(len(set(groups.values())), len(groups), groups)

    def test_a_text_that_is_no_name_has_no_group(self) -> None:
        """Such a job is shown without a company."""
        names = CompanyNames(["121 offres", "Acme"])
        self.assertEqual((names.shown("121 offres"), names.group("121 offres")), ("", ""))
        self.assertEqual(names.shown("Never seen"), "Never seen")

    def test_the_file_of_the_groups(self) -> None:
        """Every line is a name, and no beginning is there twice."""
        lines = GROUPS_FILE.read_text(encoding="utf-8").splitlines()
        named = [line.split(" | ") for line in lines if line and not line.startswith("#")]
        keys = [company_key(one.lstrip("=")) for names in named for one in names]
        self.assertGreater(len(named), 250)
        self.assertEqual(sorted({key for key in keys if keys.count(key) > 1}), [])


class CapitalsTest(unittest.TestCase):
    """Texts in capitals only."""

    def test_what_is_shouted(self) -> None:
        """Short forms alone are not."""
        for text, expected in {
            "INGENIEUR LOGICIEL": True, "RATP DEV": False, "Data ENGINEER": False,
            "DATA": False, "株式会社": False, "": False,
        }.items():  # fmt: skip
            with self.subTest(text):
                self.assertEqual(is_shouted(text), expected)

    def test_small_letters(self) -> None:
        """Small words, endings in brackets and short forms are written as usual."""
        for shouted, written in {
            "OFICIAL DE TERAPIA OCUPACIONAL": "Oficial de Terapia Ocupacional",
            "MECANICO(A) DE MANUTENCAO SR": "Mecanico(a) de Manutencao Sr",
            "TRAITEMENT DU SIGNAL SUR FPGA": "Traitement du Signal sur FPGA",
            "INFIRMIER A DOMICILE": "Infirmier a Domicile",
            "TEAM A": "Team A",
            "CHARGEE D'INVESTISSEMENT": "Chargée d'Investissement",
            "OIL PRODUCTS": "Oil Products",
        }.items():
            with self.subTest(shouted):
                self.assertEqual(in_small_letters(shouted), written)


if __name__ == "__main__":
    unittest.main()
