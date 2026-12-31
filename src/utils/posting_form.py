"""
The standard form of a job posting, sorted without a model: the same parts in the same order for
every job, in the language of the posting. No sentence is written new, and only the buttons of
the page are left out.

Postings differ, but their headings are made of few words. A line is one when it consists of
such words and nothing else, which tells "Technical skills" from "Strong technical skills in
Python". What stands below belongs to it, unless a line says by itself that it is about something
else, such as "is a plus". Where a posting has no heading, the tasks and the profile are known by
how their lines begin.

The form is worked out when it is shown and never stored, so that it follows the text and the
words of the app. Documents are written from the original text, never from this form.
"""

from __future__ import annotations

import re
from collections.abc import Iterable, Iterator, Mapping, Sequence
from dataclasses import dataclass, replace
from functools import lru_cache
from typing import Final

from src.utils.latex_formatting import nfkd_key
from src.utils.posting_words import (
    BUTTON,
    END_OF_POSTING,
    FORM_PARTS,
    IS_ABOUT_COMPANY,
    IS_ABOUT_DATA,
    IS_ASKED,
    IS_EXTRA,
    IS_LEGAL,
    IS_LOOKING,
    IS_NEEDED,
    IS_OF_US,
    IS_OFFERED,
    IS_STEP,
    IS_TO_THE_PERSON,
    MEANT,
    NAMING_PHRASES,
    NAMING_WORDS,
    OTHER_WORDS,
    FormPart,
    begins_profile,
    begins_task,
)

# What the app writes above a text that it read from the data of a page. The first ones stand
# next to the form anyway.
_KNOWN_FACT = re.compile(
    r"(?:Company|Place|Posted|Open until|Reference|Workplace|Department): .+"
)
_TERM = re.compile(r"(?:Contract|Salary|Hours|Start|Duration): .+")

_BULLET = re.compile(r"\s*(?:[-–—•*·▪◦●○■□➢➤►▶✓✔✅→>‣⁃]|o(?=\s)|\d{1,2}[.)](?=\s))\s*")
# Those that also stand before headings: "2. Tasks", "■ Tasks".
_BEFORE_HEADING = re.compile(r"\s*(?:[■□◆◇▼►▶★☆]|\d{1,2}[.)])\s*")
# Where several points stand in one line.
_NEXT_POINT = re.compile(r"\s+[•●▪◦‣⁃]\s*(?=\S)|(?<=[;:.])\s*[-–]\s+(?=[^\W\d_])")
# *This* and **this** is how some systems write what stands out.
_STRESSED = re.compile(r"(?<![\w*])\*{1,3}\s*([^*\n]{2,200}?)\s*\*{1,3}(?![\w*])")
# <Tasks>, [Profile] and 【業務内容】 stand out.
_IN_BRACKETS = re.compile(r"(?:<.+>|\[.+\]|【.+】|〔.+〕|《.+》|＜.+＞)")
_NEXT_SENTENCE = re.compile(r"(?<=[.!?…])\s+(?=[^\W\d_a-zà-ÿ])")
_ENDS_SENTENCE = re.compile(r"[.;!…]$|[.!?][»”\")]$")
# "Profil : Bac+5 en informatique"
_WITH_CONTENT = re.compile(r"(?P<head>[^:]{3,70}?) ?: (?P<rest>\S.{8,})")
_WORD = re.compile(r"[^\W_]+(?:-[^\W_]+)*")

# A heading is no longer than this, unless a list follows it.
_HEADING_WORDS: Final = 12
# One with a full stop is no longer than this: "Who you are."
_SHORT_WORDS: Final = 4
_LEADING_ON_WORDS: Final = 40
_HEADING_CHARS: Final = 260
_SMALL_HEADING_CHARS: Final = 80
# How many of the words of a heading that stands out can be about the job itself.
_OWN_WORDS: Final = 0.6
# A paragraph as long as this can be about several parts.
_LONG_TEXT: Final = 240
# So many lines have to agree on what a heading without a known word is about.
_FEWEST_VOTES: Final = 2
# Values of a company are shorter than this: "Deliver results".
_TASK_CHARS: Final = 45
# After "Profil :", a text as long as this begins the part, and others are only one line of it.
_WHOLE_PART: Final = 90


@dataclass(frozen=True)
class FormLine:
    """A line of the form. A heading in a part stands above the lines that follow it."""

    text: str
    is_heading: bool = False


type PostingForm = dict[FormPart, list[FormLine]]


@dataclass(frozen=True)
class _Line:
    text: str
    plain: str
    is_point: bool
    # Whether the mark before it is one that headings have, too.
    is_marked: bool = False
    # Whether it stands above others like a heading.
    is_above: bool = False

    @property
    def leads_on(self) -> bool:
        """Whether a list follows it."""
        return self.text.endswith((":", "："))

    @property
    def is_closed(self) -> bool:
        """Whether it ends like a sentence."""
        return _ENDS_SENTENCE.search(self.text) is not None


