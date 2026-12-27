"""
What one resume says: the content its plan and its page are both written from.

A model only chooses the entries and writes a summary (`ResumeChoice`). Their titles,
links, dates and texts come from the Career Database here, once, so the plan people read
and edit (`resume_plan.py`) and the page (`latex_renderer.py`) cannot disagree.
"""

from __future__ import annotations

import re
import unicodedata
from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field
from typing import Any, Literal

from src.prompts.local_prompts import get_section_titles
from src.prompts.strategy_rules import CulturalStandard, page_budget
from src.utils.entry_refs import ENTRY_NAMES, entries_by_ref, with_entry_refs
from src.utils.latex_formatting import (
    collect_grouped_skills,
    extract_localized_list,
    format_achievement_dates,
    format_education_date,
    format_entry_timeline,
    format_spoken_languages,
    get_locale_bundle,
    nfkd_key,
    plain_label,
)
from src.utils.latex_scaffold import extract_localized_str, normalize_https_url
from src.utils.shown_skills import keep_skills
from src.utils.skill_sorter import normalize_language_code

type EntryTag = Literal["", "target", "secondary"]

_ONE_PAGE_ORDER = (
    "summary",
    "education",
    "skills",
    "projects",
    "experiences",
    "achievements",
    "interests",
)
# A handout is read by someone who just met the person: work comes first, and the posting's
# proof (achievements) stays out.
_NETWORKING_ORDER = ("summary", "education", "skills", "experiences", "projects", "interests")
_MASTER_ORDER = (
    "summary",
    "education",
    "skills",
    "projects",
    "experiences",
    "volunteering",
    "achievements",
    "interests",
)
# A Master CV written by a model has its skills first.
_MODEL_MASTER_ORDER = ("summary", "skills", "education", *_MASTER_ORDER[3:])
# Each section's link, role and place.
_ENTRY_DETAILS = {
    "education": ("institutionUrl", "degree", "country"),
    "projects": ("url", "", ""),
    "experiences": ("companyUrl", "title", "location"),
    "volunteering": ("organizationUrl", "roleTitle", "location"),
    "achievements": ("link", "awardOrRole", "issuer"),
}
# The plan of a resume that answers to a posting says how well each entry does.
_TAGGED_STRATEGIES = frozenset({"targeted_resume", "master_cv"})
# Everything that ends or parts a line, but not a non-breaking space.
_BREAK_RE = re.compile(r"[ \t\n\v\f\r\x1c-\x1e\x85\u2028\u2029]+")


@dataclass(frozen=True)
class ResumeEntry:  # pylint: disable=too-many-instance-attributes
    """A degree, project, job or achievement as it is printed; only the plan shows its reason."""

    title: str
    url: str = ""
    role: str = ""
    place: str = ""
    date: str = ""
    bullets: tuple[str, ...] = ()
    tag: EntryTag = ""
    reason: str = ""
    # Where it comes from; an entry read from a plan does not know.
    ref: str = field(default="", compare=False)


@dataclass(frozen=True)
class LabeledLine:
    """`Languages: C++, Python` or `Chess: Tournament tactics`."""

    label: str
    text: str = ""
    ref: str = field(default="", compare=False)


@dataclass(frozen=True)
class ResumeSection:
    """One section under its printed title; it holds paragraphs, entries or lines."""

    name: str
    title: str
    # Only a networking handout opens its summary with one ("SEEKING ...").
    headline: str = ""
    paragraphs: tuple[str, ...] = ()
    entries: tuple[ResumeEntry, ...] = ()
    lines: tuple[LabeledLine, ...] = ()

    def __bool__(self) -> bool:
        return bool(self.headline or self.paragraphs or self.entries or self.lines)


@dataclass(frozen=True)
class ResumeContent:
    """A resume in the order it is printed."""

    language: str
    strategy: str
    sections: tuple[ResumeSection, ...]

    def section(self, name: str) -> ResumeSection:
        """The section called `name`; an empty one when the resume does not have it."""
        return next(
            (section for section in self.sections if section.name == name), ResumeSection(name, "")
        )


@dataclass(frozen=True)
class ResumeChoice:  # pylint: disable=too-many-instance-attributes
    """What was decided for a resume: its entries and the texts that no database holds."""

    # The most relevant first; the page has an order of its own, the same in every language.
    refs: tuple[str, ...] = ()
    target_matches: frozenset[str] = frozenset()
    reasons: Mapping[str, str] = field(default_factory=dict)
    # The bullets a target match shows, when they are not simply all of its own.
    bullets: Mapping[str, tuple[str, ...]] = field(default_factory=dict)
    headline: str = ""
    summary: str = ""
    skill_ids: frozenset[str] = frozenset()


