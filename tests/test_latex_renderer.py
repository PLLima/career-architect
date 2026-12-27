"""
Unit and real-pdflatex compilation tests for the resumes that Python writes.
"""

from __future__ import annotations

import re
import shutil
import subprocess
import tempfile
import unittest
from datetime import UTC, datetime
from typing import Any
from unittest.mock import MagicMock, patch

from src.api.app import create_app
from src.api.service import DocumentStudioService
from src.prompts.strategy_rules import CulturalStandard
from src.utils.data_sanitizer import sanitize_professional_data
from src.utils.latex_formatting import (
    format_achievement_dates,
    format_education_date,
    format_entry_timeline,
    format_year_month,
    markdown_to_latex_inline,
    plain_to_latex,
    sort_entries_antichronological,
)
from src.utils.latex_renderer import render_deterministic_master_cv, render_resume
from src.utils.latex_scaffold import TYPED_CHARACTERS
from src.utils.pdf_compiler import PDFCompiler
from src.utils.resume_content import ResumeChoice, ResumeContent, build_resume_content
from src.utils.resume_plan import read_plan, write_plan
from tests.shared_fixtures import LocalClient, rich_profile, trilingual_profile


class TestLatexRendererHelpers(unittest.TestCase):
    """Test inline formatting, date localization, and anti-chronological sorting."""

    def test_markdown_to_latex_inline_escapes_and_converts_emphasis(self) -> None:
        """Convert Markdown bold/italic, special chars, and FR NBSP."""
        standard = markdown_to_latex_inline(
            "Built **C# & 100%** *fast* code.", language="en"
        )
        self.assertIn(r"\textbf{C\# \& 100\%}", standard)
        self.assertIn(r"\textit{fast}", standard)

        french = markdown_to_latex_inline("Score : 100% ; exact.", language="fr")
        self.assertIn("Score~: 100\\%~; exact.", french)
        units = markdown_to_latex_inline("Preuve à **100 %** pour 20 €.", language="fr")
        self.assertEqual(units, "Preuve à \\textbf{100~\\%} pour 20~€.")
        self.assertEqual(markdown_to_latex_inline("40 000 lignes", language="fr"), "40~000 lignes")
        self.assertEqual(markdown_to_latex_inline("", language="en"), "")

    def test_links_quotes_and_code_become_what_they_mean(self) -> None:
        """A linked document stays a link, and straight quotes print as the language's own."""
        self.assertEqual(
            markdown_to_latex_inline("Read **[the *R&D* thesis](https://ada.dev/a%20b#c)** now"),
            r"Read \textbf{\href{https://ada.dev/a\%20b\#c}{the \textit{R\&D} thesis}} now",
        )
        quoted = markdown_to_latex_inline("A \"**big** win\" by 'us'")
        self.assertEqual(quoted, r"A “\textbf{big} win” by ‘us’")
        self.assertEqual(
            markdown_to_latex_inline('Le "prix" et « l\'or »', language="fr"),
            "Le «~prix~» et «~l'or~»",
        )
        code = markdown_to_latex_inline("Ran `uv_sync`, the teams' tool")
        self.assertEqual(code, r"Ran uv\_sync, the teams' tool")
        self.assertEqual(plain_to_latex('A 5" *screen*'), r"A 5\textquotedbl{} *screen*")

    @unittest.skipUnless(shutil.which("pdflatex"), "needs TeX Live")
    def test_every_typed_character_compiles_in_every_language(self) -> None:
        """Characters that people paste into a text and no pdflatex font has."""
        signs = "→←↔⇒⇐⇔≥≤≠≈∞√∑Δ∆ΣΩαβγδεθλμπσφω−×÷±°•…–—“”‘’«»€" + '"'
        signs += "".join(map(chr, TYPED_CHARACTERS))
        with tempfile.TemporaryDirectory() as tmp_dir:
            for language in ("en", "fr", "pt-br"):
                data = sanitize_professional_data(
                    trilingual_profile(), "targeted_resume", target_language=language
                )
                content = build_resume_content(
                    data,
                    ResumeChoice(refs=("proj-1",), summary=" a ".join(signs)),
                    language=language,
                    strategy="targeted_resume",
                    cultural_standard="anglo_saxon",
                )
                result = PDFCompiler(output_dir=tmp_dir).compile_detailed(
                    latex_code=render_resume(content, data, cultural_standard="anglo_saxon"),
                    document_type="resume",
                    language=language,
                    strategy="targeted_resume",
                )
                self.assertTrue(result.success, (language, result.diagnostics))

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
            format_education_date(ongoing_entry, "fr", one_page=False),
            "Diplôme attendu\u00a0: Déc. 2028 (Fin de cours\u00a0: Juin 2027)",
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
            "2025 & 2026",
        )
        self.assertEqual(format_achievement_dates("2025 & 2026", "en"), "2025 & 2026")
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
    """Verify the Master CV compiles cleanly with pdflatex."""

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


