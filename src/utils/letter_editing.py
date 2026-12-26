"""
The last step of a cover letter: a model corrects its wording, and free checks keep
what it says.

A letter that proofreads itself while it is written keeps slips, so the finished text
goes to an editor that sees only it and the stored entries it may tell of. The edit of a paragraph is used only when no
fact changed in it; otherwise the paragraph stays as it was written.
"""

from __future__ import annotations

import logging
import re
import unicodedata
from collections.abc import Mapping
from typing import Any

from src.agents.coder import CoderAgent
from src.prompts.strategy_rules import LETTER_BOLD_PER_PARAGRAPH
from src.utils.clarification_detector import MONTH_PATTERN
from src.utils.fact_checks import changed_fact
from src.utils.latex_scaffold import extract_localized_str
from src.utils.pii_shield import PIIShield
from src.utils.shared_selection import ENTRY_NAMES
from src.utils.shown_skills import prose_of

logger = logging.getLogger(__name__)

# What a letter tells stories about. All of it goes to the editor: a letter may call an
# entry by another name than its title.
_TOLD_SECTIONS = ("projects", "experiences", "volunteering")

_BEGIN_DOCUMENT = r"\begin{document}"
_COMMENT_RE = re.compile(r"(?m)(?<!\\)%.*\n?")
_BLANK_LINE_RE = re.compile(r"(\n[ \t]*\n\s*)")
_LEADING_SPACE_RE = re.compile(r"\A(?:\s*\\vspace\*?\{[^}]*\}\s*)*")
# Line breaks and environments belong to the address, the sign-off and the layout.
_LAYOUT_RE = re.compile(r"\\\\|\\(?:begin|end|section|includegraphics|IfFileExists|hrule)\b")
_PROSE_MIN_WORDS = 12

_ACCENT_RE = re.compile(r"\\(['`^\"~])\s*(?:\{\\?([A-Za-z])\}|\\?([A-Za-z]))")
_CEDILLA_RE = re.compile(r"\\c\s*(?:\{([A-Za-z])\}|\s([A-Za-z]))")
_COMBINING = {"'": "\u0301", "`": "\u0300", "^": "\u0302", '"': "\u0308", "~": "\u0303"}
_COMMAND_RE = re.compile(r"\\([A-Za-z]+)\*?")
_BOLD_OPEN = r"\textbf{"
_YEARS_RE = re.compile(r"(?<!\d)((?:19|20)\d{2})\s+(?:-{1,3}|[–—])\s+((?:19|20)\d{2})(?!\d)")
# A whole sentence about what the resume contains, in the three languages of the app.
_RESUME_TOUR_RE = re.compile(
    r"(?:\A|(?<=[.!?])\s+)(?:My|The|Mon|Le|Meu|O)\s+(?:\w+\s+)?"
    r"(?:resume|résumé|CV|curriculum vitae|currículo)\b(?:[^.!?;]|[.!?](?=\S))*[.!?](?=\s|\Z)"
)
# "of Technology" is left out: "at Delft University of Technology" has no article.
_BARE_UNIVERSITY_RE = re.compile(
    r"\b((?i:at|by|for|from|in|of|to|with)) ((?:(?:Autonomous|Catholic|Federal|Free|National|Open|"
    r"Pontifical|State|Technical) )*University of (?!Technology\b))"
)
_ADDRESS_RE = re.compile(r"\\textbf\{([^{}\n]+)\}(\s*\\\\\s*)([^\\\n]+?)(?=\s*\\\\)")

_ANSWER_MARK_RE = re.compile(r"^[ \t]*\[(\d+)\][ \t]*", re.MULTILINE)
_MARKDOWN_BOLD_RE = re.compile(r"\*\*(.+?)\*\*", re.DOTALL)
# Characters pdflatex does not know, or that would start a comment, math or a parameter.
_UNSAFE_RE = re.compile(r"(?<!\\)[%$#_^*]|(?<!\\)&")
_TYPED_CHARACTERS = str.maketrans({"\u2011": "-", "\u00a0": "~", "\u202f": "~", "\u200b": ""})
_MONTH_CHOICE_RE = re.compile(
    rf"\b({MONTH_PATTERN})\s+(?:\d{{4}}\s+)?(?:or|ou)\s+({MONTH_PATTERN})\b", re.IGNORECASE
)
# Full phrases ("a test error of 0.21") are a little longer than the shorthand they replace.
_LONGEST_GROWTH = 1.2
_SHORTEST_SHARE = 0.7


