"""
Localized typography, inline emphasis conversion, date formatting, and skill
grouping utilities shared by the deterministic JSON-to-LaTeX renderer.
"""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass
from typing import Any

from src.utils.latex_scaffold import (
    escape_latex_text,
    escape_latex_url,
    extract_localized_str,
    normalize_https_url,
)
from src.utils.skill_sorter import (
    is_soft_skill_category,
    normalize_language_code,
)

_YEAR_MONTH_RE = re.compile(r"^(\d{4})(?:-(\d{2}))?")
_MD_BOLD_OR_ITALIC_RE = re.compile(
    r"(\*\*[^*\n]+?\*\*|\*(?!\s)[^*\n]+?(?<!\s)\*)"
)
_FR_COLON_SPACE_RE = re.compile(r"(?<!~)\s*([:;])(?=\s|$)")
_FR_UNIT_SPACE_RE = re.compile(r"(?<=\d)\s+(?=\\%|€)")
_SKILL_SUBCATEGORY_ORDER: tuple[str, ...] = (
    "Languages",
    "Frameworks & Libraries",
    "Tools & Environments",
    "Core Competencies",
    "Soft Skills",
)


@dataclass(frozen=True)
class LocaleBundle:
    """
    Localized section titles, date labels, skill headings, and footer copy.

    The one table of section titles and skill labels: the Master CV, the
    blueprints and the prompts of every other document read them from here.
    """

    months: tuple[str, ...]
    date_labels: dict[str, str]
    sections: dict[str, str]
    skill_labels: dict[str, str]
    footnote: tuple[str, str]
    colon: str


_LOCALE_BUNDLES: dict[str, LocaleBundle] = {
    "en": LocaleBundle(
        months=(
            "Jan", "Feb", "Mar", "Apr", "May", "Jun",
            "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
        ),
        date_labels={
            "present": "Present",
            "expected": "Expected:",
            "coursework": "Coursework:",
            "completed": "Completed:",
        },
        sections={
            "summary": "Professional Summary",
            "education": "Education",
            "skills": r"Technical \& Language Skills",
            "projects": "Technical Projects",
            "experience": "Experience",
            "volunteering": r"Volunteering \& Leadership",
            "achievements": "Achievements",
            "interests": "Interests",
            "spoken_languages": "Spoken Languages",
        },
        skill_labels={
            "Languages": "Languages",
            "Frameworks & Libraries": r"Frameworks \& Libraries",
            "Tools & Environments": r"Tools \& Environments",
            "Core Competencies": "Core Competencies",
            "Soft Skills": "Soft Skills",
        },
        footnote=(
            "* Additional projects and full source code are available on my ",
            "GitHub profile",
        ),
        colon=":",
    ),
    "fr": LocaleBundle(
        months=(
            "Janv.", "Févr.", "Mars", "Avr.", "Mai", "Juin",
            "Juil.", "Août", "Sept.", "Oct.", "Nov.", "Déc.",
        ),
        date_labels={
            "present": "Présent",
            "expected": "Diplôme attendu~:",
            "coursework": "Fin de cours~:",
            "completed": "Diplôme obtenu~:",
        },
        # French titles take a capital on their first word only, and "et", not "&".
        sections={
            "summary": "Profil professionnel",
            "education": "Formation",
            "skills": "Compétences techniques et linguistiques",
            "projects": "Projets techniques",
            "experience": "Expérience professionnelle",
            "volunteering": "Engagement associatif et bénévolat",
            "achievements": "Distinctions",
            "interests": "Centres d'intérêt",
            "spoken_languages": "Langues",
        },
        skill_labels={
            "Languages": "Langages de programmation",
            "Frameworks & Libraries": "Frameworks et bibliothèques",
            "Tools & Environments": "Outils et environnements",
            "Core Competencies": "Compétences clés",
            "Soft Skills": "Savoir-être",
        },
        footnote=(
            "* Projets complémentaires et codes sources disponibles sur mon ",
            "profil GitHub",
        ),
        colon="~:",
    ),
    "pt-br": LocaleBundle(
        months=(
            "Jan", "Fev", "Mar", "Abr", "Mai", "Jun",
            "Jul", "Ago", "Set", "Out", "Nov", "Dez",
        ),
        date_labels={
            "present": "Atual",
            "expected": "Previsão:",
            "coursework": "Disciplinas:",
            "completed": "Concluído:",
        },
        sections={
            "summary": "Resumo Profissional",
            "education": "Formação Acadêmica",
            "skills": "Competências Técnicas e Idiomas",
            "projects": "Projetos Técnicos",
            "experience": "Experiência Profissional",
            "volunteering": "Voluntariado e Liderança",
            "achievements": "Conquistas",
            "interests": "Interesses",
            "spoken_languages": "Idiomas",
        },
        skill_labels={
            "Languages": "Linguagens",
            "Frameworks & Libraries": "Frameworks e Bibliotecas",
            "Tools & Environments": "Ferramentas e Ambientes",
            "Core Competencies": "Competências Técnicas",
            "Soft Skills": "Competências Comportamentais",
        },
        footnote=(
            "* Projetos adicionais e códigos-fonte completos estão disponíveis no meu ",
            "perfil no GitHub",
        ),
        colon=":",
    ),
}


