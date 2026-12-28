"""
Tests for the text of attached files: PDFs, texts and source code.
"""

import base64
import subprocess
import tempfile
import unittest
from pathlib import Path
from typing import Any
from unittest.mock import MagicMock, patch

from src.api.app import create_app
from src.api.service import DocumentStudioService
from src.utils.attached_files import MAX_UPLOAD_BYTES, extract_text_from_uploaded_file
from src.utils.pdf_compiler import PDFCompiler
from tests.shared_fixtures import LocalClient


class TestAttachedFiles(unittest.TestCase):
    """What is read of a file, and what is said about one that cannot be read."""

    def test_extract_text_from_uploaded_code_and_config_files(self) -> None:
        """Verify source code and config uploads decode as text and unknown types are rejected."""
        code = base64.b64encode(b"def rank(xs):\n    return sorted(xs)\n").decode("ascii")
        self.assertIn("return sorted(xs)", extract_text_from_uploaded_file("ranker.PY", code).text)
        config = base64.b64encode(b'{"latencyMs": 40}').decode("ascii")
        self.assertIn("latencyMs", extract_text_from_uploaded_file("bench.json", config).text)
        with self.assertRaisesRegex(ValueError, "source code or config files"):
            extract_text_from_uploaded_file("setup.exe", code)

    def test_extract_text_from_uploaded_pdf_and_markdown_files(self) -> None:
        """Verify `.pdf` (via real pdftotext) and `.md`/`.txt` uploads extract clean UTF-8."""
        md_bytes = b"# Career Fair Notes\nTarget team: Distributed Systems."
        md_b64 = base64.b64encode(md_bytes).decode("ascii")
        self.assertIn(
            "Distributed Systems.",
            extract_text_from_uploaded_file("notes.md", md_b64).text,
        )

        # Compile a minimal real PDF and extract text through pdftotext
        tex = (
            "\\documentclass{article}\n"
            "\\begin{document}\n"
            "Forum CentraleSupelec Quantitative Research Booth\n"
            "\\end{document}\n"
        )
        with tempfile.TemporaryDirectory() as tmp_dir:
            compiler = PDFCompiler(output_dir=tmp_dir)
            compiled = compiler.compile_detailed(
                tex, document_type="resume", language="en"
            )
            self.assertTrue(compiled.success)
            pdf_bytes = Path(compiled.pdf_path).read_bytes()
            encoded_pdf = base64.b64encode(pdf_bytes).decode("ascii")
            pdf_data_url = f"data:application/pdf;base64,{encoded_pdf}"
            extracted = extract_text_from_uploaded_file("brochure.pdf", pdf_data_url).text
            self.assertIn("Forum CentraleSupelec", extracted)

        # Reject invalid extension and invalid PDF header
        with self.assertRaises(ValueError):
            extract_text_from_uploaded_file("script.exe", md_b64)
        with self.assertRaises(ValueError):
            extract_text_from_uploaded_file("fake.pdf", md_b64)

    def test_the_interface_hears_how_long_a_file_is(self) -> None:
        """A short file is there whole, a long one up to the limit, and a program is refused."""
        client = LocalClient(create_app(MagicMock(spec=DocumentStudioService)))

        def answer(filename: str, content: bytes) -> Any:
            encoded = base64.b64encode(content).decode("ascii")
            return client.post(
                "/api/jd/extract-file", json={"filename": filename, "content_base64": encoded}
            )

        short = answer("forum_notes.md", b"Hello Forum").json()
        self.assertEqual(
            (short["text"], short["char_count"], short["total_chars"]), ("Hello Forum", 11, 11)
        )
        long = answer("brochure.txt", b"a" * 20_000).json()
        self.assertEqual(
            (len(long["text"]), long["char_count"], long["total_chars"]), (16_000, 16_000, 20_000)
        )
        self.assertEqual(answer("payload.exe", b"Hello Forum").status_code, 400)

    def test_files_that_cannot_be_read_say_why(self) -> None:
        """An empty, oversized or broken upload, and a PDF without text."""
        # Upload validation errors
        with self.assertRaises(ValueError):
            extract_text_from_uploaded_file("   ", "YWJj")
        with self.assertRaises(ValueError):
            extract_text_from_uploaded_file("notes.txt", "   ")
        with self.assertRaises(ValueError):
            extract_text_from_uploaded_file("notes.txt", "!!!not-b64!!!")
        with self.assertRaises(ValueError):
            extract_text_from_uploaded_file("notes.txt", "data:text/plain;base64,")
        with self.assertRaises(ValueError):
            extract_text_from_uploaded_file(
                "notes.txt", base64.b64encode(b"   ").decode("ascii")
            )
        with self.assertRaises(ValueError):
            extract_text_from_uploaded_file(
                "huge.txt",
                base64.b64encode(b"a" * (MAX_UPLOAD_BYTES + 1)).decode("ascii"),
            )

        # pdftotext missing, timeout, non-zero exit, and empty PDF text
        pdf_b64 = base64.b64encode(b"%PDF-1.4\nbody").decode("ascii")
        with patch(
            "src.utils.attached_files.run_tool",
            side_effect=FileNotFoundError("no pdftotext"),
        ):
            with self.assertRaises(ValueError) as ctx1:
                extract_text_from_uploaded_file("a.pdf", pdf_b64)
            self.assertIn("pdftotext", str(ctx1.exception))

        with patch(
            "src.utils.attached_files.run_tool",
            side_effect=subprocess.TimeoutExpired("pdftotext", 20),
        ):
            with self.assertRaises(ValueError) as ctx2:
                extract_text_from_uploaded_file("a.pdf", pdf_b64)
            self.assertIn("timed out", str(ctx2.exception))

        with patch(
            "src.utils.attached_files.run_tool",
            return_value=subprocess.CompletedProcess(
                args=[], returncode=1, stdout=b"", stderr=b"corrupt pdf"
            ),
        ):
            with self.assertRaises(ValueError) as ctx3:
                extract_text_from_uploaded_file("a.pdf", pdf_b64)
            self.assertIn("corrupt pdf", str(ctx3.exception))

        with patch(
            "src.utils.attached_files.run_tool",
            return_value=subprocess.CompletedProcess(
                args=[], returncode=0, stdout=b"   ", stderr=b""
            ),
        ):
            with self.assertRaises(ValueError) as ctx4:
                extract_text_from_uploaded_file("a.pdf", pdf_b64)
            self.assertIn("no selectable text", str(ctx4.exception))


if __name__ == "__main__":
    unittest.main()
