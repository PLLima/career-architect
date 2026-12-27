"""
The entries that the page of a saved resume shows, read from its LaTeX.

The oldest resumes have no plan that names their entries, only their page. The names on it are
compared with the Career Database by the code that reads plans (`shown_entries`), as words
alone: how a page writes quotes, dashes and accents does not matter.
"""

from __future__ import annotations

import re
from collections.abc import Iterator, Mapping
from dataclasses import dataclass
from typing import Any, Final

from src.db.application_records import read_records
from src.prompts.local_prompts import get_section_titles
from src.utils.entry_refs import ENTRY_NAMES, entry_names
from src.utils.kept_entries import shown_entries
from src.utils.latex_formatting import nfkd_key
from src.utils.latex_scaffold import extract_localized_str
from src.utils.skill_sorter import normalize_language_code

# How the pages of every version call their sections. The first that is found counts:
# "Volunteer Experience" is about volunteering.
_SECTIONS: Final = {
    "volunteering": r"volunt|benevol",
    "achievements": r"achievement|award|distinction|realisation|conquista|premio|prix",
    "interests": r"interest|interet|interesse",
    "education": r"education|formation|formacao",
    "projects": r"project|projet",
    "experiences": r"experien",
}
_WITHOUT_ENTRIES: Final = re.compile(
    r"summary|objecti|profil|perfil|resumo|skill|compet|language|langue|idioma"
)
# In these, each line is an entry; in the others, an entry has a name and text below it.
_LISTED: Final = frozenset({"achievements", "interests"})

_COMMENT_RE = re.compile(r"(?m)(?<!\\)%.*\n?")
_SECTION_RE = re.compile(r"\\section\*?\s*(?=\{)")
_INNER_LIST_RE = re.compile(
    r"\\begin\{(itemize|enumerate)\}(?:(?!\\begin\{(?:itemize|enumerate)\}).)*?\\end\{\1\}",
    re.DOTALL,
)
_NAME_RE = re.compile(r"\\(resumeExperience|resumeDatedLine|textbf)\s*(?=\{)")
_ARGUMENTS: Final = {"resumeExperience": 4, "resumeDatedLine": 2, "textbf": 1}
_LINE_RE = re.compile(r"\\item\b|\\resumeAchievement\b|\\par\b|\n\s*\n")
_JOINED_LINE_RE = re.compile(rf"{_LINE_RE.pattern}|\\textbar\b")
_LAYOUT_RE = re.compile(
    r"\\(?:vspace|hspace|needspace|begin|end)\*?(?:\{[^{}]*\})?(?:\[[^\]]*\])*"
    r"|\\makebox(?:\[[^\]]*\])*|\\(?:href|textcolor)\s*\{[^{}]*\}(?=\s*\{)"
)
_ACCENT_RE = re.compile(r"\\(?:['`^\"~]|c\b)\s*\{?\\?([A-Za-z])\}?")


@dataclass(frozen=True)
class PageEntry:
    """An entry as a page names it."""

    section: str
    name: str
    # The role or degree below the name.
    role: str = ""
    # What else is next to it, such as its dates.
    details: str = ""

    @property
    def shown_as(self) -> str:
        """All of it, for people."""
        return ", ".join(filter(None, (self.name, self.role, self.details)))


def _braced(text: str, opening: int) -> tuple[str, int]:
    """What is between the brace at `opening` and its partner, and where the text goes on."""
    depth, start = 0, opening + 1
    for match in re.compile(r"\\.|[{}]", re.DOTALL).finditer(text, opening):
        depth += {"{": 1, "}": -1}.get(match[0], 0)
        if depth == 0:
            return text[start:match.start()], match.end()
    return text[start:], len(text)


def _as_read(latex: str) -> str:
    """What a reader sees of a line."""
    text = _ACCENT_RE.sub(r"\1", _LAYOUT_RE.sub(" ", latex))
    text = re.sub(r"\\textbar\b(?:\{\}|\\)?", " | ", text)
    text = re.sub(r"\\([&%#_$])", r"\1", text)
    text = re.sub(r"\\[A-Za-z]+\*?|\\\\|[{}\\]", " ", text)
    return " ".join(text.replace("---", "–").replace("--", "–").replace("~", " ").split())


def _sections(latex: str) -> Iterator[tuple[str, str]]:
    """The heading of each section of a page, and what is below it."""
    page = _COMMENT_RE.sub("", latex.partition(r"\begin{document}")[2])
    page = page.partition(r"\end{document}")[0]
    headings = [
        (_braced(page, match.end()), match.start()) for match in _SECTION_RE.finditer(page)
    ]
    ends = [*(start for _, start in headings), len(page)][1:]
    for ((heading, body_at), _), end in zip(headings, ends, strict=True):
        yield _as_read(heading), page[body_at:end]


