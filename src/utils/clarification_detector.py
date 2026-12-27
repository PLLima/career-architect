"""
Deterministic, zero-token pre-generation gap detection for job applications.

Inspects target role, employer, country, job description, document selection,
and the candidate's MongoDB professional record to surface concise, skippable
follow-up questions when high-impact details (availability start date,
internship/fixed-term duration, subjective motivation, or relocation/work
authorization) cannot be reliably inferred from the posting and database alone.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any, Literal

from src.utils.company_research import BASELINE_STRATEGIES, resolve_application_tier

_PLACEHOLDER_VALUES: frozenset[str] = frozenset(
    {"", "none", "unknown", "unknown-company", "unknown-country", "n/a", "na"}
)

MONTH_PATTERN = (
    r"(?:jan(?:uary|vier|v\.?|eiro)?|feb(?:ruary)?|f[ée]v(?:rier|r\.?|ereiro)?|"
    r"mar(?:ch|s|[çc]o)?|apr(?:il)?|avr(?:il|\.)?|abr(?:il)?|may|mai(?:o)?|"
    r"jun(?:e|ho)?|juin|jul(?:y|ho)?|juil(?:let|\.)?|aug(?:ust)?|ao[ûu]t|ago(?:sto)?|"
    r"sep(?:t\.?|tember|tembre)?|set(?:embro)?|oct(?:ober|obre)?|"
    r"out(?:ubro)?|nov(?:ember|embre|embro)?|dec(?:ember)?|d[ée]c(?:embre|\.)?|"
    r"dez(?:embro)?)"
)

_NUMERIC_DATE_PATTERN = r"(?:\d{1,2}[/-]\d{1,2}[/-]20\d{2}|20\d{2}-\d{2}(?:-\d{2})?)"

# Role-title signals that unambiguously indicate an internship or fixed-term role.
_ROLE_FIXED_TERM_RE = re.compile(
    r"\b("
    r"intern(?:ship)?|off[- ]?cycle|c[ée]sure|stage|stagiaire|alternance|"
    r"apprentice(?:ship)?|co[- ]?op|est[áa]gio|estagi[áa]ri[oa]|"
    r"summer\s+analyst|fixed[- ]?term|cdd|vie\b|v\.i\.e\."
    r")\b",
    re.IGNORECASE,
)

# JD body signals for internship / fixed-term contracts (avoids matching English
# "early-stage", "at this stage", or permanent roles that "mentor interns").
_JD_FIXED_TERM_RE = re.compile(
    r"("
    r"\b(?:internship|off[- ]?cycle|c[ée]sure|stagiaire|alternance|"
    r"apprentice(?:ship)?|co[- ]?op|est[áa]gio|estagi[áa]ri[oa]|"
    r"summer\s+analyst|fixed[- ]?term|cdd|v\.i\.e\.)\b"
    r"|\b(?:offre\s+de\s+stage|en\s+stage|un\s+stage|stage\s+(?:de\s+|d['’]|"
    r"ing[ée]nieur|c[ée]sure|h/f|\(h/f\)|\d)|dur[ée]e\s+du\s+stage|"
    r"convention\s+de\s+stage)\b"
    r")",
    re.IGNORECASE,
)

# Explicit permanent / indeterminate contracts (always omit duration prompt).
_EXPLICIT_PERMANENT_RE = re.compile(
    r"\b("
    r"cdi|contrat\s+[àa]\s+dur[ée]e\s+ind[ée]termin[ée]e|"
    r"dur[ée]e\s+ind[ée]termin[ée]e|permanent(?:\s+(?:role|position|contract|employment))?|"
    r"indeterminate(?:\s+duration)?|indefinite(?:\s+duration)?|"
    r"clt|efetivo|(?:prazo|tempo)\s+indeterminado"
    r")\b",
    re.IGNORECASE,
)

# Full-time work schedule (treated as permanent unless posting explicitly says internship/CDD).
_FULL_TIME_RE = re.compile(r"\b(full[- ]?time|temps\s+plein|tempo\s+integral)\b", re.IGNORECASE)

# Concrete fixed date range specifying both start and end (e.g. "July 2027 - December 2027",
# "From July 2027 to December 2027", "De juillet à décembre 2027").
_FIXED_DATE_RANGE_RE = re.compile(
    rf"(?:"
    rf"\b{MONTH_PATTERN}\s*(?:de\s+)?(?:20\d{{2}})?\s*"
    rf"(?:[-–—]|to|[àa]|until|jusqu['’][àa]|at[ée])\s*"
    rf"{MONTH_PATTERN}\s*(?:de\s+)?20\d{{2}}\b"
    rf"|\b{_NUMERIC_DATE_PATTERN}\s*(?:[-–—]|to|[àa])\s*{_NUMERIC_DATE_PATTERN}\b"
    rf")",
    re.IGNORECASE,
)

_EXPLICIT_START_RE = re.compile(
    rf"("
    rf"\b(?:start(?:ing|s|\s+date)?|available|availability|beginning|begin|"
    rf"join(?:ing)?|intake|commenc(?:e|ing)|d[èe]s|[àa]\s+partir\s+d[eu'’]|"
    rf"d[ée]but(?:ant)?|date\s+de\s+d[ée]but|in[íi]cio|come[çc]ando|"
    rf"from)\b.{{0,30}}"
    rf"(?:{MONTH_PATTERN}|{_NUMERIC_DATE_PATTERN}|q[1-4]\s*20\d{{2}}|20\d{{2}}|"
    rf"spring|summer|fall|autumn|winter|"
    rf"asap|immediate(?:ly)?|imm[ée]diat(?:ement)?|imediato)"
    rf"|\b(?:spring|summer|fall|autumn|winter)\s+20\d{{2}}\b"
    rf"|\bq[1-4]\s*20\d{{2}}\b"
    rf")",
    re.IGNORECASE,
)

# Explicit flexible / open start date signals (candidate has freedom -> MUST ask).
_FLEXIBLE_START_RE = re.compile(
    r"("
    r"\bflexible\s+start(?:\s+date)?\b"
    r"|\bstart(?:ing)?\s+date\b.{0,25}\b(?:flexible|open|negotiable|tbd|to\s+be\s+agreed)\b"
    r"|\bstart(?:ing)?\s+(?:any\s*time|whenever)\b"
    r"|\bopen\s+start(?:\s+date)?\b"
    r"|\bdates?\s+(?:de\s+d[ée]but\s+)?(?:flexibles?|souples?|[àa]\s+convenir|a\s+combinar)\b"
    r"|\bd[ée]but\s+(?:flexible|souple|[àa]\s+convenir)\b"
    r"|\bin[íi]cio\s+(?:flex[íi]vel|a\s+combinar)\b"
    r"|\b(?:dates?\s+and\s+duration|start\s+date\s+and\s+duration)\s+"
    r"(?:are\s+)?(?:flexible|open)\b"
    r"|\bflexible\s+dates?\b"
    r")",
    re.IGNORECASE,
)

_NOT_EXPERIENCE_SUFFIX = (
    r"(?!\s*(?:of\s+|d['’]|de\s+)?(?:[a-z]+\s+){0,2}"
    r"(?:experience|exp[ée]rience|experi[êe]ncia))"
)

# Fixed single contract duration (e.g. "6-month", "6 mois", "12 weeks", "1 year contract").
_FIXED_DURATION_RE = re.compile(
    rf"(?<!\d[-–—/])\b\d+[\s\-–—]*"
    rf"(?:months?|mois|meses|weeks?|semaines?|semanas?|years?|ans?|anos?)\b"
    rf"(?!\s*(?:or\s+more|\+|minimum|min\.?|ou\s+plus|ou\s+mais))"
    rf"{_NOT_EXPERIENCE_SUFFIX}",
    re.IGNORECASE,
)

# Flexible duration OR selectable numeric range (e.g. "4 to 6 months", "3-6 mois",
# "flexible duration", "durée à convenir", "minimum 4 months", "4+ months").
_FLEXIBLE_DURATION_RE = re.compile(
    rf"("
    rf"\b(?:flexible|open|variable|negotiable)\s+duration\b"
    rf"|\bduration\b.{{0,25}}\b(?:flexible|open|negotiable|tbd|to\s+be\s+agreed)\b"
    rf"|\bdur[ée]e\b.{{0,25}}\b(?:flexible|souple|variable|[àa]\s+convenir)\b"
    rf"|\bdura[çc][ãa]o\b.{{0,25}}\b(?:flex[íi]vel|a\s+combinar|vari[áa]vel)\b"
    rf"|\b(?:between\s+|entre\s+|de\s+)?\d+\s*(?:[-–—/]|to|and|[àa]|et|ou|or)\s*\d+[\s\-–—]*"
    rf"(?:months?|mois|meses|weeks?|semaines?|semanas?|years?|ans?|anos?)\b{_NOT_EXPERIENCE_SUFFIX}"
    rf"|\b(?:minimum|at\s+least|au\s+moins|m[íi]nimo(?:\s+de)?)\s*\d+[\s\-–—]*"
    rf"(?:months?|mois|meses|weeks?|semaines?|semanas?)\b"
    rf"|\b\d+\+\s*(?:months?|mois|meses|weeks?|semaines?|semanas?)\b"
    rf"|\b\d+[\s\-–—]*(?:months?|mois|meses)\s+(?:or\s+more|ou\s+plus|ou\s+mais)\b"
    rf")",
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

_MONTHS_EN: tuple[str, ...] = (
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
)

_YEAR_MONTH_RE = re.compile(r"^(\d{4})-(\d{2})$")

ContractKind = Literal["internship", "apprenticeship", "fixed_term", "permanent"]


@dataclass(frozen=True)
class ClarificationQuestion:
    """Single optional pre-generation clarification question for the candidate."""

    id: str
    label: str
    question: str
    placeholder: str = ""
    suggested_default: str = ""
    # Which earlier answer of the person is suggested, in a sentence they read.
    suggestion_source: str = ""
    multiline: bool = False


def _clean_text(value: str | None) -> str:
    text = (value or "").strip()
    return "" if text.lower() in _PLACEHOLDER_VALUES else text


def _suggest_start_date(professional_data: dict[str, Any] | None) -> str:
    """
    Suggest the two months after the coursework of an ongoing degree ends
    (courseworkEndDate '2027-06' -> 'July or August 2027'). The answer goes to the
    model as it is, so it says "or": 'Jul/Aug 2027' was read as a period.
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
    # `month` counts from 1, so it is also the index of the month after it.
    first, second = _MONTHS_EN[month % 12], _MONTHS_EN[(month + 1) % 12]
    if month == 11:
        return f"{first} {year} or {second} {year + 1}"
    return f"{first} or {second} {year + month // 12}"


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


