"""
The plan of a resume: its content as Markdown that people read and edit, and back again.

`read_plan` reads what `write_plan` writes, and what a person makes of it: an entry removed,
a bullet reworded, a date changed, an entry typed in the same form. Everything it returns is
printed as it is written there. It accounts for every line, and answers None when it cannot:
a plan in a form of its own is then laid out by a model, so that nothing of it gets lost.
"""

from __future__ import annotations

import re
from dataclasses import replace

from src.prompts.local_prompts import get_section_titles
from src.utils.latex_formatting import get_locale_bundle, nfkd_key
from src.utils.resume_content import (
    EntryTag,
    LabeledLine,
    ResumeContent,
    ResumeEntry,
    ResumeSection,
    link_address,
    one_line,
)
from src.utils.skill_sorter import normalize_language_code

_LANGUAGES = ("en", "fr", "pt-br")
# The labels of an entry's role, place and date.
_DETAIL_LABELS = {
    "en": ("Role", "Location", "Date"),
    "fr": ("Intitulé", "Lieu", "Date"),
    "pt-br": ("Título", "Local", "Data"),
}
_DETAIL_FIELDS = {
    nfkd_key(label): field
    for labels in _DETAIL_LABELS.values()
    for label, field in zip(labels, ("role", "place", "date"), strict=True)
}
_TAGS: dict[EntryTag, str] = {
    "": "",
    "target": " [TARGET MATCH]",
    "secondary": " [SECONDARY ENTRY]",
}
_LINE_SECTIONS = frozenset({"skills", "interests"})

_HEADING_RE = re.compile(r"##[ \t]+(?P<title>[^#].*?)\s*")
_REASON = r'(?:\s*\[Why\?\]\(#why\s+["“”](?P<reason>.*)["“”]\s*\))?'
_TAG = r"(?:\s*\[(?P<tag>TARGET MATCH|SECONDARY ENTRY)\])?"
_LINKED_TITLE = r"\[(?P<bold>\*\*)?(?P<linked>.+?)(?(bold)\*\*)\]\((?P<url>https?://[^\s()]+)\)"
_ENTRY_RE = re.compile(
    rf"###[ \t]+(?:{_LINKED_TITLE}|\*\*(?P<title>.+?)\*\*|(?P<plain>[^*\[\]|]+?))"
    rf"{_TAG}{_REASON}\s*",
    re.IGNORECASE,
)
_ACHIEVEMENT_RE = re.compile(
    rf"(?:{_LINKED_TITLE}|\*\*(?P<title>.+?)\*\*)(?P<parts>(?: \| .*?)?){_REASON}\s*", re.IGNORECASE
)
_LABEL_NAMES = "|".join(sorted({label for labels in _DETAIL_LABELS.values() for label in labels}))
_LABEL = rf"(?:\*\*)?(?:{_LABEL_NAMES})\s*:(?:\*\*)?"
_DETAIL_RE = re.compile(r"(?:\*\*)?(?P<label>[^:*]+?)\s*:(?:\*\*)?\s*(?P<value>.*)")
_DETAILS_RE = re.compile(rf"{_LABEL}.*", re.IGNORECASE)
# A date or a link that another form of plan writes as a bullet: the page has a place for it.
_DETAIL_BULLET_RE = re.compile(
    r"\*\*(?:roles?|title|intitulé|título|location|lieu|local|dates?|datas?|period|période|período"
    r"|timeline|duration|durée|duração|links?|liens?|url)\s*:?\*\*.*",
    re.IGNORECASE,
)
_NEXT_DETAIL_RE = re.compile(rf"\s+\|\s+(?={_LABEL})", re.IGNORECASE)
_BULLET_RE = re.compile(r"[ \t]{0,3}[-*•][ \t]+(?P<text>\S.*?)\s*")
_LABELED_RE = re.compile(
    r"\*\*(?P<label>.+?)(?P<colon>\s*:)?\*\*(?P<after>\s*:)?(?:\s+(?P<text>\S.*))?"
)
_YEARS_RE = re.compile(
    r"(?:[^\W\d]+\.?\s+(?:de\s+)?)?(?:19|20)\d{2}(?:\s*(?:&|--?|–)\s*(?:[^\W\d]+\.?\s+(?:de\s+)?)?"
    r"(?:19|20)\d{2})*"
)
_HEADLINE_RE = re.compile(r"\*\*(?P<text>[^*]+)\*\*")
# What belongs to another form of plan: LaTeX, comments, marks for the model ("[SHORTEN
# THIS]") and the notes that people write to it ("(make this shorter)").
_FOREIGN_RE = re.compile(
    r"\\|``|(?<=\w)~(?=\w)|<!--|\[Why\?\]|\[[A-Z][A-Z ]{3,}\](?!\()|^[(\[][^()\[\]]*[)\]][.!]?$"
)
# Tables, quotes, lists, rules and headings, which a paragraph cannot be.
_NO_PARAGRAPH_RE = re.compile(r"\s*(?:[-*•+|>]\s|#{1,6}\s|\d+[.)]\s|[|]|-{3}|={3}|\*{3}|_{3})")


