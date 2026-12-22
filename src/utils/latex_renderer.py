"""
Deterministic JSON-to-LaTeX template engine for Career Architect.

Renders compilable, localized (EN / FR / PT-BR) LaTeX resumes directly from
sanitized MongoDB candidate profiles and structured JSON selection payloads
without LLM syntax generation overhead.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

from src.utils.latex_formatting import (
    collect_grouped_skills,
    entry_title_key,
    extract_localized_list,
    format_achievement_dates,
    format_black_link,
    format_education_date,
    format_entry_timeline,
    format_spoken_languages,
    format_year_month,
    get_locale_bundle,
    markdown_to_latex_inline,
    nfkd_key,
    sort_entries_antichronological,
)
from src.utils.latex_scaffold import (
    build_local_latex_scaffold,
    escape_latex_text,
    escape_latex_url,
    extract_localized_str,
    normalize_https_url,
)
from src.utils.shown_skills import keep_skills, proven_skill_ids
from src.utils.skill_sorter import normalize_language_code

__all__ = [
    "ResumeSelectionPayload",
    "build_default_generalist_selection",
    "build_deterministic_master_cv_blueprint",
    "format_achievement_dates",
    "format_education_date",
    "format_entry_timeline",
    "format_year_month",
    "markdown_to_latex_inline",
    "render_deterministic_master_cv",
    "render_resume_from_selection",
    "sort_entries_antichronological",
]


@dataclass(frozen=True)
class ResumeSelectionPayload:  # pylint: disable=too-many-instance-attributes
    """
    Structured JSON selection passed to `render_resume_from_selection`.

    Allows deterministic assembly of curated 1-page resumes (`generalist_online_resume`,
    `targeted_resume`, `networking_resume`) using verified MongoDB IDs/titles with
    optional tailored summary, seeking headline, and per-entry bullet overrides.
    """

    summary: str = ""
    seeking_headline: str = ""
    education_ids: tuple[str, ...] = ()
    project_ids: tuple[str, ...] = ()
    experience_ids: tuple[str, ...] = ()
    volunteering_ids: tuple[str, ...] = ()
    achievement_ids: tuple[str, ...] = ()
    interest_ids: tuple[str, ...] = ()
    bullet_overrides: dict[str, tuple[str, ...]] = field(default_factory=dict)
    include_github_footnote: bool = True


def _render_skills_section(
    sanitized_data: dict[str, Any],
    language: str,
    *,
    include_soft_skills: bool,
    with_needspace: bool,
) -> str:
    bundle = get_locale_bundle(language)
    groups = collect_grouped_skills(
        sanitized_data.get("skills"),
        language,
        include_soft_skills=include_soft_skills,
    )
    spoken = format_spoken_languages(sanitized_data.get("languages"), language)
    if not groups and not spoken:
        return ""

    lines: list[str] = [r"\needspace{8em}"] if with_needspace else []
    lines.append(rf"\section{{{bundle.sections['skills']}}}")
    lines.append(r"\begin{itemize}")
    for sub_key, names in groups:
        label = bundle.skill_labels.get(sub_key, escape_latex_text(sub_key))
        joined = ", ".join(escape_latex_text(n) for n in names)
        lines.append(rf"  \item \textbf{{{label}{bundle.colon}}} {joined}")
    if spoken:
        lines.append(
            rf"  \item \textbf{{{bundle.sections['spoken_languages']}{bundle.colon}}} {spoken}"
        )
    lines.append(r"\end{itemize}")
    return "\n".join(lines)


# The summary's first line steps in, as in the documents the coder writes.
SUMMARY_INDENT = r"\noindent\hspace*{1.2em}"


def _render_summary_section(
    summary_text: str, language: str, *, with_needspace: bool, indent: bool = True
) -> str:
    """The summary section; only the networking handout's starts flush left."""
    cleaned = summary_text.strip()
    if not cleaned:
        return ""
    bundle = get_locale_bundle(language)
    lines: list[str] = [r"\needspace{6em}"] if with_needspace else []
    lines.append(rf"\section{{{bundle.sections['summary']}}}")
    text = markdown_to_latex_inline(cleaned, language=language)
    lines.append(f"{SUMMARY_INDENT}{text}" if indent else text)
    return "\n".join(lines)


