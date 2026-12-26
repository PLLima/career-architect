"""
Public facts about companies (`companies` in `def-database-structure.md`), so that a company
is looked up once and not for every document. They are the same for everybody, so they have
no owner, and hold nothing about the person or from a job posting.

Every change is one write. What is stored is checked when it is read: a record that is old,
incomplete or of another shape only means that the company is looked up again.
"""

from __future__ import annotations

import datetime
from dataclasses import dataclass
from typing import Any, Final, get_args

from src.utils.company_research import (
    SHORT_LIVED_LINK,
    CompanyProfile,
    CompanyType,
    names_a_company,
    origin_label,
)
from src.utils.entry_checks import check_line
from src.utils.latex_formatting import nfkd_key
from src.utils.local_time import stored_now

# Companies change slowly. After this, one is looked up again.
MAX_AGE: Final = datetime.timedelta(days=90)
# How far the clocks of two computers can be apart. A later day was stored with a wrong one.
_CLOCKS_APART: Final = datetime.timedelta(days=1)
_MAX_NAME_CHARS = 200
_MAX_TEXT_CHARS = 3_000
_MAX_SOURCES = 4


@dataclass(frozen=True)
class KnownCompany:
    """What was found about a company, and for which role its products were described."""

    profile: CompanyProfile
    focus_role: str
    researched_at: datetime.datetime


def _name_key(name: str) -> str:
    """The same for one name, however it was typed. "Thales" is not "Thales Alenia Space"."""
    return " ".join(nfkd_key(name).split())


def _is_lasting_page(source: object) -> bool:
    is_page = isinstance(source, str) and source.startswith(("https://", "http://"))
    return is_page and SHORT_LIVED_LINK not in str(source)


def _pages(sources: object) -> list[str]:
    """The addresses among some sources that still work when the record is old."""
    pages = sources if isinstance(sources, list | tuple) else []
    return [page for page in pages if _is_lasting_page(page)][:_MAX_SOURCES]


def _read(record: dict[str, Any]) -> KnownCompany | None:
    """A stored company, or `None` when something it needs is missing or of another shape."""
    focus, stored_type = record.get("focus"), record.get("type")
    company_type = next((kind for kind in get_args(CompanyType) if kind == stored_type), None)
    researched_at = record.get("researchedAt")
    if company_type is None or not isinstance(focus, dict):
        return None
    if not isinstance(researched_at, datetime.datetime):
        return None
    try:
        summary = check_line(record.get("summary"), _MAX_TEXT_CHARS)
        profile = CompanyProfile(
            company_type=company_type,
            origin_country=check_line(record.get("originCountry"), _MAX_NAME_CHARS),
            summary=summary,
            engineering_focus=check_line(focus.get("text"), _MAX_TEXT_CHARS),
            sources=tuple(_pages(record.get("sources"))),
        )
        role = check_line(focus.get("role"), _MAX_NAME_CHARS)
    except ValueError:
        return None
    if not summary:
        return None
    # The database returns a moment in UTC without saying so.
    when = researched_at if researched_at.tzinfo else researched_at.replace(tzinfo=datetime.UTC)
    return KnownCompany(profile, role, when)


def read_company(db: Any, name: str) -> KnownCompany | None:
    """What was found about this company, unless it is too old or cannot be read."""
    if not names_a_company(name):
        return None
    record = db.companies.find_one({"nameKey": _name_key(name)})
    known = _read(record) if isinstance(record, dict) else None
    if known is None or not -_CLOCKS_APART <= stored_now() - known.researched_at <= MAX_AGE:
        return None
    return known


def store_company(db: Any, name: str, role: str, profile: CompanyProfile) -> datetime.datetime:
    """
    Keep what was found about a company while looking for one role, in place of what was known
    before. Raises a `ValueError` for facts that cannot be stored.
    """
    summary = check_line(profile.summary, _MAX_TEXT_CHARS)
    if not names_a_company(name) or not summary:
        raise ValueError("There is nothing to keep about this company.")
    now = stored_now()
    key = {"nameKey": _name_key(check_line(name, _MAX_NAME_CHARS))}
    record = {
        **key,
        "name": check_line(name, _MAX_NAME_CHARS),
        "type": profile.company_type,
        "originCountry": origin_label(check_line(profile.origin_country, _MAX_NAME_CHARS)),
        "summary": summary,
        "sources": _pages(profile.sources),
        "focus": {
            "role": check_line(role, _MAX_NAME_CHARS),
            "text": check_line(profile.engineering_focus, _MAX_TEXT_CHARS),
        },
        "researchedAt": now,
    }
    db.companies.replace_one(key, record, upsert=True)
    return now


def look_up_again(db: Any, name: str) -> None:
    """
    Have the next document look the company up, whatever is known about it. The facts stay
    until the new ones replace them.
    """
    db.companies.update_one({"nameKey": _name_key(name)}, {"$set": {"researchedAt": None}})
