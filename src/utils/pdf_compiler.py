"""
PDF Compiler Module

This module provides the PDFCompiler class, structured compile diagnostics,
page-count verification, and metadata sanitization helpers for LaTeX PDFs.
"""

import datetime
import logging
import os
import re
import subprocess
import unicodedata
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from typing import Any

from src.agents.base import strip_thinking_blocks
from src.config import Config
from src.utils.cloudinary_client import optimize_cached_profile_photo_file
from src.utils.count_of import count_of
from src.utils.external_tools import run_tool
from src.utils.local_time import local_now
from src.utils.safe_files import write_file

logger = logging.getLogger(__name__)

MANAGED_LATEX_ASSET_FILENAMES: tuple[str, ...] = (
    "ProfilePhoto.jpg",
    "ProfilePhoto_light.jpg",
    "Signature.pdf",
)

_HYPERSAFE_HOOK = (
    r"\AtBeginDocument{\ifdefined\hypersetup"
    r"\hypersetup{pdfcreator={},pdfproducer={}}\fi}"
)

_METADATA_DIRECTIVES: tuple[tuple[str, re.Pattern[str]], ...] = (
    (r"\pdfinfoomitdate=1", re.compile(r"\\pdfinfoomitdate\s*=\s*1\b")),
    (r"\pdfsuppressptexinfo=-1", re.compile(r"\\pdfsuppressptexinfo\s*=\s*-1\b")),
    (
        r"\ifdefined\pdftrailerid\pdftrailerid{}\fi",
        re.compile(r"\\pdftrailerid\s*\{\s*\}"),
    ),
)

_PDFCREATOR_CLEARED_RE = re.compile(r"pdfcreator\s*=\s*\{\s*\}")
_PDFPRODUCER_CLEARED_RE = re.compile(r"pdfproducer\s*=\s*\{\s*\}")
_LINE_REF_RE = re.compile(r"^l\.(\d+)\b")
_FILE_LINE_ERROR_RE = re.compile(r"^[^:\s][^:]*:(\d+):\s*(.+)$")
_PDFINFO_PAGES_RE = re.compile(r"^Pages:\s*(\d+)\s*$", re.MULTILINE)
_PDF_PAGE_OBJ_RE = re.compile(rb"/Type\s*/Page(?!s)\b")
_NON_SLUG_CHARS_RE = re.compile(r"[^a-z0-9]+")
_YEAR_MONTH_RE = re.compile(r"^(\d{4})(?:-(\d{1,2}))?")
_NON_FULL_TIME_ROLE_RE = re.compile(
    r"\b("
    r"intern|internship|stagiaire|stage|estagi[áa]ri[oa]|est[áa]gio|"
    r"trainee|tutor|monitor|teaching assistant|undergraduate researcher|"
    r"bolsista|inicia[çc][ãa]o cient[íi]fica|volunteer|volunt[áa]ri[oa]|"
    r"b[ée]n[ée]vole|student|junior enterprise|jr\.?"
    r")\b",
    re.IGNORECASE,
)
_NON_FULL_TIME_EMPLOYMENT_TYPES: frozenset[str] = frozenset(
    {
        "internship",
        "intern",
        "part_time",
        "part-time",
        "volunteer",
        "student",
        "trainee",
        "apprenticeship",
        "alternance",
    }
)
SENIOR_RESUME_YOE_THRESHOLD: float = 8.0
_UNSET_MAX_PAGES: int = -1
# A resume compiles in a few seconds; a source that loops never ends on its own.
PDFLATEX_TIMEOUT_SECONDS = 120
# Reading or drawing a page takes a moment; a damaged PDF can keep the program busy.
POPPLER_TIMEOUT_SECONDS = 30
_T1_FONTENC_RE = re.compile(
    r"(^[^\n%]*\\usepackage\s*\[[^\]]*\bT1\b[^\]]*\]\s*\{fontenc\}[^\n]*)",
    re.MULTILINE,
)
_VECTOR_FONT_PKG_RE = re.compile(
    r"\\usepackage(?:\s*\[[^\]]*\])?\s*\{[^}]*\b("
    r"lmodern|tgtermes|tgheros|helvet|mathptmx|newtxtext|libertine|"
    r"palatino|charter|times|fourier|kpfonts|ebgaramond|roboto|lato|opensans"
    r")\b[^}]*\}"
)


