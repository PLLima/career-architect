"""
Unit and real-pdflatex compilation tests for the deterministic JSON-to-LaTeX engine.
"""

from __future__ import annotations

import shutil
import tempfile
import unittest
from typing import Any
from unittest.mock import MagicMock

from fastapi.testclient import TestClient

from src.api.app import create_app
from src.api.service import DocumentStudioService
from src.utils.data_sanitizer import sanitize_professional_data
from src.utils.latex_renderer import (
    ResumeSelectionPayload,
    build_default_generalist_selection,
    format_achievement_dates,
    format_education_date,
    format_entry_timeline,
    format_year_month,
    markdown_to_latex_inline,
    render_deterministic_master_cv,
    render_resume_from_selection,
    sort_entries_antichronological,
)
from src.utils.pdf_compiler import PDFCompiler


def _sample_profile() -> dict[str, Any]:
    return {
        "_id": "6a997dee4142bcbd49a90bc4",
        "name": "Ada Lovelace",
        "contact": {
            "email": "ada@example.com",
            "phone": "+33 6 12 34 56 78",
            "website": "ada.dev",
            "linkedin": "linkedin.com/in/ada-lovelace",
            "github": "github.com/ada",
        },
        "location": {
            "en": "Paris Area, France",
            "fr": "Région parisienne, France",
            "pt-br": "Região de Paris, França",
        },
        "metadata": {
            "profilePicturePath": "ProfilePhoto.jpg",
            "defaultLanguage": "en",
            "resumeMaxPages": 1,
        },
        "i18n_strings": {
            "about": {
                "en": "*Computer Engineering* student building **calibrated** ML & C# systems.",
                "fr": "Étudiante en *ingénierie informatique* : systèmes **C++** et ML.",
                "pt-br": "Estudante de *Engenharia de Computação* com foco em **C++** e ML.",
            }
        },
        "skills": [
            {
                "_id": "sk-1",
                "category": "hard_skill",
                "subCategory": "Languages",
                "name": {"en": "C#", "fr": "C#", "pt-br": "C#"},
            },
            {
                "_id": "sk-2",
                "category": "hard_skill",
                "subCategory": "Languages",
                "name": {"en": "Python", "fr": "Python", "pt-br": "Python"},
            },
            {
                "_id": "sk-3",
                "category": "hard_skill",
                "subCategory": "Frameworks & Libraries",
                "name": {"en": "React", "fr": "React", "pt-br": "React"},
            },
            {
                "_id": "sk-4",
                "category": "soft_skill",
                "subCategory": "Soft Skills",
                "name": {
                    "en": "Leadership",
                    "fr": "Leadership",
                    "pt-br": "Liderança",
                },
            },
        ],
        "languages": [
            {
                "_id": "l-1",
                "language": {"en": "French", "fr": "Français", "pt-br": "Francês"},
                "level": {
                    "en": "Fluent – C1",
                    "fr": "Courant – C1",
                    "pt-br": "Fluente – C1",
                },
            },
            {
                "_id": "l-2",
                "language": {"en": "English", "fr": "Anglais", "pt-br": "Inglês"},
                "level": {
                    "en": "Native",
                    "fr": "Langue maternelle",
                    "pt-br": "Nativo",
                },
            },
        ],
        "education": [
            {
                "_id": "edu-cs",
                "institutionUrl": "https://centralesupelec.fr",
                "timeline": {
                    "startDate": "2025-09",
                    "courseworkEndDate": "2027-06",
                    "endDate": "2028-12",
                },
                "metadata": {"ongoing": True, "type": "degree"},
                "institution": {
                    "en": "CentraleSupélec",
                    "fr": "CentraleSupélec",
                    "pt-br": "CentraleSupélec",
                },
                "degree": {
                    "en": "Master of Engineering",
                    "fr": "Diplôme d'Ingénieur",
                    "pt-br": "Mestrado em Engenharia",
                },
                "country": {"en": "France", "fr": "France", "pt-br": "França"},
                "resumeDescription": {
                    "en": "Awarded *BRAFITEC* scholarship (100% merit).",
                    "fr": "Lauréate *BRAFITEC* : sélection nationale.",
                    "pt-br": "Bolsista *BRAFITEC* (100% mérito).",
                },
                "highlights": {
                    "en": ["Ranked 2nd out of 26 candidates."],
                    "fr": ["Classée 2e sur 26 candidats."],
                    "pt-br": ["2º lugar entre 26 candidatos."],
                },
                "detailedDescription": {
                    "en": ["Coursework in Machine Learning & Distributed Systems."],
                    "fr": ["Cours en apprentissage automatique et systèmes distribués."],
                    "pt-br": ["Disciplinas em Aprendizado de Máquina e Sistemas Distribuídos."],
                },
            },
            {
                "_id": "edu-old",
                "institutionUrl": "",
                "timeline": {"startDate": "2021-01", "endDate": "2022-06"},
                "metadata": {"ongoing": False, "type": "language_course"},
                "institution": {"en": "Alliance Française"},
                "degree": {"en": "French B2 Diploma"},
                "country": {"en": "Brazil"},
                "briefDescription": {"en": "Completed intensive C1 preparation."},
            },
        ],
        "projects": [
            {
                "_id": "proj-1",
                "url": "https://github.com/ada/corrosion",
                "timeline": {"startDate": "2026-06", "endDate": "2026-06"},
                "metadata": {"priorityScore": 10},
                "name": {"en": "Aircraft Corrosion Risk Model"},
                "briefDescription": {"en": "Calibrated risk model."},
                "detailedDescription": {
                    "en": [
                        "Built *XGBoost* risk pipeline achieving *0.18266* Brier score.",
                        "Prevented data leakage across 100% of temporal folds.",
                    ],
                    "fr": [
                        "Conception d'un pipeline *XGBoost* : score Brier *0,18266*.",
                    ],
                    "pt-br": [
                        "Desenvolvi pipeline *XGBoost* atingindo Brier score *0,18266*.",
                    ],
                },
            },
            {
                "_id": "proj-2",
                "url": "https://github.com/ada/energy",
                "timeline": {"startDate": "2025-11", "endDate": "2026-01"},
                "metadata": {"priorityScore": 8},
                "name": {"en": "UK Energy Forecasting"},
                "briefDescription": {"en": "Forecasting across 4,000+ rows."},
                "detailedDescription": {
                    "en": ["Evaluated *12+ models* with 0.0082 validation RMSE."]
                },
            },
        ],
        "experiences": [
            {
                "_id": "exp-1",
                "companyUrl": "https://acme.test",
                "timeline": {"startDate": "2024-01", "endDate": None},
                "company": {"en": "Acme Systems"},
                "title": {"en": "Software Engineer"},
                "location": {"en": "Paris, France"},
                "detailedDescription": {
                    "en": ["Architected *Next.js* portal serving 120+ cases."]
                },
            }
        ],
        "volunteering": [
            {
                "_id": "vol-1",
                "organizationUrl": "https://outreach.test",
                "timeline": {"startDate": "2026-09", "endDate": "2026-10"},
                "organization": {"en": "Student Outreach"},
                "roleTitle": {"en": "Team Coordinator"},
                "location": {"en": "Paris"},
                "detailedDescription": {"en": ["Coordinated 6 nocturnal patrols."]},
            }
        ],
        "achievements": [
            {
                "_id": "ach-1",
                "link": "https://brafitec.test",
                "dateIssued": ["2025-09", "2026-06"],
                "event": {"en": "BRAFITEC Excellence Scholarship"},
                "awardOrRole": {"en": "Top 100 Nationwide"},
                "issuer": {"en": "CAPES & CDEFI"},
            },
            {
                "_id": "ach-2",
                "link": "",
                "dateIssued": ["2026-06"],
                "event": {"en": "Airbus & IBM Hackathon"},
                "awardOrRole": {"en": "Top 10 Finalist"},
                "issuer": {"en": "Airbus & IBM"},
            },
        ],
        "interests": [
            {
                "_id": "int-1",
                "title": {"en": "Chess", "fr": "Échecs", "pt-br": "Xadrez"},
                "description": {
                    "en": "Tournament tactics",
                    "fr": "Tactique de tournoi",
                    "pt-br": "Tática de torneio",
                },
            }
        ],
    }