def _bold_label(label: str, language: str) -> str:
    """French sets the colon apart with a non-breaking space."""
    return f"**{label}{get_locale_bundle(language).colon}**"


def _titled(entry: ResumeEntry) -> str:
    return f"[**{entry.title}**]({entry.url})" if entry.url else f"**{entry.title}**"


def _why(entry: ResumeEntry) -> str:
    return f' [Why?](#why "{entry.reason}")' if entry.reason else ""


def _entry_block(entry: ResumeEntry, language: str) -> str:
    labels = _DETAIL_LABELS.get(language, _DETAIL_LABELS["en"])
    details = zip(labels, (entry.role, entry.place, entry.date), strict=True)
    lines = [
        f"### {_titled(entry)}{_TAGS[entry.tag]}{_why(entry)}",
        " | ".join(f"{_bold_label(label, language)} {value}" for label, value in details if value),
        *(f"- {bullet}" for bullet in entry.bullets),
    ]
    return "\n".join(line for line in lines if line)


def _achievement_line(entry: ResumeEntry) -> str:
    """Event | *award* | issuer | date."""
    parts = [_titled(entry), entry.role and f"*{entry.role}*", entry.place, entry.date]
    return f"- {' | '.join(part for part in parts if part)}{_why(entry)}"


def _labeled_line(line: LabeledLine, language: str) -> str:
    if not line.label:
        return f"- {line.text}"
    return (
        f"- {_bold_label(line.label, language)} {line.text}" if line.text else f"- **{line.label}**"
    )


def _section_blocks(section: ResumeSection, language: str) -> list[str]:
    if section.name == "achievements":
        return ["\n".join(map(_achievement_line, section.entries))]
    if section.lines:
        return ["\n".join(_labeled_line(line, language) for line in section.lines)]
    headline = [f"**{section.headline}**"] if section.headline else []
    return [*headline, *section.paragraphs, *(_entry_block(e, language) for e in section.entries)]


def write_plan(content: ResumeContent) -> str:
    """The content as the Markdown that the Document Studio shows."""
    return "\n\n".join(
        "\n\n".join([f"## {section.title}", *_section_blocks(section, content.language)])
        for section in content.sections
    )


class _UnreadablePlan(Exception):
    """A line that is not in the form of a written plan."""


def _checked(text: str) -> str:
    if _FOREIGN_RE.search(text):
        raise _UnreadablePlan(text)
    return one_line(text)


def _section_names() -> dict[str, str]:
    """The section each printed title stands for, in any language."""
    return {
        nfkd_key(title): name
        for language in _LANGUAGES
        for master in (False, True)
        for name, title in get_section_titles(language, master=master).items()
    }


def _read_tag(match: re.Match[str]) -> EntryTag:
    tag = (match["tag"] or "").upper()
    return "target" if tag == "TARGET MATCH" else ("secondary" if tag else "")


def _read_title(line: str) -> ResumeEntry:
    match = _ENTRY_RE.fullmatch(line)
    if match is None:
        raise _UnreadablePlan(line)
    return ResumeEntry(
        title=_checked(match["linked"] or match["title"] or match["plain"]),
        url=link_address(match["url"]),
        tag=_read_tag(match),
        reason=one_line(match["reason"] or ""),
    )


def _read_details(line: str, entry: ResumeEntry, section: str) -> ResumeEntry:
    """`**Role:** ... | **Location:** ... | **Date:** ...`, in any language."""
    if entry.role or entry.place or entry.date or entry.bullets:
        raise _UnreadablePlan(line)
    found: dict[str, str] = {}
    for part in _NEXT_DETAIL_RE.split(line):
        match = _DETAIL_RE.fullmatch(part)
        field = _DETAIL_FIELDS.get(nfkd_key(match["label"])) if match else None
        # A project's line has room for its title and date only.
        known = {"date"} if section == "projects" else set(_DETAIL_FIELDS.values())
        if match is None or field not in known.difference(found):
            raise _UnreadablePlan(line)
        found[field] = _checked(match["value"])
    return replace(
        entry, role=found.get("role", ""), place=found.get("place", ""), date=found.get("date", "")
    )