def slugify_filename_segment(
    value: str, fallback: str = "item", *, max_length: int = 64
) -> str:
    """
    Convert arbitrary user-supplied metadata (e.g. 'Stage - Data Scientist H/F',
    'BNP Paribas', 'États-Unis') into an ASCII lowercase hyphenated slug safe for
    all OS filesystems, `pdflatex`, and `def-cloudinary-structure.md` filenames.
    """
    normalized = unicodedata.normalize("NFKD", value or "")
    ascii_only = "".join(
        ch for ch in normalized if not unicodedata.combining(ch)
    ).lower()
    slug = _NON_SLUG_CHARS_RE.sub("-", ascii_only).strip("-")
    if 0 < max_length < len(slug):
        slug = slug[:max_length].rstrip("-")
    return slug or fallback


@dataclass(frozen=True)
class LatexDiagnostic:
    """Represents a single parsed error or warning from pdflatex output."""

    message: str
    line: int | None = None
    severity: str = "error"


# A record: everything one run of the compiler tells.
@dataclass(frozen=True)
class CompileResult:  # pylint: disable=too-many-instance-attributes
    """Structured outcome of a LaTeX compilation attempt."""

    # The API lists these fields itself, so that it never sends one that was only added here.
    # pylint: disable=duplicate-code

    success: bool
    pdf_path: str
    tex_path: str
    sanitized_latex: str
    log_output: str
    diagnostics: tuple[LatexDiagnostic, ...]
    page_count: int | None
    page_overflow: bool
    max_pages: int | None = None


def _extract_experience_text(value: Any) -> str:
    if isinstance(value, str):
        return value.strip()
    if isinstance(value, dict):
        return " ".join(
            str(v).strip() for v in value.values() if isinstance(v, str) and v.strip()
        )
    return ""


def _parse_year_month(raw: Any) -> int | None:
    """Convert `YYYY-MM`, `YYYY-MM-DD`, or `YYYY` to a monotonic month index."""
    if not isinstance(raw, str):
        return None
    match = _YEAR_MONTH_RE.match(raw.strip())
    if match is None:
        return None
    year = int(match.group(1))
    month = int(match.group(2)) if match.group(2) else 1
    month = max(1, min(12, month))
    return year * 12 + (month - 1)


def estimate_full_time_years_of_experience(
    professional_data: dict[str, Any] | None,
    *,
    reference_date: datetime.date | None = None,
) -> float:
    """
    Estimate non-overlapping full-time industry years of experience from MongoDB
    `experiences`, excluding internships, tutoring, traineeships, junior
    enterprises, undergraduate research, and volunteering.
    """
    if not isinstance(professional_data, dict):
        return 0.0
    experiences = professional_data.get("experiences")
    if not isinstance(experiences, list) or not experiences:
        return 0.0

    today = (
        reference_date
        if reference_date is not None
        else local_now().date()
    )
    today_idx = today.year * 12 + (today.month - 1)

    intervals: list[tuple[int, int]] = []
    for entry in experiences:
        if not isinstance(entry, dict):
            continue
        emp_type = str(entry.get("employmentType") or "").strip().lower()
        if emp_type in _NON_FULL_TIME_EMPLOYMENT_TYPES:
            continue
        title_company_blob = " ".join(
            part
            for part in (
                _extract_experience_text(entry.get("title")),
                _extract_experience_text(entry.get("role")),
                _extract_experience_text(entry.get("company")),
            )
            if part
        )
        if _NON_FULL_TIME_ROLE_RE.search(title_company_blob):
            continue

        timeline = entry.get("timeline")
        raw_start = (
            timeline.get("startDate")
            if isinstance(timeline, dict)
            else entry.get("startDate")
        )
        raw_end = (
            timeline.get("endDate")
            if isinstance(timeline, dict)
            else entry.get("endDate")
        )
        start_idx = _parse_year_month(raw_start)
        if start_idx is None:
            continue
        end_idx = _parse_year_month(raw_end) if raw_end else today_idx
        if end_idx is None or end_idx < start_idx:
            continue
        intervals.append((start_idx, end_idx + 1))

    if not intervals:
        return 0.0

    intervals.sort()
    merged_start, merged_end = intervals[0]
    total_months = 0
    for start_idx, end_idx in intervals[1:]:
        if start_idx <= merged_end:
            merged_end = max(merged_end, end_idx)
        else:
            total_months += merged_end - merged_start
            merged_start, merged_end = start_idx, end_idx
    total_months += merged_end - merged_start
    return round(total_months / 12.0, 2)


