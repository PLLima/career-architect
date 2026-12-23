"""
Unit and real-pdflatex compilation tests for the deterministic JSON-to-LaTeX engine.
"""

from __future__ import annotations

import re
import shutil
import subprocess
import tempfile
import unittest
from typing import Any
from unittest.mock import MagicMock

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
from tests.shared_fixtures import LocalClient, trilingual_profile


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
        units = markdown_to_latex_inline("Preuve à **100 %** pour 20 €.", language="fr")
        self.assertEqual(units, "Preuve à \\textbf{100~\\%} pour 20~€.")
        self.assertEqual(markdown_to_latex_inline("", language="en"), "")

    def test_date_formatters_handle_locales_and_edge_cases(self) -> None:
        """Verify localized month names, ongoing coursework dates, and multi-date achievements."""
        self.assertEqual(format_year_month("2026-02", "fr"), "Févr. 2026")
        # Portuguese joins the month to its year, as every Portuguese document does.
        self.assertEqual(format_year_month("2026-02", "pt-br"), "Fev de 2026")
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

        ongoing_entry = trilingual_profile()["education"][0]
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
            "Concluído: Mai de 2023",
        )

        self.assertEqual(
            format_achievement_dates(["2026-06", "2025-09", "2025-01"], "en"),
            r"2025 \& 2026",
        )
        self.assertEqual(format_achievement_dates("2025 & 2026", "en"), r"2025 \& 2026")
        self.assertEqual(format_achievement_dates(["2026-06"], "fr"), "Juin 2026")
        self.assertEqual(
            format_entry_timeline({"startDate": "2024-01", "endDate": "2025-03"}, "pt-br"),
            "Jan de 2024 -- Mar de 2025",
        )
        self.assertEqual(format_achievement_dates([], "en"), "")

    def test_sort_entries_antichronological_places_ongoing_first(self) -> None:
        """Ongoing entries precede dated ones; the same dates keep the order they come in."""
        items: list[dict[str, Any]] = [
            {"name": {"en": "Beta"}, "timeline": {"startDate": "2025-01", "endDate": "2026-01"}},
            {"name": {"en": "Alpha"}, "timeline": {"startDate": "2025-01", "endDate": "2026-01"}},
            {"name": {"en": "Current"}, "timeline": {"startDate": "2024-01", "endDate": None}},
        ]
        ordered = sort_entries_antichronological(items)
        self.assertEqual(
            [item["name"]["en"] for item in ordered],
            ["Current", "Beta", "Alpha"],
        )

    def test_entries_with_the_same_dates_keep_one_order_in_every_language(self) -> None:
        """Ties follow the English titles, even where a translation sorts the other way."""
        profile = trilingual_profile()
        station, rover = profile["projects"][:2]
        rover["name"] = {"en": "Lunar Rover", "fr": "Rover lunaire", "pt-br": "Rover lunar"}
        station["name"] = {
            "en": "Weather Station",
            "fr": "Abri météo",
            "pt-br": "Estação meteorológica",
        }
        for project in (rover, station):
            project["timeline"] = {"startDate": "2025-11", "endDate": "2025-11"}
        for language in ("en", "fr", "pt-br"):
            with self.subTest(language=language):
                data = sanitize_professional_data(profile, "master_cv", target_language=language)
                latex = render_deterministic_master_cv(data, language=language)
                self.assertLess(
                    latex.index(rover["name"][language]), latex.index(station["name"][language])
                )


