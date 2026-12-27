"""
What a run is doing, step by step, in the words people read while they wait.

Every text about progress is here: a short message ("Planning the resume (EN)...") and one
sentence on what happens in that step. They name no tool, file or model.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from typing import NamedTuple

from src.api.schemas import CompileResponse, DocumentType
from src.api.sse import format_sse_event
from src.config import LLMProviderName
from src.prompts.strategy_rules import is_one_page_resume
from src.utils.company_research import BASELINE_STRATEGIES
from src.utils.count_of import count_of
from src.utils.shared_selection import Kept

_LANGUAGE_NAMES = {"en": "English", "fr": "French", "pt-br": "Portuguese"}
# Before the documents: the research, then the Career Database.
_SHARED_STEPS = 2


class RunDocument(NamedTuple):
    """The document a step works on."""

    document_type: DocumentType
    language: str
    strategy: str = ""
    # Laid out straight from the Career Database, without a model.
    from_database: bool = False
    # An earlier run left its blueprint, so only the text is written.
    is_planned: bool = False

    @property
    def is_one_page_resume(self) -> bool:
        """Python lays such a resume out from its plan; a model writes other documents."""
        return is_one_page_resume(self.document_type, self.strategy)

    @property
    def name(self) -> str:
        """As in "Planning the resume (EN)"."""
        kind = "cover letter" if self.document_type == "cover_letter" else "resume"
        if self.strategy == "master_cv" and kind == "resume":
            kind = "Master CV"
        return f"{kind} ({self.language.upper()})"


class StepText(NamedTuple):
    """One step: its kind, what is being done, and what that means."""

    stage: str
    message: str
    detail: str


def researching(company: str, strategy: str, *, reads_links: bool = False) -> StepText:
    """The first step: who the documents are for."""
    if strategy in BASELINE_STRATEGIES:
        return StepText(
            "strategy",
            "Choosing the layout...",
            "Each language has its own resume conventions.",
        )
    sources = "Reading your event links and looking up" if reads_links else "Looking up"
    return StepText(
        "strategy",
        f"Researching {company.strip() or 'the company'}...",
        f"{sources} what the company does and how it hires, to choose the layout and the tone.",
    )


def continuing() -> StepText:
    """The first step of a run that goes on from an earlier one."""
    return StepText(
        "strategy",
        "Continuing...",
        "What is already finished is kept, so only the rest is written.",
    )


def reading_database() -> StepText:
    """The second step: the facts every document is written from."""
    return StepText(
        "profile",
        "Reading your Career Database...",
        "Loading your profile and the documents you saved before.",
    )


def planning(
    document: RunDocument, *, same_entries: bool = False, kept: Kept = ""
) -> StepText:
    """
    Stage 1: what the document tells. `kept` says what it keeps of an earlier resume: its
    entries, or its summary too.
    """
    if kept == "all":
        detail = (
            "Your last saved resume gives the entries and the summary, without an AI model."
        )
    elif kept == "entries" and not same_entries:
        detail = "Your last saved resume gives the entries. The AI model is checking its summary."
    elif same_entries:
        language = _LANGUAGE_NAMES.get(document.language, document.language.upper())
        detail = f"The AI model is writing the same entries in {language}."
    elif document.document_type == "cover_letter":
        detail = "The AI model is choosing what the letter tells, and in which order."
    elif kept == "chosen":
        detail = (
            "The resume you chose gives the entries. The AI model is writing the summary for "
            "this position."
        )
    elif document.strategy == "generalist_online_resume":
        detail = "The AI model is choosing the studies, experience and projects to show."
    else:
        detail = (
            "The AI model is choosing the studies, experience and projects that fit the "
            "position best."
        )
    return StepText("reasoner", f"Planning the {document.name}...", detail)


def writing(document: RunDocument, *, from_plan: bool = False) -> StepText:
    """Stage 2: the text itself. `from_plan`: the page is laid out without a model."""
    if document.from_database:
        detail = "Your saved entries are laid out as they are, without an AI model."
    elif from_plan:
        detail = "The page is laid out exactly as the plan says, without an AI model."
    elif document.is_one_page_resume:
        detail = (
            "The plan has lines in a form of their own, so the AI model is turning it into the "
            "finished text."
        )
    else:
        detail = "The AI model is turning the plan into the finished text."
    return StepText("coder", f"Writing the {document.name}...", detail)


def proofreading(document: RunDocument) -> StepText:
    """The editing call of a cover letter."""
    return StepText(
        "editor",
        f"Proofreading the {document.name}...",
        "The AI model is correcting the wording. A correction that changes a fact is not used.",
    )


def creating_pdf(document: RunDocument, *, again: bool = False) -> StepText:
    """The PDF, the last step of a document."""
    return StepText(
        "compiler",
        f"Creating the PDF of the {document.name}{' again' if again else ''}...",
        "Building the pages from the corrected text."
        if again
        else "Building the pages and counting them.",
    )


def fitting(document: RunDocument) -> StepText:
    """The free correction of a document that is a little too long."""
    return StepText(
        "fit",
        f"Fitting the {document.name} on its pages...",
        "The text is a little too long, so the spacing is being tightened, without the AI model.",
    )


def shortening(document: RunDocument) -> StepText:
    """The free correction of a one-page resume that no spacing makes fit."""
    return StepText(
        "fit",
        f"Shortening the {document.name}...",
        "The text is still too long, so the least relevant parts are being left out, without "
        "the AI model.",
    )


def shortened(max_pages: int | None, change: str) -> str:
    """What the user reads about a resume that had to say less."""
    limit = "one page" if (max_pages or 1) == 1 else count_of(max_pages or 1, "page")
    return f"To fit on {limit}, the resume {change}. The plan says what the page shows now."


def repairing(
    document: RunDocument, compiled: CompileResponse, attempt: int, max_attempts: int
) -> StepText:
    """The model's correction of a document that has errors or is still too long."""
    tries = f"(attempt {attempt} of {max_attempts})"
    if compiled.success:
        limit = compiled.max_pages or 1
        return StepText(
            "repair",
            f"Shortening the {document.name}...",
            f"It has {count_of(compiled.page_count or 0, 'page')} and the limit is {limit}, so "
            f"the AI model is shortening the text {tries}.",
        )
    errors = count_of(len(compiled.diagnostics) or 1, "error")
    return StepText(
        "repair",
        f"Correcting the {document.name}...",
        f"The PDF could not be built because of {errors} in the document, so the AI model is "
        f"correcting it {tries}.",
    )


