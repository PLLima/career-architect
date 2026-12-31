"""
What the Job Digest knows about one person besides the jobs (`jobDigests` in
`def-database-structure.md`): what they look for, where, and which look was the last one. It is
one record, whose ID is that of the person, so that there can never be a second one. How far
that look came is said list by list (`digest_states.py`).

Every change is one write. A look only begins when no other one began meanwhile, so that two
windows, a restart or two computers never have two of them.
"""

from __future__ import annotations

import logging
from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field
from typing import Any, Final
from uuid import uuid4

from pydantic import ValidationError
from pydantic.alias_generators import to_camel

from src.api.digest_wishes import DigestRoutine, DigestSettings
from src.db.digest_states import DigestStates, SourceState, states_in
from src.db.professional_crud import MAX_WRITE_ATTEMPTS, ProfileBusyError
from src.utils.found_jobs import Moment, Stored
from src.utils.job_levels import levels_before, levels_since
from src.utils.local_time import stored_now
from src.utils.places import region_names

logger = logging.getLogger(__name__)

# The kinds of jobs that are looked for, all of them. `levels` holds those that v3.2.0 knows.
_KINDS: Final = "kinds"
MAX_OWN_SOURCES: Final = 50
TOO_MANY_SOURCES = f"You have {MAX_OWN_SOURCES} lists of your own: remove one to add another."
KNOWN_SOURCE = "This list is one of your sources already."
NO_SOURCE = "A list that you chose is no longer there. Refresh the page."


class OwnSource(Stored):
    """A list that the person added."""

    key: str
    name: str
    url: str


class LookRecord(Stored):
    """The last look for new jobs."""

    id: str
    # The day on which it began, where the person is.
    day: str
    # How many of them began on this day, which v3.2.0 needs to know.
    count: int
    started_at: Moment
    finished_at: Moment | None = None
    # How many jobs fit and were not kept, because newer ones took all the room.
    not_kept: int = 0


@dataclass(frozen=True)
class StoredDigest:
    """Everything that is stored about the digest of a person."""

    settings: DigestSettings = field(default_factory=DigestSettings)
    routine: DigestRoutine = field(default_factory=DigestRoutine)
    own_sources: tuple[OwnSource, ...] = ()
    sources_off: frozenset[str] = frozenset()
    look: LookRecord | None = None
    # By the keys of the sources.
    states: Mapping[str, SourceState] = field(default_factory=dict)

    def is_done(self, key: str) -> bool:
        """Whether the last look has read a source, with every page that it had to open."""
        state = self.states.get(key)
        if state is None or self.look is None or state.look != self.look.id:
            return False
        return self.look.finished_at is not None or not state.waiting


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


def _routine(record: Mapping[str, Any]) -> DigestRoutine:
    """When and how much the looks read, which v3.2.0 kept among the settings in part."""
    held = record.get("settings")
    starts = held.get("startsByItself") if isinstance(held, Mapping) else None
    return DigestRoutine(
        starts_by_itself=starts is not False, reads_all=record.get("readsAll") is True
    )


class DigestStore:
    """The record of one person."""

    def __init__(self, db: Any, owner_id: Any) -> None:
        self._digests = db.jobDigests
        self.states = DigestStates(db, owner_id)
        self._owner_id = owner_id
        self._me = {"_id": owner_id}

    def read(self, *, is_brief: bool = True) -> StoredDigest:
        """
        What is stored, or what counts before anything is. The states of the lists are only
        brief ones, unless somebody needs all of what is known about them.
        """
        record = self._digests.find_one(self._me) or {}
        return self._parts_of(record, self.states.brief() if is_brief else self.states.every())

    def settings(self) -> DigestSettings:
        """Only what the person looks for, without what the looks have found out."""
        return _settings((self._digests.find_one(self._me, {"settings": 1}) or {}).get("settings"))

    @staticmethod
    def _parts_of(record: Mapping[str, Any], states: Mapping[str, SourceState]) -> StoredDigest:
        # Where v3.2.0 kept them, until the first look of this version has ended.
        held = record.get("sourceStates")
        before = states_in(held.values()) if isinstance(held, dict) else {}
        off = record.get("sourcesOff")
        return StoredDigest(
            settings=_settings(record.get("settings")),
            routine=_routine(record),
            own_sources=_every(OwnSource, record.get("ownSources")),
            sources_off=frozenset(map(str, off if isinstance(off, list) else [])),
            look=_one(LookRecord, record.get("look")),
            states={**before, **states},
        )

    def _update(self, update: Mapping[str, Any]) -> None:
        """Change the record, which this creates when it is the first change."""
        new = {"professionalId": self._owner_id}
        self._digests.update_one(self._me, {**update, "$setOnInsert": new}, upsert=True)

    def save_settings(self, settings: DigestSettings) -> None:
        """Replace what the person looks for."""
        fields = _in_every_form(settings).items()
        self._update({"$set": {f"settings.{name}": value for name, value in fields}})

    def save_routine(self, routine: DigestRoutine) -> None:
        """Replace when and how much the looks read."""
        self._update(
            {
                "$set": {
                    "settings.startsByItself": routine.starts_by_itself,
                    "readsAll": routine.reads_all,
                }
            }
        )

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
        """
        Forget a list, and what was found out about it. A stop in between leaves only that, and
        nothing reads it any more.
        """
        gone = {"ownSources": {"key": key}, "sourcesOff": key}
        self._digests.update_one(self._me, {"$pull": gone})
        self.states.remove(key)

    def begin_look(self, today: str) -> LookRecord:
        """Begin a look, in one write that only counts while no other one began meanwhile."""
        for _ in range(MAX_WRITE_ATTEMPTS):
            record = self._digests.find_one(self._me, {"look": 1})
            if record is None:
                self._update({})
                continue
            last = _one(LookRecord, record.get("look"))
            begun = last.count if last and last.day == today else 0
            look = LookRecord(id=uuid4().hex, day=today, count=begun + 1, started_at=stored_now())
            as_read = {**self._me, "look.id": (record.get("look") or {}).get("id")}
            if self._digests.update_one(as_read, {"$set": {"look": look.stored()}}).matched_count:
                return look
        raise ProfileBusyError

    def save_states(self, look: str, states: Mapping[str, SourceState]) -> None:
        """
        Store what a look has read, as long as it is the last one that began. When another one
        begins right after the question, its own reading replaces what is stored here.
        """
        if not self._digests.find_one({**self._me, "look.id": look}, {"_id": 1}):
            raise LookOvertakenError
        self.states.save(states)

    def finish_look(self, look: LookRecord, not_kept: int = 0) -> None:
        """Store that a look has read everything. What v3.2.0 knew about the lists is over."""
        update = {
            "$set": {"look.finishedAt": stored_now(), "look.notKept": not_kept},
            "$unset": {"sourceStates": ""},
        }
        if not self._digests.update_one({**self._me, "look.id": look.id}, update).matched_count:
            raise LookOvertakenError
