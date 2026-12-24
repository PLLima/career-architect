"""
Checks for what the entries of the Career Database hold. Each returns the value as it is
stored and raises a `ValueError` that says what to enter.

The interface checks the same before saving (`frontend/src/utils/entryChecks.ts`);
`tests/entry_examples.json` keeps both alike.
"""

from __future__ import annotations

import re

START_HINT = "Enter the month it started, such as 2025-09."
END_HINT = "Enter the month it ended, such as 2026-06, or select Present."
COURSEWORK_HINT = "Enter the month the coursework ends, such as 2026-06."
ISSUED_HINT = "Add the month it was issued, such as 2026-06."
PERIOD_HINT = "The end cannot be before the start."

# Where an entry stands on the website, from the front.
MAX_POSITION = 999

# From 1900 to 2099, so that a slip such as 0204 or 20255 is not a year.
_MONTH_RE = re.compile(r"(?:19|20)\d{2}-(?:0[1-9]|1[0-2])")


def check_month(raw: str, hint: str) -> str:
    """A month as `YYYY-MM`, or "" for none."""
    month = raw.strip()
    if month and not _MONTH_RE.fullmatch(month):
        raise ValueError(hint)
    return month


def check_period(start: str, *ends: str | None) -> None:
    """Nothing ends before it starts."""
    if any(end and end < start for end in ends):
        raise ValueError(PERIOD_HINT)


def check_whole_number(raw: object, minimum: int, maximum: int) -> int:
    """A whole number from `minimum` to `maximum`, never a rounded one."""
    text = "" if isinstance(raw, bool) else str(raw).strip().removesuffix(".0")
    if not re.fullmatch(r"[0-9]{1,9}", text) or not minimum <= int(text) <= maximum:
        raise ValueError(f"Enter a whole number from {minimum} to {maximum}.")
    return int(text)