def get_locale_bundle(language: str) -> LocaleBundle:
    """Return localized headings, date labels, and typography conventions."""
    norm = normalize_language_code(language)
    return _LOCALE_BUNDLES.get(norm, _LOCALE_BUNDLES["en"])


def nfkd_key(text: str) -> str:
    """Accent-insensitive, case-folded sort key matching NFKD alphabetical order."""
    decomposed = unicodedata.normalize("NFKD", text)
    stripped = "".join(ch for ch in decomposed if not unicodedata.combining(ch))
    return stripped.casefold()


def extract_localized_list(value: Any, language: str) -> list[str]:
    """Extract a list of localized strings from a LocalizedArray or raw list."""
    if isinstance(value, list):
        return [str(v).strip() for v in value if isinstance(v, str) and v.strip()]
    if not isinstance(value, dict):
        return []
    norm = normalize_language_code(language)
    lowered = {str(k).strip().lower().replace("_", "-"): k for k in value}
    for cand in (norm, norm.split("-", 1)[0], "en"):
        orig = lowered.get(cand)
        if orig is not None and isinstance(value[orig], list):
            items = [str(v).strip() for v in value[orig] if str(v).strip()]
            if items:
                return items
    for raw in value.values():
        if isinstance(raw, list):
            items = [str(v).strip() for v in raw if str(v).strip()]
            if items:
                return items
    return []


def escape_plain_segment(segment: str, *, language: str) -> str:
    """Escape a plain prose segment for LaTeX and enforce French NBSP typography."""
    cleaned = segment.replace("\u2013", "--").replace("\u2014", "---")
    escaped = escape_latex_text(cleaned)
    if normalize_language_code(language) == "fr":
        escaped = _FR_COLON_SPACE_RE.sub(r"~\1", escaped)
        escaped = _FR_UNIT_SPACE_RE.sub("~", escaped)
    return escaped


def markdown_to_latex_inline(
    text: str,
    *,
    language: str = "en",
    db_syntax: bool = False,
) -> str:
    """
    Convert inline emphasis markers into escaped LaTeX (`\\textbf{}` / `\\textit{}`).

    When `db_syntax=False` (default, sanitized payloads), `**text**` maps to bold
    and `*text*` maps to italic. When `db_syntax=True` (raw MongoDB storage),
    `*text*` maps to bold and `**text**` maps to italic.
    """
    if not text:
        return ""
    parts: list[str] = []
    cursor = 0
    for match in _MD_BOLD_OR_ITALIC_RE.finditer(text):
        start_idx = match.start()
        if start_idx > cursor:
            parts.append(
                escape_plain_segment(text[cursor:start_idx], language=language)
            )
        token = match.group(0)
        is_double = token.startswith("**") and token.endswith("**")
        inner = token[2:-2] if is_double else token[1:-1]
        escaped_inner = escape_plain_segment(inner, language=language)
        use_bold = (not is_double) if db_syntax else is_double
        cmd = r"\textbf" if use_bold else r"\textit"
        parts.append(f"{cmd}{{{escaped_inner}}}")
        cursor = match.end()
    if cursor < len(text):
        parts.append(escape_plain_segment(text[cursor:], language=language))
    return "".join(parts)


def format_year_month(raw_value: Any, language: str) -> str:
    """Format `YYYY-MM` or `YYYY` strings into localized month-year labels."""
    text = str(raw_value or "").strip()
    if not text:
        return ""
    match = _YEAR_MONTH_RE.match(text)
    if match is None:
        return escape_latex_text(text)
    year, month_str = match.group(1), match.group(2)
    if not month_str:
        return year
    month_idx = int(month_str)
    if 1 <= month_idx <= 12:
        month = get_locale_bundle(language).months[month_idx - 1]
        # Portuguese joins the month to its year: "Dez de 2026".
        joint = " de " if normalize_language_code(language) == "pt-br" else " "
        return f"{month}{joint}{year}"
    return year


