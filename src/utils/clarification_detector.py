"""
Deterministic, zero-token pre-generation gap detection for job applications.

Inspects target role, employer, country, job description, document selection,
and the candidate's MongoDB professional record to surface concise, skippable
follow-up questions when high-impact details (availability start date,
internship duration, subjective motivation, or relocation/work authorization)
cannot be reliably inferred from the posting and database alone.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any

from src.utils.company_research import resolve_application_tier

_PLACEHOLDER_VALUES: frozenset[str] = frozenset(
    {"", "none", "unknown", "unknown-company", "unknown-country", "n/a", "na"}
)

_INTERNSHIP_OR_FIXED_TERM_RE = re.compile(
    r"\b("
    r"intern(?:ship)?|off[- ]?cycle|c[ée]sure|stage|stagiaire|alternance|"
    r"apprentice(?:ship)?|co[- ]?op|est[áa]gio|estagi[áa]rio|summer\s+analyst|"
    r"fixed[- ]?term|cdd|vie\b|v\.i\.e\."
    r")\b",
    re.IGNORECASE,
)

_EXPLICIT_START_RE = re.compile(
    r"("
    r"\b(?:start(?:ing|s|\s+date)?|available|availability|beginning|begin|"
    r"join(?:ing)?|intake|commenc(?:e|ing)|d[èe]s|[àa]\s+partir\s+d[eu']|"
    r"d[ée]but(?:ant)?|in[íi]cio|come[çc]ando)\b.{0,30}"
    r"(?:jan(?:uary|v\.?|eiro)?|feb(?:ruary)?|f[ée]vr?\.?|fev(?:ereiro)?|"
    r"mar(?:ch|s|[çc]o)?|apr(?:il)?|avr\.?|abr(?:il)?|may|mai(?:o)?|"
    r"jun(?:e|ho|in)?|jul(?:y|ho|l?\.?)?|aug(?:ust)?|ao[ûu]t|ago(?:sto)?|"
    r"sep(?:t\.?|tember|tembre|tembro)?|set(?:embro)?|oct(?:ober|obre)?|"
    r"out(?:ubro)?|nov(?:ember|embre|embro)?|dec(?:ember)?|d[ée]c\.?|"
    r"dez(?:embro)?|q[1-4]\s*20\d{2}|20\d{2}|spring|summer|fall|autumn|winter|"
    r"asap|immediate(?:ly)?|imm[ée]diat(?:ement)?|imediato)"
    r"|\b(?:spring|summer|fall|autumn|winter)\s+20\d{2}\b"
    r"|\bq[1-4]\s*20\d{2}\b"
    r")",
    re.IGNORECASE,
)

_EXPLICIT_DURATION_RE = re.compile(
    r"\b\d+(?:\s*(?:[-–—/]|to|[àa])\s*\d+)?[\s\-–—]*"
    r"(?:months?|mois|meses|weeks?|semaines?|semanas?|years?|ans?|anos?)\b",
    re.IGNORECASE,
)

_MOTIVATION_HINT_RE = re.compile(
    r"\b("
    r"motivation|why\s+i\s+(?:want|am\s+applying)|excited\s+(?:by|about)|"
    r"drawn\s+to|my\s+interest\s+in|je\s+souhaite\s+rejoindre|"
    r"motiv[ée]\s+par|tenho\s+interesse|gostaria\s+de\s+atuar"
    r")\b",
    re.IGNORECASE,
)

_LOGISTICS_MENTION_RE = re.compile(
    r"\b("
    r"visa|sponsorship|sponsor(?:ed|ing)?|work\s+authorization|"
    r"work\s+permit|right\s+to\s+work|relocat(?:e|ion)|permis\s+de\s+travail|"
    r"autorisation\s+de\s+travail|autoriza[çc][ãa]o\s+de\s+trabalho|"
    r"visto|mobilidade"
    r")\b",
    re.IGNORECASE,
)

_CANDIDATE_HOME_COUNTRIES: frozenset[str] = frozenset(
    {"france", "frança", "franca", "brazil", "brasil", "brésil", "bresil"}
)

_MONTH_ABBR_EN: dict[int, str] = {
    1: "Jan",
    2: "Feb",
    3: "Mar",
    4: "Apr",
    5: "May",
    6: "Jun",
    7: "Jul",
    8: "Aug",
    9: "Sep",
    10: "Oct",
    11: "Nov",
    12: "Dec",
}

_YEAR_MONTH_RE = re.compile(r"^(\d{4})-(\d{2})$")


@dataclass(frozen=True)
class ClarificationQuestion:
    """Single optional pre-generation clarification question for the candidate."""

    id: str
    label: str
    question: str
    placeholder: str = ""
    suggested_default: str = ""
    multiline: bool = False


def _clean_text(value: str | None) -> str:
    text = (value or "").strip()
    return "" if text.lower() in _PLACEHOLDER_VALUES else text


def _suggest_start_window(professional_data: dict[str, Any] | None) -> str:
    """
    Infer a non-binding availability hint from ongoing education coursework end date
    (e.g., courseworkEndDate '2027-06' -> 'Jul/Aug 2027') when available.
    """
    if not isinstance(professional_data, dict):
        return ""
    education = professional_data.get("education")
    if not isinstance(education, list):
        return ""

    milestones: list[tuple[int, int]] = []
    for entry in education:
        if not isinstance(entry, dict):
            continue
        meta = entry.get("metadata")
        if not isinstance(meta, dict) or meta.get("ongoing") is not True:
            continue
        timeline = entry.get("timeline")
        if not isinstance(timeline, dict):
            continue
        raw_milestone = str(timeline.get("courseworkEndDate") or "").strip()
        match = _YEAR_MONTH_RE.match(raw_milestone)
        if match:
            year, month = int(match.group(1)), int(match.group(2))
            if 1 <= month <= 12:
                milestones.append((year, month))

    if not milestones:
        return ""
    year, month = min(milestones)
    next_month = 1 if month == 12 else month + 1
    next_year = year + 1 if month == 12 else year
    following_month = 1 if next_month == 12 else next_month + 1
    if next_month == 12:
        return f"{_MONTH_ABBR_EN[next_month]} {next_year}"
    return (
        f"{_MONTH_ABBR_EN[next_month]}/{_MONTH_ABBR_EN[following_month]} {next_year}"
    )


def _has_direct_company_tie(
    company: str, professional_data: dict[str, Any] | None
) -> bool:
    """Check if the candidate already worked or volunteered at the target company."""
    company_lower = company.strip().lower()
    if len(company_lower) < 3 or not isinstance(professional_data, dict):
        return False

    for section, field in (
        ("experiences", "company"),
        ("volunteering", "organization"),
    ):
        entries = professional_data.get(section)
        if not isinstance(entries, list):
            continue
        for entry in entries:
            if not isinstance(entry, dict):
                continue
            raw_val = entry.get(field)
            if isinstance(raw_val, str) and company_lower in raw_val.lower():
                return True
            if isinstance(raw_val, dict):
                for localized in raw_val.values():
                    if isinstance(localized, str) and company_lower in localized.lower():
                        return True
    return False


def detect_clarification_questions(
    *,
    role: str | None,
    company: str,
    country: str,
    job_description: str,
    document_type: str = "resume",
    document_mode: str | None = None,
    strategy: str = "targeted_resume",
    professional_data: dict[str, Any] | None = None,
) -> list[ClarificationQuestion]:
    """
    Detect missing high-impact application details that cannot be answered from the
    job posting and MongoDB candidate record alone.

    Returns an empty list for baseline CV tiers (`master_cv`, `generalist_online_resume`)
    or when the job description already supplies all relevant parameters.
    """
    clean_role = _clean_text(role)
    clean_company = _clean_text(company)
    clean_country = _clean_text(country)
    clean_jd = job_description.strip()

    resolved_tier = resolve_application_tier(strategy, clean_role)
    if resolved_tier in {"master_cv", "generalist_online_resume"}:
        return []
    if "[candidate clarifications]" in clean_jd.lower():
        return []

    effective_mode = document_mode or document_type
    includes_cover_letter = effective_mode in {"cover_letter", "both"}
    is_networking = resolved_tier == "networking_resume"
    combined_posting = f"{clean_role}\n{clean_jd}"
    is_internship_or_fixed = is_networking or bool(
        _INTERNSHIP_OR_FIXED_TERM_RE.search(combined_posting)
    )

    questions: list[ClarificationQuestion] = []

    needs_start_date = (
        is_networking or includes_cover_letter or is_internship_or_fixed
    ) and not bool(_EXPLICIT_START_RE.search(combined_posting))
    if needs_start_date:
        questions.append(
            ClarificationQuestion(
                id="preferred_start_date",
                label="Preferred Start Date / Availability",
                question=(
                    "The posting does not state a concrete start date. "
                    "When are you available to start this role?"
                ),
                placeholder="e.g. Jul/Aug 2027, Sep 2026, or Immediate",
                suggested_default=_suggest_start_window(professional_data),
            )
        )

    needs_duration = is_internship_or_fixed and not bool(
        _EXPLICIT_DURATION_RE.search(combined_posting)
    )
    if needs_duration:
        questions.append(
            ClarificationQuestion(
                id="preferred_duration",
                label="Target Duration",
                question=(
                    "The posting does not specify an internship or contract length. "
                    "What duration are you targeting?"
                ),
                placeholder="e.g. 5–6 months (off-cycle / césure) or 6 months",
            )
        )

    needs_motivation = all(
        (
            includes_cover_letter or (is_networking and len(clean_jd) < 40),
            not _MOTIVATION_HINT_RE.search(clean_jd),
            not _has_direct_company_tie(clean_company, professional_data),
        )
    )
    if needs_motivation:
        target_company = clean_company or "this company"
        target_role = clean_role or "target"
        questions.append(
            ClarificationQuestion(
                id="role_motivation",
                label="Personal Motivation & Focus",
                question=(
                    f"What specifically motivates you to join {target_company} for this "
                    f"{target_role} role (or which angle should be emphasized)?"
                ),
                placeholder=(
                    "e.g. Specific product/team interest, preferred domain focus, "
                    "or career goal tying into this role"
                ),
                multiline=True,
            )
        )

    country_lower = clean_country.lower()
    is_foreign_country = bool(country_lower) and (
        country_lower not in _CANDIDATE_HOME_COUNTRIES
    )
    if is_foreign_country and bool(_LOGISTICS_MENTION_RE.search(clean_jd)):
        questions.append(
            ClarificationQuestion(
                id="relocation_or_authorization",
                label="Work Authorization / Relocation",
                question=(
                    f"The posting mentions relocation or work authorization for "
                    f"{clean_country}. Any logistics note to include?"
                ),
                placeholder=(
                    "e.g. Open to relocating; eligible for international internship "
                    "agreement (convention de stage)"
                ),
            )
        )

    return questions
