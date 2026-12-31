"""
Which field of work a job is in, as its title says, for every kind of work that there is. A title
that names no field ("Summer Analyst", "Intern 2027") is never left out before its text was read.

The words are in `src/data/job_fields.txt`, in the languages in which jobs are offered in Europe,
the Americas and Oceania, with the most common ones of East Asia. They are read word by word, and
the longest entry wins: "business development" is about sales, and "software development" is not.
What somebody does counts more than what it is about: an accountant in a hospital is in finance.
"""

from __future__ import annotations

import re
import unicodedata
from collections import defaultdict
from collections.abc import Iterable, Iterator, Mapping, Sequence
from dataclasses import dataclass
from functools import lru_cache
from itertools import product
from pathlib import Path
from typing import Final

from src.utils.latex_formatting import nfkd_key

FIELDS_FILE: Final = Path(__file__).resolve().parent.parent / "data" / "job_fields.txt"

_JOB, _AREA, _HINT = 3, 2, 1
_STRENGTHS: Final[Mapping[str, int]] = {
    "job": _JOB, "area": _AREA, "hint": _HINT, "world": _AREA, "world_hint": _HINT,
}  # fmt: skip
_EAST_ASIAN_STRENGTHS: Final[Mapping[str, int]] = {"cjk": _JOB, "cjk_hint": _HINT}
# The section of the words that name no field.
_NO_FIELD: Final = "-"

# "C++", ".NET" and "R&D" are words, too.
_WORD = re.compile(r"c\+\+|c#|f#|\.net\b|r&d|m&a|fp&a|f&b|[^\W_]+")
_SMALL_WORDS: Final = frozenset(
    re.findall(
        r"[^|]+",
        "de|des|du|d|en|la|le|les|l|of|the|and|et|a|au|aux|da|do|dos|das|em|no|na|e|o|os|as|"
        "for|in|fur|und|der|die|den|dem|im|von|del|della|dello|dei|di|y|el|los|las|al|to|with|"
        "pour|par|sur|per|il|lo|gli|i|van|voor|het|een|an",
    )
)
# "Ingénieur(e)", "Développeur/euse", "Verkäufer:in": the second ending of a word.
_ENDINGS = re.compile(
    r"(?<=[a-z]{3})(?:\((?:n?e|euse|se|trice|rice|a|as|in|innen|ne|ere|re|iere)\)"
    r"|[/·.*:_-](?:n?e|r|euse|se|trice|rice|ere|re|iere|a|in|innen|ne)s?(?![\w/])|/-?in\b)"
)
_EAST_ASIAN = re.compile(r"[\u0e00-\u0e7f\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]")
# Between "AI" and "エンジニア", which are written without a space.
_NEXT_SCRIPT = re.compile(
    rf"(?<=[a-zA-Z0-9+#])(?={_EAST_ASIAN.pattern})|(?<={_EAST_ASIAN.pattern})(?=[a-zA-Z])"
)

# In a text, a job that is named has two points, and what work is about has one. A text is about a
# field only when it is more than the name of the company's product.
CLEAR_POINTS: Final = 4
NAMED_POINTS: Final = 1
_TEXT_CHARS = 8_000

# Work that is always about something else as well: the project manager of a building site.
_ACROSS_FIELDS: Final = frozenset({"project", "consulting", "product", "science"})


@dataclass(frozen=True)
class Field:
    """A field of work, and the group in which it is shown."""

    name: str
    chapter: str


def _read_fields() -> Iterator[tuple[str, Field]]:
    with FIELDS_FILE.open(encoding="utf-8") as lines:
        for line in lines:
            if line.startswith("= ") and " | " in line:
                key, name, chapter = line[2:].strip().split(" | ")
                yield key, Field(name, chapter)


FIELDS: Final[Mapping[str, Field]] = dict(_read_fields())
_TECH: Final = frozenset(key for key, one in FIELDS.items() if one.chapter == "Computers and Data")


@dataclass(frozen=True, slots=True)
class _Form:
    """A word of an entry, which may go on after it or begin before it."""

    word: str
    may_begin_earlier: bool = False
    may_go_on: bool = False

    def fits(self, word: str) -> bool:
        """Whether a word of a title is this one."""
        begins_so = self.may_go_on and word.startswith(self.word)
        ends_so = self.may_begin_earlier and word.endswith(self.word)
        return word == self.word or begins_so or ends_so


