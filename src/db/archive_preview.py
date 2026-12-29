"""
SSRF-hardened, disk-cached PDF download, local LaTeX fallback compilation, and
per-page PNG rasterization for archived MongoDB `resumes` and `coverLetters`.
"""

from __future__ import annotations

import hashlib
import logging
import os
import tempfile
import threading
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

import httpx

from src.api.profile_schemas import DocumentArchiveCollection
from src.utils.cloudinary_client import published_pdf_addresses
from src.utils.pdf_compiler import (
    PDFCompiler,
    get_pdf_page_count,
    render_pdf_page_png,
    slugify_filename_segment,
)
from src.utils.safe_files import write_file

logger = logging.getLogger(__name__)

_PNG_MAGIC = b"\x89PNG\r\n\x1a\n"
_MAX_REMOTE_PDF_BYTES = 15 * 1024 * 1024
_ALLOWED_PREVIEW_HOSTS = frozenset({"res.cloudinary.com"})
# Card thumbnails (page 1), and full pages for whoever does not say how large they are shown.
THUMBNAIL_DPI = 110
FULL_PAGE_DPI = 160
_PREVIEW_SEMAPHORE = threading.BoundedSemaphore(3)
DEFAULT_PREVIEW_CACHE_DIR = (
    Path(tempfile.gettempdir()) / "career_architect_archive_previews"
)


def _is_allowed_cloudinary_https(url: str) -> bool:
    parsed = urlparse(url.strip())
    host = (parsed.hostname or "").lower()
    return parsed.scheme == "https" and host in _ALLOWED_PREVIEW_HOSTS


def _cache_digest(
    collection_name: DocumentArchiveCollection,
    doc_id: str,
    pdf_url: str,
    raw_latex: str,
) -> str:
    latex_sig = hashlib.sha256(raw_latex.encode("utf-8", errors="ignore")).hexdigest()[:12]
    # The prefix changes when the same record can lead to another file than before.
    key = f"published:{collection_name}:{doc_id}:{pdf_url}:{latex_sig}"
    return hashlib.sha256(key.encode("utf-8")).hexdigest()[:24]


def _resolve_preview_source(
    pdf_url: str, *, output_root: Path
) -> tuple[str, str]:
    """Validate that `pdf_url` is an HTTPS Cloudinary URL or local output PDF."""
    cleaned = pdf_url.strip()
    parsed = urlparse(cleaned)
    if parsed.scheme in {"http", "https"}:
        if not _is_allowed_cloudinary_https(cleaned):
            raise ValueError(
                "Only HTTPS Cloudinary PDFs or local output PDFs can be previewed."
            )
        return ("remote", cleaned)

    resolved_root = output_root.resolve()
    resolved_target = Path(cleaned).resolve()
    try:
        resolved_target.relative_to(resolved_root)
    except ValueError as exc:
        raise ValueError(
            "Local PDF preview path must reside inside the output directory."
        ) from exc
    if resolved_target.suffix.lower() != ".pdf" or not resolved_target.is_file():
        raise FileNotFoundError(f"Local preview PDF not found: {cleaned}")
    return ("local", str(resolved_target))


def _fetch_single_cloudinary_pdf(client: httpx.Client, url: str) -> bytes | None:
    current = url
    for _ in range(3):
        resp = client.get(current)
        if resp.status_code in {301, 302, 303, 307, 308}:
            location = str(resp.headers.get("location") or "").strip()
            if not location or not _is_allowed_cloudinary_https(location):
                raise RuntimeError("Archived PDF redirected to a disallowed host.")
            current = location
            continue
        if resp.status_code == 200:
            content = resp.content
            if len(content) <= _MAX_REMOTE_PDF_BYTES and b"%PDF" in content[:1024]:
                return content
            raise RuntimeError("Archived URL did not return a valid PDF document.")
        if resp.status_code in {401, 403, 404}:
            return None
        raise RuntimeError(f"Archived PDF download returned HTTP {resp.status_code}.")
    raise RuntimeError("Archived PDF exceeded maximum redirects.")


