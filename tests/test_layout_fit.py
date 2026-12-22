"""Tests for fitting a document on its pages without a model."""

import re
import shutil
import tempfile
import unittest
from unittest.mock import MagicMock

from src.api.latex_stage import (
    AutoRepairSpec,
    RepairTarget,
    compile_with_auto_repair,
)
from src.api.pipeline_helpers import build_compile_response
from src.api.schemas import CompileResponse, DocumentType
from src.utils.latex_scaffold import (
    assemble_local_latex_document,
    build_local_latex_scaffold,
)
from src.utils.layout_fit import LAYOUT_STEPS, tighten_layout
from src.utils.pdf_compiler import PDFCompiler

_PROFILE = {"name": "Ada Lovelace", "contact": {"email": "contact@ada.example"}}


def _resume(entries: int) -> str:
    """A resume in the app's own layout with `entries` one-bullet experiences."""
    entry = (
        "\\resumeExperience{Company}{France}{Engineer}{Jun 2026}\n"
        "\\begin{itemize}[leftmargin=0.22in, topsep=1pt, itemsep=0.5pt]\n"
        "\\item Built a pipeline and measured its results.\n\\end{itemize}\n"
    )
    scaffold = build_local_latex_scaffold(_PROFILE, strategy="targeted_resume")
    return assemble_local_latex_document(
        scaffold, "\\section{Experience}\n" + entry * entries
    )


def _cover_letter(paragraphs: int) -> str:
    """A cover letter in the app's own layout with `paragraphs` long paragraphs."""
    paragraph = "I built a pipeline and measured its results with care. " * 9
    scaffold = build_local_latex_scaffold(
        _PROFILE, strategy="targeted_resume", document_type="cover_letter"
    )
    return assemble_local_latex_document(
        scaffold, "\n\n".join([paragraph] * paragraphs) + "\n\nSincerely,\\\\\nAda Lovelace"
    )


class TestTightenLayout(unittest.TestCase):
    """Only margins and spacing move, and only toward the tightest readable values."""

    def test_only_spacing_values_change(self) -> None:
        """The text, the font size, the links and the commands stay as they are."""
        for document_type, code in (("resume", _resume(3)), ("cover_letter", _cover_letter(2))):
            with self.subTest(document_type=document_type):
                tight = tighten_layout(code, document_type, 1.0)
                self.assertNotEqual(tight, code)
                self.assertEqual(re.sub(r"\d*\.?\d+", "#", tight), re.sub(r"\d*\.?\d+", "#", code))
                self.assertIn("\\documentclass[10pt, letterpaper]", tight)

    def test_margins_and_lines_stop_at_readable_values(self) -> None:
        """Repeating the tightest step never goes past the tightest margins."""
        code = _resume(1)
        for _ in range(3):
            code = tighten_layout(code, "resume", 1.0)
        self.assertIn("[left=0.42in, top=0.3in, right=0.42in, bottom=0.3in]{geometry}", code)
        self.assertIn("\\linespread{0.96}", code)
        letter = tighten_layout(_cover_letter(1), "cover_letter", 1.0)
        self.assertIn("[left=0.75in, top=0.5in, right=0.75in, bottom=0.5in]{geometry}", letter)

    def test_values_already_tighter_and_negative_spaces_are_kept(self) -> None:
        """Tightening never loosens a layout nor moves lines pulled together on purpose."""
        code = (
            "\\usepackage[left=0.3in, top=0.2in]{geometry}\n"
            "\\linespread{0.9}\\selectfont\\vspace{-2mm}"
        )
        self.assertEqual(tighten_layout(code, "resume", 1.0), code)

    def test_each_step_is_tighter_than_the_one_before(self) -> None:
        """The first step that fits is therefore the most comfortable one."""
        margins = [
            float(re.findall(r"left=([\d.]+)in", tighten_layout(_resume(1), "resume", share))[0])
            for share in LAYOUT_STEPS
        ]
        self.assertEqual(margins, sorted(margins, reverse=True))
        self.assertEqual(len(set(margins)), len(LAYOUT_STEPS))


class TestFitBeforeRepair(unittest.TestCase):
    """
    Every overflow of December 22, 2026 was sent to the model, which returned the same
    words with smaller margins: one targeted resume and its letter paid for it three times.
    """

    def setUp(self) -> None:
        self.output_dir = tempfile.mkdtemp(prefix="career_layout_fit_")
        self.addCleanup(shutil.rmtree, self.output_dir, ignore_errors=True)
        self.coder = MagicMock()
        self.coder.fix_latex.return_value = _resume(1)
        self.pages: list[int | None] = []

    def _run(self, code: str, document_type: DocumentType) -> tuple[str, CompileResponse]:
        compiler = PDFCompiler(self.output_dir)

        def _compile(latex: str) -> CompileResponse:
            result = compiler.compile_detailed(latex, document_type=document_type)
            self.pages.append(result.page_count)
            return build_compile_response(result, None)

        shield = MagicMock()
        shield.mask_text.side_effect = shield.restore_text.side_effect = lambda text: text
        target = RepairTarget(
            document_type=document_type,
            language="en",
            strategy="targeted_resume",
            profile_photo_filename=None,
        )
        spec = AutoRepairSpec(
            coder=self.coder,
            shield=shield,
            compile_fn=_compile,
            clean_fn=lambda text: text,
            target=target,
        )
        return compile_with_auto_repair(spec, code)

    def test_a_small_overflow_is_fitted_without_the_model(self) -> None:
        """A resume and a letter a few lines too long keep their words and cost nothing."""
        cases: tuple[tuple[DocumentType, str], ...] = (
            ("resume", _resume(20)),
            ("cover_letter", _cover_letter(8)),
        )
        for document_type, code in cases:
            with self.subTest(document_type=document_type):
                self.pages.clear()
                latex, response = self._run(code, document_type)
                self.assertEqual((self.pages[0], self.pages[-1]), (2, 1))
                self.assertFalse(response.page_overflow)
                self.assertEqual(response.auto_repair_attempts, 0)
                self.assertEqual(latex, response.sanitized_latex)
                self.assertNotEqual(latex, code)
        self.coder.fix_latex.assert_not_called()

    def test_text_that_is_too_long_still_goes_to_the_model(self) -> None:
        """The model then starts from the tightest layout and only has to shorten."""
        _, response = self._run(_resume(40), "resume")
        self.coder.fix_latex.assert_called_once()
        sent = self.coder.fix_latex.call_args.kwargs["broken_latex"]
        self.assertIn("left=0.42in", sent)
        self.assertEqual(len(self.pages), 1 + len(LAYOUT_STEPS) + 1)
        self.assertEqual(response.auto_repair_attempts, 1)

    def test_a_document_that_fits_is_compiled_once(self) -> None:
        """Nothing is tightened without a reason."""
        code = _resume(3)
        latex, _ = self._run(code, "resume")
        self.assertEqual(self.pages, [1])
        self.assertIn("left=0.52in", latex)


if __name__ == "__main__":
    unittest.main()
