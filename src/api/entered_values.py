"""Errors about a value somebody entered, whose message says by itself what to enter."""

from __future__ import annotations

from collections.abc import Callable, Iterator
from contextlib import contextmanager

from pydantic import AfterValidator
from pydantic_core import PydanticCustomError

# The kind of error whose message says by itself what to enter, and where.
ENTERED_VALUE_ERROR = "entered_value"


@contextmanager
def entered_value() -> Iterator[None]:
    """Makes the message of a failed check the whole error."""
    try:
        yield
    except ValueError as exc:
        raise PydanticCustomError(ENTERED_VALUE_ERROR, "{hint}", {"hint": str(exc)}) from exc


def checked(check: Callable[[str], str]) -> AfterValidator:
    """A check of `contact_checks` or `entry_checks`."""

    def validate(value: str) -> str:
        with entered_value():
            return check(value)

    return AfterValidator(validate)
