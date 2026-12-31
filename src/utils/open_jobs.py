"""
A job as a list of open jobs shows it, and what the data of a site has to become to be one: a
name on one line, a day, a place. Every reader of a list makes these (`job_boards.py` for the
interfaces of job systems, `job_harvest.py` for pages).
"""

from __future__ import annotations

import email.utils
import re
import time
from collections.abc import Iterable, Mapping
from dataclasses import dataclass, replace
from typing import Any, Final

from src.utils.entry_checks import check_line, check_text

MAX_TEXT_CHARS: Final = 30_000
MAX_LINE_CHARS: Final = 300


@dataclass(frozen=True)
class OpenJob:  # pylint: disable=too-many-instance-attributes
    """A job as a list shows it. What the list does not say stays empty."""

    title: str
    url: str
    company: str = ""
    places: tuple[str, ...] = ()
    workplace: str = ""
    # Every word of the employer on the kind of contract and for whom the job is.
    contract: str = ""
    department: str = ""
    # Both as `YYYY-MM-DD`.
    posted_at: str = ""
    closes_at: str = ""
    text: str = ""
    # Where the text is, when the list does not have it and the page is not the best place.
    text_at: str = ""
    # Whether the title is only what the address says, so that the one of the page is better.
    is_title_guessed: bool = False


@dataclass(frozen=True)
class Harvest:
    """The jobs of a list."""

    jobs: tuple[OpenJob, ...]
    # How many the site says that there are.
    total: int
    # Whether these are all of them, so that a job that is not among them is gone.
    is_whole: bool
    # Whether the app only asked for the newest ones, because the list is long.
    is_newest: bool = False


# -- What the data of a site says -----------------------------------------------------------------


def said(value: Any) -> str:
    """A name in the data of a site, on one line; empty when it is something else."""
    return " ".join(value.split())[:MAX_LINE_CHARS] if isinstance(value, str) else ""


def names(value: Any) -> Iterable[str]:
    """The names in a part that is a name or a list of them."""
    return filter(None, map(said, value if isinstance(value, list) else [value]))


def joined(*values: Any) -> str:
    """What several parts say about one thing, each of them once."""
    return " | ".join(dict.fromkeys(name for value in values for name in names(value)))


def place_of(*parts: Any) -> str:
    """A place from its parts, the smallest first: "Lyon, France"."""
    return ", ".join(dict.fromkeys(name for part in parts for name in names(part)))


def day_of(value: Any) -> str:
    """
    The day of a moment, which is written as a text, as a mail has it, or as milliseconds since
    1970. A year long before the job systems stands for no day.
    """
    if isinstance(value, int) and not isinstance(value, bool) and value > 0:
        return time.strftime("%Y-%m-%d", time.gmtime(min(value, 32_503_680_000_000) / 1_000))
    text = said(value)
    if found := re.match(r"(?!0)\d{4}-\d{2}-\d{2}", text):
        return found[0]
    try:
        # "Mon, 28 Dec 2026 19:35:15 +0100"
        return email.utils.parsedate_to_datetime(text).date().isoformat()
    except (ValueError, TypeError, IndexError):
        return ""


def entries_in(data: Any, name: str = "") -> list[Mapping[str, Any]] | None:
    """The jobs in an answer; None when it is not the list of a job system."""
    held = (data.get(name) if isinstance(data, Mapping) else None) if name else data
    if not isinstance(held, list):
        return None
    return [entry for entry in held if isinstance(entry, Mapping)]


def part_of(entry: Mapping[str, Any], *path: str) -> Mapping[str, Any]:
    """The part of an answer that `path` leads to; an empty one when it is not there."""
    held: Any = entry
    for name in path:
        held = held.get(name) if isinstance(held, Mapping) else None
    return held if isinstance(held, Mapping) else {}


# -- What can be stored ---------------------------------------------------------------------------

# What employers fill a field with that has to have something in it, and marks of their own.
_NO_PLACE = re.compile(r"(?:perm - )?n/?a|none|tbd|location", re.IGNORECASE)
_BLANK_PARTS = re.compile(r"\bBLANK\b[, ]*")
_NO_KIND = re.compile(
    r"n/?a|none|tbd|yes|no|true|false|\d+|(?-i:[a-z]{2})|(?!intern).*\brequisition", re.IGNORECASE
)


def _places_of(job: OpenJob) -> tuple[str, ...]:
    places = (_BLANK_PARTS.sub("", place).strip() for place in job.places)
    return tuple(dict.fromkeys(p for p in places if p and not _NO_PLACE.fullmatch(p)))


def _kinds_of(job: OpenJob) -> str:
    """What is said about the contract, each thing once, and without the employer's name."""
    kinds = (kind for kind in dict.fromkeys(job.contract.split(" | ")) if kind != job.company)
    return " | ".join(kind for kind in kinds if not _NO_KIND.fullmatch(kind))


def tidied(jobs: Iterable[OpenJob]) -> tuple[OpenJob, ...]:
    """
    The jobs that can be stored: each with a title and a page, and once only. A job that a list
    has once for each of its places keeps them all.
    """
    kept: dict[str, OpenJob] = {}
    for job in jobs:
        title = check_line(job.title[:MAX_LINE_CHARS], MAX_LINE_CHARS)
        if not (title and re.match(r"https?://\S+$", job.url)):
            continue
        if there := kept.get(job.url):
            places = tuple(dict.fromkeys((*there.places, *_places_of(job))))
            kept[job.url] = replace(there, places=places)
            continue
        text = check_text(job.text[:MAX_TEXT_CHARS], MAX_TEXT_CHARS)
        tidy = replace(job, title=title, text=text, places=_places_of(job))
        kept[job.url] = replace(tidy, contract=_kinds_of(job))
    return tuple(kept.values())