def words_on_page(content: ResumeContent) -> str:
    """What a reader sees, without the reasons and links that only the plan shows."""
    texts: list[str] = []
    for section in content.sections:
        texts += [section.headline, *section.paragraphs]
        texts += [f"{line.label} {line.text}" for line in section.lines]
        for entry in section.entries:
            texts += [entry.title, entry.role, entry.place, *entry.bullets]
    return "\n".join(texts)


def one_line(text: str) -> str:
    """The text on one line, its non-breaking spaces and composed letters kept."""
    return _BREAK_RE.sub(" ", unicodedata.normalize("NFC", text)).strip(" ")


def _text(entry: Mapping[str, Any], key: str, language: str) -> str:
    return one_line(extract_localized_str(entry.get(key), language)) if key else ""


def _texts(entry: Mapping[str, Any], key: str, language: str) -> list[str]:
    return [one_line(text) for text in extract_localized_list(entry.get(key), language)]


def link_address(raw_url: Any) -> str:
    """A full address that a Markdown link can hold."""
    url, _ = normalize_https_url(str(raw_url or ""))
    return "".join({"(": "%28", ")": "%29", " ": "%20"}.get(char, char) for char in url)


def _interest_lines(entries: Mapping[str, dict[str, Any]], language: str) -> list[LabeledLine]:
    lines = [
        LabeledLine(_text(entry, "title", language), _text(entry, "description", language), ref)
        for ref, entry in entries.items()
    ]
    return [line for line in lines if line.label]


def _skill_lines(skills: Any, language: str, *, with_soft_skills: bool) -> list[LabeledLine]:
    """One line per category."""
    labels = get_locale_bundle(language).skill_labels
    return [
        LabeledLine(plain_label(labels.get(category, category)), one_line(", ".join(names)))
        for category, names in collect_grouped_skills(
            skills, language, include_soft_skills=with_soft_skills
        )
    ]