@dataclass(frozen=True, slots=True)
class _Entry:
    """Words that stand next to each other, and the fields that they name."""

    forms: tuple[_Form, ...]
    # How clearly it names each field; none when it only keeps shorter entries from counting.
    fields: Mapping[str, int]
    # More words count more, then longer ones, then those that are written out.
    size: tuple[int, float]
    # Whether every company writes it about itself.
    is_common: bool

    def fits_after(self, words: Sequence[str], start: int) -> bool:
        """Whether the words after its first one, which is at `start`, are these."""
        rest = enumerate(self.forms[1:], start + 1)
        is_long_enough = start + len(self.forms) <= len(words)
        return is_long_enough and all(form.fits(words[at]) for at, form in rest)


def _size_of(forms: tuple[_Form, ...]) -> tuple[int, float]:
    open_ends = sum(form.may_go_on or form.may_begin_earlier for form in forms)
    return len(forms), sum(len(form.word) for form in forms) - open_ends / 2


@dataclass(frozen=True)
class _Words:
    """All entries, by what their first word is, or how it begins or ends, longest first."""

    whole: Mapping[str, Sequence[_Entry]]
    beginnings: Mapping[str, Sequence[_Entry]]
    endings: Mapping[str, Sequence[_Entry]]
    # Languages that put no space between words: the field of a word, and how clearly it names it.
    east_asian: Mapping[str, tuple[str, int]]

    def longest_at(self, words: Sequence[str], start: int) -> _Entry | None:
        """The longest entry that begins with this word."""
        word = words[start]
        longest = None
        for near in (
            self.whole.get(word),
            *(self.beginnings.get(word[:end]) for end in range(2, len(word) + 1)),
            *(self.endings.get(word[begin:]) for begin in range(1, len(word) - 2)),
        ):
            for entry in near or ():
                if longest and entry.size <= longest.size:
                    break
                if entry.fits_after(words, start):
                    longest = entry
                    break
        return longest

    def entries_in(self, words: Sequence[str]) -> Iterator[_Entry]:
        """The entries that a text consists of. None overlaps with another."""
        start = 0
        while start < len(words):
            entry = self.longest_at(words, start)
            if entry:
                yield entry
            start += len(entry.forms) if entry else 1


def _in_one_form(text: str) -> str:
    """A text whose words of two scripts are apart: "社内SE" is written with a space, too."""
    return _NEXT_SCRIPT.sub(" ", unicodedata.normalize("NFKC", text))


def _words_of(text: str) -> tuple[str, ...]:
    """The words of a text in the form of the data file, without the small ones."""
    plain = _ENDINGS.sub("", nfkd_key(text).replace("’", "'").replace("ß", "ss"))
    return tuple(word for word in _WORD.findall(plain) if word not in _SMALL_WORDS)


def _forms_of(written: str) -> tuple[_Form, ...]:
    """The forms of "software", "develop*" or "*techniker"."""
    words = _words_of(written.replace("*", ""))
    return tuple(
        _Form(
            word,
            may_begin_earlier=not number and written.startswith("*"),
            may_go_on=number == len(words) - 1 and written.endswith("*"),
        )
        for number, word in enumerate(words)
    )


def _spelled_out(entry: str) -> Iterator[tuple[_Form, ...]]:
    """An entry in all its forms: "(web|app) develop*" is two of them."""
    parts = [
        [_forms_of(one) for one in part.strip("()").split("|")]
        for part in re.findall(r"\([^)]*\)|[^\s()]+", entry)
    ]
    for chosen in product(*parts):
        if forms := tuple(form for part in chosen for form in part):
            yield forms


def _sections(text: str) -> Iterator[tuple[str, str, list[str]]]:
    """The parts of the data file: the key of the field, the kind of words, and the words."""
    text = re.sub(r"^#.*\n", "", text, flags=re.MULTILINE)
    for section in re.split(r"^= ", text, flags=re.MULTILINE)[1:]:
        head, _, rest = section.partition("\n")
        key = head.partition(" | ")[0]
        parts = re.split(r"^(\w+):\n", rest, flags=re.MULTILINE)
        for kind, words in zip(parts[1::2], parts[2::2], strict=True):
            # No entry has a comma, and alternatives are never in each other.
            yield key, kind, [" ".join(word.split()) for word in words.split(",") if word.strip()]