def _plain(line: str) -> str:
    """A line to compare, without capitals, accents and the marks around it."""
    text = " ".join(nfkd_key(line).replace("’", "'").split())
    return re.sub(r"^[^\w(]+|[^\w)]+$", "", text)


def _told_by(plain: str) -> FormPart | None:
    """What a line is about by how it begins: tasks, or a profile."""
    if begins_profile(plain):
        return "requirements"
    return "responsibilities" if begins_task(plain) else None


def _words_of(plain: str) -> frozenset[str]:
    return frozenset(_WORD.findall(plain))


def _parts_of(line: str) -> Iterator[str]:
    """
    What stands in one line and belongs apart: several points, and in a long text the sentences
    that begin to tell what somebody does or who they look for.
    """
    for point in _NEXT_POINT.split(line):
        if len(point) < _LONG_TEXT:
            yield point
            continue
        begun: list[str] = []
        about: FormPart | None = None
        for sentence in _NEXT_SENTENCE.split(point):
            plain = _plain(sentence)
            told = "other" if IS_LEGAL.search(plain) else _told_by(plain) or about
            if begun and told is not about:
                yield " ".join(begun)
                begun = []
            about = told
            begun.append(sentence)
        yield " ".join(begun)


def _lines_of(text: str, title: str) -> Iterator[_Line]:
    """What a posting says, line by line, without its title and the buttons of the page."""
    known_title = _plain(title)
    for whole in _STRESSED.sub(r"\1", text).splitlines():
        for number, part in enumerate(_parts_of(whole)):
            bullet = _BULLET.match(part)
            line = part.removeprefix(bullet[0]).strip() if bullet else part.strip()
            plain = _plain(line)
            if END_OF_POSTING.fullmatch(plain):
                return
            is_title = plain in known_title and len(plain) > len(known_title) / 2
            if not plain or is_title or BUTTON.fullmatch(plain):
                continue
            if not _KNOWN_FACT.fullmatch(line):
                is_marked = bullet is not None and _BEFORE_HEADING.fullmatch(bullet[0]) is not None
                yield _Line(line, plain, bullet is not None or number > 0, is_marked)


def _with_places(lines: Sequence[_Line]) -> Iterator[_Line]:
    """The lines, and which of them stand above others, such as the name of a project."""
    for at, line in enumerate(lines):
        after = lines[at + 1] if at + 1 < len(lines) else None
        is_short = len(line.text) <= _SMALL_HEADING_CHARS
        if after is None or line.is_point or line.is_closed or not is_short:
            yield line
            continue
        if _IN_BRACKETS.fullmatch(line.text):
            yield replace(line, is_above=True)
            continue
        is_first = at == 0 or lines[at - 1].is_closed or lines[at - 1].is_point
        has_text = after.is_point or (after.is_closed and len(after.text) > len(line.text))
        yield replace(line, is_above=line.leads_on or (is_first and has_text))


def _meant(plain: str, said: Mapping[FormPart, int], *, is_sentence: bool) -> FormPart | None:
    """
    The part that a heading is about, by the words `said` in it and where they stand. In a whole
    sentence, the first of tasks and profile is what it is about: "The tasks train the skills".
    """
    for part, form in MEANT.items():
        if form.fullmatch(plain):
            return part
    named = next(iter(said), None)
    if named not in {"requirements", "responsibilities", "team"} or not is_sentence:
        return named
    if (told := _told_by(plain)) or named == "team":
        return told or named
    is_of_tasks = said.get("responsibilities", len(plain)) < said.get("requirements", len(plain))
    return "responsibilities" if is_of_tasks else named


def _part_named(line: _Line, company: frozenset[str]) -> tuple[FormPart | None, bool]:
    """
    The part that a line begins, and whether it says nothing else. The words of the `company`
    can be in a heading: "Why join Acme".
    """
    words = _WORD.findall(line.plain.replace("'", " "))
    is_in_list = line.is_point and not line.is_marked
    if is_in_list or len(line.plain) > _HEADING_CHARS or not words:
        return None, False
    # A sentence says more than a heading: "We are looking for a cook with experience."
    if len(words) <= _SHORT_WORDS or not line.is_closed:
        for part, form in NAMING_PHRASES.items():
            if form.fullmatch(line.plain):
                # Some lead on with a whole sentence, or have more behind a colon.
                return part, len(words) <= _HEADING_WORDS and ":" not in line.text[:-1]
    if len(words) > (_LEADING_ON_WORDS if line.leads_on else _HEADING_WORDS):
        return None, False
    own = {word for word in words if word not in company and not OTHER_WORDS.fullmatch(word)}
    said: dict[FormPart, int] = {}
    for part, form in NAMING_WORDS.items():
        at = next((at for at, word in enumerate(words) if form.fullmatch(word)), None)
        if at is not None:
            said[part] = at
            own = {word for word in own if not form.fullmatch(word)}
    named = _meant(line.plain, said, is_sentence=bool(own))
    if not own:
        named = named or ("team" if company.intersection(words) else None)
        is_open = line.leads_on or line.text.endswith("…") or not line.is_closed
        return (named if is_open else None), True
    stands_out = line.is_above or line.leads_on or (line.text.isupper() and len(words) > 1)
    stands_out = stands_out and not line.is_point
    return (named if stands_out and len(own) <= max(2, len(words) * _OWN_WORDS) else None), False


