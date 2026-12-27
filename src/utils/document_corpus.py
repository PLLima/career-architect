"""
What the saved documents of a person teach the next one.

1. They choose which earlier documents to learn from: those that got further first, and the
   rejected ones only while there are few (`used_documents`).
2. After the company research, they settle a doubtful language or cultural standard.
3. The best earlier letter shows the model how the person writes.
"""

import re
from collections import Counter
from collections.abc import Iterable, Iterator, Mapping
from dataclasses import dataclass, field, replace
from typing import Any, Final, Literal

from src.utils.company_research import (
    BASELINE_STRATEGIES,
    CulturalStandard,
    ResolvedLanguage,
    StrategyResolution,
    detect_text_language,
    normalize_explicit_language,
)
from src.utils.count_of import count_of
from src.utils.countries import country_name
from src.utils.document_standing import Standing
from src.utils.document_types import COVER_LETTER, read_type
from src.utils.letter_editing import letter_prose
from src.utils.role_words import role_words

# Only documents of one kind are compared.
DocumentKind = Literal["targeted_resume", "networking_resume", "cover_letter"]
# With fewer than this, even a rejected document is better than none.
ENOUGH_DOCUMENTS: Final = 5

_ANGLO_MARKET_COUNTRIES: frozenset[str] = frozenset(
    {
        "us",
        "usa",
        "united states",
        "united states of america",
        "uk",
        "united kingdom",
        "england",
        "scotland",
        "london",
        "canada",
        "australia",
        "new zealand",
        "ireland",
        "singapore",
        "hong kong",
    }
)

_BASELINE_TYPES: frozenset[str] = frozenset({"master_cv", "generalist_online_resume"})
_BASELINE_ROLES: frozenset[str] = frozenset(
    {
        "master cv",
        "master-cv",
        "master-curriculum-vitae",
        "generalist online resume",
        "generalist-online-resume",
        "generalist-software-engineer",
    }
)
_PLACEHOLDER_VALUES: frozenset[str] = frozenset(
    {"", "none", "unknown", "unknown-company", "unknown-country", "portfolio"}
)

_PHOTO_RE = re.compile(
    r"ProfilePhoto(?:_light)?\.jpg|\\includegraphics[^\n]*ProfilePhoto",
    re.IGNORECASE,
)
_INTERESTS_RE = re.compile(
    r"\\section\*?\{[^}]*(?:interests|centres d['’]int[eé]r[eê]t|interesses)[^}]*\}",
    re.IGNORECASE,
)
_BEGIN_DOC_RE = re.compile(r"\\begin\{document\}", re.IGNORECASE)
# Shorter than this, an example shows nothing of how somebody writes.
_SHORTEST_EXAMPLE = 80


@dataclass(frozen=True)
class CorpusQuery:
    """Target application attributes used to match historical precedents."""

    company: str
    role: str
    country: str
    job_description: str = ""
    requested_language: str = "auto"


@dataclass(frozen=True)
class HistoricalCorpus:
    """The saved documents of a person, the newest first, and how well each one did."""

    resumes: tuple[dict[str, Any], ...] = ()
    cover_letters: tuple[dict[str, Any], ...] = ()
    # By the ID of a document. One that is missing here is not known to have done anything.
    standings: Mapping[str, Standing] = field(default_factory=dict)


@dataclass(frozen=True)
class UsedDocument:
    """An earlier document that is good enough to learn from."""

    record: dict[str, Any]
    standing: Standing
    is_letter: bool = False

    @property
    def metadata(self) -> dict[str, Any]:
        """What it was written for."""
        return self.record["metadata"]


def _normalize_doc_language(raw_lang: Any) -> ResolvedLanguage | None:
    if not isinstance(raw_lang, str):
        return None
    return normalize_explicit_language(raw_lang)


def resume_kind(metadata: Mapping[str, Any]) -> DocumentKind | None:
    """What a saved resume was for; None for a baseline, which answers no position."""
    document_type = read_type(str(metadata.get("templateUsed") or ""))
    role = str(metadata.get("targetRole") or "").strip().lower()
    if document_type in _BASELINE_TYPES or role in _BASELINE_ROLES:
        return None
    return "networking_resume" if document_type == "networking_resume" else "targeted_resume"


def detect_latex_standard(raw_latex: str) -> CulturalStandard | None:
    """Infer Continental vs. Anglo-Saxon standard from stored LaTeX source."""
    if not raw_latex or "\\documentclass" not in raw_latex:
        return None
    if _PHOTO_RE.search(raw_latex) or _INTERESTS_RE.search(raw_latex):
        return "continental"
    if _BEGIN_DOC_RE.search(raw_latex):
        return "anglo_saxon"
    return None


def extract_letter_excerpt(raw_latex: str, *, max_chars: int = 1400) -> str:
    """The first whole paragraphs of a letter that fit, as plain text; "" when none does."""
    kept: list[str] = []
    for paragraph in letter_prose(raw_latex):
        if sum(map(len, kept)) + len(paragraph) > max_chars:
            break
        kept.append(paragraph)
    return "\n\n".join(kept)


