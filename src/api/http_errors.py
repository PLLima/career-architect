"""
Shared upstream HTTP error translation helpers for FastAPI route modules.
"""

from __future__ import annotations

import logging
from collections.abc import Callable

from fastapi import HTTPException
from pydantic import ValidationError
from pymongo.errors import ConnectionFailure

from src.api.entered_values import ENTERED_VALUE_ERROR
from src.config import Config
from src.utils.connection_errors import CONNECT_TIMEOUTS, TIMEOUTS, TRANSPORT_ERRORS
from src.utils.entry_choice import EntryChoiceError
from src.utils.github_profile import GitHubError
from src.utils.shared_selection import EarlierResumeError

logger = logging.getLogger(__name__)

UPSTREAM_HTTP_STATUS_CODES: frozenset[int] = frozenset({429, 502, 503, 504})


_CHECK_CONNECTION = "could not be reached. Check your internet connection, and try again."


def _connection_problem(exc: BaseException) -> str | None:
    """What a lost connection means for the person, without the address that did not answer."""
    if isinstance(exc, ConnectionFailure):
        return f"Your Career Database {_CHECK_CONNECTION}"
    if isinstance(exc, TIMEOUTS) and not isinstance(exc, CONNECT_TIMEOUTS):
        return "The AI model or online service did not answer in time. Try again in a moment."
    if isinstance(exc, TRANSPORT_ERRORS):
        return f"The AI model or online service {_CHECK_CONNECTION}"
    return None


def describe_error(exc: BaseException) -> str:
    """The error as the app shows it, with any configured credential blanked out."""
    if (problem := _connection_problem(exc)) is not None:
        return problem
    # These errors are said in plain words already.
    is_plain = isinstance(exc, (GitHubError, EntryChoiceError, EarlierResumeError))
    text = str(exc) if is_plain else f"{type(exc).__name__}: {exc}"
    for secret in Config.secret_values():
        text = text.replace(secret, "•••")
    return text


def format_validation_error(exc: ValidationError) -> str:
    """Format Pydantic v2 validation errors into a concise user-readable string."""
    parts: list[str] = []
    for err in exc.errors():
        loc = ".".join(str(part) for part in err.get("loc", ()))
        msg = str(err.get("msg", "Validation error")).removeprefix("Value error, ")
        says_where = err.get("type") == ENTERED_VALUE_ERROR
        parts.append(f"{loc}: {msg}" if loc and not says_where else msg)
    return " | ".join(parts) or str(exc)


def call_with_upstream_error_mapping[T](
    route_label: str, fn: Callable[[], T]
) -> T:
    """Translate upstream 429/502/503/504 API errors into clean HTTPException responses."""
    try:
        return fn()
    except Exception as exc:  # pylint: disable=broad-exception-caught
        raw_code = getattr(exc, "code", None) or getattr(exc, "status_code", None)
        if isinstance(raw_code, int) and raw_code in UPSTREAM_HTTP_STATUS_CODES:
            detail = describe_error(exc)
            logger.warning(
                "Upstream provider error (%s) on %s: %s", raw_code, route_label, detail
            )
            raise HTTPException(status_code=raw_code, detail=detail) from exc
        raise