@lru_cache(maxsize=1)
def _all_words() -> _Words:
    """The data file, which takes a moment to read: only when the first title is looked at."""
    named: dict[tuple[_Form, ...], dict[str, int]] = defaultdict(dict)
    common: set[tuple[_Form, ...]] = set()
    east_asian: dict[str, tuple[str, int]] = {}
    for key, kind, words in _sections(FIELDS_FILE.read_text(encoding="utf-8")):
        if kind in _EAST_ASIAN_STRENGTHS:
            held_by = (key, _EAST_ASIAN_STRENGTHS[kind])
            east_asian |= dict.fromkeys(map(_in_one_form, words), held_by)
            continue
        for forms in (forms for word in words for forms in _spelled_out(word)):
            if kind == "common":
                common.add(forms)
                continue
            held = named[forms]
            if key != _NO_FIELD:
                held[key] = max(held.get(key, 0), _STRENGTHS[kind])
    whole, beginnings, endings = defaultdict(list), defaultdict(list), defaultdict(list)
    for forms, keys in sorted(named.items(), key=lambda one: _size_of(one[0]), reverse=True):
        first = forms[0]
        is_common = len(forms) == 1 and any(one[0].fits(first.word) for one in common)
        entry = _Entry(forms, keys, _size_of(forms), is_common)
        if first.may_begin_earlier:
            endings[first.word].append(entry)
        elif first.may_go_on:
            beginnings[first.word].append(entry)
        else:
            whole[first.word].append(entry)
    return _Words(whole, beginnings, endings, east_asian)


@dataclass(frozen=True)
class NamedFields:
    """What a title says about the field of a job, the clearest one first."""

    fields: tuple[str, ...] = ()

    @property
    def says_nothing(self) -> bool:
        """Whether only the text of the job can tell."""
        return not self.fields


def _east_asian_fields(title: str) -> dict[str, int]:
    """The fields in a title without spaces between its words. A word in a longer one is none."""
    known = _all_words().east_asian
    words = [word for word in known if word in title]
    found: dict[str, int] = {}
    for word in words:
        if not any(word in longer for longer in words if longer != word):
            key, strength = known[word]
            found[key] = max(found.get(key, 0), strength)
    return found


def _counts_too(key: str, strength: int, first: str) -> bool:
    """
    Whether a field counts that the title names less clearly than its first one. Somebody who
    writes software for the marketing team is in software, and "AI Software Engineer" is in both.
    """
    if first in _ACROSS_FIELDS:
        return strength == _AREA
    return {key, first} <= _TECH | {"quant"}


@lru_cache(maxsize=20_000)
def fields_in(title: str) -> NamedFields:
    """The fields that a title names."""
    named: dict[str, int] = {}
    title = _in_one_form(title)
    for entry in _all_words().entries_in(_words_of(title)):
        for key, strength in entry.fields.items():
            named[key] = max(named.get(key, 0), strength)
    if max(named.values(), default=0) < _JOB and _EAST_ASIAN.search(title):
        named |= _east_asian_fields(title)
    clearest = max(named.values(), default=0)
    first = [key for key in FIELDS if named.get(key) == clearest]
    others = [
        key
        for key in FIELDS
        if 0 < named.get(key, 0) < clearest and any(_counts_too(key, named[key], o) for o in first)
    ]
    return NamedFields((*first, *others) if named else ())


def fields_in_text(text: str, least: int = CLEAR_POINTS) -> tuple[str, ...]:
    """The fields that the text of a job is about, the one it speaks of the most first."""
    points: dict[str, int] = defaultdict(int)
    for entry in _all_words().entries_in(_words_of(text[:_TEXT_CHARS])):
        for key, strength in entry.fields.items():
            if strength > _HINT and not entry.is_common:
                points[key] += 2 if strength == _JOB else 1
    return tuple(sorted((key for key in FIELDS if points[key] >= least), key=lambda k: -points[k]))


def fields_of_focus(names: Iterable[str], description: str) -> tuple[str, ...]:
    """
    The fields that a focus area of the Career Database means: by its name in any language, or
    else by its description; none when the app does not know them.
    """
    for text in (*names, description):
        if found := fields_in(text).fields:
            # Whoever works with models also works with their data.
            is_about_models = found[0] == "machine_learning"
            return tuple(dict.fromkeys((*found, "data"))) if is_about_models else found
    return ()