_ALL_REFS = tuple(
    f"{kind}-{number}"
    for kind, most in (("edu", 2), ("proj", 4), ("exp", 4), ("award", 3), ("int", 4))
    for number in range(1, most + 1)
)


def _data(strategy: str, language: str) -> dict[str, Any]:
    return sanitize_professional_data(rich_profile(), strategy, target_language=language)


def _page(
    strategy: str,
    language: str = "en",
    standard: CulturalStandard | None = None,
    **choice: Any,
) -> tuple[ResumeContent, str]:
    """The content and the LaTeX body of a one-page resume of the invented profile."""
    data = _data(strategy, language)
    fields = {
        "refs": _ALL_REFS,
        "target_matches": frozenset({"proj-1", "exp-1"}),
        "headline": "SEEKING INTERNSHIP -- 6 MONTHS" if strategy == "networking_resume" else "",
        "summary": "Builds **embedded** systems.",
        "skill_ids": frozenset({"skill-1", "skill-2"}),
        **choice,
    }
    default: CulturalStandard = "anglo_saxon" if language == "en" else "continental"
    cultural_standard = standard or default
    content = build_resume_content(
        data,
        ResumeChoice(**fields),
        language=language,
        strategy=strategy,
        cultural_standard=cultural_standard,
    )
    latex = render_resume(content, data, cultural_standard=cultural_standard)
    return content, latex.split(r"\begin{document}")[1]


