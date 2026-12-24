"""
Job applications and the postings they answer (`applications` and `jobPostings` in
`def-database-structure.md`).

Both are created when the first document for a position has been saved, and joined by the
next one. Every change is one write; where two records change, the one that others point at
is stored first and removed last, so that being stopped in between leaves an extra posting
that no list shows, never an application without one.
"""

from __future__ import annotations

import datetime
from collections.abc import Callable, Mapping
from typing import Any

from bson.objectid import ObjectId

from src.api.application_schemas import (
    AnsweredQuestion,
    ApplicationContext,
    ApplicationDetailsInput,
    ApplicationSchema,
    PostingInput,
    PostingSchema,
    RecordedApplication,
    StatusInput,
    StatusStep,
    StoredAnswer,
)
from src.api.profile_schemas import DocumentArchiveCollection
from src.db.client import DatabaseClient, build_professional_id_match
from src.db.professional_crud import (
    MAX_WRITE_ATTEMPTS,
    ProfileBusyError,
    ProfileItemNotFoundError,
    ProfileNotFoundError,
    summarize_documents,
)
from src.utils.application_status import is_open
from src.utils.countries import country_name
from src.utils.latex_formatting import nfkd_key
from src.utils.local_time import local_now, stored_now

NOT_FOUND = "This application is no longer there. Refresh the list."
# A posting without an application this old was left by a save that was cut short.
_ABANDONED_AFTER = datetime.timedelta(hours=1)
# The field that holds each document, and where the document is.
_DOCUMENT_FIELDS: dict[str, tuple[str, DocumentArchiveCollection]] = {
    "resume": ("resumeId", "resumes"),
    "cover_letter": ("coverLetterId", "coverLetters"),
}


def _as_utc(value: Any) -> datetime.datetime | None:
    """A stored moment: the database returns it in UTC without saying so."""
    if not isinstance(value, datetime.datetime):
        return None
    return value if value.tzinfo else value.replace(tzinfo=datetime.UTC)


def _moment(value: Any) -> str:
    moment = _as_utc(value)
    return moment.isoformat() if moment else ""


def _id_text(value: Any) -> str | None:
    return str(value) if value else None


def _records(value: Any) -> list[dict[str, Any]]:
    return [item for item in value if isinstance(item, dict)] if isinstance(value, list) else []


def _text(record: Mapping[str, Any], key: str) -> str:
    return str(record.get(key) or "")


def _position_key(posting: Mapping[str, Any]) -> tuple[str, str, str]:
    """The same for one position, however its names were typed."""
    company, title, country = (_text(posting, key) for key in ("company", "title", "country"))
    return (nfkd_key(company), nfkd_key(title), nfkd_key(country_name(country)))


def _step(record: Mapping[str, Any]) -> StatusStep:
    return StatusStep(**{key: _text(record, key) for key in ("stage", "state", "date", "note")})


def _stored_step(step: StatusInput) -> dict[str, Any]:
    dated = {"date": step.date} if step.date else {}
    return {"stage": step.stage, "state": step.state, **dated, "note": step.note}


def _status_of(application: Mapping[str, Any]) -> dict[str, Any]:
    status = application.get("status")
    return status if isinstance(status, dict) else {}


def stored_posting(posting: PostingInput) -> dict[str, Any]:
    """The fields of a posting that can be edited, as they are stored."""
    return {
        "company": posting.company,
        "title": posting.title,
        "country": posting.country,
        "description": posting.description,
        "source": posting.source,
        "eventName": posting.event_name,
        "externalId": posting.external_id,
        "status": posting.status,
    }


def _read_context(context: ApplicationContext) -> ApplicationDetailsInput:
    """The company research and the answers of a run, checked like anything entered."""
    return ApplicationDetailsInput(
        company_research=context.company_research,
        answered_questions=[
            AnsweredQuestion(
                question=item.get("question", ""),
                answer=item.get("answer", ""),
                origin="before_writing",
            )
            for item in context.answers
        ],
    )


def _format_posting(record: Mapping[str, Any]) -> PostingSchema:
    return PostingSchema(
        company=_text(record, "company"),
        title=_text(record, "title"),
        country=_text(record, "country"),
        description=_text(record, "description"),
        source=_text(record, "source") or None,
        event_name=_text(record, "eventName"),
        external_id=_text(record, "externalId"),
        status=_text(record, "status") or "unknown",
        fetched_at=_moment(record.get("fetchedAt")),
    )


