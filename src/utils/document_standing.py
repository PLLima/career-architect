"""
How well each saved document did, so that new ones learn from those that worked.

What counts is what an employer did after it had read a document: a test passed before the
resume was sent says nothing about the resume, and a letter that was not sent says nothing.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from enum import IntEnum
from typing import Any, Final, Literal, get_args

from src.db.application_records import read_history, read_text, was_sent


class Standing(IntEnum):
    """What came after a document was sent, the best one the highest."""

    REJECTED = -2
    NO_ANSWER = -1
    # Not sent, still waiting, withdrawn, canceled, or never recorded.
    UNKNOWN = 0
    WAITING_LIST = 1
    ASSESSMENT = 2
    INTERVIEW = 3
    OFFER = 4

    @property
    def got_further(self) -> bool:
        """Whether the employer went on after reading the document."""
        return self > Standing.UNKNOWN


# The field of an application that links each document.
_LINKS: Final = {"resume": "resumeId", "cover_letter": "coverLetterId"}
_LATER_STAGES: Final = {
    "assessment": Standing.ASSESSMENT,
    "interview": Standing.INTERVIEW,
    "checks": Standing.INTERVIEW,
    "offer": Standing.OFFER,
}
_REFUSALS: Final = {
    ("documents", "rejected"): Standing.REJECTED,
    ("documents", "no_answer"): Standing.NO_ANSWER,
}


# The same for people, who also want to know why nothing is known. When a document was sent to
# several employers, the first of these says it: the best result, or else the worst.
Outcome = Literal[
    "offer", "interview", "assessment", "waiting_list", "rejected", "no_answer", "waiting",
    "withdrawn", "canceled", "not_sent", "unknown",
]  # fmt: skip
_OUTCOMES: Final[tuple[Outcome, ...]] = get_args(Outcome)
_OUTCOME_OF: Final[dict[Standing, Outcome]] = {
    Standing.OFFER: "offer",
    Standing.INTERVIEW: "interview",
    Standing.ASSESSMENT: "assessment",
    Standing.WAITING_LIST: "waiting_list",
    Standing.REJECTED: "rejected",
    Standing.NO_ANSWER: "no_answer",
}


def judge_document(application: Mapping[str, Any] | None, document: str) -> Standing:
    """
    How far an application got once its `document` ("resume" or "cover_letter") was sent.

    A later stage counts whatever happened there in the end. Without one, the last answer to
    the documents decides, and a waiting list is a good one unless a refusal followed.
    """
    sent = application.get("sentDocuments") if application else None
    if application is None or not isinstance(sent, list) or document not in sent:
        return Standing.UNKNOWN
    steps = [
        (read_text(step, "stage"), read_text(step, "state")) for step in read_history(application)
    ]
    first = next((n for n, (stage, _) in enumerate(steps) if stage == "documents"), len(steps))
    since = steps[first:]
    furthest = max(
        (_LATER_STAGES.get(stage, Standing.UNKNOWN) for stage, _ in since),
        default=Standing.UNKNOWN,
    )
    if furthest.got_further or not since:
        return furthest
    if since[-1] in _REFUSALS:
        return _REFUSALS[since[-1]]
    was_listed = ("documents", "waitlisted") in since
    return Standing.WAITING_LIST if was_listed else Standing.UNKNOWN


def _outcome_of(application: Mapping[str, Any], document: str) -> Outcome:
    """What became of a `document` that an application links."""
    if found := _OUTCOME_OF.get(judge_document(application, document)):
        return found
    history, sent = read_history(application), application.get("sentDocuments")
    if not was_sent(history):
        return "not_sent"
    if not sent or not isinstance(sent, list):
        return "unknown"
    if document not in sent:
        return "not_sent"
    last: dict[str, Outcome] = {"withdrawn": "withdrawn", "canceled": "canceled"}
    return last.get(read_text(history[-1], "state"), "waiting")


def read_outcomes(applications: Iterable[Mapping[str, Any]]) -> dict[str, Outcome]:
    """What became of each resume that an application links, by its ID."""
    results: dict[str, list[Outcome]] = {}
    for application in applications:
        if resume_id := application.get(_LINKS["resume"]):
            results.setdefault(str(resume_id), []).append(_outcome_of(application, "resume"))
    return {resume_id: min(found, key=_OUTCOMES.index) for resume_id, found in results.items()}


def read_standings(applications: Iterable[Mapping[str, Any]]) -> dict[str, Standing]:
    """
    How well each document did, by its ID. One that was sent to several employers is as good
    as its best result when one of them went on, and else as its worst.
    """
    results: dict[str, list[Standing]] = {}
    for application in applications:
        for document, link in _LINKS.items():
            if document_id := application.get(link):
                results.setdefault(str(document_id), []).append(
                    judge_document(application, document)
                )
    return {
        document_id: max(found) if max(found).got_further else min(found)
        for document_id, found in results.items()
    }
