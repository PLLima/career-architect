"""
Checks that a resume's summary claims nothing that the person never did.

A posting says what an employer wants. A summary may repeat it for what the person looks
for ("seeking a six-month internship at Acme from July 2027"), and never for what the person
is or did: there, only the Career Database counts.
"""

from __future__ import annotations

import re
from collections.abc import Iterator
from dataclasses import dataclass

from src.utils.clarification_detector import MONTH_PATTERN
from src.utils.fact_checks import (
    bigger_claims_in,
    is_named_in,
    named_in,
    unsourced_numbers,
    words_of,
)
from src.utils.latex_formatting import nfkd_key

# What opens the part of a sentence that says what the person looks for, and what ends it.
_WISHES = {
    "en": (
        r"seek\w*|look(?:s|ing)? for|available|availability|start(?:s|ing)?|target(?:s|ing)|"
        r"aim(?:s|ing)?|aspiring|eager|keen|ready to|motivated|interested|appl(?:y|ying)|"
        r"join(?:ing)?|to contribute|open to|"
        r"for (?:an?|the) (?:[\w-]+ ){0,4}(?:internship|position|role|job|placement)"
    ),
    "fr": (
        r"recherch\w*|cherch\w*|disponib\w*|souhait\w*|vis(?:e|ant)|désir\w*|candidat\w*|"
        r"motivée?|intéressée?|rejoindre|contribuer|à partir d\w*|dès|"
        r"pour une? (?:[\w'’-]+ ){0,3}(?:stage|alternance|césure|poste)"
    ),
    "pt-br": (
        r"busc\w*|procur\w*|dispon\w*|desej\w*|interessad\w*|candidat\w*|integrar|"
        r"contribuir|a partir d\w*|início|para uma? (?:[\w-]+ ){0,3}(?:estágio|vaga|posição)"
    ),
}
_DEEDS = {
    "en": (
        r"experience[ds]?|skilled|skills|proven|background|track record|bring\w*|having|built|"
        r"develop(?:ed|s)?|designed|deliver(?:ed|s)|worked|led|expertise|proficien\w*|who|after|"
        r"already|knows?|knowledge|master\w*|familiar\w*|"
        r"with(?=[^.;]{0,80}\b(?:skills|experience|expertise|background|knowledge)\b)"
    ),
    "fr": (
        r"expérience\w*|expériment\w*|compéten\w*|maîtris\w*|fort d\w*|forte d\w*|ayant|"
        r"développé\w*|développe|conçu\w*|conçoit|réalisé\w*|parcours|bagage|après|qui|"
        r"spécialis\w*|"
        r"avec(?=[^.;]{0,80}\b(?:expérience|compétences|maîtrise|connaissances?)\b)"
    ),
    "pt-br": (
        r"experiência\w*|experiente|competên\w*|domín\w*|domin\w*|tendo|desenvolv\w*|projetei|"
        r"projetou|implement\w*|formação|especiali\w*|após|conhecimento\w*|"
        r"com(?=[^.;]{0,80}\b(?:experiência|competências|domínio|conhecimentos?)\b)"
    ),
}
_YEARS = r"\s*\+?\s*(?:-\s*)?(?:years?|ans|années?|anos?)\b"
_EXPERIENCE = r"(?:experience|expérience|experiência)"
_YEARS_OF_EXPERIENCE_RE = re.compile(
    rf"(?P<before>\d+){_YEARS}[^.;]{{0,25}}?{_EXPERIENCE}"
    rf"|{_EXPERIENCE}[^.;\d]{{0,25}}(?P<after>\d+){_YEARS}",
    re.IGNORECASE,
)
_NUMBER_RE = re.compile(r"(?<![\w.,])\d+(?:[.,]\d+)*")
_SENTENCE_RE = re.compile(r"(?<=[.!?;])\s+")
_ACRONYM_RE = re.compile(r"[A-Z]{2,5}")
# The first letters that tell the months apart, in the three languages, accents aside.
_MONTHS = {
    first_letters: number
    for number, names in enumerate(
        (
            *("jan", "feb fev", "mar", "apr avr abr", "may mai", "jun", "jul jui", "aug aou ago"),
            *("sep set", "oct out", "nov", "dec dez"),
        ),
        start=1,
    )
    for first_letters in names.split()
}
_MONTH_RE = re.compile(rf"\b{MONTH_PATTERN}(?!\w)", re.IGNORECASE)
# "may start", "sur mars" and "set up" are no months without a year or another month.
_DATED_MONTH_RE = re.compile(
    rf"\b(?P<month>{MONTH_PATTERN})(?!\w)(?=\s+(?:de\s+)?(?:19|20)\d{{2}}\b"
    rf"|\s*(?:or|ou|and|et|e|/|to|à|a|-{{1,2}}|–)\s*{MONTH_PATTERN}(?!\w))",
    re.IGNORECASE,
)
_NUMERIC_MONTH_RE = re.compile(
    r"\b(?:19|20)\d{2}-(?P<iso>\d{2})\b|\b(?:\d{1,2}/)?(?P<short>\d{1,2})/(?:19|20)\d{2}\b"
)