def _collect_education_bullets(
    entry: dict[str, Any], language: str, *, one_page: bool
) -> list[str]:
    """The one-page text, or every highlight and detail, which that text only shortens."""
    bullets = [] if one_page else [
        item
        for field_name in ("highlights", "detailedDescription")
        for item in extract_localized_list(entry.get(field_name), language)
    ]
    if not bullets:
        short_texts = (
            extract_localized_str(entry.get(field_name), language)
            for field_name in ("resumeDescription", "briefDescription")
        )
        bullets = [text for text in short_texts if text][:1]
    return list(dict.fromkeys(bullets))


def _render_education_section(
    entries: list[dict[str, Any]],
    language: str,
    *,
    one_page: bool,
    with_needspace: bool,
) -> str:
    if not entries:
        return ""
    bundle = get_locale_bundle(language)
    lines: list[str] = [r"\needspace{8em}"] if with_needspace else []
    lines.append(rf"\section{{{bundle.sections['education']}}}")

    for entry in entries:
        institution = extract_localized_str(entry.get("institution"), language)
        degree = extract_localized_str(entry.get("degree"), language)
        country = extract_localized_str(entry.get("country"), language)
        date_str = format_education_date(entry, language, one_page=one_page)
        inst_tex = format_black_link(institution, entry.get("institutionUrl"))
        if with_needspace:
            lines.append(r"\needspace{5em}")
        lines.append(
            rf"\resumeExperience{{{inst_tex}}}{{{escape_latex_text(country)}}}"
            rf"{{{escape_latex_text(degree)}}}{{{date_str}}}"
        )
        bullets = _collect_education_bullets(entry, language, one_page=one_page)
        if bullets:
            lines.append(r"\begin{itemize}")
            for bullet in bullets:
                lines.append(
                    f"  \\item {markdown_to_latex_inline(bullet, language=language)}"
                )
            lines.append(r"\end{itemize}")
    return "\n".join(lines)


def _resolve_entry_bullets(
    entry: dict[str, Any],
    language: str,
    *,
    overrides: dict[str, tuple[str, ...]] | None = None,
    max_bullets: int | None = None,
) -> list[str]:
    entry_id = str(entry.get("_id") or "").strip()
    if overrides and entry_id and entry_id in overrides:
        chosen = [b.strip() for b in overrides[entry_id] if b.strip()]
        return chosen[:max_bullets] if max_bullets else chosen
    detailed = extract_localized_list(entry.get("detailedDescription"), language)
    if detailed:
        return detailed[:max_bullets] if max_bullets else detailed
    brief = extract_localized_str(entry.get("briefDescription"), language)
    return [brief] if brief else []


