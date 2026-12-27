"""The answers that are stored with a person's applications, to suggest them again."""

from __future__ import annotations

import datetime
from collections.abc import Mapping
from typing import Any

from src.db.application_records import read_records
from src.db.client import build_professional_id_match
from src.utils.earlier_answers import AskedPosition, EarlierAnswer
from src.utils.entry_checks import check_line

_ORIGIN = "before_writing"
_MAX_NAME_CHARS = 300
_MAX_TEXT_CHARS = 5_000


def _read_position(posting: Mapping[str, Any]) -> AskedPosition:
    """The position of a stored posting. Raises a `ValueError` for one that cannot be named."""
    company, title, country = (
        check_line(posting.get(name), _MAX_NAME_CHARS) for name in ("company", "title", "country")
    )
    if not company:
        raise ValueError("This posting names no company.")
    return AskedPosition.of(company, title, country, str(posting.get("description") or ""))


def _read_answers(
    application: Mapping[str, Any], posting: Mapping[str, Any]
) -> list[EarlierAnswer]:
    """
    What was answered before the documents of an application were written, the last answer
    first. A record of another shape has nothing to suggest.
    """
    created_at = application["createdAt"]
    # The database returns a moment in UTC without saying so.
    moment = created_at if created_at.tzinfo else created_at.replace(tzinfo=datetime.UTC)
    try:
        position = _read_position(posting)
        given = [
            tuple(check_line(item.get(name), _MAX_TEXT_CHARS) for name in ("question", "answer"))
            for item in read_records(application.get("answeredQuestions"))
            if item.get("origin") == _ORIGIN
        ]
    except ValueError:
        return []
    day = moment.astimezone().date()
    return [
        EarlierAnswer(question, answer, position, day)
        for question, answer in reversed(given)
        if answer
    ]


def read_earlier_answers(db: Any, professional_id: Any) -> list[EarlierAnswer]:
    """What a person answered before documents were written, the last application first."""
    owner = {"professionalId": build_professional_id_match(professional_id)}
    asked = {**owner, "answeredQuestions.origin": _ORIGIN}
    fields = dict.fromkeys(("jobPostingId", "answeredQuestions", "createdAt"), 1)
    applications = [
        application
        for application in db.applications.find(asked, fields)
        if isinstance(application.get("createdAt"), datetime.datetime)
    ]
    if not applications:
        return []
    its_posting = {"_id": {"$in": [one.get("jobPostingId") for one in applications]}, **owner}
    named = dict.fromkeys(("company", "title", "country", "description"), 1)
    postings = {posting["_id"]: posting for posting in db.jobPostings.find(its_posting, named)}
    # Without the time zone, a moment from the database and a new one can be compared.
    applications.sort(key=lambda one: one["createdAt"].replace(tzinfo=None), reverse=True)
    return [
        answer
        for application in applications
        for answer in _read_answers(application, postings.get(application.get("jobPostingId"), {}))
    ]