_FIRST_WORD_RE = re.compile(r"[^\W_]+[+#]*")
_LIST_MARKS = " \t-*•–·>#"


def _month_number(name: str) -> int:
    key = nfkd_key(name)
    return 6 if key.startswith("juin") else _MONTHS[key[:3]]


def _months_in(text: str) -> set[int]:
    """The months a text names, in words or in a date."""
    numeric = (match["iso"] or match["short"] for match in _NUMERIC_MONTH_RE.finditer(text))
    return {_month_number(match.group()) for match in _MONTH_RE.finditer(text)} | set(
        map(int, numeric)
    )


@dataclass(frozen=True)
class FactSources:
    """Whose facts a text may state: the person's `own`, and what is `asked` for."""

    own: str
    asked: str = ""
    language: str = "en"

    def _is_own_name(self, name: str, own_words: set[str]) -> bool:
        if is_named_in(name, own_words):
            return True
        # "ML" stands for the "Machine Learning" of the database.
        letters = name.removesuffix("s")
        if not _ACRONYM_RE.fullmatch(letters):
            return False
        initials = r"[\s-]+(?:\w{1,3}[\s-]+)?".join(rf"{letter}\w+" for letter in letters)
        return re.search(rf"\b{initials}", self.own, re.IGNORECASE) is not None

    def _wishes(self, sentence: str) -> set[int]:
        """The places in a sentence that say what the person looks for."""
        language = self.language if self.language in _WISHES else "en"
        turns = re.finditer(
            rf"\b(?:(?P<wish>{_WISHES[language]})|(?P<deed>{_DEEDS[language]}))(?!\w)",
            sentence,
            re.IGNORECASE,
        )
        places: set[int] = set()
        is_wish, since = False, 0
        for turn in [*turns, None]:
            until = turn.start() if turn else len(sentence)
            if is_wish:
                places.update(range(since, until))
            if turn:
                is_wish, since = bool(turn["wish"]), until
        return places

    def _asked_name_first(self, sentence: str) -> tuple[int, str] | None:
        """
        The first word of a sentence when the posting has it as a name. Its capital alone does
        not tell "Rust engineer" from "Careful engineer".
        """
        first = _FIRST_WORD_RE.search(sentence)
        lines = (line.lstrip(_LIST_MARKS) for line in self.asked.splitlines())
        names = {match.group().lower() for line in lines for match in named_in(line)}
        return (first.start(), first.group()) if first and first.group().lower() in names else None

    def _unsupported_in(self, sentence: str) -> Iterator[str]:
        wishes = self._wishes(sentence)
        own_words, asked_words = words_of(self.own), words_of(self.asked)
        for match in _NUMBER_RE.finditer(sentence):
            sources = [self.own, self.asked] if match.start() in wishes else [self.own]
            if unsourced_numbers(match.group(), "\n".join(sources)):
                yield match.group()
        for match in _DATED_MONTH_RE.finditer(sentence):
            # The person's past has every month in it: a start date is the one that is asked.
            asked_months = _months_in(self.asked) if match.start() in wishes else set()
            if _month_number(match["month"]) not in (asked_months or _months_in(self.own)):
                yield match["month"]
        claims = [
            (match.start(), match.group(), self._is_own_name(match.group(), own_words))
            for match in named_in(sentence)
            if not _MONTH_RE.fullmatch(match.group())
            # "100+" is a number, checked above.
            if not match.group().rstrip("+").isdigit()
        ]
        if first := self._asked_name_first(sentence):
            claims.append((*first, self._is_own_name(first[1], own_words)))
        claims += [
            (sentence.index(word), word, is_named_in(word, own_words))
            for word in bigger_claims_in(sentence)
        ]
        for position, claim, is_own in claims:
            if not is_own and not (position in wishes and is_named_in(claim, asked_words)):
                yield claim
        for match in _YEARS_OF_EXPERIENCE_RE.finditer(sentence):
            years = match["before"] or match["after"]
            if not re.search(rf"\b{years}{_YEARS}", self.own, re.IGNORECASE):
                yield match.group()

    def unsupported(self, text: str) -> str:
        """The first claim of a text without a source; empty when each has one."""
        sentences = _SENTENCE_RE.split(text)
        return next((claim for part in sentences for claim in self._unsupported_in(part)), "")

    def supported_part(self, text: str) -> str:
        """The sentences of a text whose claims all have a source."""
        return " ".join(part for part in _SENTENCE_RE.split(text) if not self.unsupported(part))