def _render_projects_section(
    entries: list[dict[str, Any]],
    language: str,
    *,
    github_url: str,
    include_github_footnote: bool,
    with_needspace: bool,
    bullet_overrides: dict[str, tuple[str, ...]] | None = None,
    max_bullets: int | None = None,
) -> str:
    if not entries:
        return ""
    bundle = get_locale_bundle(language)
    lines: list[str] = [r"\needspace{8em}"] if with_needspace else []
    lines.append(rf"\section{{{bundle.sections['projects']}}}")

    for entry in entries:
        name = extract_localized_str(entry.get("name"), language)
        date_str = format_entry_timeline(entry.get("timeline"), language)
        title_tex = format_black_link(name, entry.get("url"))
        if with_needspace:
            lines.append(r"\needspace{5em}")
        lines.append(
            r"\par\vspace{0.9mm}\noindent"
            rf"\makebox[\linewidth][s]{{{title_tex} \hfill "
            rf"\textcolor{{darkgray}}{{\mbox{{{date_str}}}}}}}\par"
        )
        bullets = _resolve_entry_bullets(
            entry, language, overrides=bullet_overrides, max_bullets=max_bullets
        )
        if bullets:
            lines.append(r"\begin{itemize}")
            for bullet in bullets:
                lines.append(
                    f"  \\item {markdown_to_latex_inline(bullet, language=language)}"
                )
            lines.append(r"\end{itemize}")

    if include_github_footnote and github_url:
        full_gh, _ = normalize_https_url(github_url)
        if full_gh:
            fn_prefix, fn_link = bundle.footnote
            lines.append(
                r"\par\vspace{0.8mm}\hfill{\footnotesize\textit{"
                f"{fn_prefix}"
                rf"\href{{{escape_latex_url(full_gh)}}}"
                rf"{{{escape_latex_text(fn_link)}}}.}}\par"
            )
    return "\n".join(lines)


def _render_experience_block(
    section_title: str,
    entries: list[dict[str, Any]],
    language: str,
    *,
    field_keys: tuple[str, str, str],
    with_needspace: bool,
    bullet_overrides: dict[str, tuple[str, ...]] | None = None,
    max_bullets: int | None = None,
) -> str:
    if not entries:
        return ""
    org_key, url_key, role_key = field_keys
    lines: list[str] = [r"\needspace{8em}"] if with_needspace else []
    lines.append(rf"\section{{{section_title}}}")

    for entry in entries:
        org = extract_localized_str(entry.get(org_key), language)
        role = extract_localized_str(entry.get(role_key), language)
        location = extract_localized_str(entry.get("location"), language)
        date_str = format_entry_timeline(entry.get("timeline"), language)
        org_tex = format_black_link(org, entry.get(url_key))
        if with_needspace:
            lines.append(r"\needspace{5em}")
        lines.append(
            rf"\resumeExperience{{{org_tex}}}{{{escape_latex_text(location)}}}"
            rf"{{{escape_latex_text(role)}}}{{{date_str}}}"
        )
        bullets = _resolve_entry_bullets(
            entry, language, overrides=bullet_overrides, max_bullets=max_bullets
        )
        if bullets:
            lines.append(r"\begin{itemize}")
            for bullet in bullets:
                lines.append(
                    f"  \\item {markdown_to_latex_inline(bullet, language=language)}"
                )
            lines.append(r"\end{itemize}")
    return "\n".join(lines)


def _render_achievements_section(
    entries: list[dict[str, Any]], language: str, *, with_needspace: bool
) -> str:
    if not entries:
        return ""
    bundle = get_locale_bundle(language)
    lines: list[str] = [r"\needspace{8em}"] if with_needspace else []
    lines.append(rf"\section{{{bundle.sections['achievements']}}}")

    for entry in entries:
        event = extract_localized_str(entry.get("event"), language)
        award = extract_localized_str(entry.get("awardOrRole"), language)
        issuer = extract_localized_str(entry.get("issuer"), language)
        date_str = format_achievement_dates(entry.get("dateIssued"), language)
        parts = [format_black_link(event, entry.get("link"))]
        if award:
            parts.append(rf"\textit{{{escape_latex_text(award)}}}")
        if issuer and issuer.casefold() not in event.casefold():
            parts.append(escape_latex_text(issuer))
        lines.append(rf"\resumeAchievement{{{r' \textbar\ '.join(parts)}}}{{{date_str}}}")
    return "\n".join(lines)


