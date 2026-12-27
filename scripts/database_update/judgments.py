"""What one record is today and what it becomes, and what somebody has to say before."""

from __future__ import annotations

import datetime
from collections.abc import Iterator, Mapping
from dataclasses import dataclass, field
from typing import Any, Final

from bson.objectid import ObjectId

from scripts.database_update.questions import Question
from scripts.database_update.structure import Path
from src.db.application_records import read_moment, read_text
from src.utils.count_of import count_of
from src.utils.latex_scaffold import extract_localized_str

# Where there is nothing.
NOTHING: Final = object()
# What moves inside the database or changes its form, without a difference in the app. The
# views before and after are compared, so nothing has to be taken on trust.
_MOVED: Final = frozenset(
    {"status", "appliedAt", "source", "eventName", "contentRefs", "resumeChoice"}
)
_LONGEST_SHOWN: Final = 90


@dataclass(frozen=True)
class Change:
    """One difference between a record and what it becomes."""

    path: Path
    before: Any
    after: Any

    @property
    def is_same_to_the_app(self) -> bool:
        """Whether the app reads the same from both."""
        is_new_history = self.path == ("statusHistory",) and self.before is NOTHING
        return self.path[0] in _MOVED or is_new_history or _read(self.before) == _read(self.after)


def _read(value: Any) -> Any:
    """What a value says, whatever its form."""
    if value is NOTHING or value in (None, "", [], {}, False):
        return None
    if isinstance(value, datetime.datetime):
        return read_moment(value)
    if isinstance(value, list):
        return [_read(item) for item in value]
    return str(value) if isinstance(value, ObjectId) else value


def is_identical(one: Any, other: Any) -> bool:
    """Whether two values are the same in the database, too: 1, 1.0 and true are not."""
    if isinstance(one, dict) and isinstance(other, dict):
        return one.keys() == other.keys() and all(
            is_identical(value, other[name]) for name, value in one.items()
        )
    if isinstance(one, list) and isinstance(other, list):
        return len(one) == len(other) and all(map(is_identical, one, other))
    is_same_type = all(isinstance(one, kind) == isinstance(other, kind) for kind in (bool, float))
    return bool(is_same_type and one == other)


def find_changes(before: Any, after: Any, path: Path = ()) -> Iterator[Change]:
    """Every difference, each at the innermost place where it is."""
    if is_identical(before, after):
        return
    if isinstance(before, dict) and isinstance(after, dict):
        for name in {**before, **after}:
            yield from find_changes(
                before.get(name, NOTHING), after.get(name, NOTHING), (*path, name)
            )
    elif isinstance(before, list) and isinstance(after, list) and len(before) == len(after):
        for position, items in enumerate(zip(before, after, strict=True)):
            yield from find_changes(*items, (*path, position))
    else:
        yield Change(path, before, after)


@dataclass
class ListComparison:
    """How the old list of a resume differs from its page."""

    only_on_page: list[str] = field(default_factory=list)
    only_in_list: list[str] = field(default_factory=list)
    # The name on the page, and what the entry is called today.
    renamed: list[tuple[str, str]] = field(default_factory=list)
    # The names on the page that entries get which were deleted since: the app had none.
    named: list[str] = field(default_factory=list)


@dataclass
class Judgment:  # pylint: disable=too-many-instance-attributes
    """What has to happen to one record."""

    collection: str
    before: dict[str, Any]
    after: dict[str, Any]
    questions: list[Question] = field(default_factory=list)
    # It has to stay as it is until other records are converted.
    waits: bool = False
    # What the app may show differently afterwards: the record, its entries or its day.
    may_differ: set[str] = field(default_factory=set)
    comparison: ListComparison | None = None
    # What is worth knowing, and nothing that this update can or has to change.
    notes: list[str] = field(default_factory=list)

    @property
    def record_id(self) -> str:
        """The ID of the record, as a text."""
        return str(self.before.get("_id"))

    @property
    def changes(self) -> list[Change]:
        """Every difference between the record and what it becomes."""
        return list(find_changes(self.before, self.after))

    @property
    def is_ready(self) -> bool:
        """Whether it can be written: something changes, and nothing is left to say."""
        return bool(self.changes) and not self.questions and not self.waits

    @property
    def update(self) -> dict[str, Any]:
        """The one write that converts the record."""
        fields = {
            name: value
            for name, value in self.after.items()
            if not is_identical(self.before.get(name, NOTHING), value)
        }
        gone = {name: "" for name in self.before if name not in self.after}
        return {**({"$set": fields} if fields else {}), **({"$unset": gone} if gone else {})}

    @property
    def as_read(self) -> dict[str, Any]:
        """What the write asks for: the record exactly as it was read."""
        new = {name: {"$exists": False} for name in self.after if name not in self.before}
        return {**self.before, **new}


def name_path(record: Any, path: Path) -> str:
    """A path as people and answers write it: an entry by its ID, any other item by its number."""
    names: list[str] = []
    for part in path:
        try:
            record = record[part]
        except (KeyError, IndexError, TypeError):
            record = None
        if isinstance(part, int):
            entry_id = record.get("_id") if isinstance(record, dict) else None
            part = str(entry_id or part + 1)
        names.append(part)
    return ".".join(names)


def shown(value: Any) -> str:
    """A value in a few words."""
    if value is NOTHING or value is None:
        return "nothing"
    if isinstance(value, datetime.datetime):
        return read_moment(value)
    if isinstance(value, dict) and len(str(value)) > _LONGEST_SHOWN:
        return f"{count_of(len(value), 'field')} ({', '.join(map(str, value))})"
    if isinstance(value, dict):
        return "; ".join(f"{name}: {shown(item)}" for name, item in value.items()) or "nothing"
    if isinstance(value, list) and len(str(value)) > _LONGEST_SHOWN:
        return f"a list of {len(value)}"
    text = f'"{value}"' if isinstance(value, str) else str(value)
    text = " ".join(text.split())
    return text if len(text) <= _LONGEST_SHOWN else f"{text[:_LONGEST_SHOWN]}…"


def entry_title(section: str, entry: Mapping[str, Any]) -> str:
    """What an entry of the Career Database is called, with its dates."""
    fields = {
        "education": ("institution", "degree"),
        "experiences": ("company", "title"),
        "volunteering": ("organization", "roleTitle"),
        "achievements": ("event", "awardOrRole"),
        "interests": ("title",),
        "focusAreas": ("title",),
        "languages": ("language",),
    }.get(section, ("name",))
    names = [extract_localized_str(entry.get(name), "en") for name in fields]
    timeline = entry.get("timeline")
    dates = timeline if isinstance(timeline, Mapping) else {}
    months = [read_text(dates, "startDate"), read_text(dates, "endDate") or "today"]
    period = f"{months[0]} to {months[1]}" if months[0] else ""
    return ", ".join(filter(None, [*names, period])) or "an entry without a name"