def count_steps(documents: Sequence[RunDocument], provider: LLMProviderName) -> int:
    """How many steps the documents take, without the research before them."""

    def steps(document: RunDocument) -> int:
        if document.from_database:
            return 2  # writing and PDF
        proofread = document.document_type == "cover_letter" and provider == "gemini"
        return 3 + proofread - document.is_planned

    return sum(map(steps, documents))


@dataclass
class RunSteps:
    """Numbers the steps of one run, as in "step 3 of 9", and reports each one."""

    count: int
    number: int = 0

    @classmethod
    def of_run(cls, documents: Sequence[RunDocument], provider: LLMProviderName) -> RunSteps:
        """A whole run: the research, the Career Database, then every document."""
        return cls(_SHARED_STEPS + count_steps(documents, provider))

    @classmethod
    def from_blueprint(cls, document: RunDocument, provider: LLMProviderName) -> RunSteps:
        """A run that starts from a blueprint, so nothing is planned."""
        return cls(count_steps([document._replace(is_planned=True)], provider))

    def begin(self, text: StepText, document: RunDocument | None = None) -> str:
        """Report the next step."""
        self.number = min(self.number + 1, self.count)
        return self.within(text, document)

    def within(self, text: StepText, document: RunDocument | None = None) -> str:
        """Report more work in the step that is running, such as a repair."""
        about = (
            {"document_type": document.document_type, "language": document.language}
            if document
            else {}
        )
        numbers = {"step": self.number, "step_count": self.count}
        return format_sse_event("status", {**text._asdict(), **numbers, **about})
