"""The date and time where the person is."""

from __future__ import annotations

from datetime import UTC, datetime


def local_now() -> datetime:
    """
    Now, in the computer's time zone, for every date a person reads.

    In UTC, a letter written in Paris after midnight was saved under the day before.
    """
    return datetime.now().astimezone()


def stored_now() -> datetime:
    """Now, for records that programs compare; whatever a person reads is `local_now`."""
    return datetime.now(UTC)
