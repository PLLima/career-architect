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
from src.api.run_progress import (
    RunDocument,
    RunSteps,
    creating_pdf,
    fitting,
    proofreading,
    repairing,
    writing,
)
from src.api.schemas import CompileResponse, CulturalStandardType, DocumentType
from src.api.sse import format_sse_event
from src.config import Config, LLMProviderName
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

    @property
    def document(self) -> RunDocument:
        """The document, as the progress of a run names it."""
        return RunDocument(self.document_type, self.language, self.strategy)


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


def _latex_event(target: RepairTarget, latex: str) -> str:
    return format_sse_event(
        "latex",
        {
            "document_type": target.document_type,
            "language": target.language,
            "latex_code": latex,
        },
    )


def stream_stage2_latex(
    spec: Stage2RenderSpec,
    coder_input: str,
    steps: RunSteps,
    *,
    result_holder: list[str] | None = None,
) -> Iterator[str]:
    """
    Run Stage 2 Coder, assemble the deterministic LaTeX scaffold when active
    (Local Ollama always; Cloud Gemini when `USE_LATEX_SCAFFOLD=True`), edit the wording
    of a cover letter, and sanitize, streaming `status` and the final `latex` SSE events.
    """
    document = spec.target.document
    yield steps.begin(writing(document), document)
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
        if spec.provider == "gemini":
            yield steps.begin(proofreading(document), document)
        restored = finish_letter(
            restored, spec.coder, spec.shield, target.language, spec.sanitized_data
        )
    cleaned = spec.clean_fn(restored)
    if result_holder is not None:
        result_holder.append(cleaned)
    yield _latex_event(target, cleaned)


def generate_stage2_latex(spec: Stage2RenderSpec, coder_input: str) -> str:
    """Run Stage 2 without reporting its progress, and return the LaTeX."""
    steps = RunSteps.from_blueprint(spec.target.document, spec.provider)
    holder: list[str] = []
    for _ in stream_stage2_latex(spec, coder_input, steps, result_holder=holder):
        pass
    return holder[-1]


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


def stream_compile_with_auto_repair(
    spec: AutoRepairSpec,
    initial_latex: str,
    steps: RunSteps,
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
    document = target.document

    yield steps.begin(creating_pdf(document), document)
    first_response = spec.compile_fn(initial_latex)
    if first_response.success and first_response.page_overflow:
        yield steps.within(fitting(document), document)
    compile_response = fit_on_pages(spec.compile_fn, first_response, target.document_type)
    current_latex = compile_response.sanitized_latex
    if compile_response is not first_response:
        yield _latex_event(target, current_latex)

    attempt = 0
    while attempt < policy.max_attempts and _is_repairable_compile_outcome(
        compile_response
    ):
        attempt += 1
        yield steps.within(
            repairing(document, compile_response, attempt, policy.max_attempts), document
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
                "Automatic LaTeX repair attempt %d/%d failed for %s: %s",
                attempt,
                policy.max_attempts,
                document.name,
                exc,
            )
            break

        restored_latex = spec.shield.restore_text(repaired_raw)
        current_latex = spec.clean_fn(restored_latex)
        yield _latex_event(target, current_latex)
        yield steps.within(creating_pdf(document, again=True), document)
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
    steps = RunSteps(count=1)
    holder: list[CompileResponse] = []
    for _ in stream_compile_with_auto_repair(spec, initial_latex, steps, result_holder=holder):
        pass
    final_response = holder[-1]
    return (final_response.sanitized_latex, final_response)