def _render_interests_section(
    entries: list[dict[str, Any]], language: str, *, with_needspace: bool
) -> str:
    if not entries:
        return ""
    bundle = get_locale_bundle(language)
    items: list[str] = []
    for entry in entries:
        if not isinstance(entry, dict):
            continue
        title = extract_localized_str(entry.get("title"), language)
        if not title:
            continue
        desc = extract_localized_str(entry.get("description"), language)
        if desc:
            items.append(
                rf"\textbf{{{escape_latex_text(title)}{bundle.colon}}} "
                f"{markdown_to_latex_inline(desc, language=language)}"
            )
        else:
            items.append(rf"\textbf{{{escape_latex_text(title)}}}")
    if not items:
        return ""
    lines: list[str] = [r"\needspace{6em}"] if with_needspace else []
    lines.append(rf"\section{{{bundle.sections['interests']}}}")
    lines.append(r" \textbar\ ".join(items))
    return "\n".join(lines)


def _select_by_ids(
    entries: Any, selected_ids: tuple[str, ...], language: str
) -> list[dict[str, Any]]:
    if not isinstance(entries, list):
        return []
    dicts = [item for item in entries if isinstance(item, dict)]
    if not selected_ids:
        return sort_entries_antichronological(dicts, language)

    by_id: dict[str, dict[str, Any]] = {}
    by_title: dict[str, dict[str, Any]] = {}
    for item in dicts:
        raw_id = str(item.get("_id") or "").strip()
        if raw_id:
            by_id[raw_id] = item
        title_key = entry_title_key(item, language)
        if title_key:
            by_title[title_key] = item

    chosen: list[dict[str, Any]] = []
    seen: set[int] = set()
    for token in selected_ids:
        key = token.strip()
        match = by_id.get(key) or by_title.get(nfkd_key(key))
        if match is not None and id(match) not in seen:
            seen.add(id(match))
            chosen.append(match)
    return chosen


def _extract_about_summary(sanitized_data: dict[str, Any], language: str) -> str:
    i18n = sanitized_data.get("i18n_strings")
    if isinstance(i18n, dict):
        return extract_localized_str(i18n.get("about"), language)
    return ""


def _extract_github_url(sanitized_data: dict[str, Any]) -> str:
    contact = sanitized_data.get("contact")
    return str(contact.get("github") or "").strip() if isinstance(contact, dict) else ""


def build_default_generalist_selection(
    sanitized_data: dict[str, Any],
    language: str = "en",
    cultural_standard: str = "anglo_saxon",
) -> ResumeSelectionPayload:
    """
    Build a deterministic 1-page Generalist Online Resume selection from MongoDB
    metadata (`ongoing` degrees, top priority projects, recent experiences, top awards).
    """
    norm_lang = normalize_language_code(language)
    raw_edu = [e for e in sanitized_data.get("education", []) if isinstance(e, dict)]
    ongoing_edu = [
        e for e in raw_edu
        if isinstance(e.get("metadata"), dict) and e["metadata"].get("ongoing") is True
    ]
    chosen_edu = sort_entries_antichronological(ongoing_edu or raw_edu, norm_lang)[:2]

    raw_projects = [p for p in sanitized_data.get("projects", []) if isinstance(p, dict)]
    ranked_projects = sorted(
        sort_entries_antichronological(raw_projects, norm_lang),
        key=lambda p: int(
            (p.get("metadata") or {}).get("priorityScore", 0)
            if isinstance(p.get("metadata"), dict)
            else 0
        ),
        reverse=True,
    )
    chosen_projects = ranked_projects[:3]
    chosen_exp = sort_entries_antichronological(
        [e for e in sanitized_data.get("experiences", []) if isinstance(e, dict)],
        norm_lang,
    )[:3]
    chosen_ach = sort_entries_antichronological(
        [a for a in sanitized_data.get("achievements", []) if isinstance(a, dict)],
        norm_lang,
    )[:3]
    raw_int = [i for i in sanitized_data.get("interests", []) if isinstance(i, dict)]
    chosen_int = raw_int[:3] if cultural_standard == "continental" else []

    def _ids(items: list[dict[str, Any]]) -> tuple[str, ...]:
        return tuple(
            str(it.get("_id") or entry_title_key(it, norm_lang))
            for it in items
            if str(it.get("_id") or entry_title_key(it, norm_lang))
        )

    return ResumeSelectionPayload(
        summary=_extract_about_summary(sanitized_data, norm_lang),
        education_ids=_ids(chosen_edu),
        project_ids=_ids(chosen_projects),
        experience_ids=_ids(chosen_exp),
        achievement_ids=_ids(chosen_ach),
        interest_ids=_ids(chosen_int),
        include_github_footnote=len(raw_projects) > len(chosen_projects),
    )


