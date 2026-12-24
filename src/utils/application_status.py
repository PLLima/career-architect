"""
Where an application can stand: how far it got, and what happens there.

The interface offers the same (`frontend/src/utils/applicationStatus.ts`);
`tests/application_examples.json` keeps both alike.
"""

from __future__ import annotations

import datetime
import re
from collections.abc import Iterable
from typing import Final, Literal

from src.utils.local_time import local_now

Stage = Literal["preparation", "documents", "assessment", "interview", "offer"]
State = Literal[
    "to_do", "waiting", "rejected", "withdrawn", "canceled", "no_answer", "accepted", "declined"
]

# `to_do` is one's own turn, `waiting` the employer's; every other state is an end.
# `withdrawn` is one's own decision, `canceled` a position that no longer exists.
STATES: Final[dict[str, tuple[str, ...]]] = {
    "preparation": ("to_do", "withdrawn", "canceled"),
    "documents": ("to_do", "waiting", "rejected", "withdrawn", "canceled", "no_answer"),
    "assessment": ("to_do", "waiting", "rejected", "withdrawn", "canceled", "no_answer"),
    "interview": ("to_do", "waiting", "rejected", "withdrawn", "canceled", "no_answer"),
    "offer": ("to_do", "waiting", "accepted", "declined", "rejected"),
}
OPEN_STATES: Final = frozenset({"to_do", "waiting"})

DAY_HINT = "Enter a day, such as 2026-09-30."
FUTURE_HINT = "Enter a day that is not in the future."
STATUS_HINT = "Choose one of the listed statuses."
# The year comes first, because "08/09/2026" is another day in Paris than in New York.
_DAY_RE = re.compile(r"(20[0-9]{2})([-/.])([0-9]{1,2})\2([0-9]{1,2})")


def check_status(stage: str, state: str) -> None:
    """Refuses a combination that cannot be, such as an accepted test."""
    if state not in STATES.get(stage, ()):
        raise ValueError(STATUS_HINT)


def is_open(state: str) -> bool:
    """Whether something can still happen."""
    return state in OPEN_STATES


def check_day(raw: str, today: datetime.date | None = None) -> str:
    """A day that has come as `YYYY-MM-DD`, or "" for one that is not known."""
    text = raw.strip()
    if not text:
        return ""
    if not (match := _DAY_RE.fullmatch(text)):
        raise ValueError(DAY_HINT)
    try:
        day = datetime.date(int(match[1]), int(match[3]), int(match[4]))
    except ValueError as exc:
        raise ValueError(DAY_HINT) from exc
    if day > (today or local_now().date()):
        raise ValueError(FUTURE_HINT)
    return day.isoformat()


def check_order(steps: Iterable[tuple[str, str]]) -> None:
    """
    From applying on, no step (its stage and day) is dated before an earlier one. The day of
    the preparation is only when the app heard of the position, which can be later.
    """
    latest = ""
    for stage, day in steps:
        if stage == "preparation" or not day:
            continue
        if day < latest:
            raise ValueError(f"The step before is dated {latest}. Enter that day or a later one.")
        latest = day
