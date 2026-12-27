"""
Unit tests for post-web MongoDB document corpus calibration and style exemplar retrieval.
"""

import unittest
from dataclasses import replace
from typing import Any
from unittest.mock import MagicMock

from bson.objectid import ObjectId

from src.api.app import create_app
from src.api.service import DocumentStudioService
from src.db.client import DatabaseClient
from src.utils.company_profile import CompanyProfile
from src.utils.document_corpus import (
    CorpusQuery,
    HistoricalCorpus,
    build_exemplar_block,
    calibrate_resolution_with_corpus,
    detect_latex_standard,
    extract_letter_excerpt,
)
from src.utils.document_standing import Standing
from src.utils.strategy_resolution import StrategyResolution
from tests.fake_mongo import FakeDB
from tests.shared_fixtures import LocalClient

_CONTINENTAL_LATEX = r"""
\documentclass[10pt]{article}
\begin{document}
\includegraphics[width=2.1cm]{ProfilePhoto_light.jpg}
\section{Centres d'intérêt}
Basketball et systèmes embarqués.
\end{document}
"""

_ANGLO_LATEX = r"""
\documentclass[10pt]{article}
\begin{document}
\small
\section{Experience}
Built distributed low-latency trading infrastructure in C++.
\end{document}
"""

_FR_COVER_LETTER_LATEX = r"""
\documentclass[11pt]{article}
\begin{document}
Madame, Monsieur,

Actuellement étudiant en double diplôme ingénieur à CentraleSupélec, je souhaite
rejoindre votre équipe Systèmes Embarqués pour mon stage de césure de six mois.
Mes projets en C++ et Linux temps réel correspondent directement à vos enjeux industriels.

Je vous prie d'agréer, Madame, Monsieur, l'expression de mes salutations distinguées.
\end{document}
"""


