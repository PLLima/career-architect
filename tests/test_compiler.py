"""
Unit tests for deterministic PDF metadata stripping, LaTeX cleaning, error parsing,
asset hydration, and pdflatex compilation.
"""

import datetime
import os
import tempfile
import unittest
from collections.abc import Sequence
from pathlib import Path
from unittest.mock import MagicMock, patch

from PIL import Image

from src.utils.pdf_compiler import (
    LatexDiagnostic,
    PDFCompiler,
    build_auto_repair_feedback,
    ensure_vector_fonts,
    estimate_full_time_years_of_experience,
    find_referenced_latex_assets,
    get_pdf_page_count,
    guard_managed_images,
    is_single_page_strategy,
    parse_pdflatex_diagnostics,
    render_pdf_page_png,
    resolve_max_pages,
    slugify_filename_segment,
    strip_latex_metadata,
)


class TestPDFMetadataSanitization(unittest.TestCase):
    """Test cases for deterministic LaTeX PDF metadata stripping."""

    def test_injects_all_directives_without_hyperref(self):
        """Verify metadata directives are injected safely for docs omitting hyperref."""
        minimal_tex = (
            "\\documentclass{article}\n"
            "\\begin{document}\n"
            "Hello world.\n"
            "\\end{document}\n"
        )

        result = strip_latex_metadata(minimal_tex)

        expected_directives = [
            r"\pdfinfoomitdate=1",
            r"\pdfsuppressptexinfo=-1",
            r"\ifdefined\pdftrailerid\pdftrailerid{}\fi",
            (
                r"\AtBeginDocument{\ifdefined\hypersetup"
                r"\hypersetup{pdfcreator={},pdfproducer={}}\fi}"
            ),
        ]
        begin_idx = result.index(r"\begin{document}")
        for directive in expected_directives:
            self.assertIn(directive, result)
            self.assertLess(result.index(directive), begin_idx)

    def test_idempotency_no_duplicate_directives(self):
        """Verify running strip_latex_metadata repeatedly does not duplicate commands."""
        minimal_tex = (
            "\\documentclass{article}\n"
            "\\usepackage{hyperref}\n"
            "\\begin{document}\n"
            "Body\n"
            "\\end{document}\n"
        )

        first_pass = strip_latex_metadata(minimal_tex)
        second_pass = strip_latex_metadata(first_pass)

        self.assertEqual(first_pass, second_pass)
        self.assertEqual(second_pass.count(r"\pdfinfoomitdate=1"), 1)
        self.assertEqual(second_pass.count(r"\pdfsuppressptexinfo=-1"), 1)
        self.assertEqual(second_pass.count(r"\pdftrailerid{}"), 1)
        self.assertEqual(second_pass.count("pdfcreator={}"), 1)

    def test_does_not_duplicate_existing_preamble_primitives(self):
        """Verify already-sanitized preambles are left completely untouched."""
        pre_sanitized_tex = (
            "\\documentclass{article}\n"
            "\\usepackage{hyperref}\n"
            "\\pdfinfoomitdate=1\n"
            "\\pdfsuppressptexinfo=-1\n"
            "\\ifdefined\\pdftrailerid\\pdftrailerid{}\\fi\n"
            "\\hypersetup{pdftitle={CV}, pdfauthor={Ada}, "
            "pdfcreator={}, pdfproducer={}}\n"
            "\\begin{document}\n"
            "Body\n"
            "\\end{document}\n"
        )

        result = strip_latex_metadata(pre_sanitized_tex)
        self.assertEqual(result, pre_sanitized_tex)

    def test_injects_only_missing_directives(self):
        """Verify partial preambles receive only missing directives."""
        partial_tex = (
            "\\documentclass{article}\n"
            "\\usepackage{hyperref}\n"
            "\\pdfinfoomitdate=1\n"
            "\\hypersetup{colorlinks=true}\n"
            "\\begin{document}\n"
            "Body\n"
            "\\end{document}\n"
        )

        result = strip_latex_metadata(partial_tex)
        self.assertEqual(result.count(r"\pdfinfoomitdate=1"), 1)
        self.assertIn(r"\pdfsuppressptexinfo=-1", result)
        self.assertIn(r"\ifdefined\pdftrailerid\pdftrailerid{}\fi", result)
        self.assertIn(
            r"\AtBeginDocument{\ifdefined\hypersetup"
            r"\hypersetup{pdfcreator={},pdfproducer={}}\fi}",
            result,
        )

    def test_compiler_writes_sanitized_tex_file(self):
        """Verify PDFCompiler.compile() persists sanitized LaTeX before calling pdflatex."""
        raw_latex = (
            "```latex\n"
            "\\documentclass{article}\n"
            "\\begin{document}\n"
            "Test\n"
            "\\end{document}\n"
            "```"
        )
        with tempfile.TemporaryDirectory() as tmp_dir:
            compiler = PDFCompiler(output_dir=tmp_dir)
            mock_result = MagicMock(returncode=0)
            with patch(
                "src.utils.pdf_compiler.subprocess.run", return_value=mock_result
            ) as mock_run:
                compiler.compile(raw_latex, document_type="resume", language="en")
                mock_run.assert_called_once()

            tex_files = list(Path(tmp_dir).rglob("*.tex"))
            self.assertEqual(len(tex_files), 1)
            written_tex = tex_files[0].read_text(encoding="utf-8")
            self.assertIn(r"\pdfinfoomitdate=1", written_tex)
            self.assertIn(r"\pdfsuppressptexinfo=-1", written_tex)
            self.assertIn(r"\ifdefined\pdftrailerid\pdftrailerid{}\fi", written_tex)
            self.assertIn(
                r"\AtBeginDocument{\ifdefined\hypersetup"
                r"\hypersetup{pdfcreator={},pdfproducer={}}\fi}",
                written_tex,
            )

    def test_clean_latex_code_strips_thinking_blocks_and_fences(self):
        """Verify PDFCompiler removes inline <think> blocks and markdown fences."""
        compiler = PDFCompiler()
        raw = (
            "<think>\nLet me plan the LaTeX margins carefully...\n</think>\n"
            "```latex\n"
            "\\documentclass{article}\n"
            "\\begin{document}\n"
            "Clean CV\n"
            "\\end{document}\n"
            "```"
        )
        cleaned = compiler.clean_latex_code(raw)
        self.assertNotIn("<think>", cleaned)
        self.assertNotIn("plan the LaTeX margins", cleaned)
        self.assertTrue(cleaned.startswith(r"\documentclass{article}"))
        self.assertTrue(cleaned.endswith(r"\end{document}"))

    def test_parse_pdflatex_diagnostics_extracts_errors_and_line_numbers(self):
        """Verify standard TeX `!` errors and file:line errors are parsed cleanly."""
        sample_log = (
            "This is pdfTeX, Version 3.141592653\n"
            "! Undefined control sequence.\n"
            "l.42 \\badmacro{foo}\n"
            "                  bar\n"
            "! LaTeX Error: Environment foo undefined.\n"
            "l.55 \\begin{foo}\n"
            "./resume.tex:77: Missing $ inserted.\n"
        )
        diagnostics = parse_pdflatex_diagnostics(sample_log)
        self.assertEqual(
            diagnostics,
            [
                LatexDiagnostic(
                    message="Undefined control sequence.",
                    line=42,
                    severity="error",
                ),
                LatexDiagnostic(
                    message="LaTeX Error: Environment foo undefined.",
                    line=55,
                    severity="error",
                ),
                LatexDiagnostic(
                    message="Missing $ inserted.",
                    line=77,
                    severity="error",
                ),
            ],
        )

    def test_is_single_page_strategy_rules(self):
        """Verify master_cv allows multiple pages while all other tiers cap at 1 page."""
        self.assertFalse(is_single_page_strategy("master_cv", "resume"))
        for strategy in (
            "targeted_resume",
            "networking_resume",
            "generalist_online_resume",
        ):
            self.assertTrue(is_single_page_strategy(strategy, "resume"))
        self.assertTrue(is_single_page_strategy("master_cv", "cover_letter"))

    def test_compile_detailed_counts_pages_and_flags_overflow_with_real_pdflatex(self):
        """Verify real pdflatex compilation reports page count and flags 1-page overflow."""
        two_page_tex = (
            "\\documentclass{article}\n"
            "\\begin{document}\n"
            "Page 1 content.\n"
            "\\newpage\n"
            "Page 2 content.\n"
            "\\end{document}\n"
        )
        with tempfile.TemporaryDirectory() as tmp_dir:
            compiler = PDFCompiler(output_dir=tmp_dir)
            targeted_result = compiler.compile_detailed(
                two_page_tex,
                document_type="resume",
                language="en",
                strategy="targeted_resume",
            )
            self.assertTrue(targeted_result.success)
            self.assertEqual(targeted_result.page_count, 2)
            self.assertTrue(targeted_result.page_overflow)
            self.assertEqual(targeted_result.diagnostics, ())
            self.assertEqual(get_pdf_page_count(targeted_result.pdf_path), 2)

            master_result = compiler.compile_detailed(
                two_page_tex,
                document_type="resume",
                language="en",
                strategy="master_cv",
            )
            self.assertTrue(master_result.success)
            self.assertEqual(master_result.page_count, 2)
            self.assertFalse(master_result.page_overflow)

    def test_compile_detailed_handles_missing_pdflatex_gracefully(self):
        """Verify missing pdflatex returns structured diagnostic without raising."""
        with tempfile.TemporaryDirectory() as tmp_dir:
            compiler = PDFCompiler(output_dir=tmp_dir)
            with patch(
                "src.utils.pdf_compiler.subprocess.run",
                side_effect=FileNotFoundError(),
            ):
                result = compiler.compile_detailed(
                    r"\documentclass{article}\begin{document}Hi\end{document}",
                    strategy="targeted_resume",
                )
            self.assertFalse(result.success)
            self.assertEqual(result.pdf_path, "")
            self.assertEqual(len(result.diagnostics), 1)
            self.assertIn("pdflatex not found", result.diagnostics[0].message)

    def test_slugify_filename_segment_handles_slashes_spaces_and_accents(self):
        """
        Regression test: French job titles with slashes (e.g. 'Stage - Data Scientist H/F')
        must slugify into flat ASCII segments so compile_detailed never raises FileNotFoundError.
        """
        self.assertEqual(
            slugify_filename_segment("Stage - Data Scientist H/F", "role"),
            "stage-data-scientist-h-f",
        )
        self.assertEqual(
            slugify_filename_segment("États-Unis / Île-de-France", "country"),
            "etats-unis-ile-de-france",
        )
        self.assertEqual(slugify_filename_segment("///", "fallback"), "fallback")

        with tempfile.TemporaryDirectory() as tmp_dir:
            compiler = PDFCompiler(output_dir=tmp_dir)
            result = compiler.compile_detailed(
                r"\documentclass{article}\begin{document}BNP Paribas\end{document}",
                document_type="resume",
                language="fr",
                role="Stage - Data Scientist H/F",
                company="BNP Paribas",
                country="France",
                strategy="targeted_resume",
            )
            self.assertTrue(result.success)
            self.assertIn("stage-data-scientist-h-f_bnp-paribas_france_fr_resume", result.pdf_path)
            self.assertNotIn("H/F", result.pdf_path)

    def test_compiler_hydrates_and_resolves_assets_via_texinputs_with_real_pdflatex(
        self,
    ) -> None:
        """
        Verify PDFCompiler invokes asset_hydrator for referenced ProfilePhoto/Signature
        files and compiles cleanly via TEXINPUTS with real pdflatex.
        """
        tex_with_photo = (
            "\\documentclass{article}\n"
            "\\usepackage{graphicx}\n"
            "\\begin{document}\n"
            "\\includegraphics[width=2cm]{ProfilePhoto_light.jpg}\n"
            "\\end{document}\n"
        )
        self.assertEqual(
            find_referenced_latex_assets(tex_with_photo),
            ("ProfilePhoto_light.jpg",),
        )

        hydrated_calls: list[list[str]] = []

        def _fake_hydrator(names: Sequence[str], target_dir: str) -> None:
            hydrated_calls.append(list(names))
            Path(target_dir).mkdir(parents=True, exist_ok=True)
            img_path = Path(target_dir) / "ProfilePhoto_light.jpg"
            Image.new("RGB", (32, 32), color=(165, 39, 51)).save(img_path, format="JPEG")

        with (
            tempfile.TemporaryDirectory() as tmp_out,
            tempfile.TemporaryDirectory() as tmp_assets,
        ):
            compiler = PDFCompiler(
                output_dir=tmp_out,
                assets_dir=tmp_assets,
                asset_hydrator=_fake_hydrator,
            )
            result = compiler.compile_detailed(
                tex_with_photo,
                document_type="resume",
                language="fr",
                role="data-scientist",
                company="bnp-paribas",
                country="france",
                strategy="targeted_resume",
            )
            self.assertEqual(hydrated_calls, [["ProfilePhoto_light.jpg"]])
            self.assertTrue(result.success, msg=result.log_output)
            self.assertEqual(result.diagnostics, ())
            self.assertEqual(result.page_count, 1)

    def test_the_source_reads_no_private_file_and_runs_no_command(self) -> None:
        """Files outside the document's folder stay out of the PDF; commands do not run."""
        with (
            tempfile.TemporaryDirectory() as tmp_out,
            tempfile.TemporaryDirectory() as tmp_private,
        ):
            private = Path(tmp_private) / "private.txt"
            private.write_text("PRIVATEVALUE", encoding="utf-8")
            marker = Path(tmp_private) / "ran.txt"
            result = PDFCompiler(output_dir=tmp_out).compile_detailed(
                "\\documentclass{article}\n\\usepackage{verbatim}\n\\begin{document}\nShown\n"
                f"\\verbatiminput{{{private.as_posix()}}}\n"
                f"\\immediate\\write18{{touch {marker.as_posix()}}}\n"
                "\\end{document}\n"
            )
            self.assertIn("Not reading from", result.log_output)
            self.assertFalse(marker.exists())
            if result.pdf_path:
                content = Path(result.pdf_path).read_bytes()
                self.assertNotIn(b"PRIVATEVALUE", content)

    def test_a_source_that_never_ends_is_stopped(self) -> None:
        """An endless loop gives a readable error instead of blocking the app."""
        endless = (
            "\\documentclass{article}\n\\begin{document}\n"
            "\\loop\\iftrue\\repeat\n\\end{document}\n"
        )
        with (
            tempfile.TemporaryDirectory() as tmp_out,
            patch("src.utils.pdf_compiler.PDFLATEX_TIMEOUT_SECONDS", 1),
        ):
            result = PDFCompiler(output_dir=tmp_out).compile_detailed(endless)
        self.assertFalse(result.success)
        self.assertEqual(result.pdf_path, "")
        self.assertIn("repeats forever", result.diagnostics[0].message)

    def test_ensure_vector_fonts_injects_lmodern_idempotently(self) -> None:
        """Verify T1 fontenc preambles automatically load lmodern unless another font is set."""
        tex_t1 = (
            "\\documentclass{article}\n"
            "\\usepackage[utf8]{inputenc}\n"
            "\\usepackage[T1]{fontenc}\n"
            "\\begin{document}\n"
            "Accent: é\n"
            "\\end{document}\n"
        )
        updated = ensure_vector_fonts(tex_t1)
        self.assertIn(r"\usepackage{lmodern}", updated)
        self.assertEqual(ensure_vector_fonts(updated), updated)

        # Does not duplicate or override when a vector font is already loaded.
        tex_helvet = (
            "\\documentclass{article}\n"
            "\\usepackage[T1]{fontenc}\n"
            "\\usepackage{helvet}\n"
            "\\begin{document}\n"
            "Body\n"
            "\\end{document}\n"
        )
        self.assertEqual(ensure_vector_fonts(tex_helvet), tex_helvet)

    def test_render_pdf_page_png_renders_real_pdf_and_validates_bounds(self) -> None:
        """Verify Poppler PNG rasterization produces a valid PNG and rejects bad pages."""
        with tempfile.TemporaryDirectory() as tmp_dir:
            compiler = PDFCompiler(output_dir=tmp_dir)
            result = compiler.compile_detailed(
                (
                    "\\documentclass{article}\n"
                    "\\usepackage[T1]{fontenc}\n"
                    "\\begin{document}\n"
                    "Vector test: é ç ã\n"
                    "\\end{document}\n"
                ),
                document_type="resume",
                language="fr",
                role="engineer",
                company="acme",
                country="france",
                strategy="targeted_resume",
            )
            self.assertTrue(result.success, msg=result.log_output)
            self.assertIn(r"\usepackage{lmodern}", result.sanitized_latex)

            png_bytes = render_pdf_page_png(result.pdf_path, 1, dpi=96)
            self.assertTrue(png_bytes.startswith(b"\x89PNG\r\n\x1a\n"))

            with self.assertRaises(ValueError):
                render_pdf_page_png(result.pdf_path, 0)
            with self.assertRaises(IndexError):
                render_pdf_page_png(result.pdf_path, 2)

    def test_seniority_aware_max_pages_and_auto_repair_feedback(self) -> None:
        """
        Verify full-time YoE estimation excludes student/intern roles, unlocks 2-page
        targeted/generalist caps at >= 8 YoE, respects metadata.resumeMaxPages, and
        formats concise auto-repair feedback.
        """
        ref = datetime.date(2026, 12, 13)
        early_career = {
            "experiences": [
                {
                    "title": {"en": "Web Developer & HR Assistant"},
                    "company": {"en": "IDE Jr."},
                    "timeline": {"startDate": "2024-01", "endDate": None},
                },
                {
                    "title": {"en": "Electronics Maintenance Intern"},
                    "company": {"en": "Braskem"},
                    "timeline": {"startDate": "2022-01", "endDate": "2022-12"},
                },
                {
                    "title": {"en": "Algorithms Tutor"},
                    "company": {"en": "UFRGS"},
                    "timeline": {"startDate": "2024-10", "endDate": "2025-01"},
                },
            ]
        }
        self.assertEqual(
            estimate_full_time_years_of_experience(early_career, reference_date=ref),
            0.0,
        )
        self.assertEqual(
            resolve_max_pages("targeted_resume", "resume", early_career, reference_date=ref),
            1,
        )
        self.assertIsNone(
            resolve_max_pages("master_cv", "resume", early_career, reference_date=ref)
        )

        # Senior engineer with overlapping full-time roles totaling 9+ non-overlapping years.
        senior_profile = {
            "experiences": [
                {
                    "title": {"en": "Software Engineer"},
                    "company": {"en": "Acme Corp"},
                    "timeline": {"startDate": "2017-01", "endDate": "2021-12"},
                },
                {
                    "title": {"en": "Staff Engineer"},
                    "company": {"en": "Global Systems"},
                    "timeline": {"startDate": "2021-07", "endDate": "2026-12"},
                },
            ]
        }
        senior_yoe = estimate_full_time_years_of_experience(
            senior_profile, reference_date=ref
        )
        self.assertGreaterEqual(senior_yoe, 9.5)
        self.assertEqual(
            resolve_max_pages("targeted_resume", "resume", senior_profile, reference_date=ref),
            2,
        )
        self.assertEqual(
            resolve_max_pages(
                "generalist_online_resume", "resume", senior_profile, reference_date=ref
            ),
            2,
        )
        # Networking handouts and cover letters remain strictly 1 page regardless of YoE.
        self.assertEqual(
            resolve_max_pages("networking_resume", "resume", senior_profile, reference_date=ref),
            1,
        )
        self.assertEqual(
            resolve_max_pages(
                "targeted_resume", "cover_letter", senior_profile, reference_date=ref
            ),
            1,
        )

        # Explicit candidate preference overrides heuristic.
        override_profile = {"metadata": {"resumeMaxPages": 2}, "experiences": []}
        self.assertEqual(
            resolve_max_pages("targeted_resume", "resume", override_profile, reference_date=ref),
            2,
        )

        feedback = build_auto_repair_feedback(
            (LatexDiagnostic(message="Undefined control sequence", line=42),),
            page_count=2,
            page_overflow=True,
            max_pages=1,
        )
        self.assertIn("Line 42: Undefined control sequence", feedback)
        self.assertIn("compiled to 2 pages", feedback)
        self.assertIn("1 page", feedback)

    def test_compile_detailed_decodes_non_utf8_pdflatex_stdout_without_crashing(self):
        """
        Verify invalid UTF-8 bytes (such as 0x88) emitted by pdflatex are decoded with
        replacement instead of raising UnicodeDecodeError before diagnostics/auto-repair.
        """
        # Malformed LaTeX without \documentclass plus raw 0x88 byte in TeX output
        broken_tex = (
            "\\begin{verbatim}\n"
            "bad^^88byte\n"
            "\\end{verbatim}\n"
        )
        with tempfile.TemporaryDirectory() as tmp_dir:
            compiler = PDFCompiler(output_dir=tmp_dir)
            result = compiler.compile_detailed(
                broken_tex,
                document_type="resume",
                language="en",
                strategy="targeted_resume",
            )
            self.assertFalse(result.success)
            self.assertTrue(bool(result.log_output))
            self.assertTrue(bool(result.diagnostics))

            # Also verify encoding/errors flags are explicitly passed to subprocess.run
            mock_proc = MagicMock(returncode=1, stdout="! Error\n", stderr="")
            with patch(
                "src.utils.pdf_compiler.subprocess.run", return_value=mock_proc
            ) as mock_run:
                compiler.compile_detailed(
                    broken_tex,
                    document_type="resume",
                    language="en",
                    strategy="targeted_resume",
                )
            run_kwargs = mock_run.call_args.kwargs
            self.assertEqual(run_kwargs.get("encoding"), "utf-8")
            self.assertEqual(run_kwargs.get("errors"), "replace")

    def test_compiler_edge_helpers_yoe_slug_page_count_render_and_fences(self) -> None:
        """Verify slug truncation, YoE filtering, binary PDF fallback, and fence cleanup."""
        self.assertEqual(
            slugify_filename_segment("Very Long Role Title With Words", max_length=10),
            "very-long",
        )

        # estimate_full_time_years_of_experience edge branches
        yoe = estimate_full_time_years_of_experience(
            {
                "experiences": [
                    "not-a-dict",
                    {
                        "employmentType": "internship",
                        "title": "Engineer",
                        "startDate": "2020-01",
                        "endDate": "2020-12",
                    },
                    {"title": "Engineer", "startDate": 12345},
                    {"title": "Engineer", "startDate": "bad-date"},
                    {"title": "Engineer", "startDate": "2023-05", "endDate": "2022-01"},
                    {"title": "Software Engineer", "startDate": "2018-01", "endDate": "2018-12"},
                    {"title": "Backend Engineer", "startDate": "2020-01", "endDate": "2020-12"},
                ]
            },
            reference_date=datetime.date(2025, 1, 1),
        )
        self.assertEqual(yoe, 2.0)

        # resolve_max_pages ignores boolean max_pages override
        self.assertEqual(
            resolve_max_pages(
                "targeted_resume",
                professional_data={"resumePreferences": {"maxPages": True}},
            ),
            1,
        )

        # get_pdf_page_count missing path, pdfinfo missing -> binary fallback, unreadable -> None
        self.assertIsNone(get_pdf_page_count("/nonexistent/file.pdf"))
        with tempfile.TemporaryDirectory() as tmp:
            fake_pdf = Path(tmp) / "fake.pdf"
            fake_pdf.write_bytes(b"%PDF-1.4\n/Type /Page\n/Type /Page\n")
            with patch(
                "src.utils.pdf_compiler.subprocess.run",
                side_effect=FileNotFoundError("no pdfinfo"),
            ):
                self.assertEqual(get_pdf_page_count(str(fake_pdf)), 2)

            with (
                patch(
                    "src.utils.pdf_compiler.subprocess.run",
                    side_effect=FileNotFoundError("no pdfinfo"),
                ),
                patch("builtins.open", side_effect=OSError("unreadable")),
            ):
                self.assertIsNone(get_pdf_page_count(str(fake_pdf)))

            # render_pdf_page_png errors: missing file, pdftoppm missing, non-zero exit
            with self.assertRaises(FileNotFoundError):
                render_pdf_page_png("/nonexistent/file.pdf", 1)
            with patch(
                "src.utils.pdf_compiler.subprocess.run",
                side_effect=FileNotFoundError("no pdftoppm"),
            ):
                with self.assertRaises(RuntimeError) as ctx_missing:
                    render_pdf_page_png(str(fake_pdf), 1)
                self.assertIn("pdftoppm is not installed", str(ctx_missing.exception))

            with patch(
                "src.utils.pdf_compiler.subprocess.run",
                return_value=MagicMock(returncode=1, stdout=b"", stderr=b"bad pdf"),
            ):
                with self.assertRaises(RuntimeError) as ctx_fail:
                    render_pdf_page_png(str(fake_pdf), 1)
                self.assertIn("bad pdf", str(ctx_fail.exception))

            # PDFCompiler auto-creates output_dir, cleans fences, handles hydrator error
            new_out = Path(tmp) / "nested_out"
            assets_dir = Path(tmp) / "assets"
            assets_dir.mkdir()
            (assets_dir / "Signature.pdf").write_bytes(b"%PDF-1.4\n")
            hydrator = MagicMock(side_effect=RuntimeError("offline"))
            compiler = PDFCompiler(
                output_dir=str(new_out),
                assets_dir=str(assets_dir),
                asset_hydrator=hydrator,
            )
            self.assertTrue(new_out.is_dir())
            self.assertEqual(
                compiler.clean_latex_code("```tex\n\\section{A}\n```"), r"\section{A}"
            )
            self.assertEqual(
                compiler.clean_latex_code("```\n\\section{B}\n```"), r"\section{B}"
            )

            # Hydrator failure logged cleanly when referenced asset is missing
            tex_with_assets = (
                r"\documentclass{article}\begin{document}"
                r"\includegraphics{Signature.pdf}"
                r"\includegraphics{ProfilePhoto.jpg}\end{document}"
            )
            with self.assertLogs("src.utils.pdf_compiler", level="WARNING"):
                compiler.compile_detailed(
                    tex_with_assets,
                    document_type="resume",
                    language="en",
                )
            hydrator.assert_called_once()