@dataclass(frozen=True)
class _Builder:
    """Writes the sections of one resume from the Career Database and what was chosen."""

    data: Mapping[str, Any]
    choice: ResumeChoice
    language: str
    strategy: str
    cultural_standard: CulturalStandard
    # The Master CV that Python writes dates a degree from its start to its end.
    has_full_dates: bool = False

    @property
    def _is_one_page(self) -> bool:
        return self.strategy != "master_cv"

    def _date(self, section: str, entry: dict[str, Any]) -> str:
        if section == "education":
            return format_education_date(entry, self.language, one_page=not self.has_full_dates)
        if section == "achievements":
            return format_achievement_dates(entry.get("dateIssued"), self.language)
        return format_entry_timeline(entry.get("timeline"), self.language)

    def _education_bullets(self, entry: dict[str, Any]) -> list[str]:
        """The one-page text, or every highlight and detail, which that text only shortens."""
        in_full = [
            text
            for key in ("highlights", "detailedDescription")
            for text in _texts(entry, key, self.language)
        ]
        if in_full and not self._is_one_page:
            return list(dict.fromkeys(in_full))
        short = [
            _text(entry, key, self.language) for key in ("resumeDescription", "briefDescription")
        ]
        return list(filter(None, short))[:1]

    def _work_bullets(self, ref: str, entry: dict[str, Any]) -> list[str]:
        """
        Every detail of an entry that answers to the posting, else its one brief text; the
        other one stands in for a text that is missing.
        """
        details = _texts(entry, "detailedDescription", self.language)
        brief = list(filter(None, [_text(entry, "briefDescription", self.language)]))
        if not self._is_one_page:
            return details or brief
        if self.strategy != "targeted_resume" or ref not in self.choice.target_matches:
            return brief or details[:1]
        most = page_budget(self.strategy, self.cultural_standard).bullets
        return (list(self.choice.bullets.get(ref, ())) or details or brief)[:most]

    def _entry(self, section: str, ref: str, entry: dict[str, Any]) -> ResumeEntry:
        url_key, role_key, place_key = _ENTRY_DETAILS[section]
        title = _text(entry, ENTRY_NAMES[section][0], self.language)
        place = _text(entry, place_key, self.language)
        bullets: list[str] = []
        tag: EntryTag = ""
        if section == "education":
            bullets = self._education_bullets(entry)
        elif section == "achievements":
            # "Airbus & IBM" adds nothing to the "Airbus & IBM Hackathon".
            place = "" if nfkd_key(place) in nfkd_key(title) else place
        else:
            bullets = self._work_bullets(ref, entry)
            if self.strategy in _TAGGED_STRATEGIES:
                tag = "target" if ref in self.choice.target_matches else "secondary"
        return ResumeEntry(
            title=title,
            url=link_address(entry.get(url_key)),
            role=_text(entry, role_key, self.language),
            place=place,
            date=one_line(self._date(section, entry)),
            bullets=tuple(bullets),
            tag=tag,
            # The plan shows it between straight quotes.
            reason=one_line(self.choice.reasons.get(ref, "").replace('"', "'").replace("\\", "")),
            ref=ref,
        )

    def _skills(self) -> list[LabeledLine]:
        """What the page proves, or every skill of a Master CV, then the spoken languages."""
        skills = self.data.get("skills")
        if self._is_one_page:
            skills = keep_skills(skills, self.choice.skill_ids)
        lines = _skill_lines(skills, self.language, with_soft_skills=not self._is_one_page)
        spoken = one_line(format_spoken_languages(self.data.get("languages"), self.language))
        label = get_locale_bundle(self.language).sections["spoken_languages"]
        return [*lines, LabeledLine(label, spoken)] if spoken else lines

    def section(self, name: str, title: str) -> ResumeSection:
        """One section with what was chosen for it, in the order of the Career Database."""
        if name == "summary":
            texts = filter(None, [one_line(self.choice.summary)])
            return ResumeSection(
                name, title, headline=one_line(self.choice.headline), paragraphs=tuple(texts)
            )
        if name == "skills":
            return ResumeSection(name, title, lines=tuple(self._skills()))
        stored = entries_by_ref(with_entry_refs(dict(self.data)), name)
        chosen = {ref: entry for ref, entry in stored.items() if ref in self.choice.refs}
        if name == "interests":
            most = page_budget(self.strategy, self.cultural_standard).interests
            shown = chosen or dict(list(stored.items())[:most])
            return ResumeSection(name, title, lines=tuple(_interest_lines(shown, self.language)))
        entries = [self._entry(name, ref, entry) for ref, entry in chosen.items()]
        return ResumeSection(name, title, entries=tuple(entry for entry in entries if entry.title))

    def content(self, order: Iterable[str], titles: Mapping[str, str]) -> ResumeContent:
        """The sections of `order` that have something to say."""
        sections = [self.section(name, titles[name]) for name in order]
        return ResumeContent(
            self.language, self.strategy, tuple(section for section in sections if section)
        )


def section_order(strategy: str, cultural_standard: CulturalStandard) -> tuple[str, ...]:
    """The sections of a one-page resume; interests belong to the continental standard."""
    order = _NETWORKING_ORDER if strategy == "networking_resume" else _ONE_PAGE_ORDER
    return order if cultural_standard == "continental" else order[:-1]


def build_resume_content(
    sanitized: Mapping[str, Any],
    choice: ResumeChoice,
    *,
    language: str,
    strategy: str,
    cultural_standard: CulturalStandard,
) -> ResumeContent:
    """
    The content of a resume whose entries are chosen: a one-page one, or the Master CV that
    a model writes, whose sections have their own order and titles.
    """
    norm_lang = normalize_language_code(language)
    is_master = strategy == "master_cv"
    order = _MODEL_MASTER_ORDER if is_master else section_order(strategy, cultural_standard)
    builder = _Builder(sanitized, choice, norm_lang, strategy, cultural_standard)
    return builder.content(order, get_section_titles(norm_lang, master=is_master))


def build_master_content(sanitized: Mapping[str, Any], language: str) -> ResumeContent:
    """Everything the Career Database holds, under the profile's own summary."""
    norm_lang = normalize_language_code(language)
    labelled = with_entry_refs(dict(sanitized))
    refs = [ref for section in ENTRY_NAMES for ref in entries_by_ref(labelled, section)]
    texts = sanitized.get("i18n_strings")
    about = _text(texts, "about", norm_lang) if isinstance(texts, Mapping) else ""
    choice = ResumeChoice(refs=tuple(refs), summary=about)
    builder = _Builder(
        sanitized, choice, norm_lang, "master_cv", "continental", has_full_dates=True
    )
    return builder.content(_MASTER_ORDER, get_section_titles(norm_lang))
