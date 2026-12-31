"""
Schemas and checks of job applications and the postings they answer, mirroring
`def-database-structure.md`.
"""

from __future__ import annotations

from collections.abc import Callable
from typing import Annotated, Literal, Self

from pydantic import BaseModel, BeforeValidator, Field, model_validator

from src.api.entered_values import checked, entered_value
from src.api.fit_view import FirstFit
from src.api.posting_view import SortedPart
from src.api.profile_schemas import ArchivedDocumentSchema
from src.utils.application_status import (
    Stage,
    State,
    check_day,
    check_order,
    check_stage_order,
    check_status,
)
from src.utils.countries import COUNTRY_HINT, country_name, find_country
from src.utils.entry_checks import check_line, check_text
from src.utils.match_score import LineKind, MatchLevel, MatchPartName, Verdict

PostingSource = Literal[
    "company_site", "job_board", "job_digest", "social_network", "search", "event", "recruiter",
    "referral", "school", "other",
]  # fmt: skip
# `none`: a handout or a letter on one's own initiative answers no posting.
PostingStatus = Literal["open", "closed", "none", "unknown"]
Channel = Literal["online_form", "email", "in_person", "through_someone", "mail", "other"]
SentDocument = Literal["resume", "cover_letter"]
AnswerOrigin = Literal["before_writing", "application_form", "message", "interview"]

MAX_NAME_CHARS = 200
MAX_REFERENCE_CHARS = 100
MAX_DESCRIPTION_CHARS = 200_000
MAX_QUESTION_CHARS = 1_000
MAX_ANSWERS = 100
MAX_STEPS = 100
MAX_BRIEF_LINES = 40
MAX_BRIEF_LINE_CHARS = 500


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


def _lines(raw: object) -> list[str]:
    """The lines of one part of a job posting, without empty ones."""
    with entered_value():
        if not isinstance(raw, list):
            raise ValueError("Enter this as a list of texts.")  # noqa: TRY004
        lines = [text for line in raw if (text := check_line(line, MAX_BRIEF_LINE_CHARS))]
        if len(lines) > MAX_BRIEF_LINES:
            raise ValueError(f"Use at most {MAX_BRIEF_LINES} lines.")
        return lines


def _stage_order(raw: object) -> list[str]:
    with entered_value():
        return check_stage_order(raw)


_LongText = Annotated[str, _text(check_text, 5_000)]
_Day = Annotated[str, checked(check_day)]
_Lines = Annotated[list[str], BeforeValidator(_lines)]
# A SHA-256, or "" for none.
_Basis = Annotated[str, Field(pattern=r"^([0-9a-f]{64})?$")]


class AnsweredQuestion(BaseModel):
    """A question somebody asked about the application, and the answer that was given."""

    question: Annotated[str, _text(check_line, MAX_QUESTION_CHARS, "the question")]
    answer: Annotated[str, _text(check_text, 5_000, "the answer")]
    origin: AnswerOrigin = "application_form"
    # As they were before the app put them in English: the words that were really sent.
    original_question: _LongText = ""
    original_answer: _LongText = ""


class PostingBrief(BaseModel):
    """What a job posting says, in English and always in the same parts."""

    summary: _Lines = Field(default_factory=list)
    responsibilities: _Lines = Field(default_factory=list)
    requirements: _Lines = Field(default_factory=list)
    preferred: _Lines = Field(default_factory=list)
    tools: _Lines = Field(default_factory=list)
    conditions: _Lines = Field(default_factory=list)
    process: _Lines = Field(default_factory=list)
    team: _Lines = Field(default_factory=list)
    other: _Lines = Field(default_factory=list)

    def stored(self) -> dict[str, list[str]] | None:
        """The parts that say something, or `None`."""
        return {part: lines for part, lines in self.model_dump().items() if lines} or None