class TestLatexRendererHelpers(unittest.TestCase):
    """Test inline formatting, date localization, and anti-chronological sorting."""

    def test_markdown_to_latex_inline_escapes_and_converts_emphasis(self) -> None:
        """Convert Markdown bold/italic, DB syntax, special chars, and FR NBSP."""
        standard = markdown_to_latex_inline(
            "Built **C# & 100%** *fast* code.", language="en"
        )
        self.assertIn(r"\textbf{C\# \& 100\%}", standard)
        self.assertIn(r"\textit{fast}", standard)

        db_mode = markdown_to_latex_inline(
            "Built *bold* and **italic** text.", language="en", db_syntax=True
        )
        self.assertIn(r"\textbf{bold}", db_mode)
        self.assertIn(r"\textit{italic}", db_mode)

        french = markdown_to_latex_inline("Score : 100% ; exact.", language="fr")
        self.assertIn("Score~: 100\\%~; exact.", french)
        self.assertEqual(markdown_to_latex_inline("", language="en"), "")

    def test_date_formatters_handle_locales_and_edge_cases(self) -> None:
        """Verify localized month names, ongoing coursework dates, and multi-date achievements."""
        self.assertEqual(format_year_month("2026-02", "fr"), "Févr. 2026")
        self.assertEqual(format_year_month("2026-02", "pt-br"), "Fev 2026")
        self.assertEqual(format_year_month("2026", "en"), "2026")
        self.assertEqual(format_year_month("", "en"), "")
        self.assertEqual(format_year_month("Spring 2026", "en"), "Spring 2026")

        self.assertEqual(
            format_entry_timeline({"startDate": "2026-06", "endDate": "2026-06"}, "en"),
            "Jun 2026",
        )
        self.assertEqual(
            format_entry_timeline({"startDate": "2024-01", "endDate": None}, "fr"),
            "Janv. 2024 -- Présent",
        )
        self.assertEqual(format_entry_timeline(None, "en"), "")

        ongoing_entry = _sample_profile()["education"][0]
        self.assertEqual(
            format_education_date(ongoing_entry, "en", one_page=False),
            "Expected: Dec 2028 (Coursework: Jun 2027)",
        )
        self.assertEqual(
            format_education_date(ongoing_entry, "en", one_page=True),
            "Expected: Dec 2028",
        )
        self.assertEqual(
            format_education_date(
                {"timeline": {"endDate": "2023-05"}, "metadata": {"ongoing": False}},
                "pt-br",
            ),
            "Concluído: Mai 2023",
        )

        self.assertEqual(
            format_achievement_dates(["2026-06", "2025-09", "2025-01"], "en"),
            r"2025 \& 2026",
        )
        self.assertEqual(format_achievement_dates("2025 & 2026", "en"), r"2025 \& 2026")
        self.assertEqual(format_achievement_dates(["2026-06"], "fr"), "Juin 2026")
        self.assertEqual(format_achievement_dates([], "en"), "")

    def test_sort_entries_antichronological_places_ongoing_first(self) -> None:
        """Ongoing entries precede dated ones, tie-breaking alphabetically."""
        items: list[dict[str, Any]] = [
            {"name": {"en": "Beta"}, "timeline": {"startDate": "2025-01", "endDate": "2026-01"}},
            {"name": {"en": "Alpha"}, "timeline": {"startDate": "2025-01", "endDate": "2026-01"}},
            {"name": {"en": "Current"}, "timeline": {"startDate": "2024-01", "endDate": None}},
        ]
        ordered = sort_entries_antichronological(items, "en")
        self.assertEqual(
            [item["name"]["en"] for item in ordered],
            ["Current", "Alpha", "Beta"],
        )