def _download_cloudinary_pdf(primary_url: str) -> bytes:
    last_error: RuntimeError | None = None
    try:
        with httpx.Client(timeout=10.0, follow_redirects=False) as client:
            for candidate in published_pdf_addresses(primary_url):
                try:
                    data = _fetch_single_cloudinary_pdf(client, candidate)
                except RuntimeError as exc:
                    last_error = exc
                    continue
                if data is not None:
                    return data
    except httpx.HTTPError as exc:
        raise RuntimeError(f"Failed to download archived PDF: {exc}") from exc

    if last_error is not None:
        raise last_error
    raise RuntimeError("Archived PDF returned HTTP 404 on Cloudinary.")


def _compile_latex_fallback_pdf(
    raw_latex: str,
    *,
    collection_name: DocumentArchiveCollection,
    language: str,
) -> bytes:
    doc_type = "resume" if collection_name == "resumes" else "cover_letter"
    with tempfile.TemporaryDirectory(prefix="ca_archive_preview_") as tmp_dir:
        compiler = PDFCompiler(output_dir=tmp_dir)
        result = compiler.compile_detailed(
            raw_latex,
            document_type=doc_type,
            language=language or "en",
            role="archive",
            company="preview",
            country="local",
            max_pages=None,
        )
        if not result.pdf_path or not os.path.isfile(result.pdf_path):
            raise RuntimeError(
                "Local LaTeX fallback failed to produce a PDF preview."
            )
        return Path(result.pdf_path).read_bytes()


def build_archived_pdf_filename(
    doc: dict[str, Any], collection_name: DocumentArchiveCollection, doc_id: str
) -> str:
    """Build a clean download/inline filename for an archived PDF."""
    raw_meta = doc.get("metadata")
    meta: dict[str, Any] = raw_meta if isinstance(raw_meta, dict) else {}
    role = slugify_filename_segment(str(meta.get("targetRole") or doc_id), "document")
    lang = slugify_filename_segment(str(meta.get("targetLanguage") or "en"), "en", max_length=12)
    suffix = "resume" if collection_name == "resumes" else "cover-letter"
    return f"{role}_{lang}_{suffix}.pdf"


def _document_source(doc: dict[str, Any], doc_id: str) -> tuple[str, str]:
    """The document's (PDF URL, LaTeX source); raises when it has neither."""
    final_out = doc.get("finalOutput")
    fields = final_out if isinstance(final_out, dict) else {}
    pdf_url = str(fields.get("pdfUrl") or "").strip()
    raw_latex = str(fields.get("rawLatexCode") or "").strip()
    if not pdf_url and not raw_latex:
        raise FileNotFoundError(
            f"Archived document '{doc_id}' has no PDF URL or LaTeX source to preview."
        )
    return pdf_url, raw_latex


def find_published_pdf(doc: dict[str, Any], doc_id: str) -> str | None:
    """The public Cloudinary address that opens a document's PDF, if there is one now."""
    pdf_url, _ = _document_source(doc, doc_id)
    if not _is_allowed_cloudinary_https(pdf_url):
        return None
    try:
        with httpx.Client(timeout=5.0, follow_redirects=False) as client:
            for address in published_pdf_addresses(pdf_url):
                if client.head(address).status_code == 200:
                    return address
    except httpx.HTTPError as exc:
        logger.info("Cloudinary cannot be reached; opening the local copy: %s", exc)
    return None


