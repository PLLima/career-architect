"""
What the looks have found out about each list of the Job Digest (`digestSources` in
`def-database-structure.md`): one small record for each person and list, because there are
thousands of lists, and a look changes only some of them.

A record is replaced as a whole, and its ID says whose it is and of which list, so that there
can never be two. Losing one costs nothing but a list that is read once more.
"""

from __future__ import annotations

import logging
from collections.abc import Collection, Iterable, Mapping
from typing import Any, Final, Literal

from pydantic import ValidationError
from pymongo import ReplaceOne
from pymongo.errors import OperationFailure

from src.api.digest_schemas import SourceStatus
from src.utils.found_jobs import Moment, Stored

logger = logging.getLogger(__name__)

# What a view needs of every list; the rest is only for those that somebody looks at.
_BRIEF: Final = {
    name: 1
    for name in (
        "key", "look", "status", "readAt", "askedAt", "read", "fitting", "waiting", "wishes",
    )
}  # fmt: skip


class LeftOut(Stored):
    """A job of the right level that does not fit, and why."""

    title: str
    url: str
    why: Literal["field", "word", "country"]


class ListMemory(Stored):
    """How many jobs one list of a source had, to notice when it suddenly has far fewer."""

    url: str
    count: int
    # Whether the last look found far fewer, which counts once the next one finds the same.
    is_smaller: bool = False


class SourceState(Stored):
    """What the last look found at a source."""

    # The look that it was.
    look: str
    status: SourceStatus
    message: str = ""
    # When it was asked the last time, whatever it answered.
    asked_at: Moment | None = None
    # When its jobs were read. A later look that failed leaves it, and the numbers, as they are.
    read_at: Moment | None = None
    # Changes with what the person looked for then.
    wishes: str = ""
    total: int = 0
    read: int = 0
    fitting: int = 0
    # The pages of its jobs that are not opened yet.
    waiting: int = 0
    is_whole: bool = False
    # Whether only its newest jobs are read, because there are too many.
    is_newest: bool = False
    left_out: tuple[LeftOut, ...] = ()
    lists: tuple[ListMemory, ...] = ()


class _KeyedState(SourceState):
    """A state with the key of its source."""

    key: str


def states_in(records: Iterable[Any]) -> dict[str, SourceState]:
    """Stored states by the keys of their sources. One of another form counts as not there."""
    states: dict[str, SourceState] = {}
    for record in records:
        try:
            state = _KeyedState.model_validate(record)
        except ValidationError:
            continue
        states[state.key] = state
    return states


class DigestStates:
    """The states of the lists of one person."""

    def __init__(self, db: Any, owner_id: Any) -> None:
        self._states = db.digestSources
        self._owner_id = owner_id
        self._owner = {"professionalId": owner_id}

    def prepare(self) -> None:
        """Have the database find the records of a person fast."""
        try:
            self._states.create_index([("professionalId", 1)])
        except OperationFailure as exc:
            logger.warning("The index of the lists was not created: %s", exc)

    def _id_of(self, key: str) -> str:
        return f"{self._owner_id} {key}"

    def brief(self) -> dict[str, SourceState]:
        """All of them, without the texts and the jobs that were left out."""
        return states_in(self._states.find(self._owner, _BRIEF))

    def every(self) -> dict[str, SourceState]:
        """All of them as they are."""
        return states_in(self._states.find(self._owner))

    def save(self, states: Mapping[str, SourceState]) -> None:
        """Replace the states of some lists, in one question to the database."""
        if not states:
            return
        self._states.bulk_write(
            [
                ReplaceOne(
                    {"_id": self._id_of(key)}, {**state.stored(), "key": key, **self._owner},
                    upsert=True,
                )
                for key, state in states.items()
            ],
            ordered=False,
        )  # fmt: skip

    def count_for(self, look: str, keys: Collection[str]) -> None:
        """Let lists that were read a moment ago count as read by a look."""
        if keys:
            ids = [self._id_of(key) for key in keys]
            self._states.update_many({"_id": {"$in": ids}}, {"$set": {"look": look}})

    def remove(self, key: str) -> None:
        """Forget one of them."""
        self._states.delete_many({"_id": self._id_of(key)})