def _voted(lines: Sequence[_Line]) -> FormPart | None:
    """What the lines below a heading are about, when at least half of them begin like it."""
    told: list[FormPart | None] = [_told_by(line.plain) for line in lines]
    found: tuple[FormPart, ...] = ("responsibilities", "requirements")
    for part in found:
        if told.count(part) >= max(_FEWEST_VOTES, len(told) / 2):
            return part
    return None


# The parts that are lists, whose lines are about the person.
_LISTS: Final = frozenset({"responsibilities", "requirements", "preferred"})


def _own_part(line: _Line, part: FormPart, company: str, *, is_listed: bool) -> FormPart:
    """
    The part of a line that says what it is about, or the one that it stands in. `company` is its
    name as it is compared, and `is_listed` whether it stands below a list of tasks or a profile.
    """
    plain = line.plain
    is_tasks = begins_task(plain)
    is_open = part not in {"conditions", "process", "other"}
    is_extra = len(plain) < _LONG_TEXT and IS_NEEDED.search(plain) is None
    is_told = part in {"summary", "team"} and len(plain) < _HEADING_CHARS
    is_unsaid = part == "summary" and not IS_TO_THE_PERSON.search(plain)
    signs: tuple[tuple[FormPart, bool, re.Pattern[str]], ...] = (
        ("other", True, IS_LEGAL),
        ("other", not line.is_point and not is_tasks, IS_ABOUT_DATA),
        ("process", is_open, IS_STEP),
        ("conditions", is_open, IS_OFFERED),
        ("requirements", part == "preferred", IS_NEEDED),
        ("preferred", part == "requirements" and is_extra, IS_EXTRA),
        ("requirements", is_told, IS_ASKED),
        ("team", is_unsaid, IS_ABOUT_COMPANY),
    )
    for its, can_be, sign in signs:
        if can_be and sign.search(plain):
            return its
    # "We build boats" below the last line of a list is no part of it, and "Acme builds boats"
    # is about the company wherever it stands.
    is_sentence = line.is_closed and len(plain) > _SMALL_HEADING_CHARS and not begins_profile(plain)
    if line.is_point or is_tasks or not is_sentence or IS_LOOKING.search(plain):
        return part
    names_company = company != "" and plain.startswith((f"{company} ", f"at {company}, we"))
    is_theirs = names_company or (is_listed and IS_OF_US.search(plain) is not None)
    return "team" if is_theirs and part in _LISTS else part


