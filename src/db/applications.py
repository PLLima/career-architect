"""
Job applications and the postings they answer (`applications` and `jobPostings` in
`def-database-structure.md`).

Both are created when the first document for a position has been saved, or before, when a test
or an interview comes first, and joined by the next document. Every change is one write; where
two records change, the one that others point at is stored first and removed last, so that being
stopped in between leaves an extra posting that no list shows, never an application without one.
"""

from __future__ import annotations

import datetime
import threading
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from functools import cached_property
from typing import Any

from bson.objectid import ObjectId

from src.agents.base import BaseAgent
from src.api.application_schemas import (
    AnsweredQuestion,
    ApplicationDetailsInput,
    ApplicationSchema,
    EnglishDraft,
    EnglishInput,
    EnglishText,
    HistoryStep,
    MatchSchema,
    NewApplicationInput,
    PostingBrief,
    PostingInput,
    PostingSchema,
    PostingSource,
    RecordedApplication,
    StageOrderInput,
    StatusInput,
    StatusStep,
    StoredAnswer,
)
from src.api.fit_view import FirstFit
from src.api.posting_view import sorted_posting
from src.api.profile_schemas import DocumentArchiveCollection
from src.db.application_match import read_match, stored_match
from src.db.application_records import (
    NO_LONGER_STORED,
    as_utc,
    in_current_form,
    is_unsent,
    read_applied_at,
    read_history,
    read_moment,
    read_records,
    read_stage_order,
    read_text,
    was_sent,
)
from src.db.client import DatabaseClient, build_professional_id_match
from src.db.first_fit import FirstFits
from src.db.professional_crud import (
    MAX_WRITE_ATTEMPTS,
    ProfileBusyError,
    ProfileItemNotFoundError,
    ProfileNotFoundError,
    summarize_documents,
)
from src.utils.application_status import check_order, is_open
from src.utils.countries import country_name
from src.utils.english_texts import BRIEF_PARTS, basis_of, is_english, write_in_english
from src.utils.latex_formatting import nfkd_key
from src.utils.local_time import local_now, stored_now
from src.utils.match_career import Career, hash_of, read_career
from src.utils.match_check import Comparison, compare, what_to_compare

NOT_FOUND = "This application is no longer there. Refresh the list."
ALREADY_OPEN = "You already have an open application for this position."
NOTHING_TO_COMPARE = "There was no job posting, so there is nothing to compare."
NO_POSTING_TEXT = "First add the text of the job posting."
NO_STANDARD_FORM = "First put the job posting in its standard form."
FORM_NOT_REPLACED = (
    "The job posting was changed meanwhile, so its standard form stays as it is. "
    "Look at it, and try again."
)
# The standard form of a posting, and which text it was written from.
_FORM_FIELDS = ("brief", "briefBasis")
# A posting without an application this old was left by a save that was cut short.
_ABANDONED_AFTER = datetime.timedelta(hours=1)
# To see that a position has no application and to create one are two steps: requests that come
# together, such as a button selected twice, take them one after the other.
_CREATING = threading.Lock()
# The field that holds each document, and where the document is.
_DOCUMENT_FIELDS: dict[str, tuple[str, DocumentArchiveCollection]] = {
    "resume": ("resumeId", "resumes"),
    "cover_letter": ("coverLetterId", "coverLetters"),
}

# What an application holds until something was sent.
_NOTHING_SENT: dict[str, Any] = {"sentDocuments": [], "channel": None}
# Original texts before translation: omitted from MongoDB when empty.
_OPTIONAL_ORIGINALS = ("companyResearchOriginal", "notesOriginal")


def _id_text(value: Any) -> str | None:
    return str(value) if value else None


def _position_key(posting: Mapping[str, Any]) -> tuple[str, str, str]:
    """The same for one position, however its names were typed."""
    company, title, country = (read_text(posting, key) for key in ("company", "title", "country"))
    return (nfkd_key(company), nfkd_key(title), nfkd_key(country_name(country)))


