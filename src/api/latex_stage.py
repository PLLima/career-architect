"""
Stage 2 of the document pipeline: the LaTeX written from a blueprint, its PDF, and the
corrections of a document that does not compile or runs past its last page.
"""

from __future__ import annotations

import logging
from collections.abc import Callable, Iterator
from dataclasses import dataclass, field
from typing import Any

from src.agents.coder import CoderAgent
from src.api.schemas import CompileResponse, CulturalStandardType, DocumentType
from src.api.sse import format_sse_event
from src.config import Config, LLMProviderName
from src.utils.count_of import count_of
from src.utils.latex_scaffold import (
    assemble_local_latex_document,
    build_local_latex_scaffold,
)
from src.utils.layout_fit import fit_on_pages
from src.utils.letter_editing import finish_letter
from src.utils.pdf_compiler import LatexDiagnostic, build_auto_repair_feedback
from src.utils.pii_shield import PIIShield

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class RepairTarget:
    """Document metadata passed to Stage 2 Coder generation and automatic repair."""

    document_type: DocumentType
    language: str
    strategy: str
    profile_photo_filename: str | None
    cultural_standard: CulturalStandardType | None = None


@dataclass(frozen=True)
class Stage2RenderSpec:
    """Parameters for invoking Stage 2 Coder with optional local deterministic scaffolding."""

    provider: LLMProviderName
    coder: CoderAgent
    shield: PIIShield
    clean_fn: Callable[[str], str]
    target: RepairTarget
    sanitized_data: dict[str, Any] | None = None
    keep_alive: float | str = 0


def generate_stage2_latex(
    spec: Stage2RenderSpec,
    coder_input: str,
) -> str:
    """
    Run Stage 2 Coder, assemble the deterministic LaTeX scaffold when active
    (Local Ollama always; Cloud Gemini when `USE_LATEX_SCAFFOLD=True`), edit the wording
    of a cover letter, and sanitize.
    """
    use_scaffold = spec.provider == "ollama" or Config.USE_LATEX_SCAFFOLD
    target = spec.target
    if use_scaffold:
        raw_latex = spec.coder.generate_latex(
            filtered_content=spec.shield.mask_text(coder_input),
            document_type=target.document_type,
            strategy=target.strategy,
            profile_photo_filename=target.profile_photo_filename,
            target_language=target.language,
            keep_alive=spec.keep_alive,
            cultural_standard=target.cultural_standard,
            use_local_scaffold=True,
        )
    else:
        raw_latex = spec.coder.generate_latex(
            filtered_content=spec.shield.mask_text(coder_input),
            document_type=target.document_type,
            strategy=target.strategy,
            profile_photo_filename=target.profile_photo_filename,
            target_language=target.language,
            keep_alive=spec.keep_alive,
        )
    restored = spec.shield.restore_text(raw_latex)
    if use_scaffold:
        scaffold = build_local_latex_scaffold(
            spec.sanitized_data,
            strategy=target.strategy,
            document_type=target.document_type,
            target_language=target.language,
            cultural_standard=target.cultural_standard,
            profile_photo_filename=target.profile_photo_filename,
        )
        restored = assemble_local_latex_document(scaffold, restored)
    if target.document_type == "cover_letter":
        restored = finish_letter(restored, spec.coder, spec.shield, target.language)
    return spec.clean_fn(restored)


@dataclass(frozen=True)
class RepairPolicy:
    """Bounded retry and Ollama keep_alive policy for automatic LaTeX self-repair."""

    keep_alive_during_repair: float | str = 0
    keep_alive_final: float | str = 0
    max_attempts: int = Config.MAX_AUTO_REPAIR_ATTEMPTS


@dataclass(frozen=True)
class AutoRepairSpec:
    """Parameters governing automatic Stage 2 LaTeX compile-error and overflow self-repair."""

    coder: CoderAgent
    shield: PIIShield
    compile_fn: Callable[[str], CompileResponse]
    clean_fn: Callable[[str], str]
    target: RepairTarget
    policy: RepairPolicy = field(default_factory=RepairPolicy)


def _is_repairable_compile_outcome(resp: CompileResponse) -> bool:
    if resp.success and not resp.page_overflow:
        return False
    missing_pdflatex = all(
        (
            not resp.success,
            bool(resp.diagnostics),
            all("pdflatex not found" in d.message.lower() for d in resp.diagnostics),
        )
    )
    return not missing_pdflatex


def _format_auto_repair_status(
    resp: CompileResponse,
    doc_label: str,
    lang_tag: str,
    attempt: int,
    max_attempts: int,
) -> str:
    err_count = len(resp.diagnostics)
    has_compile_err = not resp.success
    has_overflow = resp.page_overflow
    max_p = resp.max_pages if resp.max_pages is not None else 1
    pages = resp.page_count

    if has_compile_err and has_overflow:
        return (
            f"Detected {count_of(err_count or 1, 'compile error')} and page overflow "
            f"({pages}/{max_p} pages) in {doc_label} ({lang_tag}) — "
            f"auto-repairing (attempt {attempt}/{max_attempts})..."
        )
    if has_compile_err:
        return (
            f"Detected {count_of(err_count or 1, 'LaTeX compile error')} in "
            f"{doc_label} ({lang_tag}) — auto-repairing "
            f"(attempt {attempt}/{max_attempts})..."
        )
    return (
        f"{doc_label} ({lang_tag}) overflowed to {pages} pages (max {max_p}) — "
        f"auto-tightening layout (attempt {attempt}/{max_attempts})..."
    )


