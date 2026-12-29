"""
The number of a match: how much of what a job posting asks for the Career Database proves. It
says nothing about the chance of being hired.

A model compares (`match_check.py`), and Python counts here, from the verdicts alone. Two parts
make the number: what the posting asks for, and whether the work itself is in one of the
person's focus areas. The conditions stay out of it, because one that does not fit can rule a
job out, which an average would hide.

The weights, the limits and the words of the result are all here. Whoever changes one of them,
or what is compared, raises `METHOD_VERSION`: scores of two methods are never compared.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from typing import Final, Literal

LineKind = Literal["required", "preferred", "tool", "duty", "team", "condition"]
Verdict = Literal["met", "partly", "missing", "only_you", "not_about_the_work", "not_compared"]
MatchPartName = Literal["asked", "work"]
MatchLevel = Literal["strong", "good", "partial", "weak"]

METHOD_VERSION: Final = 1


@dataclass(frozen=True)
class _PartRule:
    """How much a part counts, in percent, and how many points each of its lines can give."""

    share: int
    points: Mapping[str, int]


PART_RULES: Final[Mapping[MatchPartName, _PartRule]] = {
    "asked": _PartRule(70, {"required": 2, "preferred": 1, "tool": 1}),
    "work": _PartRule(30, {"duty": 2, "team": 1}),
}
# In halves of a line's points. The other verdicts do not count.
_HALVES: Final[Mapping[str, int]] = {"met": 2, "partly": 1, "missing": 0}
# With fewer lines that count in what is asked for, a number would say more than the posting.
MIN_COUNTED: Final = 3
_LEVELS: Final[tuple[tuple[int, MatchLevel], ...]] = (
    (80, "strong"), (60, "good"), (40, "partial"), (0, "weak"),
)  # fmt: skip


@dataclass(frozen=True)
class CountedPart:
    """One part of the number, as it can be worked out again with a calculator."""

    name: MatchPartName
    points: float
    max_points: int
    # `None` when nothing in it counts, or when there is no number at all.
    percent: int | None
    # How much of the number it makes, in percent.
    share: int


@dataclass(frozen=True)
class MatchCount:
    """The number, its word and its parts."""

    score: int | None
    level: MatchLevel | None
    parts: tuple[CountedPart, ...]


def _percent_of(halves: int, points: int) -> int:
    """`halves` half points of `points`, rounded half up without a fraction on the way."""
    return (100 * halves + points) // (2 * points)


def level_of(score: int) -> MatchLevel:
    """The word for a number."""
    return next(level for least, level in _LEVELS if score >= least)


def count_match(judged: Iterable[tuple[str, str]]) -> MatchCount:
    """
    The number for the kind and the verdict of every line: the mean of the percentages of the
    parts, as they are shown, each with its share. A part without a line that counts has none.
    """
    lines = [(kind, _HALVES[verdict]) for kind, verdict in judged if verdict in _HALVES]
    counted: dict[MatchPartName, tuple[int, int]] = {}
    enough = False
    for name, rule in PART_RULES.items():
        of_part = [(rule.points[kind], half) for kind, half in lines if kind in rule.points]
        counted[name] = (
            sum(points * half for points, half in of_part),
            sum(points for points, _ in of_part),
        )
        enough = enough or (name == "asked" and len(of_part) >= MIN_COUNTED)
    shares = {
        name: PART_RULES[name].share if enough and points else 0
        for name, (_, points) in counted.items()
    }
    whole = sum(shares.values())
    parts = tuple(
        CountedPart(
            name=name,
            points=halves / 2,
            max_points=points,
            percent=_percent_of(halves, points) if shares[name] else None,
            share=100 * shares[name] // whole if whole else 0,
        )
        for name, (halves, points) in counted.items()
    )
    if not whole:
        return MatchCount(None, None, parts)
    score = (sum(part.share * (part.percent or 0) for part in parts) + 50) // 100
    return MatchCount(score, level_of(score), parts)
