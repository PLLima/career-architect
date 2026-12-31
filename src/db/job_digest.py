"""
What the Job Digest knows about one person besides the jobs (`jobDigests` in
`def-database-structure.md`): what they look for, where, and how far the last look came. It is
one record, whose ID is that of the person, so that there can never be a second one.

Every change is one write. A look is counted in the same write that begins it, and only when no
other one began meanwhile, so that two windows, a restart or two computers cannot get around it.
"""

from __future__ import annotations

import logging
from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field
from typing import Any, Final, Literal
from uuid import uuid4

from pydantic import ValidationError
from pydantic.alias_generators import to_camel

from src.api.digest_schemas import SourceStatus
from src.api.digest_wishes import DigestSettings
from src.db.professional_crud import MAX_WRITE_ATTEMPTS, ProfileBusyError
from src.utils.found_jobs import Moment, Stored
from src.utils.job_levels import levels_before, levels_since
from src.utils.local_time import stored_now
from src.utils.places import region_names

logger = logging.getLogger(__name__)

# The kinds of jobs that are looked for, all of them. `levels` holds those that v3.2.0 knows.
_KINDS: Final = "kinds"
LOOKS_PER_DAY: Final = 2
MAX_OWN_SOURCES: Final = 50
NO_LOOK_LEFT = "You have looked for new jobs twice today. The next look is possible tomorrow."
TOO_MANY_SOURCES = f"You have {MAX_OWN_SOURCES} lists of your own: remove one to add another."
KNOWN_SOURCE = "This list is one of your sources already."
NO_SOURCE = "A list that you chose is no longer there. Refresh the page."


class OwnSource(Stored):
    """A list that the person added."""

    key: str
    name: str
    url: str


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
    # When its jobs were read. A later look that failed leaves it, and the numbers, as they are.
    read_at: Moment | None = None
    total: int = 0
    read: int = 0
    fitting: int = 0
    # The pages of its jobs that the next look opens.
    waiting: int = 0
    is_whole: bool = False
    left_out: tuple[LeftOut, ...] = ()
    lists: tuple[ListMemory, ...] = ()


class _KeyedState(SourceState):
    """A state with the key of its source, which the name of its field cannot always hold."""

    key: str


class LookRecord(Stored):
    """The last look for new jobs."""

    id: str
    # The day on which it began, where the person is.
    day: str
    # How many of them began on this day.
    count: int
    started_at: Moment
    finished_at: Moment | None = None


@dataclass(frozen=True)
class StoredDigest:
    """Everything that is stored about the digest of a person."""

    settings: DigestSettings = field(default_factory=DigestSettings)
    own_sources: tuple[OwnSource, ...] = ()
    sources_off: frozenset[str] = frozenset()
    look: LookRecord | None = None
    # By the keys of the sources.
    states: Mapping[str, SourceState] = field(default_factory=dict)

    def looks_left(self, today: str) -> int:
        """How many looks can begin today."""
        begun = self.look.count if self.look and self.look.day == today else 0
        return max(0, LOOKS_PER_DAY - begun)

    def is_done(self, key: str) -> bool:
        """Whether the last look has read a source."""
        state = self.states.get(key)
        return bool(state and self.look and state.look == self.look.id)


class NoLookLeftError(RuntimeError):
    """Raised when both looks of a day are used."""

    def __init__(self) -> None:
        super().__init__(NO_LOOK_LEFT)


class LookOvertakenError(RuntimeError):
    """Raised when another look began, on another computer, before this one ended."""

    def __init__(self) -> None:
        super().__init__("Another look for new jobs began meanwhile, so this one ended.")


def _one[T: Stored](kind: type[T], record: Any) -> T | None:
    """A part of the record, or `None` when it has another form than today's."""
    try:
        return kind.model_validate(record)
    except ValidationError:
        return None


def _every[T: Stored](kind: type[T], records: Any) -> tuple[T, ...]:
    held = records if isinstance(records, list) else []
    return tuple(part for part in (_one(kind, record) for record in held) if part is not None)


def _with_todays_regions(place: Any) -> Any:
    """A stored place without the regions that are gone, because borders change."""
    if not isinstance(place, Mapping) or not isinstance(place.get("regions"), list):
        return place
    known = region_names(str(place.get("country")))
    return {**place, "regions": [region for region in place["regions"] if region in known]}


def _in_todays_form(record: Any) -> dict[str, Any]:
    """The stored settings, in which v3.2.0 knew only whole countries and four kinds of jobs."""
    held = dict(record) if isinstance(record, Mapping) else {}
    if isinstance(held.get("places"), list):
        held["places"] = [_with_todays_regions(place) for place in held["places"]]
    elif isinstance(held.get("countries"), list):
        held["places"] = [{"country": country} for country in held["countries"]]
    if _KINDS in held:
        held["levels"] = held[_KINDS]
    elif isinstance(held.get("levels"), list):
        held["levels"] = levels_since(held["levels"])
    return held


