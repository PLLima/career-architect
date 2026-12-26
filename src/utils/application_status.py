"""
Where an application can stand: how far it got, and what happens there.

The interface offers the same (`frontend/src/utils/applicationStatus.ts`);
`tests/application_examples.json` keeps both alike.
"""

from __future__ import annotations

import datetime
import re
from collections.abc import Iterable
from typing import Final, Literal, get_args

from src.utils.local_time import local_now

# Listed in the order most employers follow; each application can have its own. `checks` are of
# references, a background, health, a visa or an identity, before or after an offer.
Stage = Literal["preparation", "documents", "assessment", "interview", "checks", "offer"]
State = Literal[
    "to_do", "waiting", "waitlisted", "rejected", "withdrawn", "canceled", "no_answer",
    "accepted", "declined",
]  # fmt: skip

# `to_do` is one's own turn, `waiting` and `waitlisted` (on a waiting list or in a talent pool)
# the employer's; every other state is an end. `withdrawn` is one's own decision, `canceled` a
# position that no longer exists.
_WITH_THE_EMPLOYER: Final = (
    "to_do", "waiting", "waitlisted", "rejected", "withdrawn", "canceled", "no_answer",
)  # fmt: skip
STATES: Final[dict[str, tuple[str, ...]]] = {
    "preparation": ("to_do", "withdrawn", "canceled"),
    "documents": _WITH_THE_EMPLOYER,
    "assessment": _WITH_THE_EMPLOYER,
    "interview": _WITH_THE_EMPLOYER,
    "checks": _WITH_THE_EMPLOYER,
    "offer": ("to_do", "waiting", "accepted", "declined", "rejected"),
}
OPEN_STATES: Final = frozenset({"to_do", "waiting", "waitlisted"})
# What every order has. The documents are sent once they are prepared.
_ALWAYS: Final = ("preparation", "documents", "offer")

DAY_HINT = "Enter a day, such as 2026-09-30."
FUTURE_HINT = "Enter a day that is not in the future."
STATUS_HINT = "Choose one of the listed statuses."
STAGES_HINT = "Choose the stages from the list."
TWICE_HINT = "Use each stage only once."
ALWAYS_HINT = "The preparation, the documents and the offer are part of every order."
PREPARATION_HINT = "Put the preparation before the documents."
OFFER_HINT = "Put the offer last."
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
    No step (its stage and day) is dated before an earlier one. The day of the preparation is
    only when the app heard of the position, which can be before or after the steps around it.
    """
    latest = ""
    for stage, day in steps:
        if stage == "preparation" or not day:
            continue
        if day < latest:
            raise ValueError(f"The step before is dated {latest}. Enter that day or a later one.")
        latest = day


def check_stage_order(raw: object) -> list[str]:
    """The stages an employer goes through, in their order. None at all is the usual order."""
    if not isinstance(raw, list) or any(stage not in get_args(Stage) for stage in raw):
        raise ValueError(STAGES_HINT)
    stages: list[str] = raw
    if len(set(stages)) < len(stages):
        raise ValueError(TWICE_HINT)
    if stages and not set(_ALWAYS) <= set(stages):
        raise ValueError(ALWAYS_HINT)
    if stages and stages.index("preparation") > stages.index("documents"):
        raise ValueError(PREPARATION_HINT)
    if stages and stages[-1] != "offer":
        raise ValueError(OFFER_HINT)
    return stages