class TestPdflatexFolders(unittest.TestCase):
    """Where pdflatex runs, what it may read, and what its messages say."""

    def test_documents_compile_in_the_installed_app_folders(self) -> None:
        """
        The installed app writes under ~/.local/share on Linux and under
        "Application Support" on macOS: TeX's paranoid mode refuses names with a
        folder starting with "." and the command line must survive a space.
        """
        tex = (
            "\\documentclass{article}\n\\usepackage{graphicx}\n\\begin{document}\n"
            "Hello\n\\includegraphics[width=1cm]{ProfilePhoto_light.jpg}\n\\end{document}\n"
        )
        for folder in (".local/share/com.example.app", "Application Support/com.example.app"):
            with self.subTest(folder=folder), tempfile.TemporaryDirectory() as tmp:
                data = Path(tmp) / folder
                assets = data / "assets" / "latex"
                assets.mkdir(parents=True)
                Image.new("RGB", (32, 32)).save(assets / "ProfilePhoto_light.jpg", format="JPEG")
                result = PDFCompiler(
                    output_dir=str(data / "output"), assets_dir=str(assets)
                ).compile_detailed(tex, strategy="targeted_resume")
                self.assertTrue(result.success, msg=result.log_output)
                self.assertEqual(result.page_count, 1)
                self.assertIn("ProfilePhoto_light.jpg>", result.log_output)

    def test_pdflatex_runs_in_the_document_folder_with_a_bare_file_name(self) -> None:
        """No absolute path reaches TeX, wherever the app keeps its documents."""
        with tempfile.TemporaryDirectory() as tmp_dir:
            with patch(
                "src.utils.pdf_compiler.subprocess.run", return_value=MagicMock(returncode=1)
            ) as mock_run:
                result = PDFCompiler(output_dir=tmp_dir).compile_detailed(
                    "\\documentclass{article}\\begin{document}x\\end{document}"
                )
            (command,), options = mock_run.call_args
            self.assertEqual(command[-1], Path(result.tex_path).name)
            self.assertEqual(options["cwd"], str(Path(result.tex_path).parent))
            self.assertFalse(any(os.path.isabs(part) for part in command))

    def test_the_source_reads_nothing_from_parent_folders(self) -> None:
        """TeX runs inside the document's folder, and paranoid mode keeps it there."""
        with tempfile.TemporaryDirectory() as tmp_out:
            Path(tmp_out, "private.txt").write_text("PRIVATEVALUE", encoding="utf-8")
            result = PDFCompiler(output_dir=tmp_out).compile_detailed(
                "\\documentclass{article}\n\\usepackage{verbatim}\n\\begin{document}\nShown\n"
                "\\verbatiminput{../../private.txt}\n\\end{document}\n"
            )
            self.assertIn("Not reading from", result.log_output)
            if result.pdf_path:
                self.assertNotIn(b"PRIVATEVALUE", Path(result.pdf_path).read_bytes())

    def test_diagnostics_hold_the_whole_message(self) -> None:
        """TeX's 79-character lines used to cut file names in the middle."""
        missing = "a-file-name-long-enough-to-pass-the-seventy-ninth-column-of-the-log.tex"
        with tempfile.TemporaryDirectory() as tmp_out:
            result = PDFCompiler(output_dir=tmp_out).compile_detailed(
                f"\\documentclass{{article}}\n\\begin{{document}}\n\\input{{{missing}}}\n"
                "\\end{document}\n"
            )
        self.assertFalse(result.success)
        self.assertIn(f"File `{missing}' not found.", result.diagnostics[0].message)