def _read_entries(section: ResumeSection, lines: list[str]) -> ResumeSection:
    entries: list[ResumeEntry] = []
    for line in lines:
        bullet = _BULLET_RE.fullmatch(line)
        if line.startswith("###"):
            entries.append(_read_title(line))
        elif not entries:
            raise _UnreadablePlan(line)
        elif bullet and not _DETAIL_BULLET_RE.fullmatch(bullet["text"]):
            entries[-1] = replace(
                entries[-1], bullets=(*entries[-1].bullets, _checked(bullet["text"]))
            )
        elif not bullet and _DETAILS_RE.fullmatch(line):
            entries[-1] = _read_details(line, entries[-1], section.name)
        else:
            raise _UnreadablePlan(line)
    return replace(section, entries=tuple(entries))


def _bullet_text(line: str) -> str:
    match = _BULLET_RE.fullmatch(line)
    if match is None:
        raise _UnreadablePlan(line)
    return match["text"]


def _read_achievement(line: str) -> ResumeEntry:
    match = _ACHIEVEMENT_RE.fullmatch(_bullet_text(line))
    if match is None:
        raise _UnreadablePlan(line)
    parts = [_checked(part) for part in match["parts"].split(" | ") if part.strip()]
    date = parts.pop() if parts and _YEARS_RE.fullmatch(parts[-1]) else ""
    award = re.fullmatch(r"\*([^*]+)\*", parts[0]) if parts else None
    return ResumeEntry(
        title=_checked(match["linked"] or match["title"]),
        url=link_address(match["url"]),
        role=award[1] if award else "",
        place=" | ".join(parts[1:] if award else parts),
        date=date,
        reason=one_line(match["reason"] or ""),
    )


def _read_labeled(line: str) -> LabeledLine:
    text = _checked(_bullet_text(line))
    match = _LABELED_RE.fullmatch(text)
    if match is None or (match["text"] and not (match["colon"] or match["after"])):
        return LabeledLine("", text)
    return LabeledLine(match["label"], match["text"] or "")


def _read_summary(section: ResumeSection, lines: list[str], strategy: str) -> ResumeSection:
    if any(map(_NO_PARAGRAPH_RE.match, lines)):
        raise _UnreadablePlan(section.title)
    texts = [_checked(line) for line in lines]
    headline = (
        _HEADLINE_RE.fullmatch(texts[0]) if texts and strategy == "networking_resume" else None
    )
    if headline is None:
        return replace(section, paragraphs=tuple(texts))
    return replace(section, headline=headline["text"], paragraphs=tuple(texts[1:]))


def _read_section(title: str, lines: list[str], strategy: str) -> ResumeSection:
    name = _section_names().get(nfkd_key(title.strip("*: ")))
    if name is None:
        raise _UnreadablePlan(title)
    section = ResumeSection(name, title.strip("*: "))
    if name == "summary":
        return _read_summary(section, lines, strategy)
    if name in _LINE_SECTIONS:
        return replace(section, lines=tuple(map(_read_labeled, lines)))
    if name == "achievements":
        return replace(section, entries=tuple(map(_read_achievement, lines)))
    return _read_entries(section, lines)


def read_plan(text: str, *, strategy: str, language: str) -> ResumeContent | None:
    """
    The content of a plan as it is written, or None when it has a line in another form, or
    neither a project nor a job, which no resume that Python writes goes without.
    """
    titled: list[tuple[str, list[str]]] = []
    try:
        for line in (raw.rstrip() for raw in text.splitlines() if raw.strip()):
            heading = _HEADING_RE.fullmatch(line)
            if heading:
                titled.append((heading["title"], []))
            elif titled:
                titled[-1][1].append(line)
            else:
                return None
        sections = [_read_section(title, lines, strategy) for title, lines in titled]
    except _UnreadablePlan:
        return None
    content = ResumeContent(
        normalize_language_code(language), strategy, tuple(filter(None, sections))
    )
    has_work = content.section("projects").entries or content.section("experiences").entries
    return content if has_work else None