def render_deterministic_master_cv(
    sanitized_data: dict[str, Any],
    language: str = "en",
    *,
    profile_photo_filename: str | None = None,
) -> str:
    """
    Deterministically assemble a complete, multi-page Master CV in LaTeX directly
    from sanitized MongoDB data with zero LLM tokens and full fidelity.
    """
    norm_lang = normalize_language_code(language)
    bundle = get_locale_bundle(norm_lang)
    scaffold = build_local_latex_scaffold(
        sanitized_data,
        strategy="master_cv",
        document_type="resume",
        target_language=norm_lang,
        cultural_standard="continental",
        profile_photo_filename=profile_photo_filename,
    )
    sorted_sec = {
        key: sort_entries_antichronological(
            [item for item in sanitized_data.get(key, []) if isinstance(item, dict)],
            norm_lang,
        )
        for key in ("education", "projects", "experiences", "volunteering", "achievements")
    }
    interests = [i for i in sanitized_data.get("interests", []) if isinstance(i, dict)]

    sections = [
        _render_summary_section(
            _extract_about_summary(sanitized_data, norm_lang),
            norm_lang,
            with_needspace=True,
        ),
        _render_education_section(
            sorted_sec["education"], norm_lang, one_page=False, with_needspace=True
        ),
        _render_skills_section(
            sanitized_data, norm_lang, include_soft_skills=True, with_needspace=True
        ),
        _render_projects_section(
            sorted_sec["projects"],
            norm_lang,
            github_url=_extract_github_url(sanitized_data),
            include_github_footnote=False,
            with_needspace=True,
        ),
        _render_experience_block(
            bundle.sections["experience"],
            sorted_sec["experiences"],
            norm_lang,
            field_keys=("company", "companyUrl", "title"),
            with_needspace=True,
        ),
        _render_experience_block(
            bundle.sections["volunteering"],
            sorted_sec["volunteering"],
            norm_lang,
            field_keys=("organization", "organizationUrl", "roleTitle"),
            with_needspace=True,
        ),
        _render_achievements_section(
            sorted_sec["achievements"], norm_lang, with_needspace=True
        ),
        _render_interests_section(interests, norm_lang, with_needspace=True),
    ]
    body = "\n\n".join(sec for sec in sections if sec)
    return f"{scaffold.prefix}\n\n{body}\n\n{scaffold.suffix}\n"