def _extract_raw_latex(doc: dict[str, Any]) -> str:
    final_output = doc.get("finalOutput")
    if not isinstance(final_output, dict):
        return ""
    raw = final_output.get("rawLatexCode")
    return raw if isinstance(raw, str) else ""


def _company_matches(target_company: str, doc_company: str) -> bool:
    t_norm = target_company.strip().lower()
    d_norm = doc_company.strip().lower()
    if t_norm in _PLACEHOLDER_VALUES or d_norm in _PLACEHOLDER_VALUES:
        return False
    return t_norm == d_norm or t_norm in d_norm or d_norm in t_norm


def _country_matches(target_country: str, doc_country: str) -> bool:
    # Older documents have the country as somebody typed it ("UK").
    t_norm = country_name(target_country).lower()
    d_norm = country_name(doc_country).lower()
    if t_norm in _PLACEHOLDER_VALUES or d_norm in _PLACEHOLDER_VALUES:
        return False
    return t_norm == d_norm


def _comparable(corpus: HistoricalCorpus, kind: DocumentKind) -> Iterator[UsedDocument]:
    """Every readable document of one kind, the newest first."""
    is_letter = kind == COVER_LETTER
    for record in corpus.cover_letters if is_letter else corpus.resumes:
        metadata = record.get("metadata")
        if isinstance(metadata, dict) and (is_letter or resume_kind(metadata) == kind):
            standing = corpus.standings.get(str(record.get("_id")), Standing.UNKNOWN)
            yield UsedDocument(record, standing, is_letter)


def _best_first(documents: Iterable[UsedDocument], query: CorpusQuery) -> list[UsedDocument]:
    """
    Those that got further first. Among equals, the one most like the position comes first:
    its company, role and country, then the newest.
    """
    about_role = role_words(query.role)

    def rank(document: UsedDocument) -> tuple[Standing, bool, int, bool]:
        about = {
            key: str(document.metadata.get(key) or "")
            for key in ("targetCompany", "targetRole", "targetCountry")
        }
        return (
            document.standing,
            _company_matches(query.company, about["targetCompany"]),
            len(about_role & role_words(about["targetRole"])),
            _country_matches(query.country, about["targetCountry"]),
        )

    return sorted(documents, key=rank, reverse=True)


def ranked_documents(
    corpus: HistoricalCorpus, kind: DocumentKind, query: CorpusQuery
) -> list[UsedDocument]:
    """Every earlier document of one kind, the best first, for a person to choose from."""
    return _best_first(_comparable(corpus, kind), query)


def used_documents(
    corpus: HistoricalCorpus,
    kind: DocumentKind,
    query: CorpusQuery,
    *,
    language: ResolvedLanguage | None = None,
) -> list[UsedDocument]:
    """
    The earlier documents of one kind to learn from, the best first, in one language if the
    use needs it.

    Those that got further come first, then those nobody knows anything about, the unanswered
    and the rejected, until there are `ENOUGH_DOCUMENTS`; the others are left out.
    """
    groups: dict[Standing, list[UsedDocument]] = {}
    for document in _comparable(corpus, kind):
        written_in = _normalize_doc_language(document.metadata.get("targetLanguage"))
        if language is None or written_in == language:
            # However far they got, those that got further are one group.
            group = min(document.standing, Standing.WAITING_LIST)
            groups.setdefault(group, []).append(document)
    used: list[UsedDocument] = []
    for _, documents in sorted(groups.items(), reverse=True):
        if len(used) >= ENOUGH_DOCUMENTS:
            break
        used.extend(documents)
    return _best_first(used, query)


@dataclass(frozen=True)
class _PrecedentTally:
    """Aggregated language and resume-only cultural-standard votes."""

    top_lang: ResolvedLanguage | None
    top_std: CulturalStandard | None
    top_std_count: int
    total_std_votes: int


def _collect_precedent_votes(
    documents: list[UsedDocument], query: CorpusQuery
) -> tuple[list[UsedDocument], str]:
    company_hits: list[UsedDocument] = []
    region_hits: list[UsedDocument] = []
    about_role = role_words(query.role)

    for document in documents:
        meta = document.metadata
        if _company_matches(query.company, str(meta.get("targetCompany") or "")):
            company_hits.append(document)
        elif _country_matches(query.country, str(meta.get("targetCountry") or "")):
            overlap = about_role & role_words(str(meta.get("targetRole") or ""))
            if overlap or not about_role:
                region_hits.append(document)

    if company_hits:
        return (company_hits, "company")
    if region_hits:
        return (region_hits, "country")
    return ([], "")


