"""
Which of the jobs that were found fit a person, and how well, without asking a model.

Two questions are kept apart. Whether a job is shown at all is decided by what somebody looks
for: the level, the field, the country and their own words. It says why a job is left out, so
that nothing disappears without a word. How well it fits is a number that can be worked out
again by hand: the field of the work, and how many of the named tools the Career Database proves.

The match of an application (`match_check.py`) reads every line of a posting with a model. This
one is for hundreds of jobs, costs nothing, and gives only a first idea.
"""

from __future__ import annotations

import re
from collections import Counter
from collections.abc import Collection, Sequence
from dataclasses import dataclass, field, replace
from typing import Final, Literal

from src.utils.job_fields import CLEAR_HITS, FIELDS, fields_in, fields_in_text
from src.utils.job_levels import JobLevel, level_in_text, levels_of
from src.utils.job_places import countries_of, is_remote
from src.utils.job_tools import tools_in
from src.utils.latex_formatting import nfkd_key
from src.utils.match_score import MatchLevel, level_of

# Whoever changes how a job is judged or counted raises it.
FIT_VERSION: Final = 1
_FIELD_SHARE: Final = 50
_SKILLS_SHARE: Final = 50
# With fewer tools in a text, their share would say more than the text does.
MIN_TOOLS: Final = 3
# A job whose text names too few tools, or was not read, has little to prove that it fits.
_MOST_WITHOUT_TOOLS: Final = 70

LeftOutReason = Literal["level", "field", "word", "country"]


@dataclass(frozen=True)
class Wanted:
    """What somebody looks for."""

    # Keys of `FIELDS`, and the words of the focus areas that are none of them.
    fields: frozenset[str]
    levels: frozenset[JobLevel]
    own_fields: Sequence[tuple[str, Collection[str]]] = ()
    # English names; none is everywhere.
    countries: frozenset[str] = frozenset()
    also: tuple[str, ...] = ()
    never: tuple[str, ...] = ()


@dataclass(frozen=True)
class SeenJob:
    """What a list says about a job, and its page once that was read."""

    title: str
    contract: str = ""
    department: str = ""
    places: tuple[str, ...] = ()
    workplace: str = ""
    text: str = ""


@dataclass(frozen=True)
class Judgment:
    """Whether a job is shown, and what is known about it."""

    levels: tuple[JobLevel, ...]
    countries: tuple[str, ...]
    # The names of the wanted fields that it is in, and whether its title says so.
    fields: tuple[str, ...] = ()
    is_in_title: bool = False
    # Why it is left out; empty when it is shown.
    left_out: LeftOutReason | Literal[""] = ""
    # Only its text can tell, and that was not read yet.
    needs_text: bool = False


def _has_word(words: Collection[str], title: str) -> bool:
    plain = nfkd_key(title)
    return any(re.search(rf"(?<!\w){re.escape(nfkd_key(word))}(?!\w)", plain) for word in words)


def _names_of(keys: Collection[str], wanted: Wanted, title: str) -> tuple[str, ...]:
    """The wanted fields among these, by name, with the own ones that a title names."""
    own = [name for name, words in wanted.own_fields if _has_word(words, title)]
    known = (one.name for key, one in FIELDS.items() if key in keys and key in wanted.fields)
    return (*known, *own)


def _reason_to_leave_out(
    job: SeenJob, wanted: Wanted, levels: tuple[JobLevel, ...], countries: tuple[str, ...]
) -> LeftOutReason | Literal[""]:
    """Why a job is not looked for, whatever its field is."""
    if "unclear" not in levels and wanted.levels.isdisjoint(levels):
        return "level"
    if _has_word(wanted.never, job.title):
        return "word"
    is_elsewhere = countries and wanted.countries and wanted.countries.isdisjoint(countries)
    return "country" if is_elsewhere and not is_remote(job.places, job.workplace) else ""


def judge(job: SeenJob, wanted: Wanted) -> Judgment:
    """Whether a job is what somebody looks for. Without a clear answer, it is not left out."""
    levels = level_in_text(levels_of(job.title, job.contract, job.department), job.text)
    known = Judgment(levels, countries_of(job.places))
    if reason := _reason_to_leave_out(job, wanted, levels, known.countries):
        return replace(known, left_out=reason)
    named = fields_in(job.title)
    names = _names_of(named.fields, wanted, job.title)
    if names or _has_word(wanted.also, job.title):
        return replace(known, fields=names, is_in_title=True)
    if not named.says_nothing:
        return replace(known, left_out="field")
    by_department = _names_of(fields_in(job.department).fields, wanted, job.department)
    if not job.text:
        return replace(known, fields=by_department, needs_text=not by_department)
    # In doubt, a job of the right level is shown.
    least = CLEAR_HITS if "unclear" in levels else 1
    names = _names_of(fields_in_text(job.text, least), wanted, "") or by_department
    return replace(known, fields=names, left_out="" if names else "field")