def _positive_int(value: Any) -> int | None:
    if isinstance(value, bool) or not isinstance(value, int):
        return None
    return value if value >= 1 else None


def resolve_max_pages(
    strategy: str,
    document_type: str = "resume",
    professional_data: dict[str, Any] | None = None,
    *,
    reference_date: datetime.date | None = None,
) -> int | None:
    """
    Resolve the target page ceiling (`1`, `2`, or `None` for unbounded Master CV)
    accounting for document type, strategy, explicit candidate metadata preference
    (`metadata.resumeMaxPages`), and estimated full-time industry seniority.
    """
    if document_type == "cover_letter":
        return 1
    if strategy == "master_cv":
        return None
    if strategy in {"networking_resume", "in_person"}:
        return 1

    if isinstance(professional_data, dict):
        meta = professional_data.get("metadata")
        if isinstance(meta, dict):
            explicit_cap = _positive_int(meta.get("resumeMaxPages"))
            if explicit_cap is not None:
                return explicit_cap

    yoe = estimate_full_time_years_of_experience(
        professional_data, reference_date=reference_date
    )
    return 2 if yoe >= SENIOR_RESUME_YOE_THRESHOLD else 1


def is_single_page_strategy(
    strategy: str,
    document_type: str = "resume",
    professional_data: dict[str, Any] | None = None,
) -> bool:
    """Return True if the active strategy enforces a strict 1-page ceiling."""
    return resolve_max_pages(strategy, document_type, professional_data) == 1


def build_auto_repair_feedback(
    diagnostics: Sequence[LatexDiagnostic],
    page_count: int | None,
    page_overflow: bool,
    max_pages: int | None,
) -> str:
    """Construct concise Coder repair instructions from compile errors and/or overflow."""
    parts: list[str] = []
    if diagnostics:
        lines = [
            f"Line {diag.line}: {diag.message}" if diag.line is not None else diag.message
            for diag in diagnostics[:12]
        ]
        parts.append("Fix these pdflatex compilation errors:\n" + "\n".join(lines))

    if page_overflow and page_count is not None and max_pages is not None:
        page_label = "1 page" if max_pages == 1 else f"{max_pages} pages"
        parts.append(
            f"Document compiled to {page_count} pages, exceeding the strict "
            f"{page_label} ceiling for this strategy. Tighten vertical spacing, "
            "margins (within strategy bounds), or trim secondary bullet wording so "
            f"the document fits cleanly within {page_label} without dropping verified "
            "facts, hyperlinks, or mandatory sections."
        )

    return "\n\n".join(parts)


