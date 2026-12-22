"""
Unit tests for pre-LLM data sanitization, emphasis normalization, LLM payload
compaction, and target-language alphabetical skill/language sorting.
"""

import copy
import unittest

from src.utils.data_sanitizer import (
    compact_professional_data_for_llm,
    normalize_emphasis_markers,
    prune_non_target_languages,
    sanitize_professional_data,
)
from src.utils.skill_sorter import (
    audit_professional_skills,
    get_localized_text,
    is_soft_skill_category,
    sort_skills,
    sort_spoken_languages,
    sort_tech_stack_refs,
)


class TestDataSanitizer(unittest.TestCase):
    """Test cases for defense-in-depth professional data sanitization."""

    def setUp(self):
        self.sample_data = {
            "_id": "prof-123",
            "name": "Ada Lovelace",
            "contact": {
                "email": "contact@ada.example",
                "phone": "+33 6 00 00 00 00",
                "website": "https://pllima.com",
                "linkedin": "https://linkedin.com/in/pllima",
                "github": "https://github.com/pllima",
            },
            "location": {
                "en": "Paris Area, France",
                "fr": "Région parisienne, France",
                "pt-br": "Região de Paris, França",
            },
            "education": [
                {
                    "institution": {"en": "CentraleSupélec"},
                    "country": {"en": "France", "fr": "France", "pt-br": "França"},
                    "location": {
                        "en": "Gif-sur-Yvette, France",
                        "fr": "Gif-sur-Yvette, France",
                        "pt-br": "Gif-sur-Yvette, França",
                    },
                }
            ],
            "experiences": [
                {
                    "company": {"en": "Research Lab"},
                    "location": {
                        "en": "Gif-sur-Yvette, France",
                        "fr": "Gif-sur-Yvette, France",
                        "pt-br": "Gif-sur-Yvette, França",
                    },
                },
                {
                    "company": {"en": "UFRGS Lab"},
                    "location": {
                        "en": "Porto Alegre, Brazil",
                        "pt-br": "Porto Alegre, Brasil",
                    },
                },
            ],
        }

    def test_generalist_online_resume_strips_phone_and_generalizes_locations(self):
        """Verify public strategy removes phone without mutating source data."""
        original_snapshot = copy.deepcopy(self.sample_data)

        sanitized = sanitize_professional_data(
            self.sample_data, "generalist_online_resume"
        )

        # Source object must remain untouched
        self.assertEqual(self.sample_data, original_snapshot)
        self.assertIn("phone", self.sample_data["contact"])

        # Phone must be removed; public channels preserved
        self.assertNotIn("phone", sanitized["contact"])
        self.assertEqual(sanitized["contact"]["email"], "contact@ada.example")
        self.assertEqual(sanitized["contact"]["website"], "https://pllima.com")
        self.assertEqual(
            sanitized["contact"]["linkedin"], "https://linkedin.com/in/pllima"
        )
        self.assertEqual(sanitized["contact"]["github"], "https://github.com/pllima")

        # Header location remains metropolitan
        self.assertEqual(
            sanitized["location"],
            {
                "en": "Paris Area, France",
                "fr": "Région parisienne, France",
                "pt-br": "Região de Paris, França",
            },
        )

        # French institution locations are reduced to country level
        self.assertEqual(
            sanitized["education"][0]["location"],
            {"en": "France", "fr": "France", "pt-br": "França"},
        )
        self.assertEqual(
            sanitized["experiences"][0]["location"],
            {"en": "France", "fr": "France", "pt-br": "França"},
        )
        # Non-French locations remain intact
        self.assertEqual(
            sanitized["experiences"][1]["location"],
            {"en": "Porto Alegre, Brazil", "pt-br": "Porto Alegre, Brasil"},
        )

    def test_generalist_online_normalizes_granular_header_commune(self):
        """Verify granular commune in header location is generalized to metropolitan."""
        granular_data = copy.deepcopy(self.sample_data)
        granular_data["location"] = {
            "en": "Gif-sur-Yvette, France",
            "fr": "Gif-sur-Yvette, France",
            "pt-br": "Gif-sur-Yvette, França",
        }

        sanitized = sanitize_professional_data(
            granular_data, "generalist_online_resume"
        )

        self.assertEqual(
            sanitized["location"],
            {
                "en": "Paris Area, France",
                "fr": "Région parisienne, France",
                "pt-br": "Região de Paris, França",
            },
        )

    def test_non_public_strategies_preserve_phone_without_mutating_source(self):
        """Verify private/targeted strategies retain contact phone intact."""
        for strategy in ("master_cv", "targeted_resume", "networking_resume"):
            sanitized = sanitize_professional_data(self.sample_data, strategy)
            self.assertEqual(sanitized["contact"]["phone"], "+33 6 00 00 00 00")
            self.assertIsNot(sanitized, self.sample_data)
            self.assertIsNot(sanitized["contact"], self.sample_data["contact"])

    def test_prune_non_target_languages_retains_only_target_locale_and_schema(self):
        """Verify LocalizedString and LocalizedArray fields prune unused locales safely."""
        payload = copy.deepcopy(self.sample_data)
        payload["experiences"][0]["detailedDescription"] = {
            "en": ["Built embedded Linux pipeline."],
            "fr": ["Conception d'un pipeline Linux embarqué."],
            "pt-br": ["Projetei um pipeline Linux embarcado."],
        }
        payload["education"][0]["highlights"] = {
            "en": [],
            "fr": [],
            "pt-br": [],
        }

        pruned_fr = sanitize_professional_data(
            payload, "generalist_online_resume", target_language="fr"
        )
        self.assertNotIn("phone", pruned_fr["contact"])
        self.assertEqual(pruned_fr["contact"]["email"], "contact@ada.example")
        self.assertEqual(pruned_fr["location"], {"fr": "Région parisienne, France"})
        self.assertEqual(pruned_fr["education"][0]["location"], {"fr": "France"})
        self.assertEqual(pruned_fr["education"][0]["highlights"], {"fr": []})
        self.assertEqual(
            pruned_fr["experiences"][0]["detailedDescription"],
            {"fr": ["Conception d'un pipeline Linux embarqué."]},
        )
        self.assertEqual(
            pruned_fr["experiences"][1]["location"],
            {"en": "Porto Alegre, Brazil"},
        )

        direct = prune_non_target_languages(
            {
                "title": {"en": "Engineer", "fr": "", "pt-br": "Engenheiro"},
                "metadata": {"ongoing": True, "type": "degree"},
            },
            target_language="pt",
        )
        self.assertEqual(direct["title"], {"pt-br": "Engenheiro"})
        self.assertEqual(direct["metadata"], {"ongoing": True, "type": "degree"})

        fallback = prune_non_target_languages(
            {"title": {"en": "Engineer", "fr": "   "}},
            target_language="fr",
        )
        self.assertEqual(fallback["title"], {"en": "Engineer"})

    def test_normalize_emphasis_markers_converts_db_single_asterisk_bold(self):
        """Verify MongoDB *bold* prose spans normalize idempotently to **bold**."""
        sample = {
            "contact": {"email": "contact@ada.example", "github": "github.com/PLLima"},
            "education": [
                {
                    "resumeDescription": {
                        "en": (
                            "Grade: *9.808/10.0* (GPA 3.927/4.0). Admitted via "
                            "*(5 to 8 candidates per available spot)*."
                        )
                    }
                }
            ],
            "projects": [
                {
                    "briefDescription": {
                        "en": "Built an *XGBoost* model with **0.18266 Brier Score**."
                    }
                }
            ],
        }
        normalized = normalize_emphasis_markers(sample)
        self.assertEqual(
            normalized["education"][0]["resumeDescription"]["en"],
            "Grade: **9.808/10.0** (GPA 3.927/4.0). Admitted via "
            "**(5 to 8 candidates per available spot)**.",
        )
        self.assertEqual(
            normalized["projects"][0]["briefDescription"]["en"],
            "Built an **XGBoost** model with **0.18266 Brier Score**.",
        )
        self.assertEqual(normalize_emphasis_markers(normalized), normalized)

    def test_compact_professional_data_resolves_skills_and_scopes_one_page_fields(self):
        """Verify LLM payload compaction resolves skill ObjectIds and strips unused bloat."""
        skill_id_cpp = "6a99809a7fc8019f7155bd91"
        skill_id_soft = "6a99809a7fc8019f7155bd92"
        rich = {
            "_id": "prof-1",
            "name": "Ada Lovelace",
            "skills": [
                {
                    "_id": skill_id_cpp,
                    "category": "hard_skill",
                    "subCategory": "Languages",
                    "name": {"en": "C++"},
                    "metadata": {"displayOrder": 1},
                },
                {
                    "_id": skill_id_soft,
                    "category": "soft_skill",
                    "subCategory": "Soft Skills",
                    "name": {"en": "Teamwork"},
                },
            ],
            "education": [
                {
                    "_id": "edu-1",
                    "institution": {"en": "CentraleSupélec"},
                    "metadata": {"ongoing": True},
                    "resumeDescription": {"en": "Awarded *BRAFITEC*."},
                    "detailedDescription": {"en": ["Long archival bullet."]},
                },
                {
                    "_id": "edu-old",
                    "institution": {"en": "High School"},
                    "metadata": {"ongoing": False},
                    "resumeDescription": {"en": "Old diploma."},
                },
            ],
            "projects": [
                {
                    "_id": "proj-1",
                    "name": {"en": "3D Engine"},
                    "briefDescription": {"en": "Built in *C++*."},
                    "detailedDescription": {"en": ["Detailed bullet 1."]},
                    "techStackRefs": [skill_id_cpp, skill_id_soft],
                }
            ],
            "achievements": [{"_id": "ach-1", "event": {"en": "Hackathon"}}],
        }
        san = sanitize_professional_data(rich, "networking_resume", target_language="en")
        comp = compact_professional_data_for_llm(san, "networking_resume")

        self.assertNotIn("_id", comp)
        self.assertEqual(comp["skills"], {"Languages": ["C++"]})
        self.assertEqual(len(comp["education"]), 1)
        self.assertEqual(comp["education"][0]["institution"], "CentraleSupélec")
        self.assertEqual(comp["education"][0]["resumeDescription"], "Awarded **BRAFITEC**.")
        self.assertNotIn("detailedDescription", comp["education"][0])
        self.assertEqual(comp["projects"][0]["techStackRefs"], ["C++"])
        self.assertNotIn("detailedDescription", comp["projects"][0])
        self.assertNotIn("achievements", comp)

        comp_master = compact_professional_data_for_llm(
            sanitize_professional_data(rich, "master_cv", target_language="en"),
            "master_cv",
        )
        self.assertEqual(
            comp_master["skills"], {"Languages": ["C++"], "Soft Skills": ["Teamwork"]}
        )
        self.assertEqual(comp_master["projects"][0]["techStackRefs"], ["C++", "Teamwork"])

        comp_targeted = compact_professional_data_for_llm(
            sanitize_professional_data(rich, "targeted_resume", target_language="en"),
            "targeted_resume",
        )
        self.assertEqual(comp_targeted["skills"], {"Languages": ["C++"]})
        self.assertEqual(comp_targeted["projects"][0]["techStackRefs"], ["C++"])
        self.assertIn("detailedDescription", comp_targeted["projects"][0])

    def test_sanitizer_normalizes_about_strips_focus_areas_and_formats_achievements(
        self,
    ) -> None:
        """
        Verify i18n_strings.about *bold* normalizes to **bold**, focusAreas and
        i18n_strings.tagline are stripped, education timeline.startDate is omitted
        even on master_cv, verified URLs survive across tiers/locales, and multi-date
        achievements format strictly as 'YYYY & YYYY'.
        """
        payload = {
            "_id": "prof-42",
            "name": "Ada Lovelace",
            "i18n_strings": {
                "tagline": {
                    "en": "*Bridging algorithms and architecture*",
                    "fr": "*Allier résolution algorithmique et architecture*",
                },
                "about": {
                    "en": (
                        "*Computer Engineering and Master of Engineering double degree* "
                        "student experienced in *C++* and *system architecture*."
                    ),
                    "fr": (
                        "Étudiant en *double diplôme* expérimenté en "
                        "*architecture de systèmes*."
                    ),
                },
            },
            "focusAreas": [
                {
                    "_id": "fa-1",
                    "icon": "Cpu",
                    "title": {"en": "Machine Learning", "fr": "Apprentissage automatique"},
                    "description": {"en": "Predictive modeling", "fr": "Modélisation"},
                }
            ],
            "education": [
                {
                    "_id": "edu-cs",
                    "institutionUrl": "https://www.centralesupelec.fr",
                    "institution": {"en": "CentraleSupélec", "fr": "CentraleSupélec"},
                    "timeline": {
                        "startDate": "2025-09",
                        "courseworkEndDate": "2027-06",
                        "endDate": "2028-06",
                    },
                    "metadata": {"ongoing": True},
                    "resumeDescription": {"en": "Awarded *BRAFITEC*.", "fr": "Bourse *BRAFITEC*."},
                    "highlights": {"en": ["Ranked *2nd out of 26*."], "fr": ["Classé *2e/26*."]},
                    "detailedDescription": {"en": ["Track in *AI*."], "fr": ["Parcours *IA*."]},
                }
            ],
            "projects": [
                {
                    "_id": "proj-1",
                    "url": "https://github.com/PLLima/quant",
                    "name": {"en": "Quant Engine", "fr": "Moteur Quant"},
                    "briefDescription": {"en": "Short *C++* summary.", "fr": "Résumé *C++*."},
                    "detailedDescription": {
                        "en": ["Full *C++* detail."],
                        "fr": ["Détail complet *C++*."],
                    },
                }
            ],
            "achievements": [
                {
                    "_id": "ach-kang",
                    "link": "https://cangurudematematicabrasil.com.br",
                    "dateIssued": ["2019-11", "2018-11"],
                    "metadata": {
                        "displayTitle": {"en": "Website Card Title", "fr": "Titre Carte"},
                        "linkText": {"en": "Certificate", "fr": "Certificat"},
                        "showOnWebsite": True,
                    },
                    "event": {"en": "Kangourou Math", "fr": "Kangourou des Mathématiques"},
                    "eventType": {"en": "Olympiad", "fr": "Olympiade"},
                    "awardOrRole": {"en": "Bronze Medal", "fr": "Médaille de bronze"},
                },
                {
                    "_id": "ach-braf",
                    "link": "https://capes.gov.br/brafitec",
                    "dateIssued": ["2025-09"],
                    "event": {"en": "BRAFITEC", "fr": "BRAFITEC"},
                    "eventType": {"en": "Scholarship", "fr": "Bourse"},
                    "awardOrRole": {"en": "2nd/26", "fr": "2e/26"},
                },
            ],
        }

        san_master_fr = sanitize_professional_data(
            payload, "master_cv", target_language="fr"
        )
        self.assertIn(
            "**double diplôme**", san_master_fr["i18n_strings"]["about"]["fr"]
        )
        comp_master_fr = compact_professional_data_for_llm(san_master_fr, "master_cv")

        self.assertNotIn("focusAreas", comp_master_fr)
        self.assertEqual(
            comp_master_fr["i18n_strings"],
            {
                "about": (
                    "Étudiant en **double diplôme** expérimenté en "
                    "**architecture de systèmes**."
                )
            },
        )
        edu_master = comp_master_fr["education"][0]
        self.assertEqual(edu_master["institutionUrl"], "https://www.centralesupelec.fr")
        self.assertNotIn("startDate", edu_master["timeline"])
        self.assertEqual(edu_master["timeline"]["courseworkEndDate"], "2027-06")
        self.assertNotIn("resumeDescription", edu_master)
        self.assertIn("highlights", edu_master)
        self.assertIn("detailedDescription", edu_master)
        self.assertNotIn("briefDescription", comp_master_fr["projects"][0])
        self.assertEqual(
            comp_master_fr["projects"][0]["url"], "https://github.com/PLLima/quant"
        )
        self.assertEqual(len(comp_master_fr["achievements"]), 2)
        self.assertEqual(comp_master_fr["achievements"][0]["event"], "BRAFITEC")
        self.assertEqual(comp_master_fr["achievements"][0]["dateIssued"], "2025-09")
        self.assertEqual(
            comp_master_fr["achievements"][0]["link"], "https://capes.gov.br/brafitec"
        )
        self.assertEqual(
            comp_master_fr["achievements"][1]["event"], "Kangourou des Mathématiques"
        )
        self.assertEqual(comp_master_fr["achievements"][1]["dateIssued"], "2018 & 2019")
        self.assertNotIn("metadata", comp_master_fr["achievements"][1])

        comp_gen_en = compact_professional_data_for_llm(
            sanitize_professional_data(
                payload, "generalist_online_resume", target_language="en"
            ),
            "generalist_online_resume",
        )
        self.assertNotIn("focusAreas", comp_gen_en)
        self.assertNotIn("tagline", comp_gen_en["i18n_strings"])
        self.assertIn(
            "**Computer Engineering and Master of Engineering double degree**",
            comp_gen_en["i18n_strings"]["about"],
        )
        self.assertNotIn("startDate", comp_gen_en["education"][0]["timeline"])
        self.assertEqual(
            comp_gen_en["education"][0]["institutionUrl"],
            "https://www.centralesupelec.fr",
        )
        self.assertEqual(comp_gen_en["achievements"][1]["dateIssued"], "2018 & 2019")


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
                {**project("p-new", ("Zeta", "Zeta", "Zeta")), "timeline": {"startDate": "2026-01"}},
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