class TestDeterministicLatexCompilation(unittest.TestCase):
    """Verify Master CV and curated selection rendering compile cleanly with pdflatex."""

    def test_render_master_cv_across_all_three_locales(self) -> None:
        """Render Master CV in EN, FR, PT-BR and verify real pdflatex compilation."""
        profile = _sample_profile()
        has_pdflatex = shutil.which("pdflatex") is not None

        with tempfile.TemporaryDirectory() as tmp_dir:
            compiler = PDFCompiler(output_dir=tmp_dir)
            for lang, expected_section, expected_soft in (
                ("en", r"\section{Volunteering \& Leadership}", "Soft Skills"),
                ("fr", r"\section{Engagement Associatif \& Bénévolat}", "Savoir-être"),
                ("pt-br", r"\section{Voluntariado \& Liderança}", "Competências Comportamentais"),
            ):
                sanitized = sanitize_professional_data(
                    profile, "master_cv", target_language=lang
                )
                latex = render_deterministic_master_cv(sanitized, language=lang)
                self.assertIn(r"\needspace{8em}", latex)
                self.assertIn(expected_section, latex)
                self.assertIn(expected_soft, latex)
                self.assertIn(r"2025 \& 2026", latex)
                self.assertIn(r"\textcolor{black}{\textbf{CentraleSupélec}}", latex)
                if has_pdflatex:
                    compiled = compiler.compile_detailed(
                        latex_code=latex,
                        document_type="resume",
                        language=lang,
                        role="master-cv",
                        company="none",
                        country="none",
                        strategy="master_cv",
                        max_pages=None,
                    )
                    self.assertTrue(
                        compiled.success,
                        f"Master CV ({lang}) failed pdflatex: {compiled.diagnostics}",
                    )
                    self.assertIsNotNone(compiled.page_count)
                    self.assertGreaterEqual(compiled.page_count or 0, 1)

    def test_render_selection_generalist_and_targeted_rules(self) -> None:
        """Verify 1-page generalist/targeted privacy, Soft Skills omission, and compilation."""
        profile = _sample_profile()
        san_en = sanitize_professional_data(
            profile, "generalist_online_resume", target_language="en"
        )
        gen_sel = build_default_generalist_selection(
            san_en, language="en", cultural_standard="anglo_saxon"
        )
        gen_latex = render_resume_from_selection(
            san_en,
            gen_sel,
            strategy="generalist_online_resume",
            language="en",
            cultural_standard="anglo_saxon",
        )
        self.assertNotIn("+33 6 12 34 56 78", gen_latex)
        self.assertNotIn("Soft Skills", gen_latex)
        self.assertNotIn(r"\section{Interests}", gen_latex)

        san_fr = sanitize_professional_data(
            profile, "targeted_resume", target_language="fr"
        )
        targeted_sel = ResumeSelectionPayload(
            summary="Candidature ciblée : **quant**.",
            seeking_headline="RECHERCHE : STAGE QUANTITATIF (JUIL. 2027)",
            education_ids=("edu-cs",),
            project_ids=("proj-1",),
            experience_ids=("exp-1",),
            achievement_ids=("ach-1",),
            interest_ids=("int-1",),
            bullet_overrides={"proj-1": ("Modèle **XGBoost** calibré (Brier 0,18).",)},
            include_github_footnote=True,
        )
        targeted_latex = render_resume_from_selection(
            san_fr,
            targeted_sel,
            strategy="targeted_resume",
            language="fr",
            cultural_standard="continental",
        )
        self.assertIn("RECHERCHE~: STAGE QUANTITATIF", targeted_latex)
        self.assertIn("Modèle \\textbf{XGBoost} calibré", targeted_latex)
        self.assertIn(r"\section{Centres d'Intérêt}", targeted_latex)
        self.assertIn("profil GitHub", targeted_latex)

        if shutil.which("pdflatex") is not None:
            with tempfile.TemporaryDirectory() as tmp_dir:
                compiler = PDFCompiler(output_dir=tmp_dir)
                compiled = compiler.compile_detailed(
                    latex_code=gen_latex,
                    document_type="resume",
                    language="en",
                    role="generalist-online-resume",
                    company="none",
                    country="none",
                    strategy="generalist_online_resume",
                    max_pages=1,
                )
                self.assertTrue(compiled.success, f"Errors: {compiled.diagnostics}")
                self.assertEqual(compiled.page_count, 1)