# What a posting asks for that a number cannot weigh, because it can rule a person out. Only
# sentences that say it clearly count.
_PHD_TITLE = re.compile(r"\b(?:ph\.?d|doctora(?:te|l)|postdoc)", re.IGNORECASE)
_BELOW_PHD = re.compile(
    r"\b(?:b\.?sc?|m\.?sc?|m[12]|bachelor|master|undergrad\w*|bac ?\+ ?[3-5])\b",
    re.IGNORECASE,
)
_PHD_TEXT = re.compile(
    r"(?:pursuing|enrolled in|completing|working towards?) (?:an? |your )?"
    r"(?:[\w-]+ ){0,2}ph\.?d(?!\w)(?![^.\n]{0,60}\b(?:or|master|bachelor|ms|msc)\b)",
    re.IGNORECASE,
)
_US_ONLY = re.compile(
    r"\bITAR\b|\bU\.?S\.? (?:citizen(?:ship)?s?|persons?)\b(?! or equivalent)"
    r"|(?:active|obtain|eligib\w+ for) (?:an? )?(?:[\w/.]+ ){0,3}security clearance",
    re.IGNORECASE,
)
_NO_VISA = re.compile(
    r"(?:not|unable|cannot|can't|won't|no)\b[^.\n]{0,60}\b(?:sponsor\w*)\b[^.\n]{0,40}"
    r"|without (?:the need for |requiring )?(?:visa |employer )?sponsorship",
    re.IGNORECASE,
)
_HIGH_SCHOOL = re.compile(r"\bhigh[ -]school (?:intern\w*|students?|program\w*)", re.IGNORECASE)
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
        if not _ANY_LANGUAGE.search(sentence) or _NOT_NEEDED.search(sentence):
            continue
        for language, names in _LANGUAGES.items():
            near = (
                rf"(?:{_ASKS_WELL})\b.{{0,40}}\b(?:{names})\b"
                rf"|\b(?:{names})\b.{{0,25}}\b(?:{_ASKS_WELL})\b"
            )
            if language not in asked and re.search(near, sentence):
                asked[language] = None
    return list(asked)


def notes_on(title: str, text: str, *, spoken: Collection[str], has_doctorate: bool) -> list[str]:
    """
    What can rule somebody out, in sentences. `spoken` are the languages they speak, by their
    English names; without any, nothing is said about languages.
    """
    part = text[:_NOTE_CHARS]
    small = part.lower()

    def says(form: re.Pattern[str], *signs: str) -> bool:
        """Whether a text says something, which it cannot without one of the signs."""
        return any(sign in small for sign in signs) and form.search(part) is not None

    notes = []
    asks_for_phd = _PHD_TITLE.search(title) and not _BELOW_PHD.search(title)
    if not has_doctorate and (asks_for_phd or says(_PHD_TEXT, "phd", "ph.d")):
        notes.append("Asks for a PhD, or for studies that lead to one.")
    if _HIGH_SCHOOL.search(title):
        notes.append("Is for high-school students.")
    if says(_US_ONLY, "itar", "citizen", "s person", "s. person", "clearance"):
        notes.append("Asks for US citizenship, permanent residence or a security clearance.")
    elif says(_NO_VISA, "sponsor"):
        notes.append("Does not sponsor a work visa.")
    language = _written_in(part)
    asked = [name for name in _languages_asked(part) if spoken and name not in spoken]
    if spoken and language and language not in spoken:
        notes.append(f"The job posting is in {language}.")
        asked = [name for name in asked if name != language]
    if asked:
        notes.append(f"Asks for {' and '.join(asked[:2])}.")
    return notes


@dataclass(frozen=True)
class FitPart:
    """One part of the number, as it can be worked out again."""

    name: Literal["field", "skills"]
    # `None` when it does not count.
    percent: int | None
    share: int
    met: tuple[str, ...] = ()
    missing: tuple[str, ...] = ()
    reason: str = ""


@dataclass(frozen=True)
class Fit:
    """How well a job fits, from 0 to 100, and why."""

    score: int
    level: MatchLevel
    parts: tuple[FitPart, ...] = field(default=())


def _field_part(judged: Judgment, share: int) -> FitPart:
    if judged.is_in_title:
        reason = "The title names it." if judged.fields else "The title has one of your own words."
        return FitPart("field", 100, share, judged.fields, reason=reason)
    if judged.fields:
        return FitPart("field", 50, share, judged.fields, reason="Only the text is about it.")
    return FitPart("field", 0, share, reason="Its field of work is not known yet.")


def count_fit(judged: Judgment, tools: Sequence[str], proven: Collection[str]) -> Fit:
    """The number for a job, from its field and from the tools that its text names."""
    met = tuple(tool for tool in tools if tool in proven)
    missing = tuple(tool for tool in tools if tool not in proven)
    if len(tools) < MIN_TOOLS:
        part = _field_part(judged, 100)
        reason = "The text names too few tools and methods to count them."
        score = min(part.percent or 0, _MOST_WITHOUT_TOOLS)
        return Fit(
            score,
            level_of(score),
            (part, FitPart("skills", None, 0, met, missing, reason)),
        )
    percent = (200 * len(met) + len(tools)) // (2 * len(tools))
    parts = (
        _field_part(judged, _FIELD_SHARE),
        FitPart("skills", percent, _SKILLS_SHARE, met, missing),
    )
    score = (sum(part.share * (part.percent or 0) for part in parts) + 50) // 100
    return Fit(score, level_of(score), parts)


def tools_named(job: SeenJob, skills: tuple[str, ...]) -> tuple[str, ...]:
    """The tools and methods that a job names in its title or text."""
    return tools_in(f"{job.title}\n{job.text}", skills)