def format_entry_timeline(timeline: Any, language: str) -> str:
    """Format a `{startDate, endDate}` timeline into a localized date or range."""
    if not isinstance(timeline, dict):
        return ""
    present = get_locale_bundle(language).date_labels["present"]
    start_raw = str(timeline.get("startDate") or "").strip()
    end_raw = str(timeline.get("endDate") or "").strip()
    start_fmt = format_year_month(start_raw, language)
    end_fmt = format_year_month(end_raw, language)

    if start_fmt and end_fmt:
        if start_raw == end_raw or start_fmt == end_fmt:
            return end_fmt
        return f"{start_fmt} -- {end_fmt}"
    if start_fmt and not end_raw:
        return f"{start_fmt} -- {present}"
    return end_fmt or start_fmt


def format_education_date(
    entry: dict[str, Any], language: str, *, one_page: bool = False
) -> str:
    """Format education timeline honoring `ongoing` and `courseworkEndDate`."""
    labels = get_locale_bundle(language).date_labels
    timeline = entry.get("timeline")
    meta = entry.get("metadata")
    is_ongoing = isinstance(meta, dict) and meta.get("ongoing") is True
    if not isinstance(timeline, dict):
        return ""

    end_raw = str(timeline.get("endDate") or "").strip()
    cw_raw = str(timeline.get("courseworkEndDate") or "").strip()
    start_raw = str(timeline.get("startDate") or "").strip()
    end_fmt = format_year_month(end_raw, language)
    cw_fmt = format_year_month(cw_raw, language)

    if is_ongoing:
        if cw_fmt and end_fmt and cw_raw != end_raw:
            return (
                f"{labels['expected']} {end_fmt}"
                if one_page
                else f"{labels['expected']} {end_fmt} ({labels['coursework']} {cw_fmt})"
            )
        target = end_fmt or cw_fmt
        return f"{labels['expected']} {target}" if target else labels["present"]

    if start_raw and end_raw and start_raw != end_raw:
        return format_entry_timeline(timeline, language)
    return (
        f"{labels['completed']} {end_fmt}"
        if end_fmt
        else format_entry_timeline(timeline, language)
    )


def format_achievement_dates(raw_dates: Any, language: str) -> str:
    """Format single or multi-date achievements (`YYYY \\& YYYY` for multiple dates)."""
    if isinstance(raw_dates, str):
        cleaned = raw_dates.strip()
        if "&" in cleaned:
            parts = [p.strip() for p in cleaned.split("&") if p.strip()]
            return r" \& ".join(escape_latex_text(p) for p in parts)
        return format_year_month(cleaned, language)

    if not isinstance(raw_dates, list):
        return ""
    tokens = [str(d).strip() for d in raw_dates if str(d).strip()]
    if not tokens:
        return ""
    if len(tokens) == 1:
        return format_year_month(tokens[0], language)
    years: list[str] = []
    for token in sorted(tokens):
        match = _YEAR_MONTH_RE.match(token)
        yr = match.group(1) if match else token
        if yr not in years:
            years.append(yr)
    return r" \& ".join(escape_latex_text(y) for y in years)


def entry_sort_date(entry: dict[str, Any]) -> str:
    """Extract canonical descending sort key for timeline or `dateIssued` entries."""
    timeline = entry.get("timeline")
    if isinstance(timeline, dict):
        end_val = str(timeline.get("endDate") or "").strip()
        start_val = str(timeline.get("startDate") or "").strip()
        return "9999-99" if (not end_val and start_val) else (end_val or start_val)
    raw_dates = entry.get("dateIssued")
    if isinstance(raw_dates, list):
        tokens = [str(d).strip() for d in raw_dates if str(d).strip()]
        return max(tokens) if tokens else ""
    return raw_dates.strip() if isinstance(raw_dates, str) else ""


def entry_title_key(entry: dict[str, Any], language: str) -> str:
    """Extract NFKD sort key from the primary title field of a section record."""
    for field_name in ("title", "name", "institution", "roleTitle", "event", "company"):
        if field_name in entry:
            val = extract_localized_str(entry.get(field_name), language)
            if val:
                return nfkd_key(val)
    return ""