class TestSkillAndLanguageSorting(unittest.TestCase):
    """Test cases for target-language NFKD alphabetical sorting of skills and languages."""

    def setUp(self):
        self.core_competencies = [
            {
                "_id": "skill-rdb",
                "category": "Hard Skill",
                "subCategory": "Core Competencies",
                "name": {
                    "en": "Relational Databases",
                    "fr": "Bases de données relationnelles",
                    "pt-br": "Bancos de Dados Relacionais",
                },
            },
            {
                "_id": "skill-arch",
                "category": "Hard Skill",
                "subCategory": "Core Competencies",
                "name": {
                    "en": "Systems Architecture",
                    "fr": "Architecture de systèmes",
                    "pt-br": "Arquitetura de Sistemas",
                },
            },
            {
                "_id": "skill-ml",
                "category": "Hard Skill",
                "subCategory": "Core Competencies",
                "name": {
                    "en": "Machine Learning",
                    "fr": "Apprentissage automatique",
                    "pt-br": "Aprendizado de Máquina",
                },
            },
            {
                "_id": "skill-la",
                "category": "Hard Skill",
                "subCategory": "Core Competencies",
                "name": {
                    "en": "Linear Algebra",
                    "fr": "Algèbre linéaire",
                    "pt-br": "Álgebra Linear",
                },
            },
            {
                "_id": "skill-elec",
                "category": "Hard Skill",
                "subCategory": "Core Competencies",
                "name": {
                    "en": "Digital Electronics",
                    "fr": "Électronique numérique",
                    "pt-br": "Eletrônica Digital",
                },
            },
            {
                "_id": "skill-se",
                "category": "Hard Skill",
                "subCategory": "Core Competencies",
                "name": {
                    "en": "Software Engineering",
                    "fr": "Génie logiciel",
                    "pt-br": "Engenharia de Software",
                },
            },
            {
                "_id": "skill-da",
                "category": "Hard Skill",
                "subCategory": "Core Competencies",
                "name": {
                    "en": "Data Analysis",
                    "fr": "Analyse de données",
                    "pt-br": "Análise de Dados",
                },
            },
        ]
        self.spoken_languages = [
            {
                "language": {
                    "en": "Portuguese",
                    "fr": "portugais",
                    "pt-br": "Português",
                },
                "level": {"en": "Native", "fr": "Langue maternelle", "pt-br": "Nativo"},
            },
            {
                "language": {
                    "en": "English",
                    "fr": "anglais",
                    "pt-br": "Inglês",
                },
                "level": {"en": "C2", "fr": "C2", "pt-br": "C2"},
            },
            {
                "language": {
                    "en": "French",
                    "fr": "français",
                    "pt-br": "Francês",
                },
                "level": {"en": "C1", "fr": "C1", "pt-br": "C1"},
            },
        ]

    def test_programming_languages_ordering_across_locales(self):
        """Verify C, C#, C++ ordering across EN, FR, and PT-BR."""
        prog_skills = [
            {
                "_id": "lang-cpp",
                "category": "Hard Skill",
                "subCategory": "Languages",
                "name": {"en": "C++", "fr": "C++", "pt-br": "C++"},
            },
            {
                "_id": "lang-py",
                "category": "Hard Skill",
                "subCategory": "Languages",
                "name": {"en": "Python", "fr": "Python", "pt-br": "Python"},
            },
            {
                "_id": "lang-cs",
                "category": "Hard Skill",
                "subCategory": "Languages",
                "name": {"en": "C#", "fr": "C#", "pt-br": "C#"},
            },
            {
                "_id": "lang-c",
                "category": "Hard Skill",
                "subCategory": "Languages",
                "name": {"en": "C", "fr": "C", "pt-br": "C"},
            },
        ]
        for lang in ("en", "fr", "pt-br"):
            ordered = [s["name"][lang] for s in sort_skills(prog_skills, lang)]
            self.assertEqual(ordered, ["C", "C#", "C++", "Python"])

    def test_spoken_languages_target_language_sorting_and_diacritics(self):
        """Verify spoken languages sort alphabetically in EN, FR, and PT-BR."""
        en_ordered = [
            item["language"]["en"]
            for item in sort_spoken_languages(self.spoken_languages, "en")
        ]
        self.assertEqual(en_ordered, ["English", "French", "Portuguese"])

        fr_ordered = [
            item["language"]["fr"]
            for item in sort_spoken_languages(self.spoken_languages, "fr")
        ]
        self.assertEqual(fr_ordered, ["anglais", "français", "portugais"])

        for pt_code in ("pt-br", "pt"):
            pt_ordered = [
                item["language"]["pt-br"]
                for item in sort_spoken_languages(self.spoken_languages, pt_code)
            ]
            self.assertEqual(pt_ordered, ["Francês", "Inglês", "Português"])

        diacritic_languages = [
            {"language": {"pt-br": "Árabe"}},
            {"language": {"pt-br": "Espanhol"}},
            {"language": {"pt-br": "Alemão"}},
            {"language": {"pt-br": "Francês"}},
        ]
        self.assertEqual(
            [
                item["language"]["pt-br"]
                for item in sort_spoken_languages(diacritic_languages, "pt-br")
            ],
            ["Alemão", "Árabe", "Espanhol", "Francês"],
        )

    def test_core_competencies_target_language_sorting_with_diacritics(self):
        """Verify skills sort by localized name with accent-aware NFKD collation."""
        en_names = [
            s["name"]["en"] for s in sort_skills(self.core_competencies, "en")
        ]
        self.assertEqual(
            en_names,
            [
                "Data Analysis",
                "Digital Electronics",
                "Linear Algebra",
                "Machine Learning",
                "Relational Databases",
                "Software Engineering",
                "Systems Architecture",
            ],
        )

        fr_names = [
            s["name"]["fr"] for s in sort_skills(self.core_competencies, "fr")
        ]
        self.assertEqual(
            fr_names,
            [
                "Algèbre linéaire",
                "Analyse de données",
                "Apprentissage automatique",
                "Architecture de systèmes",
                "Bases de données relationnelles",
                "Électronique numérique",
                "Génie logiciel",
            ],
        )

        pt_names = [
            s["name"]["pt-br"] for s in sort_skills(self.core_competencies, "pt-br")
        ]
        self.assertEqual(
            pt_names,
            [
                "Álgebra Linear",
                "Análise de Dados",
                "Aprendizado de Máquina",
                "Arquitetura de Sistemas",
                "Bancos de Dados Relacionais",
                "Eletrônica Digital",
                "Engenharia de Software",
            ],
        )

        ligature_skills = [
            {"name": {"fr": "Optimisation"}},
            {"name": {"fr": "Œuvre ouverte"}},
            {"name": {"fr": "Objet distribué"}},
        ]
        self.assertEqual(
            [s["name"]["fr"] for s in sort_skills(ligature_skills, "fr")],
            ["Objet distribué", "Œuvre ouverte", "Optimisation"],
        )

    def test_sanitize_sorts_skills_languages_and_tech_stack_refs_in_target_language(
        self,
    ):
        """Verify pre-LLM sanitizer sorts skills, languages, and techStackRefs by locale."""
        soft_skill_a = {
            "_id": "skill-comm",
            "category": "Soft Skill",
            "subCategory": "Interpersonal",
            "name": {
                "en": "Teamwork",
                "fr": "Travail d'équipe",
                "pt-br": "Trabalho em Equipe",
            },
        }
        soft_skill_b = {
            "_id": "skill-lead",
            "category": "Soft Skill",
            "subCategory": "Interpersonal",
            "name": {
                "en": "Analytical Thinking",
                "fr": "Esprit d'analyse",
                "pt-br": "Análise Crítica",
            },
        }
        payload = {
            "_id": "prof-1",
            "contact": {"email": "contact@ada.example", "phone": "+33 6 00 00 00 00"},
            "skills": [
                soft_skill_a,
                self.core_competencies[0],
                self.core_competencies[1],
                self.core_competencies[2],
                soft_skill_b,
            ],
            "languages": copy.deepcopy(self.spoken_languages),
            "experiences": [
                {
                    "title": {"en": "Engineer"},
                    "techStackRefs": [
                        "skill-comm",
                        "skill-rdb",
                        "skill-arch",
                        "skill-lead",
                        "skill-ml",
                    ],
                }
            ],
            "projects": [
                {
                    "name": {"en": "Platform"},
                    "techStackRefs": ["skill-rdb", "skill-arch", "skill-ml"],
                }
            ],
        }
        original_snapshot = copy.deepcopy(payload)

        sanitized_fr = sanitize_professional_data(
            payload, "master_cv", target_language="fr"
        )
        self.assertEqual(payload, original_snapshot)

        self.assertEqual(
            [s["_id"] for s in sanitized_fr["skills"]],
            ["skill-ml", "skill-arch", "skill-rdb", "skill-lead", "skill-comm"],
        )
        self.assertEqual(
            sanitized_fr["experiences"][0]["techStackRefs"],
            ["skill-ml", "skill-arch", "skill-rdb", "skill-lead", "skill-comm"],
        )
        self.assertEqual(
            sanitized_fr["projects"][0]["techStackRefs"],
            ["skill-ml", "skill-arch", "skill-rdb"],
        )
        self.assertEqual(
            [list(item["language"].keys()) for item in sanitized_fr["languages"]],
            [["fr"], ["fr"], ["fr"]],
        )
        self.assertEqual(
            [item["language"]["fr"] for item in sanitized_fr["languages"]],
            ["anglais", "français", "portugais"],
        )

        sanitized_en = sanitize_professional_data(
            payload, "generalist_online_resume", target_language="en"
        )
        self.assertNotIn("phone", sanitized_en["contact"])
        self.assertEqual(
            sanitized_en["projects"][0]["techStackRefs"],
            ["skill-ml", "skill-rdb", "skill-arch"],
        )
        self.assertEqual(
            [list(item["language"].keys()) for item in sanitized_en["languages"]],
            [["en"], ["en"], ["en"]],
        )
        self.assertEqual(
            [item["language"]["en"] for item in sanitized_en["languages"]],
            ["English", "French", "Portuguese"],
        )

    def test_master_cv_separates_soft_skills_and_audits_volunteering_refs(
        self,
    ) -> None:
        """
        Verify soft skills tagged with subCategory='Core Competencies' route to
        'Soft Skills' on master_cv, omit on 1-page tiers (including 'Soft Skill'
        variants), sort volunteering techStackRefs, and report audit findings.
        """
        self.assertTrue(is_soft_skill_category("soft_skill"))
        self.assertTrue(is_soft_skill_category("Soft Skill"))
        self.assertFalse(is_soft_skill_category("hard_skill"))

        payload = {
            "skills": [
                {
                    "_id": "s-ml",
                    "category": "hard_skill",
                    "subCategory": "Core Competencies",
                    "name": {"en": "Machine Learning"},
                },
                {
                    "_id": "s-sql",
                    "category": "hard_skill",
                    "subCategory": "Languages",
                    "name": {"en": "SQL"},
                },
                {
                    "_id": "s-comm",
                    "category": "soft_skill",
                    "subCategory": "Core Competencies",
                    "name": {"en": "Communication"},
                },
                {
                    "_id": "s-lead",
                    "category": "Soft Skill",
                    "subCategory": "Core Competencies",
                    "name": {"en": "Team Leadership"},
                },
            ],
            "experiences": [
                {"title": {"en": "Engineer"}, "techStackRefs": ["s-ml", "s-comm"]}
            ],
            "projects": [
                {"name": {"en": "Bad Ref Project"}, "techStackRefs": ["missing-id"]}
            ],
            "volunteering": [
                {
                    "organization": {"en": "Club"},
                    "techStackRefs": ["s-lead", "s-comm", "s-ml"],
                }
            ],
        }

        san_master = sanitize_professional_data(
            payload, "master_cv", target_language="en"
        )
        # Volunteering techStackRefs sorted: Hard first, then Soft alphabetically.
        self.assertEqual(
            san_master["volunteering"][0]["techStackRefs"],
            ["s-ml", "s-comm", "s-lead"],
        )
        comp_master = compact_professional_data_for_llm(san_master, "master_cv")
        self.assertEqual(
            list(comp_master["skills"].keys()),
            ["Languages", "Core Competencies", "Soft Skills"],
        )
        self.assertEqual(comp_master["skills"]["Core Competencies"], ["Machine Learning"])
        self.assertEqual(
            comp_master["skills"]["Soft Skills"], ["Communication", "Team Leadership"]
        )

        # Networking and Generalist omit BOTH 'soft_skill' and 'Soft Skill'.
        for strat in ("networking_resume", "generalist_online_resume", "targeted_resume"):
            comp_one_page = compact_professional_data_for_llm(
                sanitize_professional_data(payload, strat, target_language="en"),
                strat,
            )
            self.assertNotIn("Soft Skills", comp_one_page["skills"])
            self.assertEqual(
                comp_one_page["skills"]["Core Competencies"], ["Machine Learning"]
            )

        audit = audit_professional_skills(payload, target_language="en")
        self.assertEqual(audit.total_skills, 4)
        self.assertEqual(audit.hard_skill_count, 2)
        self.assertEqual(audit.soft_skill_count, 2)
        self.assertEqual(audit.referenced_skill_count, 3)
        self.assertEqual(audit.unreferenced_skills, ("SQL",))
        self.assertEqual(
            audit.dangling_tech_stack_refs,
            (("projects:Bad Ref Project", "missing-id"),),
        )

    def test_sanitizer_and_skill_sorter_defensive_edge_branches(self) -> None:
        """Verify defensive handling of non-dict entries, unknown locales, and irregular dates."""
        # skill_sorter edge cases: plain string, non-dict, empty map, dashed locale, non-EN fallback
        self.assertEqual(get_localized_text("  Direct  ", "en"), "Direct")
        self.assertEqual(get_localized_text(123, "en"), "")
        self.assertEqual(get_localized_text({"en": "   "}, "en"), "")
        self.assertEqual(get_localized_text({"es": "Hola"}, "es-MX"), "Hola")
        self.assertEqual(get_localized_text({"de": "Hallo"}, "fr"), "Hallo")

        # sort_spoken_languages with 'name' key and plain string entries
        self.assertEqual(
            sort_spoken_languages(
                [{"name": {"en": "Spanish"}}, "Arabic"], "en"
            ),
            ["Arabic", {"name": {"en": "Spanish"}}],
        )
        # sort_tech_stack_refs with embedded dict refs
        refs = [
            {"category": "soft_skill", "name": {"en": "Agile"}},
            {"category": "hard_skill", "name": {"en": "Rust"}},
        ]
        self.assertEqual(sort_tech_stack_refs(refs, {}, "en")[0]["name"]["en"], "Rust")

        # audit_professional_skills skips malformed non-dict skills/sections/entries
        malformed_audit = audit_professional_skills(
            {
                "skills": ["not-a-dict"],
                "experiences": "not-a-list",
                "projects": ["not-a-dict", {"title": "NoRefs", "techStackRefs": "bad"}],
            }
        )
        self.assertEqual(malformed_audit.total_skills, 0)

        # prune_non_target_languages: dashed locale, fallbacks, empty/None values
        self.assertEqual(
            prune_non_target_languages({"es": "Sí", "fr": "Oui"}, "es-ES"), {"es": "Sí"}
        )
        self.assertEqual(
            prune_non_target_languages({"fr": "Oui"}, "de"), {"fr": "Oui"}
        )
        self.assertEqual(
            prune_non_target_languages({"fr": ""}, "de"), {"fr": ""}
        )
        self.assertEqual(
            prune_non_target_languages({"en": None, "fr": "Oui"}, "de"), {"fr": "Oui"}
        )

        # sanitize_professional_data: plain string, pt-br fallback, non-dict edu
        raw_profile = {
            "location": "Gif-sur-Yvette, France",
            "education": [
                "bad-edu",
                {"location": "Gif-sur-Yvette, France", "country": "France"},
            ],
            "i18n_strings": {"tagline": {"en": "Drop me"}},
            "skills": [
                {
                    "_id": "s1",
                    "category": "hard_skill",
                    "subCategory": "CustomGroup",
                    "name": "Rust",
                },
                "bad-skill",
                {"category": "hard_skill", "subCategory": "CustomGroup", "name": {"en": ""}},
                {"_id": "s2", "category": "hard_skill", "name": {"en": ""}},
            ],
            "projects": ["bad-proj", {"name": "P", "techStackRefs": ["s1"]}],
            "experiences": "not-a-list",
            "achievements": [
                "bad-ach",
                {"event": "Single", "dateIssued": "2024-05"},
                {"event": "EmptyList", "dateIssued": []},
                {"event": "NonYear", "dateIssued": ["Spring", "Fall"]},
                {"event": "Scalar", "dateIssued": 2025},
            ],
            "summary": 42,
        }
        san = sanitize_professional_data(
            raw_profile, "generalist_online_resume", target_language=None
        )
        self.assertEqual(san["location"], "Paris Area, France")
        self.assertEqual(san["education"][1]["location"], "France")
        san_pt = sanitize_professional_data(
            {"location": {"pt": "Gif-sur-Yvette, França", "de": "Gif-sur-Yvette, France"}},
            "generalist_online_resume",
            target_language=None,
        )
        self.assertEqual(san_pt["location"]["pt"], "Região de Paris, França")
        self.assertEqual(san_pt["location"]["de"], "Paris Area, France")

        comp = compact_professional_data_for_llm(san, "targeted_resume")
        self.assertNotIn("i18n_strings", comp)
        self.assertEqual(comp["skills"]["CustomGroup"], ["Rust"])
        self.assertEqual(comp["experiences"], "not-a-list")

        # Non-list skills/education/achievements + non-dict education entry
        comp_nonlist = compact_professional_data_for_llm(
            {
                "skills": [],
                "education": "bad",
                "achievements": "bad",
                "projects": ["raw-item"],
            },
            "generalist_online_resume",
        )
        self.assertEqual(comp_nonlist["education"], "bad")
        self.assertEqual(comp_nonlist["achievements"], "bad")
        self.assertEqual(comp_nonlist["projects"], ["raw-item"])
        comp_edu_item = compact_professional_data_for_llm(
            {"education": ["raw-edu"]}, "targeted_resume"
        )
        self.assertEqual(comp_edu_item["education"], ["raw-edu"])
        self.assertEqual(normalize_emphasis_markers({"summary": 42})["summary"], 42)


if __name__ == "__main__":
    unittest.main()
