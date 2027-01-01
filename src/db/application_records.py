"""
How an application is stored. Where it stands and the day it was sent are read from its steps,
so that nothing can say something else.

Up to v2.5.0 both were stored next to the steps, without the day and note of the last one, and
how the position was found was stored with its posting. Such records are read here, and get
their new form together with their next change.
"""

from __future__ import annotations

import datetime
from collections.abc import Mapping
from typing import Any, Final

from src.utils.application_status import check_stage_order

# What only older records hold. What an older posting still says about how it was found is not
# read any more once its application says it.
NO_LONGER_STORED: Final = ("status", "appliedAt")
# Original texts before translation: omitted from MongoDB when empty.
OPTIONAL_ORIGINALS: Final = ("companyResearchOriginal", "notesOriginal")


def read_text(record: Mapping[str, Any], key: str) -> str:
    """A stored text, or "" without one."""
    return str(record.get(key) or "")


def as_utc(value: Any) -> datetime.datetime | None:
    """A stored moment: the database returns it in UTC without saying so."""
    if not isinstance(value, datetime.datetime):
        return None
    return value if value.tzinfo else value.replace(tzinfo=datetime.UTC)


def read_moment(value: Any) -> str:
    """A stored moment as text, or "" without one."""
    moment = as_utc(value)
    return moment.isoformat() if moment else ""


def read_records(value: Any) -> list[dict[str, Any]]:
    """A stored list of records, without anything in it that is none."""
    return [item for item in value if isinstance(item, dict)] if isinstance(value, list) else []


def read_history(application: Mapping[str, Any]) -> list[dict[str, Any]]:
    """
    Every step of an application, the oldest first. What an older record says only outside of
    its steps, a day it was sent or all it knows, is a step here, too.
    """
    history = read_records(application.get("statusHistory"))
    sent_on = read_text(application, "appliedAt")
    if history:
        first = next((step for step in history if step.get("stage") == "documents"), None)
        if first is not None and sent_on and not read_text(first, "date"):
            return [{**step, "date": sent_on} if step is first else step for step in history]
        return history
    sent = {"stage": "documents", "state": "waiting", "date": sent_on, "note": ""}
    status = application.get("status")
    if not isinstance(status, dict) or not status.get("stage"):
        return [sent] if sent_on else []
    if not sent_on:
        return [{"note": "", **status}]
    # Sent and still waiting is one step; everything else came after it.
    return [sent] if status.items() <= sent.items() else [sent, {"note": "", **status}]


def in_current_form(
    application: Mapping[str, Any], posting: Mapping[str, Any]
) -> dict[str, Any]:
    """An application with everything it holds now, whichever version stored it."""
    found = application if "source" in application else posting
    return {
        **{name: value for name, value in application.items() if name not in NO_LONGER_STORED},
        "source": read_text(found, "source") or None,
        "eventName": read_text(found, "eventName"),
        "statusHistory": read_history(application),
    }


def read_stage_order(application: Mapping[str, Any]) -> list[str]:
    """The order of its stages, or the usual one (empty) when there is none that can be."""
    try:
        return check_stage_order(application.get("stageOrder") or [])
    except ValueError:
        return []


def read_applied_at(history: list[dict[str, Any]]) -> str:
    """The day of the first step that sent the documents, or "" when it is not known."""
    sent = next((step for step in history if step.get("stage") == "documents"), {})
    return read_text(sent, "date")


def was_sent(history: list[dict[str, Any]]) -> bool:
    """Whether a step says that the documents were sent, also when others came after it."""
    return any(step.get("stage") == "documents" for step in history)


def is_unsent(history: list[dict[str, Any]]) -> bool:
    """
    Whether the documents are still prepared and were never sent. They can be prepared again
    after they were, and after a test or an interview that came first.
    """
    is_preparing = bool(history) and history[-1].get("stage") == "preparation"
    return is_preparing and not was_sent(history)