class TestDeterministicPipelineIntegration(unittest.TestCase):
    """Verify SSE pipeline bypasses LLMs for Master CV and REST endpoint works."""

    def test_master_cv_sse_stream_uses_zero_llm_calls(self) -> None:
        """Stream multi-language Master CV without invoking Reasoner or Coder LLMs."""
        fake_db = MagicMock()
        fake_db.get_professional_data.return_value = _sample_profile()
        fake_db.get_historical_documents.return_value = []

        def _forbid_llm(*_args: Any, **_kwargs: Any) -> Any:
            raise AssertionError("LLM must not be instantiated for deterministic Master CV")

        with tempfile.TemporaryDirectory() as tmp_dir:
            studio = DocumentStudioService(
                db_factory=lambda: fake_db,
                reasoner_factory=_forbid_llm,
                coder_factory=_forbid_llm,
                compiler=PDFCompiler(output_dir=tmp_dir),
            )
            client = TestClient(create_app(studio))
            resp = client.post(
                "/api/pipeline/stream",
                json={
                    "strategy": "master_cv",
                    "languages": ["en", "fr"],
                    "provider": "gemini",
                },
            )
            self.assertEqual(resp.status_code, 200)
            body = resp.text
            self.assertIn("0 AI tokens", body)
            self.assertIn("event: latex", body)
            self.assertIn("event: compiled", body)
            self.assertIn("event: done", body)

    def test_render_deterministic_endpoint_and_missing_profile_404(self) -> None:
        """Exercise POST /api/latex/render-deterministic for Master CV, selection, and 404."""
        fake_db = MagicMock()
        fake_db.get_professional_data.return_value = _sample_profile()
        with tempfile.TemporaryDirectory() as tmp_dir:
            studio = DocumentStudioService(
                db_factory=lambda: fake_db,
                compiler=PDFCompiler(output_dir=tmp_dir),
            )
            client = TestClient(create_app(studio))
            res = client.post(
                "/api/latex/render-deterministic",
                json={
                    "strategy": "generalist_online_resume",
                    "language": "en",
                    "compile_pdf": False,
                },
            )
            self.assertEqual(res.status_code, 200)
            self.assertIn(r"\section{Education}", res.json()["latex_code"])

            res_master = client.post(
                "/api/latex/render-deterministic",
                json={
                    "strategy": "master_cv",
                    "language": "pt-br",
                    "compile_pdf": True,
                },
            )
            self.assertEqual(res_master.status_code, 200)
            self.assertIn(r"\section{Formação Acadêmica}", res_master.json()["latex_code"])

            fake_db.get_professional_data.return_value = None
            res_404 = client.post(
                "/api/latex/render-deterministic",
                json={"strategy": "master_cv", "language": "en", "compile_pdf": False},
            )
            self.assertEqual(res_404.status_code, 404)


if __name__ == "__main__":
    unittest.main()