class TestDocumentCorpusAdvisor(unittest.TestCase):
    """Test cases for LaTeX standard detection, post-web calibration, and exemplar ranking."""

    def test_detect_latex_standard_and_letter_excerpt(self) -> None:
        """Verify photo/Interests detection distinguishes Continental vs. Anglo-Saxon LaTeX."""
        self.assertEqual(detect_latex_standard(_CONTINENTAL_LATEX), "continental")
        self.assertEqual(detect_latex_standard(_ANGLO_LATEX), "anglo_saxon")
        self.assertIsNone(detect_latex_standard("plain text"))

        opening = "Actuellement étudiant en double diplôme ingénieur à CentraleSupélec"
        self.assertTrue(extract_letter_excerpt(_FR_COVER_LETTER_LATEX).startswith(opening))
        # Whole paragraphs only, and none when the first one is too long.
        letter = _FR_COVER_LETTER_LATEX.replace("Je vous prie", "Pour finir, je vous prie")
        self.assertIn("industriels.\n\nPour finir", extract_letter_excerpt(letter))
        short = extract_letter_excerpt(letter, max_chars=300)
        self.assertTrue(short.endswith("vos enjeux industriels."))
        self.assertEqual(extract_letter_excerpt(letter, max_chars=100), "")

    def test_post_web_calibration_refines_unknown_firm_without_overriding_strong_web(
        self,
    ) -> None:
        """Verify historical company precedent calibrates weak web hits, never strong ones."""
        corpus = HistoricalCorpus(
            resumes=(
                {
                    "metadata": {
                        "targetLanguage": "en",
                        "targetCompany": "BoutiqueQuant",
                        "targetCountry": "France",
                        "targetRole": "Quant Dev",
                        "templateUsed": "targeted_resume",
                    },
                    "finalOutput": {"rawLatexCode": _ANGLO_LATEX},
                },
            ),
            cover_letters=(),
        )
        query = CorpusQuery(
            company="BoutiqueQuant",
            role="Quant Engineer",
            country="France",
            job_description="",
            requested_language="auto",
        )

        # Weak web result (unknown company profile, defaulted to FR + Continental)
        weak_resolution = StrategyResolution(
            strategy="targeted_resume",
            cultural_standard="continental",
            resolved_language="fr",
            rationale="Fallback from country.",
            company_profile=CompanyProfile(),
        )
        calibrated = calibrate_resolution_with_corpus(weak_resolution, query, corpus)
        self.assertEqual(calibrated.resolved_language, "en")
        self.assertEqual(calibrated.cultural_standard, "anglo_saxon")
        self.assertIn("Calibrated", calibrated.corpus_precedent)

        # Strong fresh web result + explicit French JD must NOT be overridden by corpus
        strong_resolution = StrategyResolution(
            strategy="targeted_resume",
            cultural_standard="continental",
            resolved_language="fr",
            rationale="French industrial firm.",
            company_profile=CompanyProfile(
                company_type="multinational",
                origin_country="France",
                summary="French aerospace firm.",
            ),
        )
        strong_query = CorpusQuery(
            company="BoutiqueQuant",
            role="Ingénieur",
            country="France",
            job_description=(
                "Nous recherchons un ingénieur stage au sein de notre équipe "
                "pour nos missions de développement."
            ),
            requested_language="auto",
        )
        preserved = calibrate_resolution_with_corpus(
            strong_resolution, strong_query, corpus
        )
        self.assertEqual(preserved.resolved_language, "fr")
        self.assertEqual(preserved.cultural_standard, "continental")
        self.assertIn("Cross-checked", preserved.corpus_precedent)

    def test_build_exemplar_block_ranks_company_and_role_matches_in_target_language(
        self,
    ) -> None:
        """Verify cover letter exemplar chooses matching language and respects budget."""
        en_doc = {
            "metadata": {
                "targetLanguage": "en",
                "targetCompany": "PaymentsCo",
                "targetRole": "Platform Developer",
                "templateUsed": "cover_letter",
            },
            "finalOutput": {
                "rawLatexCode": (
                    "\\documentclass{article}\\begin{document}"
                    "Dear Hiring Team, I am applying for the Platform Developer role "
                    "with proven distributed systems experience across production APIs."
                    "\\end{document}"
                )
            },
        }
        fr_doc = {
            "metadata": {
                "targetLanguage": "fr",
                "targetCompany": "Thales",
                "targetRole": "Ingénieur Systèmes Embarqués",
                "templateUsed": "cover_letter",
            },
            "finalOutput": {"rawLatexCode": _FR_COVER_LETTER_LATEX},
        }
        corpus = HistoricalCorpus(resumes=(), cover_letters=(en_doc, fr_doc))
        query = CorpusQuery(
            company="Thales",
            role="Ingénieur Embarqué",
            country="France",
        )
        exemplar = build_exemplar_block("fr", query, corpus)
        self.assertIn("Historical Approved Cover Letter Exemplar", exemplar)
        self.assertIn("Language: FR", exemplar)
        self.assertIn("Past Company: Thales", exemplar)
        self.assertIn("mon stage de césure de six mois", exemplar)
        self.assertNotIn("Dear Hiring Team", exemplar)
        self.assertIn("Dear Hiring Team", build_exemplar_block("en", query, corpus))
        self.assertEqual(build_exemplar_block("pt-br", query, corpus), "")

    def test_strong_company_resume_consensus_calibrates_standard_and_ignores_cover_letters(
        self,
    ) -> None:
        """
        Verify >= 2 unanimous same-company resumes calibrate standard cleanly, and
        cover letters (which never carry photos/Interests) do not skew CV standard votes.
        """
        bnp_resume = {
            "metadata": {
                "targetLanguage": "fr",
                "targetCompany": "BNP Paribas",
                "targetCountry": "France",
                "targetRole": "Data Scientist H/F",
                "templateUsed": "targeted_resume",
            },
            "finalOutput": {"rawLatexCode": _CONTINENTAL_LATEX},
        }
        bnp_cl = {
            "metadata": {
                "targetLanguage": "fr",
                "targetCompany": "BNP Paribas",
                "targetCountry": "France",
                "targetRole": "Data Scientist H/F",
                "templateUsed": "cover_letter",
            },
            "finalOutput": {"rawLatexCode": _FR_COVER_LETTER_LATEX},
        }
        corpus = HistoricalCorpus(
            resumes=(bnp_resume, bnp_resume),
            cover_letters=(bnp_cl, bnp_cl, bnp_cl, bnp_cl),
        )
        mismatched = StrategyResolution(
            strategy="targeted_resume",
            cultural_standard="anglo_saxon",
            resolved_language="fr",
            rationale="Heuristics guessed Anglo-Saxon.",
            company_profile=CompanyProfile(
                company_type="multinational",
                origin_country="US",
                summary="Multinational bank.",
            ),
        )
        query = CorpusQuery(
            company="BNP Paribas",
            role="Stage - Data Scientist H/F",
            country="France",
            job_description="Nous recherchons un stagiaire Data Scientist.",
        )

        calibrated = calibrate_resolution_with_corpus(mismatched, query, corpus)
        self.assertEqual(calibrated.cultural_standard, "continental")
        self.assertIn("Calibrated (standard->continental)", calibrated.corpus_precedent)
        self.assertIn("std=continental", calibrated.corpus_precedent)
        self.assertIn("2/2 past approved resumes", calibrated.rationale)

        # In an explicit Anglo-Saxon market (UK/US), corporate consensus from France
        # must NOT override the strict Anglo-Saxon market rule.
        uk_query = CorpusQuery(
            company="BNP Paribas",
            role="Data Scientist Intern",
            country="UK",
            job_description="We are looking for a data science intern in London.",
        )
        uk_preserved = calibrate_resolution_with_corpus(mismatched, uk_query, corpus)
        self.assertEqual(uk_preserved.cultural_standard, "anglo_saxon")

    def test_document_corpus_edge_branches_and_country_fallback_precedents(
        self,
    ) -> None:
        """Verify defensive guards for non-dict metadata, short/empty LaTeX, and country matches."""
        self.assertIsNone(detect_latex_standard(r"\documentclass{article} no begin doc"))
        self.assertEqual(extract_letter_excerpt("   "), "")

        baseline_doc = {
            "metadata": {"templateUsed": "master_cv", "targetLanguage": "en"},
            "finalOutput": {"rawLatexCode": _ANGLO_LATEX},
        }
        malformed_doc = {
            "metadata": "not-a-dict",
            "finalOutput": "not-a-dict",
        }
        short_doc = {
            "metadata": {
                "targetCompany": "OtherCo",
                "targetCountry": "Germany",
                "targetRole": "Embedded Systems Engineer",
                "targetLanguage": 123,
            },
            "finalOutput": {
                "rawLatexCode": (
                    r"\documentclass{article}\begin{document}Hi\end{document}"
                )
            },
        }
        country_doc = {
            "metadata": {
                "targetCompany": "Bosch",
                "targetCountry": "Germany",
                "targetRole": "Embedded Systems Engineer",
                "targetLanguage": "en",
            },
            "finalOutput": {
                "rawLatexCode": (
                    f"{_ANGLO_LATEX}\n% extra\n"
                    f"{'Distributed C++ telemetry pipelines. ' * 4}"
                )
            },
        }
        corpus = HistoricalCorpus(
            resumes=(baseline_doc, malformed_doc, short_doc, country_doc)
        )
        base_res = StrategyResolution(
            strategy="targeted_resume",
            cultural_standard="continental",
            resolved_language="en",
            rationale="Initial heuristic.",
            company_profile=CompanyProfile(company_type="unknown"),
        )
        query = CorpusQuery(
            company="Unknown-Company",
            role="Embedded Engineer",
            country="Germany",
            job_description="C++ embedded firmware role.",
        )
        calibrated = calibrate_resolution_with_corpus(base_res, query, corpus)
        self.assertIn("similar germany roles", calibrated.corpus_precedent.lower())

        # Placeholder country/company yields no precedent match
        empty_match = calibrate_resolution_with_corpus(
            base_res,
            CorpusQuery(company="none", role="Engineer", country="none", job_description=""),
            corpus,
        )
        self.assertEqual(empty_match.corpus_precedent, "")

        # A letter without readable paragraphs is no example.
        empty_doc = {"metadata": country_doc["metadata"], "finalOutput": "not-a-dict"}
        letters = HistoricalCorpus(cover_letters=(malformed_doc, short_doc, empty_doc))
        self.assertEqual(build_exemplar_block("en", query, letters), "")

    def test_rejected_resumes_do_not_vote_once_there_are_enough_others(self) -> None:
        """Two rejected resumes for a company would otherwise settle its format."""

        def resume(number: int, company: str, latex: str) -> dict[str, Any]:
            return {
                "_id": number,
                "metadata": {
                    "targetLanguage": "fr", "targetCompany": company,
                    "targetRole": "Engineer", "templateUsed": "targeted_resume",
                },
                "finalOutput": {"rawLatexCode": latex},
            }  # fmt: skip

        resolution = StrategyResolution(
            strategy="targeted_resume",
            cultural_standard="anglo_saxon",
            resolved_language="en",
            rationale="A startup.",
            company_profile=CompanyProfile(company_type="startup", summary="A startup."),
        )
        query = CorpusQuery(company="Acme", role="Engineer", country="France")
        rejected = tuple(resume(number, "Acme", _CONTINENTAL_LATEX) for number in (1, 2))
        others = tuple(resume(number, "Other", _ANGLO_LATEX) for number in range(3, 8))
        standings = {"1": Standing.REJECTED, "2": Standing.REJECTED}
        few = HistoricalCorpus(resumes=rejected + others[:2], standings=standings)
        calibrated = calibrate_resolution_with_corpus(resolution, query, few)
        self.assertEqual(calibrated.cultural_standard, "continental")
        many = HistoricalCorpus(resumes=rejected + others, standings=standings)
        self.assertEqual(calibrate_resolution_with_corpus(resolution, query, many), resolution)
        # A handout is another kind of document, so these do not count for it.
        handout = replace(resolution, strategy="networking_resume")
        self.assertEqual(calibrate_resolution_with_corpus(handout, query, few), handout)