class FoundThrough(BaseModel):
    """How somebody found a position. It is about the person: others found it another way."""

    source: PostingSource | None = None
    event_name: Annotated[str, _text(check_line, MAX_NAME_CHARS)] = ""
    # What it was, when the source is none of the others.
    source_detail: Annotated[str, _text(check_line, MAX_NAME_CHARS)] = ""

    @model_validator(mode="after")
    def _each_text_has_its_source(self) -> Self:
        if self.source != "event":
            self.event_name = ""
        if self.source != "other":
            self.source_detail = ""
        return self


class PostingInput(BaseModel):
    """What somebody applies to, as it is for everybody."""

    company: Annotated[str, _text(check_line, MAX_NAME_CHARS, "the company")]
    title: Annotated[str, _text(check_line, MAX_NAME_CHARS, "the job title")]
    country: Annotated[str, checked(_known_country)]
    description: Annotated[str, _text(check_text, MAX_DESCRIPTION_CHARS)] = ""
    external_id: Annotated[str, _text(check_line, MAX_REFERENCE_CHARS)] = ""
    status: PostingStatus = "unknown"
    # A form that is new here was written or corrected for this text. `None` leaves the one
    # that is there, and a text that is new then makes it out of date.
    brief: PostingBrief | None = None


class HistoryStep(BaseModel):
    """One step of an application."""

    stage: Stage
    state: State
    date: _Day = ""
    note: _LongText = ""

    @model_validator(mode="after")
    def _is_possible(self) -> Self:
        with entered_value():
            check_status(self.stage, self.state)
        return self


class ApplicationDetailsInput(FoundThrough):
    """
    What can be edited in an application, besides its posting. The last step of `history` is
    where it stands, and its first one with documents says when they were sent.
    """

    resume_id: str | None = Field(default=None, max_length=64)
    cover_letter_id: str | None = Field(default=None, max_length=64)
    sent_documents: list[SentDocument] = Field(default_factory=list, max_length=2)
    channel: Channel | None = None
    # `None` leaves the history as it is.
    history: list[HistoryStep] | None = Field(default=None, min_length=1, max_length=MAX_STEPS)
    company_research: _LongText = ""
    answered_questions: list[AnsweredQuestion] = Field(
        default_factory=list, max_length=MAX_ANSWERS
    )
    notes: _LongText = ""

    @model_validator(mode="after")
    def _fits_together(self) -> Self:
        written = {"resume": self.resume_id, "cover_letter": self.cover_letter_id}
        with entered_value():
            for name in self.sent_documents:
                if not written[name]:
                    raise ValueError(f"Choose the {name.replace('_', ' ')} that you sent.")
            check_order((step.stage, step.date) for step in self.history or ())
        self.sent_documents = [name for name in written if name in self.sent_documents]
        return self


class StatusInput(HistoryStep):
    """The next step of an application, and with the first one what was sent and how."""

    channel: Channel | None = None
    sent_documents: list[SentDocument] | None = Field(default=None, max_length=2)


class NewApplicationInput(FoundThrough):
    """A position that is followed before a document is written for it, and what happened."""

    posting: PostingInput
    step: HistoryStep


class StageOrderInput(BaseModel):
    """The order of the stages at one employer; empty for the usual one."""

    stages: Annotated[list[Stage], BeforeValidator(_stage_order)]


class EnglishText(BaseModel):
    """One text of an application, as it was and in English."""

    original: _LongText
    text: _LongText


class EnglishInput(BaseModel):
    """What an application gets in English. A text that changed meanwhile keeps its change."""

    brief: PostingBrief = Field(default_factory=PostingBrief)
    # Which text of the posting `brief` was written from (`basis_of`); "" without one.
    brief_basis: _Basis = ""
    # The standard form that `brief` takes the place of (`hash_of`), when there was one. "" only
    # writes a form where there is none.
    replaces: _Basis = ""
    texts: list[EnglishText] = Field(default_factory=list, max_length=2 * MAX_ANSWERS + 2)

    @model_validator(mode="after")
    def _says_what_its_form_was_written_from(self) -> Self:
        has_form = bool(self.brief.stored())
        with entered_value():
            if has_form != bool(self.brief_basis):
                raise ValueError("Say which text the standard form was written from.")
            if self.replaces and not has_form:
                raise ValueError("A standard form is only replaced with another one.")
        return self


