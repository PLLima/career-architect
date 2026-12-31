"""
What the Main Menu says at a glance, read from the applications and the job digest. Nothing is
written, and only the few fields that are counted are read: postings and answers can be long,
and the menu is the first thing people see.
"""

from __future__ import annotations

from collections import Counter
from collections.abc import Mapping
from dataclasses import dataclass
from typing import Any

from bson import ObjectId

from src.db.application_records import read_history, read_moment
from src.db.client import DatabaseClient, build_professional_id_match
from src.utils.application_status import is_open

# What the steps of an application are read from, in every form they were ever stored in.
_STEPS = {"statusHistory": 1, "status": 1, "appliedAt": 1}


@dataclass(frozen=True)
class Overview:
    """What waits for the person, and since when nobody looked for jobs."""

    # Applications with something to do, and those that wait for an answer.
    your_turn: int = 0
    waiting: int = 0
    # When the last look for jobs was done; empty when there was none, or while one is under way.
    last_look_at: str = ""


def _turn_of(application: Mapping[str, Any]) -> str:
    """Whose turn it is with an application, or "" when it is over."""
    history = read_history(application)
    state = str(history[-1].get("state")) if history else ""
    if not is_open(state):
        return ""
    return "your_turn" if state == "to_do" else "waiting"


def _find_person(db: Any, professional_id: str | None) -> dict[str, Any] | None:
    """Whose numbers they are: only the id, because a career can be long."""
    if professional_id and not ObjectId.is_valid(professional_id):
        return None
    wanted = {"_id": ObjectId(professional_id)} if professional_id else {}
    found: dict[str, Any] | None = db.professionals.find_one(wanted, {"_id": 1})
    return found


def read_overview(db_client: DatabaseClient, professional_id: str | None = None) -> Overview:
    """The numbers of one person; all zero without a profile."""
    db = db_client.db
    person = _find_person(db, professional_id)
    if person is None:
        return Overview()
    owner = {"professionalId": build_professional_id_match(person["_id"])}
    turns = Counter(_turn_of(found) for found in db.applications.find(owner, _STEPS))
    digest = db.jobDigests.find_one(owner, {"look.finishedAt": 1})
    look = digest.get("look") if isinstance(digest, dict) else None
    return Overview(
        your_turn=turns["your_turn"],
        waiting=turns["waiting"],
        last_look_at=read_moment(look.get("finishedAt")) if isinstance(look, dict) else "",
    )