def _listed_entries(section: str, body: str) -> Iterator[PageEntry]:
    """The entries of a section in which each line is one."""
    for line in (_JOINED_LINE_RE if section == "interests" else _LINE_RE).split(body):
        if whole := _as_read(line):
            bold = line.find(r"\textbf{")
            name = _as_read(_braced(line, bold + len(r"\textbf"))[0]) if bold >= 0 else whole
            yield PageEntry(section, name, details=whole.removeprefix(name).strip(" |"))


def _titled_entries(section: str, body: str) -> Iterator[PageEntry]:
    """The entries of a section in which each has a name, and maybe bullets below it."""
    while (shorter := _INNER_LIST_RE.sub("\n\n", body)) != body:
        body = shorter
    read_to = 0
    for match in _NAME_RE.finditer(body):
        if match.start() < read_to:
            continue
        read_to, arguments = match.end(), []
        for _ in range(_ARGUMENTS[match[1]]):
            opening = body.find("{", read_to)
            if opening < 0 or body[read_to:opening].strip():
                break
            text, read_to = _braced(body, opening)
            arguments.append(_as_read(text))
        # A macro has the place, the role and the dates; a bold name has the rest of its line.
        rest = arguments[1:] or [_as_read(body[read_to:].partition("\n")[0])]
        role = rest.pop(1) if len(rest) > 1 else ""
        yield PageEntry(section, arguments[0], role, ", ".join(filter(None, reversed(rest))))


def section_of(heading: str) -> str | None:
    """
    The section of the Career Database that a heading stands for: "" for one without entries,
    and `None` for a heading that no version of the app wrote.
    """
    key = nfkd_key(heading)
    found = next((name for name, words in _SECTIONS.items() if re.search(words, key)), None)
    return "" if found is None and _WITHOUT_ENTRIES.search(key) else found


def read_page(latex: str) -> list[PageEntry] | None:
    """
    The entries on a page, or `None` when it cannot be read as a whole: it has no sections, or
    one that could show anything.
    """
    entries: list[PageEntry] = []
    sections = list(_sections(latex))
    for heading, body in sections:
        section = section_of(heading)
        if section is None:
            return None
        if section:
            read = _listed_entries if section in _LISTED else _titled_entries
            entries += read(section, body)
    return entries or None


def in_words(text: str) -> str:
    """The words of a name alone, to compare it."""
    return " ".join(re.findall(r"[^\W_]+[+#]*", nfkd_key(text)))


def _names_in_words(profile: Mapping[str, Any], language: str) -> dict[str, Any]:
    """A profile that holds only what its entries are called in one language, in words."""

    def called(text: Any) -> str:
        return in_words(extract_localized_str(text, language))

    return {
        section: [
            {
                "_id": entry.get("_id"),
                **{name: called(entry.get(name)) for name in names},
            }
            for entry in read_records(profile.get(section))
        ]
        for section, names in ENTRY_NAMES.items()
    }


def is_called(entry: Mapping[str, Any], shown: PageEntry, language: str) -> bool:
    """Whether a page shows every name of an entry: its company and its role, for example."""
    page = f" {in_words(f'{shown.name} {shown.role} {shown.details}')} "
    names = entry_names(shown.section, entry, normalize_language_code(language))
    # "Engineer" is not what "Engineering Lead" says.
    return all(f" {in_words(name)} " in page for name in names)


def find_entries(
    page: list[PageEntry], profile: Mapping[str, Any], language: str
) -> tuple[dict[str, PageEntry], list[PageEntry]]:
    """
    The entries of the Career Database that a page shows, by `_id`, and what it shows under a
    name that no entry has today.
    """
    language = normalize_language_code(language)
    titles = get_section_titles(language)
    lines: dict[str, PageEntry] = {}
    plan: list[str] = []
    for section in ENTRY_NAMES:
        plan.append(f"## {titles[section]}")
        for entry in (one for one in page if one.section == section):
            details = in_words(f"{entry.role} {entry.details}")
            # Each line is another one, also for two positions at the same company.
            number = f"[{len(lines)}]"
            if section in _LISTED:
                line = f"- {in_words(entry.name)} {details} {number}"
                plan.append(line)
            else:
                line = f"### {in_words(entry.name)} {number}"
                plan += [line, f"- {details}"]
            lines[line] = entry
    shown = shown_entries("\n".join(plan), _names_in_words(profile, language), language)
    found = {entry_id: lines[line] for entry_id, (_, line) in shown.items()}
    named = {line for _, line in shown.values()}
    return found, [entry for line, entry in lines.items() if line not in named]
