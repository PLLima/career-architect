"""
Checks for what the entries of the Career Database hold. Each returns the value as it is
stored and raises a `ValueError` that says what to enter.

The interface checks the same before saving (`frontend/src/utils/entryChecks.ts`);
`tests/entry_examples.json` keeps both alike.
"""

from __future__ import annotations

import re
from collections.abc import Callable, Mapping

START_HINT = "Enter the month it started, such as 2025-09."
END_HINT = "Enter the month it ended, such as 2026-06, or select Present."
COURSEWORK_HINT = "Enter the month the coursework ends, such as 2026-06."
ISSUED_HINT = "Add the month it was issued, such as 2026-06."
PERIOD_HINT = "The end cannot be before the start."

# The languages every text of the Career Database can be in.
LANGUAGES = {"en": "English", "fr": "French", "pt-br": "Portuguese"}
# Names and titles, descriptions, and the bullets of a list.
MAX_LINE_CHARS = 300
MAX_TEXT_CHARS = 5_000
MAX_BULLET_CHARS = 2_000
MAX_BULLETS = 50

# What no text field shows: control characters, zero-width spaces and halves of a character,
# which the database cannot store. Tabs and line breaks stay.
_HIDDEN_RE = re.compile(r"[\x00-\x08\x0b-\x1f\x7f\u200b\ufeff\ud800-\udfff]")
# Not the no-break spaces of French.
_LINE_SPACE_RE = re.compile(r"[ \t\n]+")

# Where an entry stands on the website, from the front.
MAX_POSITION = 999

# The usual groups of skills, in the order of the documents. Others are added by name.
SKILL_GROUPS = (
    "Languages",
    "Frameworks & Libraries",
    "Tools & Environments",
    "Core Competencies",
    "Soft Skills",
)

MONTHS = (
    "january", "february", "march", "april", "may", "june", "july", "august", "september",
    "october", "november", "december",
)  # fmt: skip

# From 1900 to 2099, so that a slip such as 0204 or 20255 is not a year.
_MONTH_RE = re.compile(r"(?:19|20)\d{2}-(?:0[1-9]|1[0-2])")


def check_month(raw: str, hint: str) -> str:
    """A month as `YYYY-MM`, or "" for none."""
    month = raw.strip()
    if month and not _MONTH_RE.fullmatch(month):
        raise ValueError(hint)
    return month


def read_month(text: str) -> str:
    """
    A month the way people and models write it ("9/2025", "2025.09", "Sep 2025",
    "2025-09-15") as `YYYY-MM`; anything else, such as a year alone, stays as it is.
    """
    typed = " ".join(text.split())
    if match := re.fullmatch(r"(\d{4})(?:[-/. ]?(\d\d)(?:[-/.]\d\d(?:T.*)?)?|[-/. ](\d))", typed):
        year, month = match[1], match[2] or match[3]
    elif match := re.fullmatch(r"(\d{1,2}|[A-Za-z]{3,9})\.?[-/. ](\d{4})", typed):
        month, year = match.groups()
        named = [n for n, name in enumerate(MONTHS, 1) if name.startswith(month.lower())]
        month = str(named[0]) if named else month
    else:
        return typed
    read = f"{year}-{month.zfill(2)}"
    return read if _MONTH_RE.fullmatch(read) else typed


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


def _tidy(raw: object, max_chars: int) -> str:
    if raw is None:
        return ""
    if isinstance(raw, bool) or not isinstance(raw, str | int | float):
        raise ValueError("Enter this as text.")  # noqa: TRY004
    text = _HIDDEN_RE.sub("", str(raw).replace("\r\n", "\n")).strip()
    if len(text) > max_chars:
        raise ValueError(f"Use at most {max_chars:,} characters.")
    return text


def check_line(raw: object, max_chars: int = MAX_LINE_CHARS) -> str:
    """A name or a title: one line of text."""
    return _LINE_SPACE_RE.sub(" ", _tidy(raw, max_chars))


def check_text(raw: object, max_chars: int = MAX_TEXT_CHARS) -> str:
    """A description, which can have several lines."""
    return _tidy(raw, max_chars)


def check_bullets(raw: object) -> list[str]:
    """The bullets of a list, without empty ones."""
    lines = [] if raw is None else [raw] if isinstance(raw, str) else raw
    if not isinstance(lines, list):
        raise ValueError("Enter this as a list of texts.")  # noqa: TRY004
    bullets = [bullet for line in lines if (bullet := _tidy(line, MAX_BULLET_CHARS))]
    if len(bullets) > MAX_BULLETS:
        raise ValueError(f"Use at most {MAX_BULLETS} bullets.")
    return bullets


def read_language(raw: object) -> str:
    """The language of a text, also written as "pt", "pt_BR" or "en-US"."""
    code = str(raw).strip().lower().replace("_", "-").split("-", maxsplit=1)[0]
    code = "pt-br" if code == "pt" else code
    if code not in LANGUAGES:
        raise ValueError(f"Texts are in {', '.join(LANGUAGES.values())} only.")
    return code


def check_languages[T](raw: object, check: Callable[[object], T]) -> dict[str, T]:
    """The same content in each language, every one of them checked."""
    if not isinstance(raw, Mapping):
        raise ValueError("Enter this once for each language.")  # noqa: TRY004
    texts: dict[str, T] = {}
    for key, value in raw.items():
        code = read_language(key)
        try:
            text = check(value)
        except ValueError as exc:
            raise ValueError(f"{exc} ({LANGUAGES[code]})") from exc
        texts[code] = texts.get(code) or text
    return texts
