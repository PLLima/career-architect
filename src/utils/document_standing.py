"""
How well each saved document did, so that new ones learn from those that worked.

What counts is what an employer did after it had read a document: a test passed before the
resume was sent says nothing about the resume, and a letter that was not sent says nothing.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from enum import IntEnum
from typing import Any, Final

from src.db.application_records import read_history, read_text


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