def _plain_text(latex: str) -> str:
    """What a reader sees of a paragraph."""

    def accent(match: re.Match[str]) -> str:
        letter = match.group(2) or match.group(3)
        return unicodedata.normalize("NFC", letter + _COMBINING[match.group(1)])

    text = _ACCENT_RE.sub(accent, latex)
    text = _CEDILLA_RE.sub(
        lambda match: unicodedata.normalize("NFC", (match[1] or match[2]) + "\u0327"), text
    )
    text = _COMMAND_RE.sub("", re.sub(r"\\([&%#_$])", r"\1", text))
    return re.sub(r"[{}]", "", text).replace("--", "–").replace("~", " ").strip()


def _is_prose(block: str) -> bool:
    text = _plain_text(block)
    return all(
        (
            len(text.split()) >= _PROSE_MIN_WORDS,
            text.endswith((".", "?", "!")),
            _LAYOUT_RE.search(block) is None,
        )
    )


def _split_letter(latex: str) -> tuple[list[str], list[int]]:
    """The letter in pieces that join back into it, and which pieces are its paragraphs."""
    start = latex.find(_BEGIN_DOCUMENT)
    body_at = start + len(_BEGIN_DOCUMENT) if start >= 0 else 0
    pieces = [latex[:body_at]]
    paragraphs: list[int] = []
    for block in _BLANK_LINE_RE.split(latex[body_at:]):
        spacing = _LEADING_SPACE_RE.match(block)
        prose_at = spacing.end() if spacing else 0
        pieces.extend((block[:prose_at], block[prose_at:]))
        if _is_prose(block[prose_at:]):
            paragraphs.append(len(pieces) - 1)
    return pieces, paragraphs


def letter_prose(latex: str) -> list[str]:
    """The paragraphs of a letter as they are read, without its address, sign-off and layout."""
    text = _COMMENT_RE.sub("", latex).partition(r"\end{document}")[0]
    pieces, paragraphs = _split_letter(text)
    return [" ".join(_plain_text(pieces[place]).split()) for place in paragraphs]


def _closing_brace(text: str, opening: int) -> int:
    """Where the brace that opens at `opening` closes, or the end of a broken text."""
    depth = 0
    for index in range(opening, len(text)):
        if text[index - 1] == "\\":
            continue
        depth += {"{": 1, "}": -1}.get(text[index], 0)
        if depth == 0:
            return index
    return len(text)


def _limit_bold(paragraph: str) -> str:
    """Keep the first bold phrases of a paragraph and set the others in regular weight."""
    kept, position = 0, 0
    while (start := paragraph.find(_BOLD_OPEN, position)) >= 0:
        kept += 1
        inside = start + len(_BOLD_OPEN)
        position = inside
        if kept > LETTER_BOLD_PER_PARAGRAPH:
            end = _closing_brace(paragraph, inside - 1)
            after = end + 1
            paragraph = paragraph[:start] + paragraph[inside:end] + paragraph[after:]
            position = start
    return paragraph


def _tidy(paragraph: str, language: str) -> str:
    """
    The corrections that need no model: no list of what the resume contains, "the" before a
    university, little bold, and years joined as in `2025--2026`.
    """
    text = _RESUME_TOUR_RE.sub("", paragraph).lstrip()
    if language == "en":
        text = _BARE_UNIVERSITY_RE.sub(r"\1 the \2", text)
    return _YEARS_RE.sub(r"\1--\2", _limit_bold(text))


