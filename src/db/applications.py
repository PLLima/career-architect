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

from src.agents.base import BaseAgent
from src.api.application_schemas import (
    AnsweredQuestion,
    ApplicationContext,
    ApplicationDetailsInput,
    ApplicationSchema,
    EnglishDraft,
    EnglishInput,
    EnglishText,
    HistoryStep,
    PostingBrief,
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
from src.utils.application_status import check_order, is_open
from src.utils.countries import country_name
from src.utils.english_texts import BRIEF_PARTS, is_english, write_in_english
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

# What an application holds until something was sent.
_NOTHING_SENT: dict[str, Any] = {"sentDocuments": [], "channel": None, "appliedAt": None}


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


def _applied_at(history: list[dict[str, Any]]) -> str | None:
    """The day of the step that sent the documents."""
    return next((step.get("date") for step in history if _text(step, "stage") == "documents"), None)


def _stored_answer(item: AnsweredQuestion) -> dict[str, Any]:
    originals = {
        "originalQuestion": item.original_question,
        "originalAnswer": item.original_answer,
    }
    return {
        "question": item.question,
        "answer": item.answer,
        "origin": item.origin,
        **{key: text for key, text in originals.items() if text},
    }


def _read_answer(item: Mapping[str, Any]) -> StoredAnswer:
    return StoredAnswer(
        question=_text(item, "question"),
        answer=_text(item, "answer"),
        origin=_text(item, "origin"),
        original_question=_text(item, "originalQuestion"),
        original_answer=_text(item, "originalAnswer"),
    )


def _read_brief(posting: Mapping[str, Any]) -> PostingBrief:
    """The standard form of a posting. What cannot be read is left out."""
    brief = posting.get("brief")
    parts = brief if isinstance(brief, dict) else {}
    return PostingBrief(
        **{
            part: [line for line in lines if isinstance(line, str)]
            for part, lines in parts.items()
            if part in BRIEF_PARTS and isinstance(lines, list)
        }
    )


def _foreign_texts(application: ApplicationSchema) -> list[str]:
    """The texts of an application that are neither in English nor translated yet."""
    texts = [
        (application.company_research, application.company_research_original),
        (application.notes, application.notes_original),
        *(
            pair
            for item in application.answered_questions
            for pair in (
                (item.question, item.original_question),
                (item.answer, item.original_answer),
            )
        ),
    ]
    return list(dict.fromkeys(text for text, original in texts if not original and not is_english(text)))


def _posting_to_read(application: ApplicationSchema) -> str:
    """The text of a posting that has no standard form yet; notes about an event have none."""
    posting = application.posting
    is_read = posting.status == "none" or posting.brief.stored()
    return "" if is_read else posting.description.strip()


def _stored_step(step: HistoryStep) -> dict[str, Any]:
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
        "brief": posting.brief.stored(),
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
        brief=_read_brief(record),
        fetched_at=_moment(record.get("fetchedAt")),
    )


