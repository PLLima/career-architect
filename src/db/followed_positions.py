"""Which positions somebody follows in Applications already, for the jobs that are found."""

from __future__ import annotations

from typing import Any

from src.db.application_records import read_history, read_text
from src.db.client import build_professional_id_match
from src.utils.application_status import is_open
from src.utils.digest_relevance import Followed


def read_followed(db: Any, owner_id: Any) -> Followed:
    """The applications of a person, by the names of their positions."""
    owner = {"professionalId": build_professional_id_match(owner_id)}
    postings = {
        posting["_id"]: Followed.key_of(read_text(posting, "company"), read_text(posting, "title"))
        for posting in db.jobPostings.find(owner, {"company": 1, "title": 1})
    }
    fields = {"jobPostingId": 1, "statusHistory": 1, "status": 1, "appliedAt": 1}
    applications = list(db.applications.find(owner, fields))
    by_name: dict[tuple[str, str], str] = {}
    # Of several for one position, the one in which something can still happen counts.
    for application in sorted(applications, key=_is_open):
        names = postings.get(application.get("jobPostingId"))
        if names and all(names):
            by_name[names] = str(application["_id"])
    return Followed(
        ids=frozenset(str(one["_id"]) for one in applications),
        open_ids=frozenset(str(one["_id"]) for one in applications if _is_open(one)),
        by_name=by_name,
    )


def _is_open(application: dict[str, Any]) -> bool:
    history = read_history(application)
    return bool(history) and is_open(read_text(history[-1], "state"))
