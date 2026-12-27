"""Checks that text written by a model only states what its sources say."""

from __future__ import annotations

import re
from collections.abc import Iterator

# Standalone numbers only: "3D" or "C99" name a thing, not a quantity.
_NUMBER_RE = re.compile(r"(?<![\w.,])\d+(?:[.,]\d+)*(?!\w)")
_ANY_NUMBER_RE = re.compile(r"\d+(?:[.,]\d+)*")
# "10 000" is one number in French.
_SPACED_THOUSANDS_RE = re.compile(r"(?<=\d)[ \u00a0\u202f](?=\d{3}(?!\d))")


def _digits(number: str) -> str:
    """The digits alone, so "40.82" equals "40,82" and "10,000" equals "10 000"."""
    return re.sub(r"\D", "", number)


def unsourced_numbers(text: str, source: str) -> list[str]:
    """The distinct numbers of `text` that `source` never mentions, in any notation."""
    known = {
        _digits(number)
        for variant in (source, _SPACED_THOUSANDS_RE.sub("", source))
        for number in _ANY_NUMBER_RE.findall(variant)
    }
    found = _NUMBER_RE.findall(_SPACED_THOUSANDS_RE.sub("", text))
    return [number for number in dict.fromkeys(found) if _digits(number) not in known]


def same_numbers(text: str, translation: str) -> bool:
    """Whether two versions of a text give the same numbers, each in its own notation."""
    return set(_numbers(text)) == set(_numbers(translation))


_WORD_RE = re.compile(r"[^\W_]+[+#]*")
_SENTENCE_END = (".", "?", "!")

# Words that make a role or a result sound bigger, in the three languages.
_BIGGER_CLAIMS = frozenset(
    (
        *("led", "lead", "leading", "owned", "spearheaded", "headed", "managed", "directed"),
        *("founded", "pioneered", "independent", "independently", "alone", "senior", "expert"),
        *("extensive", "dirigé", "piloté", "géré", "encadré", "fondé", "seul", "seule", "experte"),
        *("liderei", "gerenciei", "coordenei", "dirigi", "fundei", "sozinho", "sozinha"),
        "especialista",
    )
)
# Work that was shared: "co-developed", "in a 2-person team".
_SHARED_WORK = frozenset(("co", "team", "équipe", "equipe"))
# What turns a sentence around, so that leaving it out says the opposite.
_LIMITS = frozenset(
    (
        *("not", "no", "never", "without", "except", "nearly", "almost", "partly"),
        *("ne", "pas", "sans", "jamais", "sauf", "presque", "não", "sem", "nunca", "quase"),
    )
)
# "Brazil" is the root of "Brazilian", but "Java" is not that of "JavaScript".
_SHORTEST_ROOT = 5
# Shorter words ("with", "avec", "pour") join facts and state none.
_LONGEST_JOINING_WORD = 4


def _numbers(text: str) -> list[str]:
    """The distinct numbers of a text in the order they first appear, without notation."""
    found = _NUMBER_RE.findall(_SPACED_THOUSANDS_RE.sub("", text))
    return list(dict.fromkeys(_digits(number) for number in found))


def _stem(word: str) -> str:
    """ "Finalist" and "finalists" are the same word."""
    return word.lower().removesuffix("s")


def named_in(text: str) -> Iterator[re.Match[str]]:
    """Words with a capital letter or a digit, but not a sentence's capital or a plain number."""
    for match in _WORD_RE.finditer(text):
        word = match.group()
        before = text[: match.start()].rstrip(" \n\t\"'“‘«(*_")
        starts_sentence = not before or before.endswith(_SENTENCE_END)
        if word.isdigit() or word == "I":
            continue
        if any(ch.isupper() or ch.isdigit() for ch in (word[1:] if starts_sentence else word)):
            yield match


def _names(text: str) -> list[str]:
    return [match.group() for match in named_in(text)]