def _step(record: Mapping[str, Any]) -> StatusStep:
    return StatusStep(**{key: read_text(record, key) for key in ("stage", "state", "date", "note")})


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
        question=read_text(item, "question"),
        answer=read_text(item, "answer"),
        origin=read_text(item, "origin"),
        original_question=read_text(item, "originalQuestion"),
        original_answer=read_text(item, "originalAnswer"),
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
    missing = (text for text, original in texts if not original and not is_english(text))
    return list(dict.fromkeys(missing))


def _posting_to_read(application: ApplicationSchema) -> str:
    """The text of a posting that has no standard form yet; notes about an event have none."""
    posting = application.posting
    is_read = posting.status == "none" or posting.brief.stored()
    return "" if is_read else posting.description.strip()


def _stored_step(step: HistoryStep) -> dict[str, Any]:
    dated = {"date": step.date} if step.date else {}
    return {"stage": step.stage, "state": step.state, **dated, "note": step.note}


def _not_begun() -> dict[str, Any]:
    """The first step of an application, as it is stored: nothing was written for it yet."""
    today = local_now().date().isoformat()
    return _stored_step(HistoryStep(stage="preparation", state="to_do", date=today))


def _is_open(application: Mapping[str, Any]) -> bool:
    """Whether something can still happen in it."""
    history = read_history(application)
    return bool(history) and is_open(read_text(history[-1], "state"))


def _stored_form(brief: PostingBrief | None, basis: str) -> dict[str, Any]:
    """
    A standard form and which text it was written from: only ever stored together, and both
    left out while there is none.
    """
    lines = brief.stored() if brief else None
    return {"brief": lines, "briefBasis": basis} if lines else {}


def _is_form_outdated(posting: Mapping[str, Any]) -> bool:
    """
    Whether the text says something else than the one its standard form was written from. Not
    known for an older form, and without a text there is nothing that it could differ from.
    """
    text, basis = read_text(posting, "description"), read_text(posting, "briefBasis")
    is_shown = posting.get("status") != "none" and _read_brief(posting).stored()
    return bool(is_shown and text and basis) and basis != basis_of(text)


def stored_posting(posting: PostingInput) -> dict[str, Any]:
    """The fields of a posting that can be edited, as they are stored: no `brief` without one."""
    return {
        "company": posting.company,
        "title": posting.title,
        "country": posting.country,
        "description": posting.description,
        "externalId": posting.external_id,
        "status": posting.status,
        **_stored_form(posting.brief, basis_of(posting.description)),
    }


def _replace_posting(fields: Mapping[str, Any]) -> dict[str, Any]:
    """The change that gives a posting these fields, and takes a standard form it lost away."""
    lost = {name: "" for name in _FORM_FIELDS if name not in fields}
    return {"$set": dict(fields), **({"$unset": lost} if lost else {})}


def _format_posting(record: Mapping[str, Any]) -> PostingSchema:
    brief, is_outdated = _read_brief(record), _is_form_outdated(record)
    company, title = read_text(record, "company"), read_text(record, "title")
    description = read_text(record, "description")
    return PostingSchema(
        company=company,
        title=title,
        country=read_text(record, "country"),
        description=description,
        external_id=read_text(record, "externalId"),
        status=read_text(record, "status") or "unknown",
        brief=brief,
        form=[] if brief.stored() else sorted_posting(description, title, company),
        is_brief_outdated=is_outdated,
        text_basis=basis_of(description) if is_outdated else "",
        form_hash=hash_of(brief.stored()) if is_outdated else "",
        fetched_at=read_moment(record.get("fetchedAt")),
    )


class OpenApplicationError(RuntimeError):
    """Raised when a position that is followed already would be followed twice."""

    def __init__(self) -> None:
        super().__init__(ALREADY_OPEN)


class PostingChangedError(RuntimeError):
    """Raised when a standard form is not the one, or not from the text, that was read before."""

    def __init__(self) -> None:
        super().__init__(FORM_NOT_REPLACED)