# Entries with the same dates follow their English titles, so every language lists
# them in one order. A document's data keeps only its own language, so the order is
# set first, while every translation is there (`order_dated_entries`).
_TIE_BREAK_LANGUAGE = "en"
DATED_SECTIONS = ("education", "projects", "experiences", "volunteering", "achievements")


def sort_entries_antichronological(entries: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Latest date first; entries with the same date keep the order they come in."""
    return sorted(entries, key=entry_sort_date, reverse=True)


def order_dated_entries(data: dict[str, Any]) -> dict[str, Any]:
    """
    A copy of the profile whose dated sections list the latest first, and entries
    with the same date in the order of their English titles.
    """
    ordered = dict(data)
    for section in DATED_SECTIONS:
        entries = data.get(section)
        if isinstance(entries, list) and all(isinstance(entry, dict) for entry in entries):
            by_title = sorted(entries, key=lambda item: entry_title_key(item, _TIE_BREAK_LANGUAGE))
            ordered[section] = sort_entries_antichronological(by_title)
    return ordered


def format_black_link(label: str, raw_url: Any, *, bold: bool = True) -> str:
    """Wrap an entry title in a black clickable `\\href` when a valid URL is provided."""
    safe_label = escape_latex_text(label)
    styled = rf"\textbf{{{safe_label}}}" if bold else safe_label
    url_text = str(raw_url or "").strip()
    if not url_text:
        return styled
    full_url, _ = normalize_https_url(url_text)
    if not full_url:
        return styled
    return rf"\href{{{escape_latex_url(full_url)}}}{{\textcolor{{black}}{{{styled}}}}}"


def _group_skills_from_dict(
    raw_skills: dict[str, Any], *, include_soft_skills: bool
) -> dict[str, list[str]]:
    grouped: dict[str, list[str]] = {}
    for sub, values in raw_skills.items():
        if not include_soft_skills and is_soft_skill_category(str(sub)):
            continue
        if isinstance(values, list):
            names = [str(v).strip() for v in values if str(v).strip()]
            if names:
                grouped[str(sub)] = sorted(dict.fromkeys(names), key=nfkd_key)
    return grouped


def _group_skills_from_list(
    raw_skills: list[Any], language: str, *, include_soft_skills: bool
) -> dict[str, list[str]]:
    grouped: dict[str, list[str]] = {}
    for entry in raw_skills:
        if not isinstance(entry, dict):
            continue
        is_soft = is_soft_skill_category(entry.get("category"))
        if is_soft and not include_soft_skills:
            continue
        sub = (
            "Soft Skills"
            if is_soft
            else (str(entry.get("subCategory") or "").strip() or "Core Competencies")
        )
        name = extract_localized_str(entry.get("name"), language)
        if name:
            bucket = grouped.setdefault(sub, [])
            if name not in bucket:
                bucket.append(name)
    return {sub: sorted(items, key=nfkd_key) for sub, items in grouped.items()}


def collect_grouped_skills(
    raw_skills: Any,
    language: str,
    *,
    include_soft_skills: bool,
) -> list[tuple[str, list[str]]]:
    """Group and NFKD-sort skills from either raw MongoDB objects or compacted dicts."""
    if isinstance(raw_skills, dict):
        grouped = _group_skills_from_dict(
            raw_skills, include_soft_skills=include_soft_skills
        )
    elif isinstance(raw_skills, list):
        grouped = _group_skills_from_list(
            raw_skills, language, include_soft_skills=include_soft_skills
        )
    else:
        grouped = {}

    ordered = [(k, grouped[k]) for k in _SKILL_SUBCATEGORY_ORDER if k in grouped]
    for key, items in grouped.items():
        if key not in _SKILL_SUBCATEGORY_ORDER:
            ordered.append((key, items))
    return ordered


def format_spoken_languages(raw_langs: Any, language: str) -> str:
    """Format spoken languages alphabetically with localized proficiency levels."""
    if not isinstance(raw_langs, list):
        return ""
    formatted: list[tuple[str, str]] = []
    for entry in raw_langs:
        if not isinstance(entry, dict):
            continue
        lang_name = extract_localized_str(entry.get("language"), language)
        if not lang_name:
            continue
        level = extract_localized_str(entry.get("level"), language)
        safe_name = escape_latex_text(lang_name)
        if level:
            safe_level = escape_plain_segment(level, language=language)
            formatted.append((lang_name, f"{safe_name} ({safe_level})"))
        else:
            formatted.append((lang_name, safe_name))
    formatted.sort(key=lambda pair: nfkd_key(pair[0]))
    return ", ".join(item[1] for item in formatted)