class _Sorter:
    """Goes through the lines of a posting once and says which part each one belongs to."""

    def __init__(self, lines: Sequence[_Line], employer: str) -> None:
        self.lines = lines
        self.employer = employer
        # What each line names when it is a heading, and whether it says nothing else.
        self.names = [_part_named(line, _words_of(employer)) for line in lines]
        self.part: FormPart = "summary"
        # Whether the part so far began without a heading, and whether a list stands in it.
        self.is_begun = False
        self.is_listed = False
        self.is_below_name = False

    def sorted(self) -> Iterator[tuple[FormPart, FormLine]]:
        """Each line with its part, without the headings that only name one."""
        for at, line in enumerate(self.lines):
            named, says_only_that = self.names[at]
            content = None if named and says_only_that else _WITH_CONTENT.fullmatch(line.text)
            if _TERM.fullmatch(line.text):
                yield "conditions", FormLine(line.text)
            elif content and (its := self._with_name(line, content["head"])):
                yield its, FormLine(line.text)
            elif named and not content:
                yield from self._heading(at, named, says_only_that=says_only_that)
            else:
                yield self._other(at)

    def _with_name(self, line: _Line, head: str) -> FormPart | None:
        """The part of a line that names it and goes on: "Profile: a cook"."""
        its_name = _Line(head, _plain(head), is_point=False)
        named, says_only_that = _part_named(its_name, _words_of(self.employer))
        if not named or not says_only_that:
            return None
        # "Bonus: 5%" is no plus among what they offer.
        if (named, self.part) == ("preferred", "conditions"):
            return self.part
        if len(line.text) > _WHOLE_PART and not line.is_point:
            self.part, self.is_begun, self.is_listed = named, False, False
        return named

    def _heading(
        self, at: int, named: FormPart, *, says_only_that: bool
    ) -> Iterator[tuple[FormPart, FormLine]]:
        """A heading begins a part. It is only shown when it says more than its name."""
        # "Your team" right below "What you will own" is about what they own.
        is_below = self.is_below_name and named == "team" and self.part != "summary"
        # Some list the tasks as what they look for, and the profile below another heading.
        is_twice = named == "requirements" and self._is_named(named, at + 1)
        if is_twice and not self._is_named("responsibilities"):
            named = self._voted_below(at) or named
            says_only_that = says_only_that and named == "requirements"
        if not is_below:
            self.part, self.is_begun, self.is_listed = named, False, False
        if is_below or not says_only_that:
            yield self.part, FormLine(self.lines[at].text, is_heading=True)
        self.is_below_name = says_only_that

    def _other(self, at: int) -> tuple[FormPart, FormLine]:
        """A line of the part so far, or one that begins another part without its name."""
        line = self.lines[at]
        can_vote = line.is_above and not self.is_below_name and self.part != "process"
        # What stands above others belongs to what follows it.
        begun = (self._voted_below(at) if can_vote else None) or self._begun_at(at + line.is_above)
        self.is_below_name = False
        self.is_begun = self.is_begun or begun != self.part
        is_same, self.part = begun == self.part, begun
        if line.is_above:
            return begun, FormLine(line.text, is_heading=True)
        is_list = line.is_point or (self.is_listed and is_same)
        self.is_listed = is_list and begun in _LISTS
        return _own_part(line, begun, self.employer, is_listed=self.is_listed), FormLine(line.text)

    def _is_named(self, part: FormPart, first: int = 0) -> bool:
        """Whether a heading names a part, from the `first` line on."""
        return any(named == part for named, _ in self.names[first:])

    def _voted_below(self, at: int) -> FormPart | None:
        """What the lines from a heading to the next one are about."""
        first = at + 1
        after = range(first, len(self.lines))
        ends = (then for then in after if self.lines[then].is_above or self.names[then][0])
        end = next(ends, len(self.lines))
        return _voted(self.lines[first:end])

    def _begun_at(self, at: int) -> FormPart:
        """
        The part that a line begins without a heading: tasks, or a profile after them. One line is
        enough in the introduction, and for a profile after the tasks, unless a heading comes
        later. Elsewhere two in a row have to be about it, and no heading may name it.
        """
        if self.part == "preferred" or (self.part == "requirements" and not self.is_begun):
            return self.part
        now = self.lines[at:][:2]
        told: list[FormPart | None] = [_told_by(line.plain) for line in now]
        begun = told[0] if told else None
        if begun is None or begun == self.part:
            return self.part
        is_sure = told[1:] == [begun]
        is_profile = self.part == "responsibilities" and begun == "requirements"
        is_next = self.part == "summary" or is_profile
        if is_next and (is_sure or not self._is_named(begun, at + 1)):
            return begun
        # What a team does can stand below its name, and is told in sentences.
        is_long = all(len(line.text) >= _TASK_CHARS for line in now)
        is_of_team = self.part == "team" and begun == "responsibilities" and is_long
        return begun if is_sure and (is_of_team or not self._is_named(begun)) else self.part


def _tidy(lines: Iterable[FormLine]) -> list[FormLine]:
    """
    The lines of a part without repetitions. What looked like a heading and has nothing below
    it is a line like the others, because it can be all that the posting says about something.
    """
    first: dict[str, FormLine] = {}
    for line in lines:
        first.setdefault(line.text, line)
    kept = list(first.values())
    has_lines = [not below.is_heading for below in kept[1:]] + [False]
    return [
        replace(line, is_heading=line.is_heading and is_above)
        for line, is_above in zip(kept, has_lines, strict=False)
    ]


@lru_cache(maxsize=200)
def posting_form(text: str, title: str = "", company: str = "") -> PostingForm:
    """
    A posting in its standard form, with the parts that it has. It is empty when neither tasks
    nor a profile are found: such a text is better read as it is.
    """
    lines = list(_with_places(list(_lines_of(text, title))))
    parts: PostingForm = {part: [] for part in FORM_PARTS}
    for part, line in _Sorter(lines, _plain(company)).sorted():
        parts[part].append(line)
    form: PostingForm = {part: kept for part, found in parts.items() if (kept := _tidy(found))}
    return form if form.keys() & {"responsibilities", "requirements", "preferred"} else {}