class TestOnePageResumes(unittest.TestCase):
    """The page keeps the look and the rules of the documents that a model used to write."""

    def test_sections_follow_the_order_of_each_strategy(self) -> None:
        """A handout shows its jobs first and no achievements; interests are continental."""
        orders: tuple[tuple[str, CulturalStandard, list[str]], ...] = (
            ("targeted_resume", "anglo_saxon",
             ["summary", "education", "skills", "projects", "experiences", "achievements"]),
            ("generalist_online_resume", "continental",
             ["summary", "education", "skills", "projects", "experiences", "achievements",
              "interests"]),
            ("networking_resume", "anglo_saxon",
             ["summary", "education", "skills", "experiences", "projects"]),
            ("networking_resume", "continental",
             ["summary", "education", "skills", "experiences", "projects", "interests"]),
        )
        for strategy, standard, expected in orders:
            content, body = _page(strategy, standard=standard)
            self.assertEqual([section.name for section in content.sections], expected)
            self.assertEqual(
                re.findall(r"\\section\{([^}]*)\}", body),
                [section.title.replace("&", r"\&") for section in content.sections],
            )

    def test_none_chosen_is_not_none_given(self) -> None:
        """A section without a chosen entry stays out, and an unknown one costs nothing else."""
        content, body = _page("targeted_resume", refs=("proj-2", "proj-9", "exp-7"))
        self.assertEqual(
            [section.name for section in content.sections], ["summary", "skills", "projects"]
        )
        self.assertEqual(len(content.section("projects").entries), 1)
        self.assertNotIn("Achievements", body)

    def test_only_a_target_match_of_a_posting_is_told_in_full(self) -> None:
        """The other entries, and those of the other strategies, take one brief bullet."""
        content, _ = _page("targeted_resume")
        jobs = content.section("experiences").entries
        self.assertEqual([len(job.bullets) for job in jobs], [3, 1, 1, 1])
        self.assertEqual([job.tag for job in jobs], ["target", *["secondary"] * 3])
        for strategy in ("generalist_online_resume", "networking_resume"):
            content, _ = _page(strategy)
            jobs = content.section("experiences").entries
            self.assertEqual({len(job.bullets) for job in jobs}, {1})

    def test_the_continental_page_has_room_for_three_details(self) -> None:
        """The Anglo-Saxon one shows them all, however many there are."""
        details = {"proj-1": tuple(f"Detail {number}." for number in range(5))}
        shown_in: dict[CulturalStandard, int] = {"anglo_saxon": 5, "continental": 3}
        for standard, shown in shown_in.items():
            content, _ = _page("targeted_resume", standard=standard, bullets=details)
            self.assertEqual(len(content.section("projects").entries[0].bullets), shown)

    def test_a_missing_text_is_stood_in_for(self) -> None:
        """An entry with only one of its two texts shows that one."""
        profile = rich_profile()
        brief_only, details_only = profile["projects"][0], profile["projects"][1]
        profile["projects"] = [brief_only, details_only] = [
            {**brief_only, "detailedDescription": {}}, {**details_only, "briefDescription": {}}
        ]
        data = sanitize_professional_data(profile, "targeted_resume", target_language="en")
        content = build_resume_content(
            data,
            ResumeChoice(refs=("proj-1", "proj-2"), target_matches=frozenset({"proj-1"})),
            language="en",
            strategy="targeted_resume",
            cultural_standard="anglo_saxon",
        )
        first, second = content.section("projects").entries
        self.assertTrue(first.bullets[0].startswith("Real-time"))
        self.assertEqual(len(second.bullets), 1)
        self.assertTrue(second.bullets[0].startswith("Built an **XGBoost**"))

    def test_a_degree_says_its_next_milestone(self) -> None:
        """The end of the courses while it is still ahead, then the end of the degree."""
        for month, expected in ((9, "Expected: Jun 2027"), (19, "Expected: Dec 2028")):
            now = datetime(2026 + month // 12, month % 12, 1, tzinfo=UTC)
            with patch("src.utils.latex_formatting.local_now", return_value=now):
                content, _ = _page("targeted_resume")
                self.assertEqual(content.section("education").entries[0].date, expected)
        finished = {"timeline": {"startDate": "2020-01", "endDate": "2022-06"}}
        completed = format_education_date(finished, "en", one_page=True)
        self.assertEqual(completed, "Completed: Jun 2022")
        for entry in ({"timeline": {"startDate": "2020-01"}}, {}):
            self.assertEqual(format_education_date(entry, "en", one_page=True), "")

    def test_the_handout_opens_with_its_headline(self) -> None:
        """Inside the summary, flush left and black, with the pitch below it."""
        _, body = _page("networking_resume")
        self.assertIn(
            "\\section{Professional Summary}\n"
            "\\noindent\\textbf{SEEKING INTERNSHIP -- 6 MONTHS} \\\\\n"
            "Builds \\textbf{embedded} systems.\n",
            body,
        )
        _, only_headline = _page("networking_resume", summary="")
        self.assertIn("\\noindent\\textbf{SEEKING INTERNSHIP -- 6 MONTHS}\n\n", only_headline)
        _, without = _page("networking_resume", headline="")
        self.assertIn("\\noindent Builds", without)
        _, targeted = _page("targeted_resume")
        self.assertIn(r"\noindent\hspace*{1.2em}Builds", targeted)

    def test_the_footnote_points_to_the_profile_of_the_person(self) -> None:
        """Under the projects of an online resume, never on a handout or without a profile."""
        for strategy in ("targeted_resume", "generalist_online_resume"):
            _, body = _page(strategy, "fr")
            footnote = r"\href{https://github.com/ada}{profil GitHub}.}\par\vspace{-1mm}"
            self.assertLess(body.index(footnote), body.index("Expérience professionnelle"))
        self.assertNotIn("footnotesize *", _page("networking_resume")[1])
        content, _ = _page("targeted_resume")
        self.assertNotIn("GitHub profile", render_resume(content, {"name": "Ada"}))

    def test_skills_and_interests_take_a_line_each(self) -> None:
        """Flat lists at the left edge; the Master CV says its interests in one line."""
        _, body = _page("generalist_online_resume", "fr")
        self.assertIn("  \\item \\textbf{Langages de programmation~:} C++, Python\n", body)
        self.assertIn("  \\item \\textbf{Échecs~:} Tactique de tournoi\n", body)
        self.assertEqual(body.count("[leftmargin=0pt, label={}"), 2)
        self.assertNotIn(r"\needspace", body)

    def test_what_a_person_typed_into_the_plan_is_printed(self) -> None:
        """Skills without a category, an entry without a text and a second paragraph."""
        plan = (
            "## Professional Summary\nFirst.\nSecond.\n## Technical & Language Skills\n- Zig, C\n"
            "## Technical Projects\n### **Rover**\n### **Lab**\n**Date:** 2026\n"
        )
        content = read_plan(plan, strategy="targeted_resume", language="en")
        assert content is not None
        self.assertEqual(write_plan(content).replace("\n\n", "\n"), plan.strip())
        body = render_resume(content, _data("targeted_resume", "en"))
        self.assertIn("\\hspace*{1.2em}First.\n\nSecond.\n", body)
        self.assertIn("  \\item Zig, C\n", body)
        self.assertIn("\\resumeDatedLine{\\textbf{Rover}}{}\n\\par", body)
        self.assertIn(r"\resumeDatedLine{\textbf{Lab}}{2026}", body)

    def test_a_long_title_wraps_and_its_date_stays_at_the_edge(self) -> None:
        """No line runs over the margin, in the resumes and in the Master CV."""
        long_name = "Hourly Energy Demand Forecasting for 14 Regions of the United Kingdom"
        for strategy in ("targeted_resume", "master_cv"):
            _, body = _page(strategy)
            line = next(line for line in body.splitlines() if long_name in line)
            self.assertIn(r"\resumeDatedLine{\href{", line)
            self.assertTrue(line.endswith("{Nov 2025 -- Jan 2026}"))

    def test_an_unknown_standard_follows_the_language(self) -> None:
        """An older app sends none: the page is then the usual one of its language."""
        for language, has_photo in (("en", False), ("fr", True)):
            content, _ = _page("targeted_resume", language)
            data = _data("targeted_resume", language)
            self.assertEqual("ProfilePhoto_light.jpg" in render_resume(content, data), has_photo)

    @unittest.skipUnless(shutil.which("pdflatex"), "needs TeX Live")
    def test_every_resume_compiles_on_one_page(self) -> None:
        """Three strategies in three languages, with characters that LaTeX needs help with."""
        with tempfile.TemporaryDirectory() as tmp_dir:
            for strategy in ("generalist_online_resume", "targeted_resume", "networking_resume"):
                for language in ("en", "fr", "pt-br"):
                    data = _data(strategy, language)
                    result = PDFCompiler(output_dir=tmp_dir).compile_detailed(
                        latex_code=render_resume(_page(strategy, language)[0], data),
                        document_type="resume",
                        language=language,
                        strategy=strategy,
                        max_pages=1,
                    )
                    with self.subTest(strategy=strategy, language=language):
                        self.assertTrue(result.success, result.diagnostics)
                        self.assertEqual(result.page_count, 1)


class TestDeterministicPipelineIntegration(unittest.TestCase):
    """Verify the pipeline bypasses LLMs for the Master CV."""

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


if __name__ == "__main__":
    unittest.main()