def _in_every_form(settings: DigestSettings) -> dict[str, Any]:
    """The settings as they are stored, so that v3.2.0 can still read what it knows of them."""
    fields = {to_camel(name): value for name, value in settings.model_dump().items()}
    levels = settings.levels
    return {
        **fields,
        _KINDS: levels,
        "levels": levels and levels_before(levels),
        "countries": [place.country for place in settings.places],
    }


def _settings(record: Any) -> DigestSettings:
    """The stored settings. One that cannot be read counts as not chosen."""
    held = _in_todays_form(record)
    settings = DigestSettings()
    for name in settings.model_dump():
        if (stored := to_camel(name)) in held:
            try:
                chosen = DigestSettings.model_validate({name: held[stored]})
            except ValidationError:
                logger.warning("A setting of the Job Digest could not be read.")
                continue
            settings = settings.model_copy(update={name: getattr(chosen, name)})
    return settings


def _field_of(key: str) -> str:
    """The name of the field with the state of a source. A dot would lead into a field."""
    return f"sourceStates.{key.replace('.', '_')}"


class DigestStore:
    """The record of one person."""

    def __init__(self, db: Any, owner_id: Any) -> None:
        self._digests = db.jobDigests
        self._owner_id = owner_id
        self._me = {"_id": owner_id}

    def read(self) -> StoredDigest:
        """What is stored, or what counts before anything is."""
        return self._parts_of(self._digests.find_one(self._me) or {})

    def settings(self) -> DigestSettings:
        """Only what the person looks for, without what the looks have found out."""
        return _settings((self._digests.find_one(self._me, {"settings": 1}) or {}).get("settings"))

    @staticmethod
    def _parts_of(record: Mapping[str, Any]) -> StoredDigest:
        held = record.get("sourceStates")
        states = held if isinstance(held, dict) else {}
        off = record.get("sourcesOff")
        return StoredDigest(
            settings=_settings(record.get("settings")),
            own_sources=_every(OwnSource, record.get("ownSources")),
            sources_off=frozenset(map(str, off if isinstance(off, list) else [])),
            look=_one(LookRecord, record.get("look")),
            states={
                state.key: state
                for raw in states.values()
                if (state := _one(_KeyedState, raw)) is not None
            },
        )

    def _update(self, update: Mapping[str, Any]) -> None:
        """Change the record, which this creates when it is the first change."""
        new = {"professionalId": self._owner_id}
        self._digests.update_one(self._me, {**update, "$setOnInsert": new}, upsert=True)

    def save_settings(self, settings: DigestSettings) -> None:
        """Replace the settings."""
        self._update({"$set": {"settings": _in_every_form(settings)}})

    def switch(self, keys: Iterable[str], *, is_on: bool) -> None:
        """Have the next look read some sources, or not."""
        change = {"$pull": {"$in": [*keys]}} if is_on else {"$addToSet": {"$each": [*keys]}}
        self._update({name: {"sourcesOff": which} for name, which in change.items()})

    def add_source(self, source: OwnSource) -> None:
        """Add a list, unless it is there or there are too many, which the same write checks."""
        self._update({})
        last = f"ownSources.{MAX_OWN_SOURCES - 1}"
        there_is_room = {"ownSources.key": {"$ne": source.key}, last: {"$exists": False}}
        change = {"$push": {"ownSources": source.stored()}, "$pull": {"sourcesOff": source.key}}
        if not self._digests.update_one({**self._me, **there_is_room}, change).matched_count:
            is_known = any(own.key == source.key for own in self.read().own_sources)
            raise ValueError(KNOWN_SOURCE if is_known else TOO_MANY_SOURCES)

    def remove_source(self, key: str) -> None:
        """Forget a list, and what was found out about it."""
        self._digests.update_one(
            self._me,
            {
                "$pull": {"ownSources": {"key": key}, "sourcesOff": key},
                "$unset": {_field_of(key): ""},
            },
        )

    def begin_look(self, today: str) -> LookRecord:
        """
        Begin a look and count it, in one write that only counts while no other look began since
        the record was read. Raises `NoLookLeftError` when both of today are used.
        """
        for _ in range(MAX_WRITE_ATTEMPTS):
            record = self._digests.find_one(self._me)
            if record is None:
                self._update({})
                continue
            left = self._parts_of(record).looks_left(today)
            if not left:
                raise NoLookLeftError
            look = LookRecord(
                id=uuid4().hex,
                day=today,
                count=LOOKS_PER_DAY - left + 1,
                started_at=stored_now(),
            )
            as_read = {**self._me, "look.id": (record.get("look") or {}).get("id")}
            if self._digests.update_one(as_read, {"$set": {"look": look.stored()}}).matched_count:
                return look
        raise ProfileBusyError

    def save_state(self, key: str, state: SourceState) -> None:
        """Store that a look has read a source, as long as it is the last one that began."""
        record = {**state.stored(), "key": key}
        self._during(state.look, {_field_of(key): record})

    def finish_look(self, look: LookRecord) -> None:
        """Store that a look has read every source."""
        self._during(look.id, {"look.finishedAt": stored_now()})

    def _during(self, look: str, fields: Mapping[str, Any]) -> None:
        its_look = {**self._me, "look.id": look}
        if not self._digests.update_one(its_look, {"$set": dict(fields)}).matched_count:
            raise LookOvertakenError