def render_resume_from_selection(
    sanitized_data: dict[str, Any],
    selection: ResumeSelectionPayload,
    *,
    strategy: str = "targeted_resume",
    language: str = "en",
    cultural_standard: str = "anglo_saxon",
    profile_photo_filename: str | None = None,
) -> str:
    """
    Deterministically render a 1-page resume (`generalist_online_resume`,
    `targeted_resume`, `networking_resume`) from a structured JSON selection.
    """
    if strategy == "master_cv":
        return render_deterministic_master_cv(
            sanitized_data,
            language=language,
            profile_photo_filename=profile_photo_filename,
        )

    norm_lang = normalize_language_code(language)
    bundle = get_locale_bundle(norm_lang)
    resolved_std = (
        cultural_standard
        if cultural_standard in {"anglo_saxon", "continental"}
        else ("continental" if norm_lang in {"fr", "pt-br"} else "anglo_saxon")
    )
    scaffold = build_local_latex_scaffold(
        sanitized_data,
        strategy=strategy,
        document_type="resume",
        target_language=norm_lang,
        cultural_standard=resolved_std,
        profile_photo_filename=profile_photo_filename,
    )

    parts: list[str] = []
    if selection.seeking_headline.strip():
        headline = markdown_to_latex_inline(
            selection.seeking_headline.strip(), language=norm_lang
        )
        parts.append(
            rf"{{\centering \textbf{{\color{{primary}}{headline}}}\par\vspace{{1mm}}}}"
        )

    summary_text = selection.summary.strip() or _extract_about_summary(
        sanitized_data, norm_lang
    )
    projects = _select_by_ids(sanitized_data.get("projects"), selection.project_ids, norm_lang)
    experiences = _select_by_ids(
        sanitized_data.get("experiences"), selection.experience_ids, norm_lang
    )
    skills = sanitized_data.get("skills")
    shown_skills = keep_skills(skills, proven_skill_ids([*projects, *experiences], skills))
    parts.extend(
        [
            _render_summary_section(
                summary_text,
                norm_lang,
                with_needspace=False,
                indent=strategy != "networking_resume",
            ),
            _render_education_section(
                _select_by_ids(
                    sanitized_data.get("education"), selection.education_ids, norm_lang
                ),
                norm_lang,
                one_page=True,
                with_needspace=False,
            ),
            _render_skills_section(
                {**sanitized_data, "skills": shown_skills},
                norm_lang,
                include_soft_skills=False,
                with_needspace=False,
            ),
            _render_projects_section(
                projects,
                norm_lang,
                github_url=_extract_github_url(sanitized_data),
                include_github_footnote=selection.include_github_footnote,
                with_needspace=False,
                bullet_overrides=selection.bullet_overrides,
                max_bullets=3,
            ),
            _render_experience_block(
                bundle.sections["experience"],
                experiences,
                norm_lang,
                field_keys=("company", "companyUrl", "title"),
                with_needspace=False,
                bullet_overrides=selection.bullet_overrides,
                max_bullets=2,
            ),
            _render_achievements_section(
                _select_by_ids(
                    sanitized_data.get("achievements"),
                    selection.achievement_ids,
                    norm_lang,
                ),
                norm_lang,
                with_needspace=False,
            ),
        ]
    )
    if resolved_std == "continental":
        parts.append(
            _render_interests_section(
                _select_by_ids(
                    sanitized_data.get("interests"), selection.interest_ids, norm_lang
                ),
                norm_lang,
                with_needspace=False,
            )
        )

    body = "\n\n".join(part for part in parts if part)
    return f"{scaffold.prefix}\n\n{body}\n\n{scaffold.suffix}\n"


def build_deterministic_master_cv_blueprint(
    sanitized_data: dict[str, Any], language: str
) -> str:
    """Build a concise manifest shown in Stage 1 tab for deterministic Master CVs."""
    norm_lang = normalize_language_code(language).upper()
    counts = {
        "Education": len(sanitized_data.get("education") or []),
        "Projects": len(sanitized_data.get("projects") or []),
        "Experiences": len(sanitized_data.get("experiences") or []),
        "Volunteering": len(sanitized_data.get("volunteering") or []),
        "Achievements": len(sanitized_data.get("achievements") or []),
        "Interests": len(sanitized_data.get("interests") or []),
    }
    summary_items = ", ".join(f"{k}: {v}" for k, v in counts.items())
    return (
        f"### Deterministic Master CV ({norm_lang})\n\n"
        "Assembled directly from sanitized MongoDB records using the deterministic "
        "JSON-to-LaTeX template engine (**0 AI tokens**, zero content filtering).\n\n"
        f"- **Included records:** {summary_items}\n"
        "- **Ordering:** Anti-chronological entries, NFKD-sorted skills (Hard + Soft separated)\n"
        "- **Typography:** Verified contact links, localized dates, and "
        "`\\needspace` page-break protection"
    )
