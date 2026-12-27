"""
A run that goes on from an earlier one, which was stopped, failed or lost its app.

The Studio sends back what the earlier run finished: the company research, and the plan or
the whole text of some documents. None of it is asked of a model again, and the documents
still to write keep the entries that the finished ones show.
"""

from __future__ import annotations

from src.api.deterministic_pipeline import should_use_deterministic_master_cv
from src.api.pipeline_helpers import resolve_target_documents, resolve_target_languages
from src.api.run_progress import RunDocument
from src.api.schemas import DocumentType, FinishedDocument, GenerateRequest
from src.utils.company_profile import CompanyProfile
from src.utils.strategy_resolution import StrategyResolution
from src.utils.strategy_tier import BASELINE_STRATEGIES, resolve_application_tier
from src.utils.target_language import ResolvedLanguage


def finished_document(
    req: GenerateRequest, document_type: DocumentType, language: str
) -> FinishedDocument | None:
    """What the earlier run left of a document: its plan, or its whole text."""
    return next(
        (
            document
            for document in (req.finished.documents if req.finished else ())
            if (document.document_type, document.language) == (document_type, language)
        ),
        None,
    )


def known_strategy(req: GenerateRequest) -> StrategyResolution | None:
    """The company research of the earlier run, which costs a model call to make again."""
    known = req.finished.strategy_resolution if req.finished else None
    if known is None:
        return None
    return StrategyResolution(
        strategy=known.strategy,
        cultural_standard=known.cultural_standard,
        resolved_language=known.resolved_language,
        rationale=known.rationale,
        company_profile=CompanyProfile(
            company_type=known.company_type,
            origin_country=known.origin_country,
            summary=known.company_summary,
            engineering_focus=known.engineering_focus,
            sources=tuple(known.sources),
        ),
        corpus_precedent=known.corpus_precedent,
        researched_on=known.researched_on,
    )


def documents_of_run(req: GenerateRequest) -> list[RunDocument]:
    """The documents a run still has to write, in order, to say how far it is."""
    strategy = resolve_application_tier(req.strategy, req.role or "")
    known = known_strategy(req)
    # Without the research, the language of an application is not known yet.
    language: ResolvedLanguage = known.resolved_language if known else "en"
    languages = (
        resolve_target_languages(req, language)
        if strategy in BASELINE_STRATEGIES
        else [language]
    )
    document_types: list[DocumentType] = (
        ["resume"] if len(languages) > 1 else resolve_target_documents(req)
    )
    documents: list[RunDocument] = []
    for lang in languages:
        for document_type in document_types:
            finished = finished_document(req, document_type, lang)
            if finished is None or not finished.is_written:
                documents.append(
                    RunDocument(
                        document_type,
                        lang,
                        strategy,
                        from_database=should_use_deterministic_master_cv(strategy, document_type),
                        is_planned=finished is not None,
                    )
                )
    return documents