class TestDeterministicLatexCompilation(unittest.TestCase):
    """Verify Master CV and curated selection rendering compile cleanly with pdflatex."""

    @unittest.skipUnless(
        shutil.which("pdflatex") and shutil.which("pdftotext"), "needs TeX Live and Poppler"
    )
    def test_master_cv_pages_are_filled_before_the_next_one_starts(self) -> None:
        """An entry moves to the next page only when it does not fit, and stays whole."""
        profile = trilingual_profile()
        template = profile["projects"][0]
        profile["projects"] = [
            {
                **template,
                "_id": f"project-{number}",
                "name": {"en": f"Entry {number}"},
                "timeline": {"startDate": f"20{50 - number}-01", "endDate": f"20{50 - number}-02"},
                "detailedDescription": {
                    "en": ["One of the facts about this project, in a few words. " * 5] * 7
                },
            }
            for number in range(25)
        ]
        data = sanitize_professional_data(profile, "master_cv", target_language="en")
        with tempfile.TemporaryDirectory() as tmp_dir:
            result = PDFCompiler(output_dir=tmp_dir).compile_detailed(
                latex_code=render_deterministic_master_cv(data, language="en"),
                document_type="resume",
                language="en",
                strategy="master_cv",
                max_pages=None,
            )
            assert result.pdf_path is not None
            boxes = subprocess.run(
                ["pdftotext", "-bbox-layout", result.pdf_path, "-"],
                capture_output=True,
                encoding="utf-8",
                check=True,
            ).stdout
        pages = boxes.split("<page ")[1:]
        self.assertGreater(len(pages), 3)
        for page in pages[:-1]:
            lines = sorted(
                (float(bottom), " ".join(re.findall(r">([^<]+)</word>", words)))
                for bottom, words in re.findall(
                    r'<line [^>]*yMax="([\d.]+)">(.*?)</line>', page, re.DOTALL
                )
            )
            end, last_line = lines[-1]
            # The page holds text down to 760 points. A name with its first bullet is the
            # most that may have to move, never the whole entry.
            self.assertGreater(end, 705, last_line)
            self.assertFalse(last_line.startswith("Entry "), last_line)

    def test_render_master_cv_across_all_three_locales(self) -> None:
        """Render Master CV in EN, FR, PT-BR and verify real pdflatex compilation."""
        profile = trilingual_profile()
        has_pdflatex = shutil.which("pdflatex") is not None

        with tempfile.TemporaryDirectory() as tmp_dir:
            compiler = PDFCompiler(output_dir=tmp_dir)
            for lang, expected_section, expected_soft in (
                ("en", r"\section{Volunteering \& Leadership}", "Soft Skills"),
                ("fr", r"\section{Engagement associatif et bénévolat}", "Savoir-être"),
                ("pt-br", r"\section{Voluntariado e Liderança}", "Competências Comportamentais"),
            ):
                sanitized = sanitize_professional_data(
                    profile, "master_cv", target_language=lang
                )
                latex = render_deterministic_master_cv(sanitized, language=lang)
                self.assertIn(r"\needspace{8em}", latex)
                # Like every other resume, the summary's first line steps in.
                summary = latex.split(r"\section{", 2)[1]
                self.assertIn("\n" + r"\noindent\hspace*{1.2em}", summary)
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

    def test_master_cv_shows_every_entry_in_every_language(self) -> None:
        """No language of the Master CV leaves out an entry, even an untranslated one."""
        for language in ("en", "fr", "pt-br"):
            profile = sanitize_professional_data(
                trilingual_profile(), "master_cv", target_language=language
            )
            latex = render_deterministic_master_cv(profile, language=language)
            for title in (
                "CentraleSup", "Alliance Fran", "Aircraft Corrosion", "UK Energy", "Acme Systems",
                "Student Outreach", "BRAFITEC Excellence", "Hackathon",
            ):
                self.assertIn(title, latex, language)

    def test_master_cv_says_each_education_fact_once(self) -> None:
        """The one-page text only stands in when an entry has no highlights or details."""
        profile = sanitize_professional_data(
            trilingual_profile(), "master_cv", target_language="en"
        )
        latex = render_deterministic_master_cv(profile, language="en")
        self.assertIn("Ranked 2nd out of 26 candidates.", latex)
        self.assertIn("Distributed Systems", latex)
        self.assertNotIn("100\\% merit", latex)
        self.assertIn("Completed intensive C1 preparation.", latex)
        degree = profile["education"][0]
        for field in ("highlights", "detailedDescription"):
            degree.pop(field)
        self.assertIn("100\\% merit", render_deterministic_master_cv(profile, language="en"))

    def test_render_selection_generalist_and_targeted_rules(self) -> None:
        """Verify 1-page generalist/targeted privacy, Soft Skills omission, and compilation."""
        profile = trilingual_profile()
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
        self.assertIn(r"\noindent\hspace*{1.2em}", gen_latex)
        handout = render_resume_from_selection(
            san_en, gen_sel, strategy="networking_resume", language="en"
        )
        self.assertNotIn(r"\noindent\hspace*{1.2em}", handout)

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
        self.assertIn(r"\section{Centres d'intérêt}", targeted_latex)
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
        fake_db.get_professional_data.return_value = trilingual_profile()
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
            client = LocalClient(create_app(studio))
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
        fake_db.get_professional_data.return_value = trilingual_profile()
        with tempfile.TemporaryDirectory() as tmp_dir:
            studio = DocumentStudioService(
                db_factory=lambda: fake_db,
                compiler=PDFCompiler(output_dir=tmp_dir),
            )
            client = LocalClient(create_app(studio))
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
