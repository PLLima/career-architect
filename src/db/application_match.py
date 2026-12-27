"""
How a match is stored with its application (`matchScore` in `def-database-structure.md`): one
object in one write, with every reason, the version of the method, and what it was made from.
The parts of the number are worked out from the lines whenever it is read.
"""

from __future__ import annotations

from collections.abc import Callable, Iterable, Mapping, Sequence
from typing import Any

from pydantic import ValidationError

from src.api.application_schemas import (
    MatchLine,
    MatchPart,
    MatchSchema,
    NotCountedReason,
)
from src.db.application_records import read_moment
from src.utils.local_time import stored_now
from src.utils.match_check import ComparedLine, Comparison
from src.utils.match_score import METHOD_VERSION, PART_RULES, CountedPart, count_match


def _stored_line(line: ComparedLine) -> dict[str, Any]:
    """A line with the titles of its entries, which stay readable once an entry is deleted."""
    return {
        "text": line.text,
        "kind": line.kind,
        "verdict": line.verdict,
        "proof": [
            {"section": fact.section, "id": fact.entry_id, "title": fact.title}
            for fact in line.proof
        ],
        **({"note": line.note} if line.note else {}),
    }


def stored_match(lines: Iterable[ComparedLine], basis: str) -> dict[str, Any]:
    """A match as it is stored."""
    compared = list(lines)
    return {
        "score": count_match((line.kind, line.verdict) for line in compared).score,
        "lines": [_stored_line(line) for line in compared],
        "methodVersion": METHOD_VERSION,
        "basis": basis,
        "checkedAt": stored_now(),
    }


def _reason_of(
    part: CountedPart, lines: Sequence[MatchLine], current: Comparison | None
) -> NotCountedReason:
    """Why a part does not count. `current` is what was compared, unless that has changed."""
    if part.percent is not None:
        return ""
    if part.name == "asked":
        return "too_few"
    if part.max_points:
        # It would count, but there is no number.
        return ""
    if lines or current is None:
        return "nothing_counts"
    return "no_focus_areas" if current.lacks_focus_areas else "nothing_said"


def read_match(stored: Any, compare_now: Callable[[], Comparison]) -> MatchSchema | None:
    """
    A stored match. One that cannot be read counts as not checked, and one of another method
    only says that it has to be checked again. `compare_now` tells what would be compared
    today, and is only asked when there is a match.
    """
    record = stored if isinstance(stored, Mapping) else {}
    checked_at = read_moment(record.get("checkedAt"))
    version = record.get("methodVersion")
    if not checked_at or not isinstance(version, int):
        return None
    if version != METHOD_VERSION:
        return MatchSchema(checked_at=checked_at, outdated="method")
    raw_lines = record.get("lines")
    try:
        lines = [
            MatchLine.model_validate(line)
            for line in (raw_lines if isinstance(raw_lines, list) else [None])
        ]
    except ValidationError:
        return None
    count = count_match((line.kind, line.verdict) for line in lines)
    if record.get("score") != count.score:
        return None
    current = compare_now()
    is_current = record.get("basis") == current.basis
    parts = []
    for part in count.parts:
        of_part = [line for line in lines if line.kind in PART_RULES[part.name].points]
        parts.append(
            MatchPart(
                name=part.name,
                points=part.points,
                max_points=part.max_points,
                percent=part.percent,
                share=part.share,
                reason=_reason_of(part, of_part, current if is_current else None),
                lines=of_part,
            )
        )
    return MatchSchema(
        score=count.score,
        level=count.level,
        parts=parts,
        conditions=[line for line in lines if line.kind == "condition"],
        checked_at=checked_at,
        outdated="" if is_current else "changed",
    )