def resolve_archived_pdf_bytes(
    doc: dict[str, Any],
    *,
    collection_name: DocumentArchiveCollection,
    doc_id: str,
    cache_dir: Path | None = None,
    output_root: Path | None = None,
) -> bytes:
    """Return validated PDF bytes via disk cache, Cloudinary/local file, or LaTeX fallback."""
    pdf_url, raw_latex = _document_source(doc, doc_id)
    raw_meta = doc.get("metadata")
    language = (
        str(raw_meta.get("targetLanguage") or "en")
        if isinstance(raw_meta, dict)
        else "en"
    )
    target_cache = cache_dir or DEFAULT_PREVIEW_CACHE_DIR
    digest = _cache_digest(collection_name, doc_id, pdf_url, raw_latex)
    pdf_cache_file = target_cache / f"{digest}.pdf"
    if pdf_cache_file.is_file():
        cached_pdf = pdf_cache_file.read_bytes()
        if b"%PDF" in cached_pdf[:1024]:
            return cached_pdf

    pdf_bytes: bytes | None = None
    fetch_error: Exception | None = None
    if pdf_url:
        kind, source = _resolve_preview_source(
            pdf_url, output_root=output_root or (Path.cwd() / "output")
        )
        if kind == "local":
            pdf_bytes = Path(source).read_bytes()
        else:
            try:
                pdf_bytes = _download_cloudinary_pdf(source)
            except RuntimeError as exc:
                fetch_error = exc

    if pdf_bytes is None and raw_latex:
        pdf_bytes = _compile_latex_fallback_pdf(
            raw_latex, collection_name=collection_name, language=language
        )

    if pdf_bytes is None:
        if fetch_error is not None:
            raise fetch_error
        raise RuntimeError("Unable to load archived PDF bytes.")

    try:
        target_cache.mkdir(parents=True, exist_ok=True)
        write_file(pdf_cache_file, pdf_bytes)
    except OSError as exc:
        logger.debug("Skipping archive PDF cache write: %s", exc)
    return pdf_bytes


@contextmanager
def _pdf_on_disk(pdf_bytes: bytes) -> Iterator[str]:
    """A temporary file holding `pdf_bytes`, for the Poppler command-line tools."""
    with tempfile.TemporaryDirectory(prefix="ca_archive_page_") as tmp_dir:
        path = os.path.join(tmp_dir, "document.pdf")
        Path(path).write_bytes(pdf_bytes)
        yield path


def count_archived_pages(
    doc: dict[str, Any],
    *,
    collection_name: DocumentArchiveCollection,
    doc_id: str,
    cache_dir: Path | None = None,
    output_root: Path | None = None,
) -> int:
    """How many pages an archived document has (at least 1)."""
    pdf_bytes = resolve_archived_pdf_bytes(
        doc,
        collection_name=collection_name,
        doc_id=doc_id,
        cache_dir=cache_dir,
        output_root=output_root,
    )
    with _pdf_on_disk(pdf_bytes) as path:
        return get_pdf_page_count(path) or 1


def _read_cached_png(path: Path) -> bytes | None:
    if path.is_file():
        cached = path.read_bytes()
        if cached.startswith(_PNG_MAGIC):
            return cached
    return None


def render_archived_page_png(  # pylint: disable=too-many-arguments
    doc: dict[str, Any],
    *,
    collection_name: DocumentArchiveCollection,
    doc_id: str,
    page_number: int = 1,
    dpi: int = THUMBNAIL_DPI,
    cache_dir: Path | None = None,
    output_root: Path | None = None,
) -> bytes:
    """
    Cached or freshly rasterized PNG of one page of an archived document.
    Raises IndexError when the document has fewer pages.
    """
    pdf_url, raw_latex = _document_source(doc, doc_id)
    target_cache = cache_dir or DEFAULT_PREVIEW_CACHE_DIR
    digest = _cache_digest(collection_name, doc_id, pdf_url, raw_latex)
    is_thumbnail = page_number == 1 and dpi == THUMBNAIL_DPI
    png_cache_file = target_cache / (
        f"{digest}.png" if is_thumbnail else f"{digest}-p{page_number}-{dpi}.png"
    )
    cached = _read_cached_png(png_cache_file)
    if cached is not None:
        return cached

    with _PREVIEW_SEMAPHORE:
        cached = _read_cached_png(png_cache_file)
        if cached is not None:
            return cached

        pdf_bytes = resolve_archived_pdf_bytes(
            doc,
            collection_name=collection_name,
            doc_id=doc_id,
            cache_dir=target_cache,
            output_root=output_root,
        )
        with _pdf_on_disk(pdf_bytes) as path:
            png_bytes = render_pdf_page_png(path, page_number, dpi=dpi)

        if dpi not in (THUMBNAIL_DPI, FULL_PAGE_DPI):
            # There is one for each size of a window. The PDF is kept, so this takes a moment only.
            return png_bytes
        try:
            target_cache.mkdir(parents=True, exist_ok=True)
            write_file(png_cache_file, png_bytes)
        except OSError as exc:
            logger.debug("Skipping archive PNG cache write: %s", exc)
        return png_bytes
