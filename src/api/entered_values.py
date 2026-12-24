"""
Errors about a value somebody entered, whose message says by itself what to enter.

A draft of the Career Intake is not refused for one: it keeps the value, and the form shows
what is wrong with it before the draft can be saved.
"""

from __future__ import annotations

from collections.abc import Callable, Iterator
from contextlib import contextmanager
from typing import Any

from pydantic import AfterValidator, ValidationInfo
from pydantic_core import PydanticCustomError

# The kind of error whose message says by itself what to enter, and where.
ENTERED_VALUE_ERROR = "entered_value"
# The validation context of a draft.
DRAFT = {"is_draft": True}


@contextmanager
def entered_value(info: ValidationInfo[Any] | None = None) -> Iterator[None]:
    """Makes the message of a failed check the whole error, and lets a draft (`info`) pass."""
    try:
        yield
    except ValueError as exc:
        if info is None or info.context != DRAFT:
            raise PydanticCustomError(ENTERED_VALUE_ERROR, "{hint}", {"hint": str(exc)}) from exc


def checked[T](check: Callable[[T], T]) -> AfterValidator:
    """A check that returns the value as it is stored."""

    def validate(value: T, info: ValidationInfo[Any]) -> T:
        with entered_value(info):
            return check(value)
        return value

    return AfterValidator(validate)