class TestStrategyPreviewCorpus(unittest.TestCase):
    """The preview of a strategy learns from the documents of one person, not of everybody."""

    def setUp(self) -> None:
        self.ada, self.grace = ObjectId(), ObjectId()
        self.db = FakeDB(
            professionals=[{"_id": self.ada, "name": "Ada"}, {"_id": self.grace, "name": "Grace"}],
            resumes=[
                {
                    "professionalId": self.grace,
                    "metadata": {
                        "generatedAt": "2026-10-01T10:00:00Z",
                        "targetLanguage": "en",
                        "targetCompany": "Acme",
                        "targetCountry": "France",
                        "targetRole": "Engineer",
                    },
                    "finalOutput": {"rawLatexCode": _ANGLO_LATEX},
                }
            ],
        )
        research = MagicMock()
        research.resolve_strategy.return_value = StrategyResolution(
            strategy="targeted_resume",
            cultural_standard="continental",
            resolved_language="en",
            rationale="Fresh research.",
            company_profile=CompanyProfile(),
        )
        service = DocumentStudioService(
            db_factory=lambda: DatabaseClient(db=self.db), company_research_client=research
        )
        self.client = LocalClient(create_app(service))

    def precedent(self, **request: Any) -> str:
        """What the preview says about earlier documents."""
        position = {"company": "Acme", "role": "Engineer", "country": "France"}
        choices = {"strategy": "targeted_resume", "provider": "ollama", **request}
        response = self.client.post("/api/strategy/resolve", json=position | choices)
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()["corpus_precedent"]

    def test_only_documents_of_the_person_count(self) -> None:
        """The one the request names, or else the one in the database."""
        self.assertIn("Acme", self.precedent(professional_id=str(self.grace)))
        self.assertEqual(self.precedent(professional_id=str(self.ada)), "")
        self.assertEqual(self.precedent(), "")
        self.db.professionals.docs.reverse()
        self.assertIn("Acme", self.precedent())

    def test_without_a_person_the_research_stands_alone(self) -> None:
        """An unknown person, one that cannot be, and an empty database."""
        self.assertEqual(self.precedent(professional_id=str(ObjectId())), "")
        self.assertEqual(self.precedent(professional_id="nobody"), "")
        self.db.professionals.docs.clear()
        self.assertEqual(self.precedent(), "")


if __name__ == "__main__":
    unittest.main()