class ApplicationRepository:
    """The applications of one person."""

    def __init__(self, db_client: DatabaseClient, professional_id: str | None = None) -> None:
        profile = db_client.get_professional_data(professional_id=professional_id)
        if not isinstance(profile, dict):
            raise ProfileNotFoundError("No career profile was found.")
        self._db = db_client.db
        self._owner_id = profile["_id"]
        self._owner = {"professionalId": build_professional_id_match(profile["_id"])}

    def _find(self, application_id: str) -> dict[str, Any]:
        found = (
            self._db.applications.find_one({"_id": ObjectId(application_id), **self._owner})
            if ObjectId.is_valid(application_id)
            else None
        )
        if not isinstance(found, dict):
            raise ProfileItemNotFoundError(NOT_FOUND)
        return found

    def _format(self, applications: list[dict[str, Any]]) -> list[ApplicationSchema]:
        posting_ids = [application.get("jobPostingId") for application in applications]
        postings = {
            posting["_id"]: posting
            for posting in self._db.jobPostings.find({"_id": {"$in": posting_ids}, **self._owner})
        }
        documents = {
            field: summarize_documents(
                getattr(self._db, collection),
                collection,
                {
                    "_id": {"$in": [app[field] for app in applications if app.get(field)]},
                    **self._owner,
                },
            )
            for field, collection in _DOCUMENT_FIELDS.values()
        }
        formatted = [
            ApplicationSchema(
                id=str(application["_id"]),
                posting=_format_posting(postings.get(application.get("jobPostingId"), {})),
                status=_step(_status_of(application)),
                history=[_step(step) for step in _records(application.get("statusHistory"))],
                applied_at=_text(application, "appliedAt"),
                channel=_text(application, "channel") or None,
                sent_documents=[str(name) for name in application.get("sentDocuments") or []],
                resume_id=_id_text(application.get("resumeId")),
                cover_letter_id=_id_text(application.get("coverLetterId")),
                resume=documents["resumeId"].get(str(application.get("resumeId"))),
                cover_letter=documents["coverLetterId"].get(str(application.get("coverLetterId"))),
                company_research=_text(application, "companyResearchSummary"),
                answered_questions=[
                    StoredAnswer(**{key: _text(item, key) for key in StoredAnswer.model_fields})
                    for item in _records(application.get("answeredQuestions"))
                ],
                notes=_text(application, "notes"),
                updated_at=_moment(application.get("updatedAt")),
            )
            for application in applications
        ]
        return sorted(formatted, key=lambda application: application.updated_at, reverse=True)

    def list_applications(self) -> list[ApplicationSchema]:
        """Every application with its posting and documents, the latest change first."""
        return self._format(list(self._db.applications.find(self._owner)))

    def _change(
        self, application_id: str, change: Callable[[dict[str, Any]], dict[str, Any]]
    ) -> ApplicationSchema:
        """
        Store what `change` makes of an application in one write. When another change was
        stored meanwhile, this one is worked out again instead of undoing it.
        """
        for _ in range(MAX_WRITE_ATTEMPTS):
            current = self._find(application_id)
            as_read = {"_id": current["_id"], "updatedAt": current.get("updatedAt")}
            fields = {**change(current), "updatedAt": stored_now()}
            if self._db.applications.update_one(as_read, {"$set": fields}).matched_count:
                return self._format([{**current, **fields}])[0]
        raise ProfileBusyError

    def update_posting(self, application_id: str, posting: PostingInput) -> ApplicationSchema:
        """Correct what is stored about the job."""
        application = self._find(application_id)
        self._db.jobPostings.update_one(
            {"_id": application["jobPostingId"], **self._owner}, {"$set": stored_posting(posting)}
        )
        return self._format([application])[0]

    def _document_id(self, name: str, chosen: str | None, current: Any) -> Any:
        """The ID of a chosen document, which must exist unless it was linked already."""
        if not chosen or chosen == str(current):
            return current if chosen else None
        collection = getattr(self._db, _DOCUMENT_FIELDS[name][1])
        found = (
            collection.find_one({"_id": ObjectId(chosen), **self._owner}, {"_id": 1})
            if ObjectId.is_valid(chosen)
            else None
        )
        if not found:
            raise ValueError(f"Choose a {name.replace('_', ' ')} from the list.")
        return found["_id"]

    def update_details(
        self, application_id: str, details: ApplicationDetailsInput
    ) -> ApplicationSchema:
        """Replace everything that can be edited besides the status and the posting."""

        def change(current: dict[str, Any]) -> dict[str, Any]:
            is_unsent = _status_of(current).get("stage") == "preparation"
            if is_unsent and (details.applied_at or details.sent_documents or details.channel):
                raise ValueError("First update the status to say that you applied.")
            return {
                "resumeId": self._document_id("resume", details.resume_id, current.get("resumeId")),
                "coverLetterId": self._document_id(
                    "cover_letter", details.cover_letter_id, current.get("coverLetterId")
                ),
                "sentDocuments": list(details.sent_documents),
                "channel": details.channel,
                "appliedAt": details.applied_at or None,
                "companyResearchSummary": details.company_research,
                "answeredQuestions": [item.model_dump() for item in details.answered_questions],
                "notes": details.notes,
            }

        return self._change(application_id, change)

    def add_status(self, application_id: str, step: StatusInput) -> ApplicationSchema:
        """Take the next step, together with what was sent when it is the first one."""

        def change(current: dict[str, Any]) -> dict[str, Any]:
            stored = _stored_step(step)
            fields: dict[str, Any] = {
                "status": {"stage": step.stage, "state": step.state},
                "statusHistory": [*_records(current.get("statusHistory")), stored],
            }
            if step.stage == "preparation":
                return {**fields, "appliedAt": None, "channel": None, "sentDocuments": []}
            if step.stage == "documents" and step.state == "waiting" and step.date:
                fields["appliedAt"] = current.get("appliedAt") or step.date
            if step.channel:
                fields["channel"] = step.channel
            if step.sent_documents is not None:
                fields["sentDocuments"] = [
                    name
                    for name, (field, _) in _DOCUMENT_FIELDS.items()
                    if name in step.sent_documents and current.get(field)
                ]
            return fields

        return self._change(application_id, change)

    def undo_status(self, application_id: str) -> ApplicationSchema:
        """Take back the last step."""

        def change(current: dict[str, Any]) -> dict[str, Any]:
            history = _records(current.get("statusHistory"))
            if len(history) < 2:
                raise ValueError("There is no step to undo.")
            status = {key: _text(history[-2], key) for key in ("stage", "state")}
            fields: dict[str, Any] = {"status": status, "statusHistory": history[:-1]}
            if status["stage"] == "preparation":
                fields |= {"appliedAt": None, "channel": None, "sentDocuments": []}
            return fields

        return self._change(application_id, change)

    def delete(self, application_id: str) -> None:
        """Delete an application, then its posting and any that a stopped save left alone."""
        application = self._find(application_id)
        self._db.applications.delete_one({"_id": application["_id"]})
        used = {app.get("jobPostingId") for app in self._db.applications.find(self._owner)}
        limit = stored_now() - _ABANDONED_AFTER
        abandoned = {
            posting["_id"]
            for posting in self._db.jobPostings.find(self._owner, {"fetchedAt": 1})
            if (_as_utc(posting.get("fetchedAt")) or limit) < limit
        }
        unused = {application.get("jobPostingId"), *abandoned} - used
        self._db.jobPostings.delete_many({"_id": {"$in": list(unused)}, **self._owner})

    def record_document(
        self,
        document: str,
        record_id: str,
        posting: PostingInput,
        context: ApplicationContext,
    ) -> RecordedApplication:
        """
        Link a saved document to the application for its position, which is created with its
        posting when there is none that is still open. Doing it again changes nothing.
        """
        field = _DOCUMENT_FIELDS[document][0]
        document_id = ObjectId(record_id)
        linked = self._db.applications.find_one({field: document_id, **self._owner})
        if linked:
            return RecordedApplication(id=str(linked["_id"]), is_new=False)

        new_posting = stored_posting(posting)
        postings = [
            stored["_id"]
            for stored in self._db.jobPostings.find(self._owner)
            if _position_key(stored) == _position_key(new_posting)
        ]
        applications = list(
            self._db.applications.find({"jobPostingId": {"$in": postings}, **self._owner})
        )
        known = _read_context(context)
        current = next(
            (app for app in applications if is_open(_text(_status_of(app), "state"))), None
        )
        if current is not None:
            return self._join(current, document, document_id, known)

        taken = {application["jobPostingId"] for application in applications}
        posting_id = next((stored for stored in postings if stored not in taken), None)
        now = stored_now()
        if posting_id is None:
            posting_id = self._db.jobPostings.insert_one(
                {"professionalId": self._owner_id, **new_posting, "fetchedAt": now}
            ).inserted_id
        first = StatusInput(
            stage="preparation", state="to_do", date=local_now().date().isoformat()
        )
        application_id = self._db.applications.insert_one(
            {
                "professionalId": self._owner_id,
                "jobPostingId": posting_id,
                "resumeId": None,
                "coverLetterId": None,
                field: document_id,
                "sentDocuments": [],
                "channel": None,
                "status": {"stage": first.stage, "state": first.state},
                "statusHistory": [_stored_step(first)],
                "appliedAt": None,
                "companyResearchSummary": known.company_research,
                "answeredQuestions": [item.model_dump() for item in known.answered_questions],
                "notes": "",
                "createdAt": now,
                "updatedAt": now,
            }
        ).inserted_id
        return RecordedApplication(id=str(application_id), is_new=True)

    def _join(
        self,
        current: dict[str, Any],
        document: str,
        document_id: ObjectId,
        details: ApplicationDetailsInput,
    ) -> RecordedApplication:
        """Add a document to an application, which keeps the one that was sent."""
        application_id = str(current["_id"])
        if document in (current.get("sentDocuments") or []):
            return RecordedApplication(id=application_id, is_new=False, is_linked=False)

        def change(application: dict[str, Any]) -> dict[str, Any]:
            known = _records(application.get("answeredQuestions"))
            asked = {(_text(item, "question"), _text(item, "answer")) for item in known}
            new = [
                item.model_dump()
                for item in details.answered_questions
                if (item.question, item.answer) not in asked
            ]
            research = _text(application, "companyResearchSummary") or details.company_research
            return {
                _DOCUMENT_FIELDS[document][0]: document_id,
                "companyResearchSummary": research,
                "answeredQuestions": [*known, *new],
            }

        self._change(application_id, change)
        return RecordedApplication(id=application_id, is_new=False)
