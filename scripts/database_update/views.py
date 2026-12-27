"""
What the app shows of a database, to see that an update changes nothing of it.

Everything is asked for as the app does it, by the code that its views use.
"""

from __future__ import annotations

import contextlib
import datetime
import io
from collections.abc import Iterable, Iterator, Mapping
from dataclasses import dataclass
from typing import Any

from bson.objectid import ObjectId

from scripts.database_update.judgments import Judgment, shown
from scripts.database_update.problems import UpdateError
from src.db.application_records import as_utc
from src.db.applications import ApplicationRepository
from src.db.client import DatabaseClient
from src.db.professional_crud import ProfessionalRepository
from src.utils.document_standing import read_outcomes, read_standings
from src.utils.kept_entries import saved_entries

# A collection, the ID of a record, and what is shown of it, such as "record" or "entries".
type ViewKey = tuple[str, str, str]
type View = dict[ViewKey, Any]

# What is worked out from records of these collections, so that it follows their changes.
_WORKED_OUT = {
    "match": {"professionals", "jobPostings", "applications"},
    "standing": {"applications"},
    "entries": {"professionals"},
    "order": {"applications", "resumes", "coverLetters"},
}


def _without_empty(value: Any) -> Any:
    """A value without the fields that hold nothing or say no: the app reads both alike."""
    if isinstance(value, Mapping):
        fields = {name: _without_empty(item) for name, item in value.items()}
        return {
            name: item
            for name, item in fields.items()
            if item is not False and item not in (None, "", [], {})
        }
    return [_without_empty(item) for item in value] if isinstance(value, list) else value


def _moment_of(text: str) -> datetime.datetime | None:
    try:
        return as_utc(datetime.datetime.fromisoformat(text))
    except ValueError:
        return None


def _day_of(text: str) -> str:
    """The day that the interface shows: a moment without a time zone counts as a local one."""
    moment = _moment_of(text)
    has_zone = moment is not None and datetime.datetime.fromisoformat(text).tzinfo is not None
    return moment.astimezone().date().isoformat() if moment and has_zone else text[:10]


@contextlib.contextmanager
def _shown_by_the_app(what: str) -> Iterator[None]:
    """The app itself has to be able to show the data, or nothing can be compared."""
    try:
        yield
    except (AttributeError, KeyError, TypeError, ValueError) as exc:
        raise UpdateError(
            f"The app cannot show the {what} of this database ({type(exc).__name__}), so nothing "
            "says whether they stay the same. A record holds something of another type."
        ) from exc


def _view_applications(client: DatabaseClient, owner: str) -> View:
    postings = {
        str(record["_id"]): str(record.get("jobPostingId"))
        for record in client.db.applications.find()
    }
    view: View = {}
    order: list[str] = []
    for application in ApplicationRepository(client, owner).list_applications():
        fields = application.model_dump()
        order.append(application.id)
        view["jobPostings", postings[application.id], "record"] = fields.pop("posting")
        view["applications", application.id, "match"] = fields.pop("match")
        # The documents are looked at on their own.
        view["applications", application.id, "record"] = fields | {
            name: bool(fields[name]) for name in ("resume", "cover_letter")
        }
    view["applications", owner, "order"] = order
    return view


def _view_documents(client: DatabaseClient, owner: str) -> View:
    applications = client.get_application_outcomes(owner)
    outcomes, standings = read_outcomes(applications), read_standings(applications)
    view: View = {}
    # Documents of the same moment come in any order.
    order: list[datetime.datetime | str] = []
    for documents in ProfessionalRepository(client).list_archived_documents(professional_id=owner):
        for document in documents:
            fields = document.model_dump()
            text = fields.pop("generated_at")
            view[document.collection, document.id, "day"] = _day_of(text)
            fields["generated_at"] = _moment_of(text) or text
            order.append(fields["generated_at"])
            view[document.collection, document.id, "record"] = fields
            stands = (outcomes.get(document.id), standings.get(document.id))
            view[document.collection, document.id, "standing"] = stands
    view["resumes", owner, "order"] = order
    return view


def look_at(database: Any) -> View:
    """Everything that the app shows of every person in a database."""
    client = DatabaseClient(db=database)
    view: View = {}
    # The client says each time that it reads the profile.
    with contextlib.redirect_stdout(io.StringIO()):
        for raw in database.professionals.find():
            if not isinstance(raw.get("_id"), ObjectId):
                continue
            owner = str(raw["_id"])
            with _shown_by_the_app("Career Database"):
                profile, counts = ProfessionalRepository(client).get_profile_snapshot(owner)
                view["professionals", owner, "record"] = _without_empty(profile)
                view["professionals", owner, "counts"] = counts.model_dump()
            with _shown_by_the_app("applications"):
                view |= _view_applications(client, owner)
            with _shown_by_the_app("documents"):
                view |= _view_documents(client, owner)
            for resume in database.resumes.find():
                if str(resume.get("professionalId")) == owner:
                    entries = saved_entries(resume, raw)
                    view["resumes", str(resume["_id"]), "entries"] = sorted(
                        (entry.section, entry.entry_id, entry.title) for entry in entries
                    )
    return view


@dataclass(frozen=True)
class Difference:
    """Something that the app shows differently."""

    key: ViewKey
    before: Any
    after: Any
    # The report says so before anything is written.
    is_announced: bool

    def __str__(self) -> str:
        collection, record_id, what = self.key
        became = f"{shown(self.before)} becomes {shown(self.after)}"
        return f"{collection} {record_id} ({what}): {became}"


def compare(before: View, after: View, converted: Iterable[Judgment]) -> list[Difference]:
    """What differs between two views, and whether the conversion says so."""
    announced: set[ViewKey] = set()
    changed: set[str] = set()
    for judgment in converted:
        announced |= {(judgment.collection, judgment.record_id, one) for one in judgment.may_differ}
        changed |= {judgment.collection} if "record" in judgment.may_differ else set()
    return [
        Difference(
            key,
            before.get(key),
            after.get(key),
            key in announced or bool(changed & _WORKED_OUT.get(key[2], set())),
        )
        for key in {**before, **after}
        if before.get(key) != after.get(key)
    ]