class TestManagedImageGuard(unittest.TestCase):
    """A photo or signature that is not on this computer leaves the PDF without it."""

    LETTER_END = (
        "Sincerely,\\\\[1.5mm]\n"
        "\\includegraphics[height=1.4cm]{Signature.pdf}\\\\\n"
        "Jane Doe\n"
    )

    def test_a_bare_signature_and_its_line_break_move_inside_the_guard(self) -> None:
        """The line break goes too, so a missing signature leaves no empty line."""
        guarded = guard_managed_images(self.LETTER_END)
        self.assertIn(
            "\\IfFileExists{Signature.pdf}"
            "{\\includegraphics[height=1.4cm]{Signature.pdf}\\\\}{}\nJane Doe",
            guarded,
        )

    def test_a_spaced_line_break_with_a_length_moves_too(self) -> None:
        """Spaces and a length after the line break are part of it."""
        guarded = guard_managed_images(
            "\\includegraphics[ height=1.2cm ]{ Signature.pdf } \\\\[1mm]\nJane"
        )
        self.assertEqual(
            guarded,
            "\\IfFileExists{Signature.pdf}"
            "{\\includegraphics[ height=1.2cm ]{ Signature.pdf } \\\\[1mm]}{}\nJane",
        )

    def test_guarding_twice_changes_nothing(self) -> None:
        """The repair and the editor compile the same source again."""
        once = guard_managed_images(self.LETTER_END)
        self.assertEqual(guard_managed_images(once), once)

    def test_an_image_the_document_already_guards_is_left_alone(self) -> None:
        """The scaffold already guards the header photo."""
        header = (
            "\\IfFileExists{ProfilePhoto.jpg}{\\begin{tikzpicture}"
            "\\node{\\includegraphics[width=2cm]{ProfilePhoto.jpg}};"
            "\\end{tikzpicture}}{}"
        )
        self.assertEqual(guard_managed_images(header), header)

    def test_other_images_are_not_touched(self) -> None:
        """Only the managed photo and signature are guarded."""
        source = "\\includegraphics[width=2cm]{diagram.png}\\\\\n"
        self.assertEqual(guard_managed_images(source), source)

    def test_every_managed_photo_is_guarded(self) -> None:
        """A photo a model writes outside the scaffold is guarded too."""
        for name in ("ProfilePhoto.jpg", "ProfilePhoto_light.jpg"):
            with self.subTest(name=name):
                guarded = guard_managed_images(f"\\includegraphics{{{name}}}")
                self.assertEqual(
                    guarded, f"\\IfFileExists{{{name}}}{{\\includegraphics{{{name}}}}}{{}}"
                )

    def test_a_letter_compiles_with_or_without_the_signature(self) -> None:
        """Real pdflatex, in a folder that starts with a dot as in the installed app."""
        letter = (
            "\\documentclass{article}\n\\usepackage{graphicx}\n\\begin{document}\n"
            "Dear Hiring Team,\n\n" + self.LETTER_END + "\\end{document}\n"
        )
        with tempfile.TemporaryDirectory() as tmp:
            assets = Path(tmp, ".local", "share", "app", "assets", "latex")
            assets.mkdir(parents=True)
            missing = PDFCompiler(
                output_dir=str(Path(tmp, "without")), assets_dir=str(assets)
            ).compile_detailed(letter, document_type="cover_letter")
            self.assertTrue(missing.success, msg=missing.log_output)
            self.assertEqual(missing.diagnostics, ())
            self.assertNotIn("Signature.pdf>", missing.log_output)

            Image.new("RGB", (60, 20), "white").save(assets / "Signature.pdf", format="PDF")
            present = PDFCompiler(
                output_dir=str(Path(tmp, "with")), assets_dir=str(assets)
            ).compile_detailed(letter, document_type="cover_letter")
            self.assertTrue(present.success, msg=present.log_output)
            self.assertIn("Signature.pdf>", present.log_output)


if __name__ == "__main__":
    unittest.main()