def _tally_precedents(matched_docs: list[UsedDocument]) -> _PrecedentTally:
    lang_votes: Counter[ResolvedLanguage] = Counter()
    std_votes: Counter[CulturalStandard] = Counter()
    for document in matched_docs:
        doc_lang = _normalize_doc_language(document.metadata.get("targetLanguage"))
        if doc_lang is not None:
            lang_votes[doc_lang] += 1
        # Letters have neither photo nor interests, so only resumes show a standard.
        if not document.is_letter:
            doc_std = detect_latex_standard(_extract_raw_latex(document.record))
            if doc_std is not None:
                std_votes[doc_std] += 1
    top_lang = lang_votes.most_common(1)[0][0] if lang_votes else None
    if std_votes:
        top_std, top_std_count = std_votes.most_common(1)[0]
        total_std_votes = sum(std_votes.values())
    else:
        top_std, top_std_count, total_std_votes = None, 0, 0
    return _PrecedentTally(
        top_lang=top_lang,
        top_std=top_std,
        top_std_count=top_std_count,
        total_std_votes=total_std_votes,
    )


def calibrate_resolution_with_corpus(
    resolution: StrategyResolution,
    query: CorpusQuery,
    corpus: HistoricalCorpus,
) -> StrategyResolution:
    """
    Calibrate a fresh web-researched StrategyResolution using historical MongoDB
    application documents. Fresh web + JD signals retain priority when strong,
    while weak web signals OR strong same-company resume consensus (>= 2 docs,
    >= 75% agreement outside strict Anglo-Saxon markets) calibrate CV standard.
    """
    if resolution.strategy in BASELINE_STRATEGIES:
        return resolution

    kind: DocumentKind = (
        "networking_resume" if resolution.strategy == "networking_resume" else "targeted_resume"
    )
    matched_docs, match_scope = _collect_precedent_votes(
        [
            *used_documents(corpus, kind, query),
            *used_documents(corpus, "cover_letter", query),
        ],
        query,
    )
    if not matched_docs:
        return resolution

    tally = _tally_precedents(matched_docs)
    weak_web = all(
        (
            resolution.company_type == "unknown",
            not resolution.origin_country,
            not resolution.company_summary,
        )
    )
    strong_company_std_consensus = all(
        (
            tally.top_std_count >= 2,
            tally.total_std_votes > 0,
            (tally.top_std_count / max(tally.total_std_votes, 1)) >= 0.75,
            query.country.strip().lower() not in _ANGLO_MARKET_COUNTRIES,
        )
    )

    calibrated_lang = resolution.resolved_language
    calibrated_std = resolution.cultural_standard
    calibrated_rationale = resolution.rationale
    actions: list[str] = []

    should_calibrate_lang = all(
        (
            normalize_explicit_language(query.requested_language) is None,
            detect_text_language(query.job_description) is None,
            tally.top_lang is not None,
            match_scope == "company",
            tally.top_lang != calibrated_lang,
        )
    )
    if should_calibrate_lang and tally.top_lang is not None:
        calibrated_lang = tally.top_lang
        actions.append(f"language->{tally.top_lang.upper()}")

    should_calibrate_std = all(
        (
            tally.top_std is not None,
            match_scope == "company",
            weak_web or strong_company_std_consensus,
            tally.top_std != calibrated_std,
        )
    )
    if should_calibrate_std and tally.top_std is not None:
        calibrated_std = tally.top_std
        actions.append(f"standard->{tally.top_std}")
        std_label = (
            "Continental (photo + Interests)"
            if tally.top_std == "continental"
            else "Anglo-Saxon (no photo)"
        )
        calibrated_rationale = (
            f"Calibrated to {std_label} from {tally.top_std_count}/"
            f"{count_of(tally.total_std_votes, 'past approved resume')} for "
            f"'{query.company.strip()}'. {resolution.rationale}"
        ).strip()

    scope_label = (
        f"'{query.company.strip()}'"
        if match_scope == "company"
        else f"similar {query.country.strip()} roles"
    )
    parts = [f"{count_of(len(matched_docs), 'past document')} for {scope_label}"]
    if tally.top_lang is not None:
        parts.append(f"lang={tally.top_lang.upper()}")
    if tally.top_std is not None:
        parts.append(f"std={tally.top_std}")
    prefix = f"Calibrated ({', '.join(actions)}) from " if actions else "Cross-checked with "
    precedent_note = f"{prefix}{' | '.join(parts)}."

    return replace(
        resolution,
        resolved_language=calibrated_lang,
        cultural_standard=calibrated_std,
        rationale=calibrated_rationale,
        corpus_precedent=precedent_note,
    )


def build_exemplar_block(
    target_language: ResolvedLanguage,
    query: CorpusQuery,
    corpus: HistoricalCorpus,
) -> str:
    """The best earlier letter in this language, as an example of how the person writes."""
    for letter in used_documents(corpus, "cover_letter", query, language=target_language):
        excerpt = extract_letter_excerpt(_extract_raw_latex(letter.record))
        if len(excerpt) >= _SHORTEST_EXAMPLE:
            past_role = str(letter.metadata.get("targetRole") or "previous application")
            past_company = str(letter.metadata.get("targetCompany") or "previous employer")
            return (
                f"Historical Approved Cover Letter Exemplar "
                f"(Language: {target_language.upper()} | Past Role: {past_role} | "
                f"Past Company: {past_company}):\n"
                "Use these paragraphs strictly for tone, native phrasing, and cadence. "
                "NEVER copy facts or claims that do not match the new employer.\n"
                f"{excerpt}"
            )
    return ""
