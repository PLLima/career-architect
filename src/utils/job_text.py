"""
What the text of a job says about it, whoever reads it: the tools that it names, the fields that
it is about, and what it asks for. To read a text takes several milliseconds, which is long for a
thousand of them, so this is stored with the job. It never depends on the person who looks.
"""

from __future__ import annotations

import re
from collections import Counter
from functools import lru_cache
from typing import Final

from pydantic import BaseModel, ConfigDict
from pydantic.alias_generators import to_camel

from src.utils.job_fields import NAMED_POINTS, fields_in_text
from src.utils.job_levels import level_in_text
from src.utils.job_terms import NO_TERMS, JobTerms, terms_in
from src.utils.job_tools import tools_in
from src.utils.latex_formatting import nfkd_key

# Whoever changes what is read from a text raises it, and every stored text is read again: a new
# tool, a word of a field or of a level, or a sentence below.
FIT_VERSION: Final = 2


class TextFacts(BaseModel):
    """What a text says, with the version of the app's words that found it."""

    model_config = ConfigDict(
        alias_generator=to_camel, populate_by_name=True, frozen=True, extra="ignore"
    )

    version: int = 0
    # In the order in which the text names them.
    tools: tuple[str, ...] = ()
    # The fields that it names at all, and those that it is clearly about, the first one the most.
    fields: tuple[str, ...] = ()
    main_fields: tuple[str, ...] = ()
    is_internship: bool = False
    asks_for_phd: bool = False
    is_for_us_only: bool = False
    has_no_visa: bool = False
    # The language that it is written in, when it is not English, and those that it asks for.
    language: str = ""
    languages: tuple[str, ...] = ()
    # Where the work is done, the contract, the pay, and the like.
    terms: JobTerms = NO_TERMS


NO_TEXT: Final = TextFacts()


# What a posting asks for. Only sentences that say it clearly count.
_PHD_TEXT = re.compile(
    r"(?:pursuing|enrolled in|completing|working towards?) (?:an? |your )?"
    r"(?:[\w-]+ ){0,2}ph\.?d(?!\w)(?![^.\n]{0,60}\b(?:or|master|bachelor|ms|msc)\b)",
    re.IGNORECASE,
)
_US_ONLY = re.compile(
    r"\bITAR\b|\bU\.?S\.? (?:citizen(?:ship)?s?|persons?)\b(?! or equivalent)"
    r"|(?:active|obtain|eligib\w+ for) (?:an? )?(?:[\w/.]+ ){0,3}security clearance"
    r"(?![^.\n]{0,120}\b(?:not required|beneficial|preferred|desir\w+|(?:a|is) (?:big )?plus)\b)",
    re.IGNORECASE,
)
_NO_VISA = re.compile(
    r"(?:not|unable|cannot|can't|won't|no)\b[^.\n]{0,60}\bsponsor\w*\b(?! for an? export)"
    # An export license is about the work, and not about who may do it.
    r"|without (?:the need for |requiring )?(?:visa |employer )?sponsorship(?! for an? export)",
    re.IGNORECASE,
)
_LANGUAGES: Final = {
    "German": "german|deutsch|allemand|alemao|deutschkenntnisse",
    "Dutch": "dutch|nederlands|neerlandais",
    "Spanish": "spanish|espagnol|espanhol|espanol",
    "Italian": "italian|italien|italiano",
    "French": "french|francais|frances",
    "Portuguese": "portuguese|portugais|portugues",
    "English": "english|anglais|ingles|englisch",
    "Mandarin": "mandarin|chinese|cantonese",
    "Japanese": "japanese|japonais",
    "Korean": "korean",
    "Polish": "polish",
    "Swedish": "swedish",
    "Danish": "danish",
    "Arabic": "arabic",
    "Hebrew": "hebrew",
}
_ASKS_WELL = (
    r"fluen\w+|proficien\w+|native|mother tongue|business[ -]level|c1|c2|courante?s?|couramment|"
    r"bilingu\w+|maitrise\w*|fliessend\w*|verhandlungssicher\w*|very good|excellent|strong"
)
_ANY_LANGUAGE = re.compile(rf"\b(?:{'|'.join(_LANGUAGES.values())})\b")
_WELL = re.compile(_ASKS_WELL)
_ASKED: Final = {
    language: re.compile(
        rf"(?:{_ASKS_WELL})\b.{{0,40}}\b(?:{names})\b"
        rf"|\b(?:{names})\b.{{0,25}}\b(?:{_ASKS_WELL})\b"
    )
    for language, names in _LANGUAGES.items()
}
_NOT_NEEDED = re.compile(
    r"\b(?:plus|bonus|nice to have|advantage\w*|asset|preferred|preferably|desirable|ideally|"
    r"beneficial|atout|souhaite\w*|apprecie\w*|von vorteil|or another|other)\b"
)
# Common words of a language that no other one here has.
_COMMON_WORDS: Final = {
    "German": "und|der|die|das|mit|für|wir|sie|oder|bei|werden|deine|ihre",
    "Dutch": "het|een|van|voor|wij|je|jij|zijn|onze|naar|bij",
    "Spanish": "los|las|para|con|una|más|nuestro|trabajo|experiencia|equipo|del",
    "Italian": "gli|della|delle|che|per|sono|lavoro|esperienza|nostro|con",
    "French": "les|des|vous|nous|une|dans|pour|avec|votre|est|sur",
    "Portuguese": "você|para|com|uma|não|dos|nossa|em|experiência|trabalho|são",
    "Polish": "jest|oraz|się|dla|pracy|będzie|nas|przez",
    "Swedish": "och|att|som|för|med|vi|är|din|ett|av",
    "Danish": "og|at|til|med|vi|er|du|af|for|den",
}
_WORDS_OF: Final = {name: frozenset(words.split("|")) for name, words in _COMMON_WORDS.items()}
_ENGLISH_WORDS: Final = ("the", "and", "you", "with", "our")
_MIN_COMMON_WORDS = 25
_NOTE_CHARS = 20_000