def _name_company_once(before_prose: str) -> str:
    """The address without the company's name in the team's line, when the next line gives it."""

    def shorten(match: re.Match[str]) -> str:
        team, line_break, company = match.groups()
        team = team.removeprefix(f"{company} ")
        return rf"\textbf{{{team}}}{line_break}{company}"

    return _ADDRESS_RE.sub(shorten, before_prose, count=1)


def _why_refused(original: str, edited: str) -> str:
    """Why the edit of a paragraph cannot be used, or "" when it can."""
    before, after = _plain_text(original), _plain_text(edited)
    allowed = {*_COMMAND_RE.findall(original), "textbf", "textit", "emph"}
    if any(
        (
            _LAYOUT_RE.search(edited),
            _UNSAFE_RE.search(edited),
            not allowed.issuperset(_COMMAND_RE.findall(_ACCENT_RE.sub("", edited))),
            edited.count("{") != edited.count("}"),
        )
    ):
        return "broke its LaTeX"
    share = len(after.split()) / len(before.split())
    if not _SHORTEST_SHARE <= share <= _LONGEST_GROWTH:
        return "changed its length"

    def choices(text: str) -> list[str]:
        return [" ".join(pair).lower() for pair in _MONTH_CHOICE_RE.findall(text)]

    if choices(before) != choices(after):
        return "changed a choice of months"
    return changed_fact(before, after)


def _read_answer(answer: str) -> dict[int, str]:
    """The paragraphs of the editor's answer by their number."""
    parts = _ANSWER_MARK_RE.split(answer)
    return {
        int(number): _MARKDOWN_BOLD_RE.sub(r"\\textbf{\1}", text)
        .translate(_TYPED_CHARACTERS)
        .strip()
        for number, text in zip(parts[1::2], parts[2::2], strict=True)
    }


def _records(candidate: Mapping[str, Any] | None, language: str) -> str:
    """The stored projects and experiences, one per line, as the editor compares with them."""
    lines = []
    for section in _TOLD_SECTIONS:
        entries = (candidate or {}).get(section)
        for entry in entries if isinstance(entries, list) else []:
            names = [extract_localized_str(entry.get(key), language) for key in ENTRY_NAMES[section]]
            told = prose_of(entry.get("detailedDescription") or entry.get("briefDescription"))
            if told:
                title = ", ".join(filter(None, names))
                lines.append(f"- {title}: {' '.join(told.replace('**', '').split())}")
    return "\n".join(lines)


def _edit(
    paragraphs: list[str], coder: CoderAgent, shield: PIIShield, language: str, records: str
) -> list[str]:
    """Each paragraph as the editor corrected it, or as it was when the edit is refused."""
    numbered = "\n\n".join(f"[{n}] {text.strip()}" for n, text in enumerate(paragraphs, 1))
    try:
        answer = shield.restore_text(
            coder.edit_letter(shield.mask_text(numbered), language, shield.mask_text(records))
        )
    except Exception as exc:  # noqa: BLE001  # pylint: disable=broad-exception-caught
        logger.warning("The cover letter stays as it was written; editing it failed: %s", exc)
        return paragraphs
    edits = _read_answer(answer)
    edited = []
    for number, original in enumerate(paragraphs, 1):
        text = edits.get(number, "")
        reason = _why_refused(original, text) if text else "is missing"
        if reason:
            print(f"↩️ Paragraph {number} stays as it was written: the edit {reason}.")
        edited.append(original if reason else text)
    return edited


def finish_letter(
    latex: str,
    coder: CoderAgent,
    shield: PIIShield,
    language: str,
    candidate: Mapping[str, Any] | None = None,
) -> str:
    """
    Correct the wording of a finished letter and tidy its address and typography.

    With the `candidate`'s data, facts the letter tied together wrongly are corrected too.

    Only cloud models edit: a local one takes minutes and is too small to do it well.
    """
    pieces, places = _split_letter(latex)
    paragraphs = [pieces[place] for place in places]
    if paragraphs and coder.provider == "gemini":
        paragraphs = _edit(
            paragraphs, coder, shield, language, _records(candidate, language)
        )
    for place, text in zip(places, paragraphs, strict=True):
        pieces[place] = _tidy(text, language)
    return _name_company_once("".join(pieces))