class ApplicationRepository:
    """The applications of one person."""

    def __init__(self, db_client: DatabaseClient, professional_id: str | None = None) -> None:
        profile = db_client.get_professional_data(professional_id=professional_id)
        if not isinstance(profile, dict):
            raise ProfileNotFoundError("No career profile was found.")
        self._db = db_client.db
        self._profile = profile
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
                    _read_answer(item) for item in _records(application.get("answeredQuestions"))
                ],
                notes=_text(application, "notes"),
                company_research_original=_text(application, "companyResearchOriginal"),
                notes_original=_text(application, "notesOriginal"),
                updated_at=_moment(application.get("updatedAt")),
            )
            for application in applications
        ]
        for application in formatted:
            application.needs_english = bool(
                _posting_to_read(application) or _foreign_texts(application)
            )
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

    @staticmethod
    def _edited(
        current: Mapping[str, Any], key: str, original_key: str, text: str
    ) -> dict[str, Any]:
        """A text and its original, which goes when the text is new and not in English."""
        is_kept = bool(text) and (text == _text(current, key) or is_english(text))
        return {key: text, original_key: _text(current, original_key) if is_kept else ""}

    def update_details(
        self, application_id: str, details: ApplicationDetailsInput
    ) -> ApplicationSchema:
        """Replace everything that can be edited besides the posting."""

        def change(current: dict[str, Any]) -> dict[str, Any]:
            stage = _text(_status_of(current), "stage")
            fields: dict[str, Any] = {}
            if details.history:
                last = details.history[-1]
                stage = last.stage
                history = [_stored_step(step) for step in details.history]
                fields = {
                    "status": {"stage": stage, "state": last.state},
                    "statusHistory": history,
                    "appliedAt": None if stage == "preparation" else _applied_at(history),
                }
            if stage == "preparation" and (details.sent_documents or details.channel):
                raise ValueError("First update the status to say that you applied.")
            return {
                **fields,
                "resumeId": self._document_id("resume", details.resume_id, current.get("resumeId")),
                "coverLetterId": self._document_id(
                    "cover_letter", details.cover_letter_id, current.get("coverLetterId")
                ),
                "sentDocuments": list(details.sent_documents),
                "channel": details.channel,
                "answeredQuestions": [_stored_answer(item) for item in details.answered_questions],
                **self._edited(
                    current, "companyResearchSummary", "companyResearchOriginal",
                    details.company_research,
                ),
                **self._edited(current, "notes", "notesOriginal", details.notes),
            }

        return self._change(application_id, change)

    def add_status(self, application_id: str, step: StatusInput) -> ApplicationSchema:
        """Take the next step, together with what was sent when it is the first one."""

        def change(current: dict[str, Any]) -> dict[str, Any]:
            history = [*_records(current.get("statusHistory")), _stored_step(step)]
            check_order((_text(taken, "stage"), _text(taken, "date")) for taken in history)
            fields: dict[str, Any] = {
                "status": {"stage": step.stage, "state": step.state},
                "statusHistory": history,
            }
            if step.stage == "preparation":
                return fields | _NOTHING_SENT
            fields["appliedAt"] = _applied_at(history)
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
                return fields | _NOTHING_SENT
            return fields | {"appliedAt": _applied_at(history[:-1])}

        return self._change(application_id, change)

    def draft_english(
        self,
        application_id: str,
        *,
        provider: str | None = None,
        gemini_tier: str | None = None,
        agent: BaseAgent | None = None,
    ) -> EnglishDraft:
        """Have a model write what is not in English yet. Nothing is stored."""
        application = self._format([self._find(application_id)])[0]
        texts = {f"text_{n}": text for n, text in enumerate(_foreign_texts(application), 1)}
        written, model_used = write_in_english(
            _posting_to_read(application),
            texts,
            professional_data=self._profile,
            provider=provider,
            gemini_tier=gemini_tier,
            agent=agent,
        )
        return EnglishDraft(
            brief=PostingBrief(**written.brief),
            texts=[
                EnglishText(original=texts[name], text=text)
                for name, text in written.texts.items()
            ],
            left_out=written.left_out,
            model_used=model_used,
        )

    def put_in_english(self, application_id: str, english: EnglishInput) -> ApplicationSchema:
        """
        Store what `draft_english` wrote, the posting first: stopped in between, the texts
        are only asked for again. A text that is no longer the one translated stays.
        """
        application = self._find(application_id)
        brief = english.brief.stored()
        if brief:
            self._db.jobPostings.update_one(
                {"_id": application["jobPostingId"], "brief": None, **self._owner},
                {"$set": {"brief": brief}},
            )
        translations = {item.original: item.text for item in english.texts if item.text}

        def translate(record: Mapping[str, Any], key: str, original_key: str) -> dict[str, Any]:
            text = _text(record, key)
            return {key: translations[text], original_key: text} if text in translations else {}

        def change(current: dict[str, Any]) -> dict[str, Any]:
            return {
                **translate(current, "companyResearchSummary", "companyResearchOriginal"),
                **translate(current, "notes", "notesOriginal"),
                "answeredQuestions": [
                    {
                        **item,
                        **translate(item, "question", "originalQuestion"),
                        **translate(item, "answer", "originalAnswer"),
                    }
                    for item in _records(current.get("answeredQuestions"))
                ],
            }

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
                **_NOTHING_SENT,
                "status": {"stage": first.stage, "state": first.state},
                "statusHistory": [_stored_step(first)],
                "companyResearchSummary": known.company_research,
                "answeredQuestions": [_stored_answer(item) for item in known.answered_questions],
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
            asked = {
                (
                    _text(item, "originalQuestion") or _text(item, "question"),
                    _text(item, "originalAnswer") or _text(item, "answer"),
                )
                for item in known
            }
            new = [
                _stored_answer(item)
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