def _classify_contract_scope(
    clean_role: str, clean_jd: str, is_networking: bool
) -> tuple[bool, bool]:
    """
    Classify `(is_internship_or_fixed, is_permanent_contract)` cleanly so permanent
    CDI/full-time/CLT roles never inherit duration prompts from incidental JD words
    like 'early-stage' or 'mentor interns', while 'full-time internship' stays fixed-term.
    """
    role_is_fixed = bool(_ROLE_FIXED_TERM_RE.search(clean_role))
    jd_is_fixed = bool(_JD_FIXED_TERM_RE.search(clean_jd))
    combined = f"{clean_role}\n{clean_jd}"
    is_explicit_permanent = bool(_EXPLICIT_PERMANENT_RE.search(combined))
    is_full_time = bool(_FULL_TIME_RE.search(combined))

    if role_is_fixed:
        return (True, False)
    if is_explicit_permanent and not is_networking:
        return (False, True)
    if jd_is_fixed:
        return (True, False)
    if is_full_time and not is_networking:
        return (False, True)
    return (is_networking, False)


def contract_kind(role: str, job_description: str) -> ContractKind:
    """
    The contract that a posting offers, by the first word that names one: an internship, an
    apprenticeship and a fixed-term job last differently and start at another time of the
    studies. A posting without such a word is for a permanent job.
    """
    is_limited, _ = _classify_contract_scope(role, job_description, is_networking=False)
    named = _ROLE_FIXED_TERM_RE.search(role) or _JD_FIXED_TERM_RE.search(job_description)
    if not is_limited or named is None:
        return "permanent"
    word = named.group(0).lower()
    if word.startswith(("alternance", "apprentice")):
        return "apprenticeship"
    return "fixed_term" if word.startswith(("fixed", "cdd", "v")) else "internship"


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
    Detect missing or candidate-selectable high-impact application details that
    cannot be determined from the job posting and MongoDB candidate record alone.

    Handles four contract/timing cases across EN, FR, and PT-BR:
    - Fixed start date + fixed duration (or explicit date range): asks neither.
    - Permanent / indeterminate contract (CDI, full-time, CLT): omits duration.
    - Flexible / open start date and/or flexible / range duration: asks both
      selectable fields so the candidate chooses their preferred timing.
    - Baseline CV tiers (`master_cv`, `generalist_online_resume`): returns [].
    """
    clean_role = _clean_text(role)
    clean_company = _clean_text(company)
    clean_country = _clean_text(country)
    clean_jd = job_description.strip()

    resolved_tier = resolve_application_tier(strategy, clean_role)
    if resolved_tier in BASELINE_STRATEGIES:
        return []
    if "[candidate clarifications]" in clean_jd.lower():
        return []

    effective_mode = document_mode or document_type
    includes_cover_letter = effective_mode in {"cover_letter", "both"}
    is_networking = resolved_tier == "networking_resume"
    combined_posting = f"{clean_role}\n{clean_jd}"

    is_internship_or_fixed, is_permanent = _classify_contract_scope(
        clean_role, clean_jd, is_networking
    )
    has_fixed_range = bool(_FIXED_DATE_RANGE_RE.search(combined_posting))
    has_flexible_start = bool(_FLEXIBLE_START_RE.search(combined_posting))
    has_explicit_start = has_fixed_range or bool(
        _EXPLICIT_START_RE.search(combined_posting)
    )
    has_fixed_start = has_explicit_start and not has_flexible_start

    has_flexible_duration = bool(_FLEXIBLE_DURATION_RE.search(combined_posting))
    has_explicit_duration = has_fixed_range or bool(
        _FIXED_DURATION_RE.search(combined_posting)
    )
    has_fixed_duration = has_explicit_duration and not has_flexible_duration

    questions: list[ClarificationQuestion] = []

    expects_start_date = is_networking or includes_cover_letter or is_internship_or_fixed
    needs_start_date = has_flexible_start or (expects_start_date and not has_fixed_start)
    if needs_start_date:
        start_prompt = (
            "The posting offers a flexible or open start date. "
            "Which start date would you like to state?"
            if has_flexible_start
            else (
                "The posting does not state a concrete start date. "
                "When are you available to start this role?"
            )
        )
        questions.append(
            ClarificationQuestion(
                id="preferred_start_date",
                label="Preferred Start Date",
                question=start_prompt,
                placeholder="e.g. July or August 2027, September 2026, or immediately",
                suggested_default=_suggest_start_date(professional_data),
            )
        )

    duration_missing = is_internship_or_fixed and not has_fixed_duration
    needs_duration = (not is_permanent) and (has_flexible_duration or duration_missing)
    if needs_duration:
        duration_prompt = (
            "The posting offers a flexible duration or selectable range. "
            "Which duration are you targeting?"
            if has_flexible_duration
            else (
                "The posting does not specify an internship or contract length. "
                "Which duration are you targeting?"
            )
        )
        questions.append(
            ClarificationQuestion(
                id="preferred_duration",
                label="Target Duration",
                question=duration_prompt,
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