def spoken_language(name: str) -> str:
    """The English name of a language that postings ask for, from its name in any language."""
    plain = nfkd_key(name)
    found = (
        language for language, names in _LANGUAGES.items() if re.search(rf"\b(?:{names})\b", plain)
    )
    return next(found, name.strip())


def _written_in(text: str) -> str:
    """The language of a text other than English, or nothing."""
    words = Counter(re.findall(r"[^\W\d_]+", text.lower()))
    if words.total() < _MIN_COMMON_WORDS * 3:
        return ""
    counts = {
        language: sum(words[word] for word in common) for language, common in _WORDS_OF.items()
    }
    language = max(counts, key=counts.__getitem__)
    is_english = sum(words[word] for word in _ENGLISH_WORDS)
    return language if counts[language] > max(_MIN_COMMON_WORDS, 2 * is_english) else ""


def _languages_asked(text: str) -> list[str]:
    """The languages that a posting asks to speak well, in a sentence that says so."""
    asked: dict[str, None] = {}
    for sentence in re.split(r"[.\n;•]", nfkd_key(text)):
        is_about_it = _ANY_LANGUAGE.search(sentence) and _WELL.search(sentence)
        if not is_about_it or _NOT_NEEDED.search(sentence):
            continue
        for language, form in _ASKED.items():
            if language not in asked and form.search(sentence):
                asked[language] = None
    return list(asked)


# A job is judged first and stored then, and both need them.
@lru_cache(maxsize=64)
def read_facts(text: str) -> TextFacts:
    """Everything that a text says about a job."""
    part = text[:_NOTE_CHARS]
    small = part.lower()

    def says(form: re.Pattern[str], *signs: str) -> bool:
        """Whether the text says something, which it cannot without one of the signs."""
        return any(sign in small for sign in signs) and form.search(part) is not None

    return TextFacts(
        version=FIT_VERSION,
        tools=tools_in(text),
        fields=fields_in_text(text, NAMED_POINTS),
        main_fields=fields_in_text(text),
        is_internship=level_in_text(("unclear",), text) == ("internship",),
        asks_for_phd=says(_PHD_TEXT, "phd", "ph.d"),
        is_for_us_only=says(_US_ONLY, "itar", "citizen", "s person", "s. person", "clearance"),
        has_no_visa=says(_NO_VISA, "sponsor"),
        language=_written_in(part),
        languages=tuple(_languages_asked(part)),
        terms=terms_in(part),
    )