class _WasSentError(Exception):
    """The employer has another document, which the application keeps."""


@dataclass(frozen=True)
class _Position:
    """What is stored about a company, job title and country already."""

    postings: dict[Any, dict[str, Any]]
    applications: list[dict[str, Any]]

    @property
    def open_application(self) -> dict[str, Any] | None:
        """The application in which something can still happen."""
        return next(filter(_is_open, self.applications), None)

    @property
    def unused_posting_id(self) -> Any:
        """A posting that a stopped save left without its application, or `None`."""
        used = {application.get("jobPostingId") for application in self.applications}
        return next((posting_id for posting_id in self.postings if posting_id not in used), None)

    def find_untouched(
        self, posting: Mapping[str, Any], fields: Mapping[str, Any]
    ) -> dict[str, Any] | None:
        """The application that was created with exactly this, and never changed since."""
        for application in self.applications:
            is_unchanged = application.get("updatedAt") == application.get("createdAt")
            its_posting = self.postings[application["jobPostingId"]]
            is_same = fields.items() <= application.items() and (
                posting.items() <= its_posting.items()
            )
            if is_unchanged and is_same:
                return application
        return None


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
        self._first_fits = FirstFits(self._db, profile)

    @cached_property
    def _career(self) -> Career:
        """What postings are compared with: read once, and only when a match is there."""
        return read_career(self._profile)

    def _find(self, application_id: str) -> dict[str, Any]:
        found = (
            self._db.applications.find_one({"_id": ObjectId(application_id), **self._owner})
            if ObjectId.is_valid(application_id)
            else None
        )
        if not isinstance(found, dict):
            raise ProfileItemNotFoundError(NOT_FOUND)
        return found

    def _to_compare(self, application: ApplicationSchema) -> Comparison:
        """What the posting says and what the app knows about the person."""
        return what_to_compare(
            application.posting.brief.model_dump(),
            [(item.question, item.answer) for item in application.answered_questions],
            self._career,
        )

    def _match_of(
        self, record: Mapping[str, Any], application: ApplicationSchema
    ) -> MatchSchema | None:
        """How well the person matches a posting, when that was checked. An event has none."""
        if application.posting.status == "none":
            return None
        return read_match(record.get("matchScore"), lambda: self._to_compare(application))

    def _first_fit_of(self, application: ApplicationSchema) -> FirstFit | None:
        """What the app works out by itself, as long as there is no match by a model to show."""
        posting, match = application.posting, application.match
        if posting.status == "none" or (match and match.outdated != "method"):
            return None
        return self._first_fits.of(posting.title, posting.description)

    def _format(self, stored: list[dict[str, Any]]) -> list[ApplicationSchema]:
        posting_ids = [application.get("jobPostingId") for application in stored]
        postings = {
            posting["_id"]: posting
            for posting in self._db.jobPostings.find({"_id": {"$in": posting_ids}, **self._owner})
        }
        applications = [
            in_current_form(record, postings.get(record.get("jobPostingId"), {}))
            for record in stored
        ]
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
                status=_step(next(reversed(application["statusHistory"]), {})),
                history=[_step(step) for step in application["statusHistory"]],
                stage_order=read_stage_order(application),
                source=application["source"],
                event_name=application["eventName"],
                source_detail=read_text(application, "sourceDetail"),
                applied_at=read_applied_at(application["statusHistory"]),
                channel=read_text(application, "channel") or None,
                sent_documents=[str(name) for name in application.get("sentDocuments") or []],
                resume_id=_id_text(application.get("resumeId")),
                cover_letter_id=_id_text(application.get("coverLetterId")),
                resume=documents["resumeId"].get(str(application.get("resumeId"))),
                cover_letter=documents["coverLetterId"].get(str(application.get("coverLetterId"))),
                company_research=read_text(application, "companyResearchSummary"),
                answered_questions=[
                    _read_answer(item)
                    for item in read_records(application.get("answeredQuestions"))
                ],
                notes=read_text(application, "notes"),
                company_research_original=read_text(application, "companyResearchOriginal"),
                notes_original=read_text(application, "notesOriginal"),
                created_at=read_moment(application.get("createdAt")),
                updated_at=read_moment(application.get("updatedAt")),
            )
            for application in applications
        ]
        for application, record in zip(formatted, applications, strict=True):
            application.needs_english = bool(
                _posting_to_read(application) or _foreign_texts(application)
            )
            application.match = self._match_of(record, application)
            application.first_fit = self._first_fit_of(application)
        return sorted(formatted, key=lambda application: application.updated_at, reverse=True)

    def list_applications(self) -> list[ApplicationSchema]:
        """Every application with its posting and documents, the latest change first."""
        return self._format(list(self._db.applications.find(self._owner)))

    def read(self, application_id: str) -> ApplicationSchema:
        """One application as the list shows it."""
        return self._format([self._find(application_id)])[0]

    def _older_posting(self, application: Mapping[str, Any]) -> dict[str, Any]:
        """The posting of an application that does not say yet how it was found."""
        if "source" in application:
            return {}
        its_posting = {"_id": application.get("jobPostingId"), **self._owner}
        return self._db.jobPostings.find_one(its_posting) or {}

    def _change(
        self, application_id: str, change: Callable[[dict[str, Any]], dict[str, Any]]
    ) -> ApplicationSchema:
        """
        Store what `change` makes of an application in one write, which also gives an older
        record its new form. When another change was stored meanwhile, this one is worked out
        again instead of undoing it.
        """
        for _ in range(MAX_WRITE_ATTEMPTS):
            stored = self._find(application_id)
            as_read = {"_id": stored["_id"], "updatedAt": stored.get("updatedAt")}
            current = in_current_form(stored, self._older_posting(stored))
            moved = {
                name: value
                for name, value in current.items()
                if name not in stored or stored[name] != value
            }
            fields = {**moved, **change(current), "updatedAt": stored_now()}
            removed = [
                name for name in _OPTIONAL_ORIGINALS if name in fields and not fields[name]
            ]
            kept = {name: value for name, value in fields.items() if name not in removed}
            update = {
                "$set": kept,
                "$unset": dict.fromkeys((*NO_LONGER_STORED, *removed), ""),
            }
            if self._db.applications.update_one(as_read, update).matched_count:
                merged = {
                    name: value
                    for name, value in {**current, **kept}.items()
                    if name not in removed
                }
                return self._format([merged])[0]
        raise ProfileBusyError

    def update_posting(self, application_id: str, posting: PostingInput) -> ApplicationSchema:
        """
        Correct what is stored about the job. A standard form that was not corrected with it
        is not written, and still belongs to the text it was written from.
        """
        application = self._find(application_id)
        its_posting = {"_id": application["jobPostingId"], **self._owner}
        stored = self._db.jobPostings.find_one(its_posting) or {}
        fields = stored_posting(posting)
        change = _replace_posting(fields)
        if posting.brief is None or posting.brief.stored() == _read_brief(stored).stored():
            change = {"$set": {name: fields[name] for name in fields if name not in _FORM_FIELDS}}
        self._db.jobPostings.update_one(its_posting, change)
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
        is_kept = bool(text) and (text == read_text(current, key) or is_english(text))
        return {key: text, original_key: read_text(current, original_key) if is_kept else ""}

    def update_details(
        self, application_id: str, details: ApplicationDetailsInput
    ) -> ApplicationSchema:
        """Replace everything that can be edited besides the posting."""

        def change(current: dict[str, Any]) -> dict[str, Any]:
            history = current["statusHistory"]
            if details.history:
                history = [_stored_step(step) for step in details.history]
            if is_unsent(history) and (details.sent_documents or details.channel):
                raise ValueError("First update the status to say that you applied.")
            return {
                "statusHistory": history,
                "resumeId": self._document_id("resume", details.resume_id, current.get("resumeId")),
                "coverLetterId": self._document_id(
                    "cover_letter", details.cover_letter_id, current.get("coverLetterId")
                ),
                "source": details.source,
                "eventName": details.event_name,
                "sourceDetail": details.source_detail,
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
            history = [*current["statusHistory"], _stored_step(step)]
            check_order((read_text(taken, "stage"), read_text(taken, "date")) for taken in history)
            fields: dict[str, Any] = {"statusHistory": history}
            if step.stage == "preparation":
                return fields | (_NOTHING_SENT if is_unsent(history) else {})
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
            history = current["statusHistory"]
            if len(history) < 2:
                raise ValueError("There is no step to undo.")
            left = history[:-1]
            # What was sent goes with the step that said so, whatever came before it.
            takes_back = is_unsent(left) or (was_sent(history) and not was_sent(left))
            return {"statusHistory": left, **(_NOTHING_SENT if takes_back else {})}

        return self._change(application_id, change)

    def set_stage_order(self, application_id: str, order: StageOrderInput) -> ApplicationSchema:
        """Store the order of the stages at this employer, whatever happened already."""
        return self._change(application_id, lambda _: {"stageOrder": list(order.stages)})

    def draft_english(
        self,
        application_id: str,
        *,
        renews_form: bool = False,
        provider: str | None = None,
        gemini_tier: str | None = None,
        agent: BaseAgent | None = None,
    ) -> EnglishDraft:
        """
        Have a model write what is not in English yet, or only the standard form of the posting
        once more. Nothing is stored.
        """
        application = self.read(application_id)
        foreign, replaced = _foreign_texts(application), None
        if renews_form:
            # As if the form was not there yet, and everything else in English.
            foreign, replaced = [], application.posting.brief.stored()
            application.posting.brief = PostingBrief()
        posting = _posting_to_read(application)
        if renews_form and not posting:
            raise PostingChangedError
        texts = {f"text_{n}": text for n, text in enumerate(foreign, 1)}
        written, model_used = write_in_english(
            posting,
            texts,
            professional_data=self._profile,
            provider=provider,
            gemini_tier=gemini_tier,
            agent=agent,
        )
        return EnglishDraft(
            brief=PostingBrief(**written.brief),
            brief_basis=basis_of(posting) if posting else "",
            replaces=hash_of(replaced) if replaced else "",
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
        its_posting = {"_id": application["jobPostingId"], **self._owner}
        form = _stored_form(english.brief, english.brief_basis)
        if english.replaces:
            self._replace_form(its_posting, form, english.replaces)
        elif form:
            self._db.jobPostings.update_one({**its_posting, "brief": None}, {"$set": form})
        translations = {item.original: item.text for item in english.texts if item.text}
        if english.replaces and not translations:
            # Only the posting changed, in one write.
            return self._format([application])[0]

        def translate(record: Mapping[str, Any], key: str, original_key: str) -> dict[str, Any]:
            text = read_text(record, key)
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
                    for item in read_records(current.get("answeredQuestions"))
                ],
            }

        return self._change(application_id, change)

    def _replace_form(
        self, its_posting: Mapping[str, Any], form: Mapping[str, Any], replaced: str
    ) -> None:
        """
        Put a standard form in the place of another one, in one write, and only while the text
        it was written from and the form that was read with it are both still there.
        """
        stored = self._db.jobPostings.find_one(its_posting) or {}
        found = (basis_of(read_text(stored, "description")), hash_of(_read_brief(stored).stored()))
        if found != (form["briefBasis"], replaced):
            raise PostingChangedError
        # What is changed between reading and writing it is noticed by the write.
        as_read = {key: stored.get(key) for key in ("description", "brief")}
        written = self._db.jobPostings.update_one({**its_posting, **as_read}, {"$set": form})
        if not written.matched_count:
            raise PostingChangedError

    def comparison_of(self, application_id: str) -> Comparison:
        """What is compared for an application; says what has to be done first."""
        application = self.read(application_id)
        posting = application.posting
        if posting.status == "none":
            raise ValueError(NOTHING_TO_COMPARE)
        if not posting.brief.stored():
            raise ValueError(NO_STANDARD_FORM if posting.description else NO_POSTING_TEXT)
        return self._to_compare(application)

    def check_match(
        self,
        comparison: Comparison,
        *,
        provider: str | None = None,
        gemini_tier: str | None = None,
        agent: BaseAgent | None = None,
    ) -> dict[str, Any]:
        """Compare a posting with the career data, as it will be stored. Nothing is yet."""
        compared = compare(
            comparison,
            today=local_now().date(),
            professional_data=self._profile,
            provider=provider,
            gemini_tier=gemini_tier,
            agent=agent,
        )
        return stored_match(compared, comparison.basis)

    def store_match(self, application_id: str, match: Mapping[str, Any]) -> None:
        """
        Store a match in one write. The day of the last change stays: nothing the person
        entered changes, and a form that is open meanwhile can still be saved.
        """
        application = self._find(application_id)
        written = self._db.applications.update_one(
            {"_id": application["_id"], **self._owner}, {"$set": {"matchScore": dict(match)}}
        )
        if not written.matched_count:
            raise ProfileItemNotFoundError(NOT_FOUND)

    def delete(self, application_id: str) -> None:
        """Delete an application, then its posting and any that a stopped save left alone."""
        with _CREATING:
            application = self._find(application_id)
            self._db.applications.delete_one({"_id": application["_id"]})
            used = {app.get("jobPostingId") for app in self._db.applications.find(self._owner)}
            limit = stored_now() - _ABANDONED_AFTER
            abandoned = {
                posting["_id"]
                for posting in self._db.jobPostings.find(self._owner, {"fetchedAt": 1})
                if (as_utc(posting.get("fetchedAt")) or limit) < limit
            }
            unused = {application.get("jobPostingId"), *abandoned} - used
            self._db.jobPostings.delete_many({"_id": {"$in": list(unused)}, **self._owner})

    def _find_position(self, posting: Mapping[str, Any]) -> _Position:
        """What is stored about a position, however its names were typed."""
        postings = {
            stored["_id"]: stored
            for stored in self._db.jobPostings.find(self._owner)
            if _position_key(stored) == _position_key(posting)
        }
        answers_one = {"jobPostingId": {"$in": list(postings)}, **self._owner}
        return _Position(postings, list(self._db.applications.find(answers_one)))

    def _create(
        self, position: _Position, posting: Mapping[str, Any], fields: Mapping[str, Any]
    ) -> dict[str, Any]:
        """
        Store a new application, its posting first. A posting that is there without one gets
        what is known now, so that doing it again after a stop leaves neither of them twice.
        """
        now = stored_now()
        its_posting = {**posting, "fetchedAt": now}
        posting_id = position.unused_posting_id
        if posting_id is None:
            posting_id = self._db.jobPostings.insert_one(
                {"professionalId": self._owner_id, **its_posting}
            ).inserted_id
        else:
            self._db.jobPostings.update_one(
                {"_id": posting_id, **self._owner}, _replace_posting(its_posting)
            )
        application = {
            "professionalId": self._owner_id,
            "jobPostingId": posting_id,
            "resumeId": None,
            "coverLetterId": None,
            **_NOTHING_SENT,
            "companyResearchSummary": "",
            "answeredQuestions": [],
            "notes": "",
            **fields,
            "createdAt": now,
            "updatedAt": now,
        }
        return {**application, "_id": self._db.applications.insert_one(application).inserted_id}

    def track(self, entered: NewApplicationInput) -> ApplicationSchema:
        """
        Follow a position before any document is written for it. The same again, because the
        answer to the first request got lost, gives the application that is there.
        """
        posting = stored_posting(entered.posting)
        fields = {
            "source": entered.source,
            "eventName": entered.event_name,
            "sourceDetail": entered.source_detail,
            "statusHistory": [_stored_step(entered.step)],
        }
        with _CREATING:
            position = self._find_position(posting)
            if position.open_application is not None:
                raise OpenApplicationError
            application = position.find_untouched(posting, fields)
            if application is None:
                application = self._create(position, posting, fields)
        return self._format([application])[0]

    def follow(self, posting: PostingInput, source: PostingSource) -> ApplicationSchema:
        """
        The open application for a position, or a new one in which nothing was done yet. Doing it
        again gives the same one.
        """
        new_posting = stored_posting(posting)
        with _CREATING:
            position = self._find_position(new_posting)
            application = position.open_application
            if application is None:
                fields = {"source": source, "eventName": "", "statusHistory": [_not_begun()]}
                application = self._create(position, new_posting, fields)
        return self._format([application])[0]

    def record_document(
        self,
        document: str,
        record_id: str,
        posting: PostingInput,
        known: ApplicationDetailsInput,
        *,
        application_id: str = "",
    ) -> RecordedApplication:
        """
        Link a saved document to the application it was written for (`application_id`), or
        else to the one for its position, which is created with its posting when there is none
        that is still open. Doing it again changes nothing.
        """
        field = _DOCUMENT_FIELDS[document][0]
        document_id = ObjectId(record_id)
        new_posting = stored_posting(posting)
        with _CREATING:
            linked = self._db.applications.find_one({field: document_id, **self._owner})
            if linked:
                return RecordedApplication(id=str(linked["_id"]), is_new=False)
            position = self._find_position(new_posting)
            # The names may have been corrected since the first document of the same run.
            current = self._find_open(application_id) or position.open_application
            if current is not None:
                return self._join(current, document, document_id, posting, known)
            answers = [_stored_answer(item) for item in known.answered_questions]
            fields = {
                field: document_id,
                "source": known.source,
                "eventName": known.event_name,
                "statusHistory": [_not_begun()],
                "companyResearchSummary": known.company_research,
                "answeredQuestions": answers,
            }
            created = self._create(position, new_posting, fields)
        return RecordedApplication(id=str(created["_id"]), is_new=True)

    def _find_open(self, application_id: str) -> dict[str, Any] | None:
        """This application, when it is the person's and something can still happen in it."""
        try:
            application = self._find(application_id)
        except ProfileItemNotFoundError:
            return None
        return application if _is_open(application) else None

    def _join(
        self,
        current: Mapping[str, Any],
        document: str,
        document_id: ObjectId,
        posting: PostingInput,
        details: ApplicationDetailsInput,
    ) -> RecordedApplication:
        """
        Add a document to an application, which keeps the one that was sent. A posting that was
        followed without its text gets it first; notes about an event are not that text.
        """
        application_id = str(current["_id"])
        if posting.description and posting.status != "none":
            without_text = {"_id": current.get("jobPostingId"), "description": {"$in": ["", None]}}
            self._db.jobPostings.update_one(
                {**without_text, **self._owner}, {"$set": {"description": posting.description}}
            )

        def change(application: dict[str, Any]) -> dict[str, Any]:
            if document in (application.get("sentDocuments") or []):
                raise _WasSentError
            known = read_records(application.get("answeredQuestions"))
            asked = {
                (
                    read_text(item, "originalQuestion") or read_text(item, "question"),
                    read_text(item, "originalAnswer") or read_text(item, "answer"),
                )
                for item in known
            }
            new = [
                _stored_answer(item)
                for item in details.answered_questions
                if (item.question, item.answer) not in asked
            ]
            research = read_text(application, "companyResearchSummary") or details.company_research
            return {
                _DOCUMENT_FIELDS[document][0]: document_id,
                "companyResearchSummary": research,
                "answeredQuestions": [*known, *new],
            }

        try:
            self._change(application_id, change)
        except _WasSentError:
            return RecordedApplication(id=application_id, is_new=False, is_linked=False)
        return RecordedApplication(id=application_id, is_new=False)