def stream_compile_with_auto_repair(
    spec: AutoRepairSpec,
    initial_latex: str,
    *,
    result_holder: list[CompileResponse] | None = None,
) -> Iterator[str]:
    """
    Compile LaTeX, tighten the spacing of a document that runs past its last page, and
    invoke bounded `CoderAgent.fix_latex()` passes for compile errors and for text that
    is still too long, streaming `status`, `latex`, and final `compiled` SSE events.
    """
    target = spec.target
    policy = spec.policy
    doc_label = "Resume" if target.document_type == "resume" else "Cover Letter"
    lang_tag = target.language.upper()
    current_latex = initial_latex

    yield format_sse_event(
        "status",
        {
            "stage": "compiler",
            "document_type": target.document_type,
            "language": target.language,
            "message": f"Compiling {doc_label} ({lang_tag}) PDF with pdflatex...",
        },
    )
    first_response = spec.compile_fn(current_latex)
    compile_response = fit_on_pages(spec.compile_fn, first_response, target.document_type)
    current_latex = compile_response.sanitized_latex
    if compile_response is not first_response:
        yield format_sse_event(
            "latex",
            {
                "document_type": target.document_type,
                "language": target.language,
                "latex_code": current_latex,
            },
        )

    attempt = 0
    while attempt < policy.max_attempts and _is_repairable_compile_outcome(
        compile_response
    ):
        attempt += 1
        yield format_sse_event(
            "status",
            {
                "stage": "repair",
                "document_type": target.document_type,
                "language": target.language,
                "attempt": attempt,
                "max_attempts": policy.max_attempts,
                "message": _format_auto_repair_status(
                    compile_response,
                    doc_label,
                    lang_tag,
                    attempt,
                    policy.max_attempts,
                ),
            },
        )
        diag_tuples = tuple(
            LatexDiagnostic(
                message=d.message,
                line=d.line,
                severity=d.severity,
            )
            for d in compile_response.diagnostics
        )
        feedback = build_auto_repair_feedback(
            diag_tuples,
            compile_response.page_count,
            compile_response.page_overflow,
            compile_response.max_pages,
        )
        if not feedback:
            feedback = (
                "LaTeX compilation failed without explicit line diagnostics. "
                "Inspect syntax, braces, and environments and emit valid compilable LaTeX."
            )
        keep_alive = (
            policy.keep_alive_final
            if attempt >= policy.max_attempts
            else policy.keep_alive_during_repair
        )
        try:
            repaired_raw = spec.coder.fix_latex(
                broken_latex=spec.shield.mask_text(current_latex),
                error_feedback=spec.shield.mask_text(feedback),
                document_type=target.document_type,
                strategy=target.strategy,
                profile_photo_filename=target.profile_photo_filename,
                target_language=target.language,
                page_count=compile_response.page_count,
                keep_alive=keep_alive,
            )
        except Exception as exc:  # noqa: BLE001  # pylint: disable=broad-exception-caught
            logger.warning(
                "Automatic LaTeX repair attempt %d/%d failed for %s (%s): %s",
                attempt,
                policy.max_attempts,
                doc_label,
                lang_tag,
                exc,
            )
            break

        restored_latex = spec.shield.restore_text(repaired_raw)
        current_latex = spec.clean_fn(restored_latex)
        yield format_sse_event(
            "latex",
            {
                "document_type": target.document_type,
                "language": target.language,
                "latex_code": current_latex,
            },
        )
        yield format_sse_event(
            "status",
            {
                "stage": "compiler",
                "document_type": target.document_type,
                "language": target.language,
                "message": (
                    f"Recompiling repaired {doc_label} ({lang_tag}) PDF with pdflatex..."
                ),
            },
        )
        compile_response = spec.compile_fn(current_latex).model_copy(
            update={"auto_repair_attempts": attempt}
        )
        current_latex = compile_response.sanitized_latex

    if result_holder is not None:
        result_holder.append(compile_response)

    compiled_payload = compile_response.model_dump()
    compiled_payload["document_type"] = target.document_type
    compiled_payload["language"] = target.language
    yield format_sse_event("compiled", compiled_payload)


def compile_with_auto_repair(
    spec: AutoRepairSpec,
    initial_latex: str,
) -> tuple[str, CompileResponse]:
    """Run compilation + automatic bounded repair synchronously and return `(latex, response)`."""
    holder: list[CompileResponse] = []
    for _ in stream_compile_with_auto_repair(spec, initial_latex, result_holder=holder):
        pass
    final_response = holder[-1]
    return (final_response.sanitized_latex, final_response)
