"""
Reads the text of a file somebody attached: a PDF, a text, or source code.
"""

from __future__ import annotations

import base64
import os
import subprocess
from dataclasses import dataclass

from src.utils.external_tools import run_tool

MAX_UPLOAD_BYTES = 10 * 1024 * 1024  # 10 MiB
MAX_EXTRACTED_CHARS = 16_000

# Plain-text documents and source code decoded as UTF-8. Mirrored by the
# desktop `read_local_attachment` command and `frontend/src/utils/localAttachments.ts`.
_ALLOWED_TEXT_EXTENSIONS: frozenset[str] = frozenset(
    {
        # Text and Markdown
        ".txt", ".md", ".markdown", ".rst", ".csv", ".log",
        # Data, markup and config
        ".json", ".yaml", ".yml", ".toml", ".xml", ".html", ".css", ".tex",
        # Source code
        ".py", ".js", ".jsx", ".ts", ".tsx", ".java", ".kt", ".c", ".h",
        ".cpp", ".cc", ".hpp", ".cs", ".go", ".rs", ".rb", ".php", ".swift",
        ".scala", ".sh", ".sql", ".r", ".lua", ".dart", ".vue", ".svelte",
    }
)
_ALLOWED_PDF_EXTENSIONS: frozenset[str] = frozenset({".pdf"})


@dataclass(frozen=True)
class FileText:
    """What an attached file says, as far as it is used, and how long all of it is."""

    text: str
    total_chars: int

    @property
    def is_cut(self) -> bool:
        """Whether the file goes on after `text`."""
        return self.total_chars > len(self.text)


def _file_text(whole: str) -> FileText:
    return FileText(whole[:MAX_EXTRACTED_CHARS], len(whole))


def read_pdf_text(raw_bytes: bytes) -> str:
    """The whole text of a PDF, or a `ValueError` that says why there is none."""
    if not raw_bytes.startswith(b"%PDF-"):
        raise ValueError("Uploaded PDF file does not start with a valid %PDF- header.")
    try:
        proc = run_tool(["pdftotext", "-layout", "-", "-"], content=raw_bytes, timeout=20)
    except FileNotFoundError as exc:
        raise ValueError(
            "pdftotext is not installed on this system (install poppler-utils)."
        ) from exc
    except subprocess.TimeoutExpired as exc:
        raise ValueError("PDF text extraction timed out.") from exc

    if proc.returncode != 0:
        stderr = proc.stderr.decode("utf-8", errors="replace").strip()
        raise ValueError(
            f"Unable to extract text from PDF: {stderr or f'exit code {proc.returncode}'}"
        )
    text = proc.stdout.decode("utf-8", errors="replace").strip()
    if not text:
        raise ValueError(
            "PDF contains no selectable text (try importing a screenshot/image instead)."
        )
    return text


def extract_text_from_uploaded_file(filename: str, content_base64: str) -> FileText:
    """
    Decode and extract clean UTF-8 text from an uploaded PDF, Markdown/text, or
    source-code file provided as base64 or a data URL, up to `MAX_EXTRACTED_CHARS`.
    """
    safe_name = os.path.basename((filename or "").strip())
    if not safe_name:
        raise ValueError("Uploaded filename is required.")

    _, ext = os.path.splitext(safe_name)
    ext_lower = ext.lower()
    if ext_lower not in (_ALLOWED_TEXT_EXTENSIONS | _ALLOWED_PDF_EXTENSIONS):
        raise ValueError(
            f"Unsupported document type '{ext_lower or 'unknown'}'. "
            "Supported file types: PDF, Markdown/text (.md, .txt, .csv), "
            "and source code or config files (.py, .ts, .json, ...)."
        )

    payload = (content_base64 or "").strip()
    if not payload:
        raise ValueError("Uploaded file payload is empty.")
    if payload.lower().startswith("data:") and "," in payload:
        payload = payload.split(",", 1)[1]

    try:
        raw_bytes = base64.b64decode(payload, validate=True)
    except Exception as exc:
        raise ValueError("Uploaded file is not valid base64 data.") from exc

    if not raw_bytes:
        raise ValueError("Uploaded file is empty.")
    if len(raw_bytes) > MAX_UPLOAD_BYTES:
        raise ValueError("Uploaded file exceeds the 10 MB size limit.")

    if ext_lower in _ALLOWED_PDF_EXTENSIONS:
        return _file_text(read_pdf_text(raw_bytes))

    text = raw_bytes.decode("utf-8", errors="replace").strip()
    if not text:
        raise ValueError("Uploaded text file is empty.")
    return _file_text(text)
