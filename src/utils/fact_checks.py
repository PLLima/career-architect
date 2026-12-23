"""Checks that text written by a model only states what its sources say."""

from __future__ import annotations

import re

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


def _numbers(text: str) -> list[str]:
    """The distinct numbers of a text in the order they first appear, without notation."""
    found = _NUMBER_RE.findall(_SPACED_THOUSANDS_RE.sub("", text))
    return list(dict.fromkeys(_digits(number) for number in found))


def _stem(word: str) -> str:
    """ "Finalist" and "finalists" are the same word."""
    return word.lower().removesuffix("s")


def _names(text: str) -> list[str]:
    """Words with a capital letter or a digit, but not a sentence's capital or a plain number."""
    names = []
    for match in _WORD_RE.finditer(text):
        word = match.group()
        before = text[: match.start()].rstrip(" \n\t\"'“‘«(")
        starts_sentence = not before or before.endswith(_SENTENCE_END)
        if word.isdigit() or word == "I":
            continue
        if any(ch.isupper() or ch.isdigit() for ch in (word[1:] if starts_sentence else word)):
            names.append(word)
    return names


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


def _words_of(text: str) -> set[str]:
    return {_stem(word) for word in _WORD_RE.findall(text)}


def changed_fact(original: str, edited: str) -> str:
    """
    What an edit of a text's wording did to its facts: "" when every number, date and
    name is still there, nothing new came in, and each result keeps its tool.
    """
    before, after = _words_of(original), _words_of(edited)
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