def parse_pdflatex_diagnostics(log_text: str) -> list[LatexDiagnostic]:
    """
    Extract structured error diagnostics (message + line number when available)
    from `pdflatex` stdout/log output.
    """
    diagnostics: list[LatexDiagnostic] = []
    lines = log_text.splitlines()
    idx = 0
    total = len(lines)

    while idx < total:
        stripped = lines[idx].strip()

        if stripped.startswith("!"):
            message = stripped.lstrip("!").strip()
            line_number: int | None = None
            lookahead = idx + 1
            while lookahead < min(total, idx + 8):
                candidate = lines[lookahead].strip()
                if candidate.startswith("!"):
                    break
                line_match = _LINE_REF_RE.match(candidate)
                if line_match:
                    line_number = int(line_match.group(1))
                    break
                lookahead += 1

            if message:
                diagnostics.append(
                    LatexDiagnostic(
                        message=message,
                        line=line_number,
                        severity="error",
                    )
                )
        else:
            file_line_match = _FILE_LINE_ERROR_RE.match(stripped)
            if file_line_match and ".tex:" in stripped:
                diagnostics.append(
                    LatexDiagnostic(
                        message=file_line_match.group(2).strip(),
                        line=int(file_line_match.group(1)),
                        severity="error",
                    )
                )

        idx += 1

    return diagnostics


def get_pdf_page_count(pdf_path: str) -> int | None:
    """
    Determine the page count of a compiled PDF using `pdfinfo`, falling back
    to a lightweight binary `/Type /Page` scan when `pdfinfo` is unavailable.
    """
    if not pdf_path or not os.path.exists(pdf_path):
        return None

    try:
        info = run_tool(
            ["pdfinfo", pdf_path],
            timeout=POPPLER_TIMEOUT_SECONDS,
            encoding="utf-8",
            errors="replace",
        )
        if info.returncode == 0:
            match = _PDFINFO_PAGES_RE.search(info.stdout)
            if match:
                return int(match.group(1))
    except (FileNotFoundError, subprocess.TimeoutExpired):
        pass

    try:
        with open(pdf_path, "rb") as pdf_file:
            raw_bytes = pdf_file.read()
        matches = _PDF_PAGE_OBJ_RE.findall(raw_bytes)
        return len(matches) if matches else None
    except OSError:
        return None


def strip_latex_metadata(latex_code: str) -> str:
    """
    Idempotently ensures deterministic PDF metadata sanitization directives
    appear immediately before `\\begin{document}` without duplicating commands
    already present in the preamble.
    """
    begin_doc_marker = r"\begin{document}"
    marker_idx = latex_code.find(begin_doc_marker)

    if marker_idx != -1:
        preamble = latex_code[:marker_idx]
        body = latex_code[marker_idx:]
    else:
        preamble = latex_code
        body = ""

    missing_lines: list[str] = []
    for directive, pattern in _METADATA_DIRECTIVES:
        if not pattern.search(preamble):
            missing_lines.append(directive)

    has_creator_cleared = bool(_PDFCREATOR_CLEARED_RE.search(preamble))
    has_producer_cleared = bool(_PDFPRODUCER_CLEARED_RE.search(preamble))
    if not (has_creator_cleared and has_producer_cleared):
        missing_lines.append(_HYPERSAFE_HOOK)

    if not missing_lines:
        return latex_code

    injection = "\n".join(missing_lines)

    if marker_idx != -1:
        separator = "" if (not preamble or preamble.endswith("\n")) else "\n"
        return f"{preamble}{separator}{injection}\n{body}"

    return f"{injection}\n{latex_code}"


def ensure_vector_fonts(latex_code: str) -> str:
    """
    Idempotently inject `\\usepackage{lmodern}` right after `\\usepackage[T1]{fontenc}`
    when no vector font package is loaded in the preamble. Prevents pdflatex from
    falling back to Type 3 PK bitmap fonts when `cm-super` is absent.
    """
    begin_doc_marker = r"\begin{document}"
    marker_idx = latex_code.find(begin_doc_marker)
    if marker_idx != -1:
        preamble = latex_code[:marker_idx]
        body = latex_code[marker_idx:]
    else:
        preamble = latex_code
        body = ""

    if _VECTOR_FONT_PKG_RE.search(preamble):
        return latex_code
    match = _T1_FONTENC_RE.search(preamble)
    if match is None:
        return latex_code

    updated_preamble = (
        f"{preamble[:match.end()]}\n\\usepackage{{lmodern}}{preamble[match.end():]}"
    )
    return f"{updated_preamble}{body}"


