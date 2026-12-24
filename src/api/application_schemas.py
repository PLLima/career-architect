"""
Schemas and checks of job applications and the postings they answer, mirroring
`def-database-structure.md`.
"""

from __future__ import annotations

from collections.abc import Callable
from typing import Annotated, Literal, Self

from pydantic import BaseModel, BeforeValidator, Field, model_validator

from src.api.entered_values import checked, entered_value
from src.api.profile_schemas import ArchivedDocumentSchema
from src.utils.application_status import Stage, State, check_day, check_status
from src.utils.countries import COUNTRY_HINT, country_name, find_country
from src.utils.entry_checks import check_line, check_text

PostingSource = Literal[
    "company_site", "job_board", "event", "recruiter", "referral", "school", "other"
]
PostingStatus = Literal["open", "closed", "unknown"]
Channel = Literal["online_form", "email", "in_person"]
SentDocument = Literal["resume", "cover_letter"]
AnswerOrigin = Literal["before_writing", "application_form", "message"]

MAX_NAME_CHARS = 200
MAX_REFERENCE_CHARS = 100
MAX_DESCRIPTION_CHARS = 200_000
MAX_QUESTION_CHARS = 1_000
MAX_ANSWERS = 100


def _text(check: Callable[[object, int], str], max_chars: int, what: str = "") -> BeforeValidator:
    """A text of at most `max_chars`, which cannot be empty when `what` says what to enter."""

    def validate(raw: object) -> str:
        with entered_value():
            text = check(raw, max_chars)
            if what and not text:
                raise ValueError(f"Enter {what}.")
            return text

    return BeforeValidator(validate)


def _known_country(raw: str) -> str:
    if find_country(raw) is None:
        raise ValueError(COUNTRY_HINT)
    return country_name(raw)


_LongText = Annotated[str, _text(check_text, 5_000)]
_Day = Annotated[str, checked(check_day)]


class AnsweredQuestion(BaseModel):
    """A question somebody asked about the application, and the answer that was given."""

    question: Annotated[str, _text(check_line, MAX_QUESTION_CHARS, "the question")]
    answer: Annotated[str, _text(check_text, 5_000, "the answer")]
    origin: AnswerOrigin = "application_form"


class PostingInput(BaseModel):
    """What somebody applies to."""

    company: Annotated[str, _text(check_line, MAX_NAME_CHARS, "the company")]
    title: Annotated[str, _text(check_line, MAX_NAME_CHARS, "the job title")]
    country: Annotated[str, checked(_known_country)]
    description: Annotated[str, _text(check_text, MAX_DESCRIPTION_CHARS)] = ""
    source: PostingSource | None = None
    event_name: Annotated[str, _text(check_line, MAX_NAME_CHARS)] = ""
    external_id: Annotated[str, _text(check_line, MAX_REFERENCE_CHARS)] = ""
    status: PostingStatus = "unknown"

    @model_validator(mode="after")
    def _only_an_event_has_a_name(self) -> Self:
        if self.source != "event":
            self.event_name = ""
        return self


class ApplicationDetailsInput(BaseModel):
    """What can be edited in an application, besides its status and its posting."""

    resume_id: str | None = Field(default=None, max_length=64)
    cover_letter_id: str | None = Field(default=None, max_length=64)
    sent_documents: list[SentDocument] = Field(default_factory=list, max_length=2)
    channel: Channel | None = None
    applied_at: _Day = ""
    company_research: _LongText = ""
    answered_questions: list[AnsweredQuestion] = Field(
        default_factory=list, max_length=MAX_ANSWERS
    )
    notes: _LongText = ""

    @model_validator(mode="after")
    def _sent_documents_exist(self) -> Self:
        written = {"resume": self.resume_id, "cover_letter": self.cover_letter_id}
        with entered_value():
            for name in self.sent_documents:
                if not written[name]:
                    raise ValueError(f"Choose the {name.replace('_', ' ')} that you sent.")
        self.sent_documents = [name for name in written if name in self.sent_documents]
        return self


class StatusInput(BaseModel):
    """The next step of an application, and with the first one what was sent and how."""

    stage: Stage
    state: State
    date: _Day = ""
    note: _LongText = ""
    channel: Channel | None = None
    sent_documents: list[SentDocument] | None = Field(default=None, max_length=2)

    @model_validator(mode="after")
    def _is_possible(self) -> Self:
        with entered_value():
            check_status(self.stage, self.state)
        return self


class ApplicationContext(BaseModel):
    """
    What the Studio knows about a position when its document is saved. It is checked when
    it is stored: nothing in it may keep the document itself from being saved.
    """

    description: str = ""
    event_name: str = ""
    company_research: str = ""
    answers: list[dict[str, str]] = Field(default_factory=list)


class StatusStep(BaseModel):
    """One step of an application."""

    stage: str
    state: str
    date: str = ""
    note: str = ""


class StoredAnswer(BaseModel):
    """A stored question and answer."""

    question: str
    answer: str
    origin: str


class PostingSchema(BaseModel):
    """A stored job posting."""

    company: str
    title: str
    country: str
    description: str = ""
    source: str | None = None
    event_name: str = ""
    external_id: str = ""
    status: str = "unknown"
    fetched_at: str = ""


class ApplicationSchema(BaseModel):
    """A stored application with its posting and the documents written for it."""

    id: str
    posting: PostingSchema
    status: StatusStep
    history: list[StatusStep]
    applied_at: str = ""
    channel: str | None = None
    sent_documents: list[str] = Field(default_factory=list)
    resume_id: str | None = None
    cover_letter_id: str | None = None
    # `None` with an ID: the document was deleted since.
    resume: ArchivedDocumentSchema | None = None
    cover_letter: ArchivedDocumentSchema | None = None
    company_research: str = ""
    answered_questions: list[StoredAnswer] = Field(default_factory=list)
    notes: str = ""
    updated_at: str = ""


class ApplicationsResponse(BaseModel):
    """Every application, the latest change first."""

    applications: list[ApplicationSchema]


class DeleteApplicationResponse(BaseModel):
    """What was deleted: the documents stay in Saved Documents."""

    id: str
    deleted: bool = True


class RecordedApplication(BaseModel):
    """The application a saved document belongs to."""

    id: str
    # It did not exist before.
    is_new: bool
    # `False` when the application keeps the document that was sent.
    is_linked: bool = True
