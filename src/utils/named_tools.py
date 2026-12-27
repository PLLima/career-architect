"""
Whether career data names a tool of a job posting, without asking a model.

A tool counts under its whole name only: "Java" is not in "JavaScript", and "C" is not "C++".
In a sentence it also has to be written as a name, because many tools are ordinary words, too:
"I excel at chess" and "Go to market" name neither Excel nor Go.
"""

from __future__ import annotations

import re
from collections.abc import Iterable

from src.utils.latex_formatting import nfkd_key
from src.utils.shown_skills import SHORT_NAME, find_name

_IN_BRACKETS_RE = re.compile(r"\s*\([^()]*\)")
_ABBREVIATION_RE = re.compile(r"\(([A-Z][A-Z0-9+&-]+)\)")
# "Python 3" and "C++17" are Python and C++, and "React.js" is React. "ISO 26262" stays.
_VERSION_RE = re.compile(r"(?:(?:\s+|(?<=\+))\d{1,2}(?:\.\d+)*\+?|\.js)$", re.IGNORECASE)
_INITIALS_RE = re.compile(r"(?<=[A-Z]{2})s?$")
# The only names of one letter that half of a name can be: "C/C++", but not "A/B testing".
_ONE_LETTER = frozenset("CR")
_SENTENCE_ENDS = (".", "!", "?", "\n", "•")
# Words of this length are methods and fields, such as "Statistics" or "Cryptography". The tools
# that are ordinary words, such as Excel, Go, Spark or Swift, are shorter.
_CLEAR_LENGTH = 8
# Tools that can also start a sentence as an ordinary word: "Excel at chess", "Go to market".
_ORDINARY_WORDS = frozenset(
    (
        "access", "agile", "chef", "dart", "excel", "express", "flask", "go", "hive", "lean",
        "linear", "notion", "office", "outlook", "paint", "puppet", "react", "ruby", "rust",
        "scratch", "shell", "slack", "spark", "spring", "swift", "teams", "unity", "word",
    )
)  # fmt: skip


def spellings_of(tool: str) -> list[str]:
    """How a tool can be written. One is enough, as for the alternatives of "C/C++"."""
    plain = _IN_BRACKETS_RE.sub("", tool)
    halves = [
        half
        for half in map(str.strip, plain.split("/"))
        if any(map(str.isupper, half)) and (len(half) > 1 or half in _ONE_LETTER)
    ]
    names = [name.strip() for name in (tool, plain, *halves, *_ABBREVIATION_RE.findall(tool))]
    names += [_VERSION_RE.sub("", name) for name in names]
    # "REST APIs" and "REST API".
    names += [
        name.removesuffix("s") if name.endswith("s") else f"{name}s"
        for name in names
        if _INITIALS_RE.search(name)
    ]
    return [name for name in dict.fromkeys(names) if name]


def is_on_line(tool: str, line: str) -> bool:
    """Whether a line names the tool as a whole."""
    return any(any(find_name(line, name)) for name in spellings_of(tool))


def is_listed(tool: str, names: Iterable[str]) -> bool:
    """Whether the tool is one of these names of skills, or a part of one of them."""
    keys = set(map(nfkd_key, spellings_of(tool)))
    return any(
        not keys.isdisjoint(map(nfkd_key, spellings_of(name))) or is_on_line(tool, name)
        for name in names
    )


def _is_written_as_name(place: re.Match[str], name: str) -> bool:
    """
    Whether a word is the tool and not an ordinary one. Several words, symbols and capitals
    inside a word are clear; one capital says little about some words where a sentence starts.
    """
    if name.islower():
        # A method, such as "statistics", is an ordinary word. "go" and "r" are tools.
        return len(name) > SHORT_NAME
    word = place[0]
    is_clear = len(word) >= _CLEAR_LENGTH or any(map(str.isupper, word[1:]))
    if is_clear or not word.isalpha():
        return True
    if word[0].islower() or word.lower() not in _ORDINARY_WORDS:
        return word[0].isupper()
    before = place.string[: place.start()].rstrip(" \t\"'“‘«(")
    return bool(before) and not before.endswith(_SENTENCE_ENDS)


def is_in_text(tool: str, text: str) -> bool:
    """Whether a text about somebody's work names the tool."""
    return any(
        _is_written_as_name(place, name)
        for name in spellings_of(tool)
        for place in find_name(text, name)
    )
