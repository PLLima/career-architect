"""
How well a job fits a person, without asking a model: a number that can be worked out again by
hand, from the field of the work and from how many of the named tools the Career Database proves.
Whether a job is shown at all is another question (`job_wishes.py`).

The match of an application (`match_check.py`) reads every line of a posting with a model. This
one is for hundreds of jobs, costs nothing, and gives only a first idea.
"""

from __future__ import annotations

import re
from collections.abc import Collection, Sequence
from dataclasses import dataclass, field
from typing import Final, Literal

from src.utils.job_text import TextFacts
from src.utils.job_tools import tools_in
from src.utils.job_wishes import Judgment
from src.utils.match_score import MatchLevel, level_of

_FIELD_SHARE: Final = 50
_SKILLS_SHARE: Final = 50
# With fewer tools in a text, their share would say more than the text does.
MIN_TOOLS: Final = 3
# A job whose text names too few tools, or was not read, has little to prove that it fits.
_MOST_WITHOUT_TOOLS: Final = 70
_NO_WISH: Final = (
    "The field of work does not count, because your Career Database has no active focus area, "
    "and you chose no field in the Job Digest."
)

# What the title of a job asks for that a number cannot weigh, because it can rule a person out.
_PHD_TITLE = re.compile(r"\b(?:ph\.?d|doctora(?:te|l)|postdoc)", re.IGNORECASE)
_BELOW_PHD = re.compile(
    r"\b(?:b\.?sc?|m\.?sc?|m[12]|bachelor|master|undergrad\w*|bac ?\+ ?[3-5])\b",
    re.IGNORECASE,
)
_HIGH_SCHOOL = re.compile(r"\bhigh[ -]school (?:intern\w*|students?|program\w*)", re.IGNORECASE)


def notes_on(
    title: str, says: TextFacts, *, spoken: Collection[str], has_doctorate: bool
) -> list[str]:
    """
    What can rule somebody out, in sentences. `spoken` are the languages they speak, by their
    English names; without any, nothing is said about languages.
    """
    notes = []
    asks_for_phd = _PHD_TITLE.search(title) and not _BELOW_PHD.search(title)
    if not has_doctorate and (asks_for_phd or says.asks_for_phd):
        notes.append("Asks for a PhD, or for studies that lead to one.")
    if _HIGH_SCHOOL.search(title):
        notes.append("Is for high-school students.")
    if says.is_for_us_only:
        notes.append("Asks for US citizenship, permanent residence or a security clearance.")
    elif says.has_no_visa:
        notes.append("Does not sponsor a work visa.")
    if not spoken:
        return notes
    if says.language and says.language not in spoken:
        notes.append(f"The job posting is in {says.language}.")
    asked = [name for name in says.languages if name not in spoken and name != says.language]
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


def _field_part(judged: Judgment, share: int, *, has_wish: bool) -> FitPart:
    if not has_wish:
        return FitPart("field", None, 0, reason=_NO_WISH)
    if judged.is_in_title:
        reason = "The title names it." if judged.fields else "The title has one of your own words."
        return FitPart("field", 100, share, judged.fields, reason=reason)
    if judged.fields:
        return FitPart("field", 50, share, judged.fields, reason="Only the text is about it.")
    if judged.left_out == "field":
        return FitPart("field", 0, share, reason="It is in none of the fields that you look for.")
    return FitPart("field", 0, share, reason="Its field of work is not known yet.")


def count_fit(
    judged: Judgment, tools: Sequence[str], proven: Collection[str], *, has_wish: bool = True
) -> Fit:
    """
    The number for a job, from its field and from the tools that its text names. Without a wish
    for some field, only the tools count.
    """
    met = tuple(tool for tool in tools if tool in proven)
    missing = tuple(tool for tool in tools if tool not in proven)
    if len(tools) < MIN_TOOLS:
        part = _field_part(judged, 100, has_wish=has_wish)
        reason = "The text names too few tools and methods to count them."
        score = min(part.percent or 0, _MOST_WITHOUT_TOOLS)
        return Fit(
            score,
            level_of(score),
            (part, FitPart("skills", None, 0, met, missing, reason)),
        )
    percent = (200 * len(met) + len(tools)) // (2 * len(tools))
    parts = (
        _field_part(judged, _FIELD_SHARE, has_wish=has_wish),
        FitPart("skills", percent, _SKILLS_SHARE if has_wish else 100, met, missing),
    )
    score = (sum(part.share * (part.percent or 0) for part in parts) + 50) // 100
    return Fit(score, level_of(score), parts)


def tools_named(
    title: str, says: TextFacts, skills: tuple[str, ...], more: Sequence[str] = ()
) -> tuple[str, ...]:
    """
    The tools and methods that a job names in its title or text. `more` are the skills of the
    person that its text names, and that the app does not know.
    """
    return tuple(dict.fromkeys((*tools_in(title, skills), *says.tools, *more)))