def render_pdf_page_png(
    pdf_path: str, page_number: int, *, dpi: int = 150
) -> bytes:
    """
    Render a single 1-indexed PDF page to PNG bytes via Poppler `pdftoppm`.

    Raises:
    - FileNotFoundError: when `pdf_path` does not exist.
    - ValueError: when `page_number < 1`.
    - IndexError: when `page_number` exceeds the PDF's page count.
    - RuntimeError: when `pdftoppm` is missing or exits with an error.
    """
    if page_number < 1:
        raise ValueError("page_number must be >= 1.")
    if not pdf_path or not os.path.exists(pdf_path):
        raise FileNotFoundError(f"PDF file not found: {pdf_path}")

    page_count = get_pdf_page_count(pdf_path)
    if page_count is not None and page_number > page_count:
        raise IndexError(
            f"Requested page {page_number}, but the PDF has {count_of(page_count, 'page')}."
        )

    clamped_dpi = max(72, min(300, int(dpi)))
    try:
        proc = run_tool(
            [
                "pdftoppm",
                "-png",
                "-r",
                str(clamped_dpi),
                "-f",
                str(page_number),
                "-l",
                str(page_number),
                "-singlefile",
                pdf_path,
            ],
            timeout=POPPLER_TIMEOUT_SECONDS,
        )
    except FileNotFoundError as exc:
        raise RuntimeError(
            "pdftoppm is not installed on this system."
        ) from exc
    except subprocess.TimeoutExpired as exc:
        raise RuntimeError(f"Page {page_number} took too long to draw.") from exc

    if proc.returncode != 0 or not proc.stdout.startswith(b"\x89PNG\r\n\x1a\n"):
        stderr_text = proc.stderr.decode("utf-8", errors="replace").strip()
        raise RuntimeError(
            f"pdftoppm failed to render page {page_number}: "
            f"{stderr_text or f'exit code {proc.returncode}'}"
        )
    return proc.stdout


def find_referenced_latex_assets(latex_code: str) -> tuple[str, ...]:
    """Return any managed profile/signature asset filenames referenced in LaTeX source."""
    return tuple(
        name for name in MANAGED_LATEX_ASSET_FILENAMES if name in latex_code
    )


def guard_managed_images(latex_code: str) -> str:
    r"""
    Wrap each bare `\includegraphics{...}` of a managed photo or signature in
    `\IfFileExists`, as the scaffold already does for the header photo.

    Without a cloud account or an upload the image is not on this computer: the
    document then compiles without it instead of failing, which used to send it
    to a paid AI repair that deleted the signature. A line break right after
    the image moves inside the guard, so no empty line is left behind.
    """
    guarded = latex_code
    for name in MANAGED_LATEX_ASSET_FILENAMES:
        if name not in guarded or f"\\IfFileExists{{{name}}}" in guarded:
            continue
        image = r"\\includegraphics\s*(?:\[[^\]]*\])?\s*\{\s*" + re.escape(name)
        line_break = r"\s*\}(?:[ \t]*\\\\(?:\[[^\]]*\])?)?"
        guarded = re.compile(image + line_break).sub(
            rf"\\IfFileExists{{{name}}}{{\g<0>}}{{}}", guarded
        )
    return guarded