class EnglishDraft(EnglishInput):
    """What a model wrote, and what of it was not used because it changed a fact."""

    left_out: list[str] = Field(default_factory=list)
    model_used: str = ""


class ApplicationContext(BaseModel):
    """
    What the Studio knows about a position when its document is saved. It is checked when
    it is stored: nothing in it may keep the document itself from being saved.
    """

    # The application the document was written for, once an earlier one of its run has it.
    application_id: str = ""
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
    original_question: str = ""
    original_answer: str = ""


class PostingSchema(BaseModel):
    """A stored job posting."""

    company: str
    title: str
    country: str
    description: str = ""
    external_id: str = ""
    status: str = "unknown"
    brief: PostingBrief = Field(default_factory=PostingBrief)
    # The text in the same parts, sorted without a model, as long as there is no `brief`. It is
    # worked out for the answer and never stored.
    form: list[SortedPart] = Field(default_factory=list)
    # The text was changed after `brief` was written from it. `False` when nobody knows.
    is_brief_outdated: bool = False
    # Of an outdated form only: what says as `brief_basis` and `replaces` of an `EnglishInput`
    # that this form still fits this text.
    text_basis: str = ""
    form_hash: str = ""
    fetched_at: str = ""


# Why a part of a match does not count: fewer lines than a number needs, no focus area, nothing
# about the work in the posting, or no line with an answer that counts.
NotCountedReason = Literal["", "too_few", "no_focus_areas", "nothing_said", "nothing_counts"]


class MatchProof(BaseModel):
    """What proves a line, with its title at that time: an entry, an answer or the place."""

    section: str
    # Empty for an answer and for the place, which are no entries.
    id: str
    title: str


class MatchLine(BaseModel):
    """One thing a posting says, and how it compares."""

    text: str
    kind: LineKind
    verdict: Verdict
    proof: list[MatchProof] = Field(default_factory=list)
    # Why it has this verdict. Empty when what the model wrote could not be trusted.
    note: str = ""


class MatchPart(BaseModel):
    """One part of the number and the lines it is made of."""

    name: MatchPartName
    points: float
    max_points: int
    # `None` when it does not count.
    percent: int | None = None
    # How much of the number it makes, in percent.
    share: int
    reason: NotCountedReason = ""
    lines: list[MatchLine] = Field(default_factory=list)


class MatchSchema(BaseModel):
    """How much of what a posting asks for the Career Database proves."""

    # `None`: too few lines count for a number.
    score: int | None = None
    level: MatchLevel | None = None
    parts: list[MatchPart] = Field(default_factory=list)
    # They do not change the number: one that does not fit can rule a position out.
    conditions: list[MatchLine] = Field(default_factory=list)
    checked_at: str
    # Why it has to be checked again: the posting, an answer or the Career Database changed, or
    # the method did, which leaves nothing to show.
    outdated: Literal["", "changed", "method"] = ""


class ApplicationSchema(BaseModel):
    """A stored application with its posting and the documents written for it."""

    id: str
    posting: PostingSchema
    status: StatusStep
    history: list[StatusStep]
    # Empty: the usual order.
    stage_order: list[str] = Field(default_factory=list)
    source: str | None = None
    event_name: str = ""
    source_detail: str = ""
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
    # As they were before the app put them in English.
    company_research_original: str = ""
    notes_original: str = ""
    # Whether something in it is not in English yet, or the posting not in its standard form.
    needs_english: bool = False
    # `None`: not checked, or not readable any more.
    match: MatchSchema | None = None
    # Worked out without a model, as long as there is no `match` to show.
    first_fit: FirstFit | None = None
    created_at: str = ""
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