def _tools(text: str) -> list[str]:
    """Names such as XGBoost or LightGBM (not "UAVs"), in the order they first appear."""
    return list(
        dict.fromkeys(
            word
            for word in _WORD_RE.findall(text)
            if all(
                (
                    word[0].isupper(),
                    any(ch.isupper() for ch in word[1:]),
                    sum(ch.islower() for ch in word) > 1,
                )
            )
        )
    )


def words_of(text: str) -> set[str]:
    """Every word of a text, in one form."""
    return {_stem(word) for word in _WORD_RE.findall(text)}


def is_named_in(name: str, words: set[str]) -> bool:
    """Whether a name is one of these words, or built from one ("Brazilian" from "Brazil")."""
    stem = _stem(name)
    return stem in words or any(
        len(word) >= _SHORTEST_ROOT and len(stem) >= _SHORTEST_ROOT and stem.startswith(word)
        for word in words
    )


def bigger_claims_in(text: str) -> list[str]:
    """The words of a text that make a role sound bigger ("led", "expert")."""
    return [word for word in _WORD_RE.findall(text) if word.lower() in _BIGGER_CLAIMS]


def changed_fact(original: str, edited: str) -> str:
    """
    What an edit of a text's wording did to its facts: "" when every number, date and
    name is still there, nothing new came in, and each result keeps its tool.
    """
    # One check after another, and the first that fails gives the answer.
    # pylint: disable=too-many-return-statements
    before, after = words_of(original), words_of(edited)
    if _numbers(original) != _numbers(edited):
        return "changed a number"
    if any(_stem(name) not in after for name in _names(original)):
        return "dropped a name"
    if any(_stem(name) not in before for name in _names(edited)):
        return "added a name"
    if _tools(original) != _tools(edited):
        return "moved a tool"
    if {_stem(word) for word in _BIGGER_CLAIMS} & (after - before):
        return "made a claim bigger"
    if _SHARED_WORK & (before - after):
        return "dropped a team"
    return ""


def _facts_in_order(text: str, names: set[str]) -> list[str]:
    """The numbers of a text and these names, as they follow one another."""
    joined = _SPACED_THOUSANDS_RE.sub("", text)
    found = [(match.start(), _digits(match.group())) for match in _NUMBER_RE.finditer(joined)]
    found += [
        (match.start(), stem)
        for match in _WORD_RE.finditer(joined)
        if (stem := _stem(match.group())) in names
    ]
    return [fact for _, fact in sorted(found)]


def _numbers_in_context(text: str) -> set[tuple[str, str]]:
    """Each number with the word before it: "to 3 ms" is not "by 3 ms"."""
    joined = _SPACED_THOUSANDS_RE.sub("", text)
    words = {match.end(): match.group().lower() for match in _WORD_RE.finditer(joined)}
    found = set()
    for number in _NUMBER_RE.finditer(joined):
        before = max((end for end in words if end <= number.start()), default=0)
        found.add((words.get(before, ""), _digits(number.group())))
    return found


def shortening_problem(original: str, shortened: str) -> str:
    """
    Why a shortened text cannot stand for the original: "" when it is shorter, uses only its
    words, and gives the numbers and names it keeps in the same row, so that no result ends
    up with another tool.
    """
    before, after = words_of(original), words_of(shortened)
    names = {_stem(name) for name in (*_names(original), *_names(shortened))}
    facts, kept = _facts_in_order(original, names), _facts_in_order(shortened, names)
    rows = [facts[start:start + len(kept)] for start in range(len(facts) - len(kept) + 1)]
    problems = {
        "is not shorter": len(shortened) >= len(original),
        "added a word": any(
            len(word) > _LONGEST_JOINING_WORD and word not in before for word in after
        ),
        "added a number": bool(unsourced_numbers(shortened, original)),
        "changed a claim": bool(
            {_stem(word) for word in _BIGGER_CLAIMS | _LIMITS} & (after - before)
        ),
        "dropped a limit": bool((_SHARED_WORK | _LIMITS) & (before - after)),
        "changed what a number says": (
            not _numbers_in_context(shortened) <= _numbers_in_context(original)
        ),
        "changed the order of its facts": kept not in rows,
    }
    return next((problem for problem, is_there in problems.items() if is_there), "")