class PDFCompiler:
    """
    Handles cleaning of LLM-generated LaTeX code, metadata stripping,
    Cloudinary/local asset resolution, and compiling into a PDF using pdflatex.
    """

    def __init__(
        self,
        output_dir: str = "output",
        *,
        assets_dir: str | None = None,
        asset_hydrator: Callable[[Sequence[str], str], Any] | None = None,
    ):
        self.output_dir = output_dir
        self.assets_dir = (
            assets_dir if assets_dir is not None else Config.LATEX_ASSETS_DIR
        )
        self._asset_hydrator = asset_hydrator
        if not os.path.exists(self.output_dir):
            os.makedirs(self.output_dir)

    def _ensure_referenced_assets(self, latex_code: str, project_dir: str) -> None:
        referenced = find_referenced_latex_assets(latex_code)
        if not referenced:
            return
        for name in referenced:
            if self.assets_dir:
                cached_path = os.path.join(self.assets_dir, name)
                if os.path.exists(cached_path):
                    optimize_cached_profile_photo_file(cached_path, name)
        if self._asset_hydrator is None:
            return
        missing = [
            name
            for name in referenced
            if not any(
                os.path.exists(os.path.join(candidate_dir, name))
                for candidate_dir in (self.assets_dir, project_dir, os.getcwd())
                if candidate_dir
            )
        ]
        if not missing:
            return
        try:
            self._asset_hydrator(missing, self.assets_dir)
        except Exception as exc:  # noqa: BLE001  # pylint: disable=broad-exception-caught
            logger.warning("Unable to hydrate LaTeX assets %s: %s", missing, exc)

    def _build_pdflatex_env(self, project_dir: str) -> dict[str, str]:
        env = os.environ.copy()
        search_dirs: list[str] = []
        if self.assets_dir:
            search_dirs.append(os.path.abspath(self.assets_dir))
        search_dirs.append(os.path.abspath(project_dir))
        existing = env.get("TEXINPUTS", "")
        prefix = os.pathsep.join(search_dirs)
        env["TEXINPUTS"] = f"{prefix}{os.pathsep}{existing}{os.pathsep}"
        # The source may hold text a model took from a job posting or a web page:
        # let it read and write nothing but the document's own folder, the managed
        # images and the TeX installation, so no private file can end up in a PDF.
        env["openin_any"] = env["openout_any"] = "p"
        env["TEXMFOUTPUT"] = os.path.abspath(project_dir)
        # TeX wraps its messages at 79 characters, which cut file names short
        # in the diagnostics; keep each message on one line.
        env["max_print_line"] = "10000"
        return env

    def clean_latex_code(self, raw_code: str) -> str:
        """Remove thinking blocks and markdown code fences from LLM-generated LaTeX."""
        code = strip_thinking_blocks(raw_code).strip()
        if code.startswith("```latex"):
            code = code[len("```latex"):]
        elif code.startswith("```tex"):
            code = code[len("```tex"):]
        elif code.startswith("```"):
            code = code[len("```"):]

        code = code.removesuffix("```")

        return code.strip()

    def strip_latex_metadata(self, latex_code: str) -> str:
        """Delegates to module-level `strip_latex_metadata`."""
        return strip_latex_metadata(latex_code)

    def compile_detailed(
        self,
        latex_code: str,
        document_type: str = "resume",
        language: str = "en",
        role: str = "role",
        company: str = "company",
        country: str = "country",
        strategy: str = "targeted_resume",
        max_pages: int | None = _UNSET_MAX_PAGES,
    ) -> CompileResult:
        """
        Save sanitized LaTeX to `.tex`, run `pdflatex`, parse diagnostics, and
        verify PDF page count against the resolved strategy/seniority page ceiling.
        """
        effective_max_pages = (
            resolve_max_pages(strategy, document_type)
            if max_pages is not None and max_pages < 0
            else max_pages
        )
        clean_code = guard_managed_images(
            ensure_vector_fonts(
                self.strip_latex_metadata(self.clean_latex_code(latex_code))
            )
        )

        folder_type = "resumes" if document_type == "resume" else "cover-letters"
        file_doc_type = "resume" if document_type == "resume" else "cover-letter"

        safe_lang = slugify_filename_segment(language, "en", max_length=16)
        safe_role = slugify_filename_segment(role, "role")
        safe_company = slugify_filename_segment(company, "company")
        safe_country = slugify_filename_segment(country, "country")

        project_dir = os.path.join(self.output_dir, folder_type, safe_lang)
        os.makedirs(project_dir, exist_ok=True)

        timestamp = local_now().strftime("%Y-%m-%d_%H-%M-%S")
        filename_base = (
            f"{timestamp}_{safe_role}_{safe_company}_{safe_country}_"
            f"{safe_lang}_{file_doc_type}"
        )

        tex_filepath = os.path.join(project_dir, f"{filename_base}.tex")
        pdf_path = os.path.join(project_dir, f"{filename_base}.pdf")

        write_file(tex_filepath, clean_code.encode("utf-8"))

        self._ensure_referenced_assets(clean_code, project_dir)
        compile_env = self._build_pdflatex_env(project_dir)

        print(f"📄 LaTeX saved to {tex_filepath}")
        print("🔨 Compiling PDF with pdflatex...")

        try:
            # Run inside the document's folder and name the file without a path:
            # TeX's paranoid mode refuses names with a folder starting with "."
            # (the installed app keeps documents under ~/.local/share on Linux).
            result = run_tool(
                [
                    "pdflatex",
                    "-no-shell-escape",
                    "-interaction=nonstopmode",
                    os.path.basename(tex_filepath),
                ],
                cwd=project_dir,
                encoding="utf-8",
                errors="replace",
                env=compile_env,
                timeout=PDFLATEX_TIMEOUT_SECONDS,
            )
        except (FileNotFoundError, subprocess.TimeoutExpired) as exc:
            error_msg = (
                "pdflatex not found. Please ensure LaTeX is installed on your system."
                if isinstance(exc, FileNotFoundError)
                else (
                    f"The PDF was not ready after {PDFLATEX_TIMEOUT_SECONDS} seconds. "
                    "Check the LaTeX source for a command that repeats forever."
                )
            )
            print(f"❌ {error_msg}")
            return CompileResult(
                success=False,
                pdf_path="",
                tex_path=tex_filepath,
                sanitized_latex=clean_code,
                log_output=error_msg,
                diagnostics=(LatexDiagnostic(message=error_msg, severity="error"),),
                page_count=None,
                page_overflow=False,
                max_pages=effective_max_pages,
            )

        stdout = result.stdout if isinstance(result.stdout, str) else ""
        stderr = result.stderr if isinstance(result.stderr, str) else ""
        combined_log = "\n".join(part for part in (stdout, stderr) if part).strip()
        diagnostics = tuple(parse_pdflatex_diagnostics(combined_log))
        pdf_exists = os.path.exists(pdf_path)
        page_count = get_pdf_page_count(pdf_path) if pdf_exists else None
        page_overflow = False
        if effective_max_pages is not None and page_count is not None:
            page_overflow = page_count > effective_max_pages

        if result.returncode == 0:
            print(f"✅ PDF compiled: {pdf_path}")
            return CompileResult(
                success=True,
                pdf_path=pdf_path,
                tex_path=tex_filepath,
                sanitized_latex=clean_code,
                log_output=combined_log,
                diagnostics=diagnostics,
                page_count=page_count,
                page_overflow=page_overflow,
                max_pages=effective_max_pages,
            )

        print(
            "❌ LaTeX compilation finished with errors. "
            "The PDF might still be generated but could have issues."
        )
        print("Check the logs or the generated .log file in the output directory.")
        return CompileResult(
            success=False,
            pdf_path=pdf_path if pdf_exists else "",
            tex_path=tex_filepath,
            sanitized_latex=clean_code,
            log_output=combined_log,
            diagnostics=diagnostics,
            page_count=page_count,
            page_overflow=page_overflow,
            max_pages=effective_max_pages,
        )

    def compile(
        self,
        latex_code: str,
        document_type: str = "resume",
        language: str = "en",
        role: str = "role",
        company: str = "company",
        country: str = "country",
    ) -> str:
        """
        Saves the sanitized LaTeX code to a .tex file and compiles it into a PDF.
        Returns the path to the generated PDF on success, or an empty string on failure.
        """
        result = self.compile_detailed(
            latex_code=latex_code,
            document_type=document_type,
            language=language,
            role=role,
            company=company,
            country=country,
        )
        return result.pdf_path
