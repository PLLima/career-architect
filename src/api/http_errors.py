"""
Shared upstream HTTP error translation helpers for FastAPI route modules.
"""

from __future__ import annotations

import logging
from collections.abc import Callable

from fastapi import HTTPException
from pydantic import ValidationError

logger = logging.getLogger(__name__)

UPSTREAM_HTTP_STATUS_CODES: frozenset[int] = frozenset({429, 502, 503, 504})


def format_validation_error(exc: ValidationError) -> str:
    """Format Pydantic v2 validation errors into a concise user-readable string."""
    parts: list[str] = []
    for err in exc.errors():
        loc = ".".join(str(part) for part in err.get("loc", ()))
        msg = str(err.get("msg", "Validation error"))
        parts.append(f"{loc}: {msg}" if loc else msg)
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
            logger.warning(
                "Upstream provider error (%s) on %s: %s", raw_code, route_label, exc
            )
            raise HTTPException(
                status_code=raw_code, detail=f"{type(exc).__name__}: {exc}"
            ) from exc
        raise
