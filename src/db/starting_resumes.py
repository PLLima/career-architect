"""
The earlier resumes whose entries a new one can show, instead of a model choosing them.

What the list offers is what a run accepts: a resume for a position, of the same person, with
a project or an experience that the Career Database still has.
"""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from itertools import islice
from typing import Any, Final

from src.db.client import DatabaseClient
from src.utils.document_corpus import (
    CorpusQuery,
    HistoricalCorpus,
    ranked_documents,
    resume_kind,
)
from src.utils.document_standing import Outcome, read_outcomes, read_standings
from src.utils.kept_entries import saved_entries, shows_work, still_stored
from src.utils.shared_selection import EarlierResumeError, KeptEntry

# As many as somebody looks through; filling in the position brings the best ones for it up.
MOST_OFFERED: Final = 20
CANNOT_START = (
    "The resume you chose to start from was deleted, or none of its projects and experiences "
    "are left. Choose another one, or let AI choose the entries."
)


@dataclass(frozen=True)
class StartingResume:
    """An earlier resume for a position, and what became of it and of its entries."""

    record_id: str
    metadata: Mapping[str, Any]
    outcome: Outcome
    # How many of its entries were deleted since.
    removed: int


def list_starting_resumes(
    db_client: DatabaseClient, profile: Mapping[str, Any], query: CorpusQuery
) -> list[StartingResume]:
    """
    The resumes that one for this position can start from, the best first. Those that a run
    would not learn from are among them, because here a person chooses.
    """
    owner = profile.get("_id")
    if owner is None:
        return []
    applications = db_client.get_application_outcomes(owner)
    corpus = HistoricalCorpus(
        resumes=tuple(
            db_client.get_historical_documents("resumes", professional_id=owner, with_latex=False)
        ),
        standings=read_standings(applications),
    )
    outcomes = read_outcomes(applications)

    def offered(record: Mapping[str, Any]) -> StartingResume | None:
        shown = saved_entries(record, profile)
        stored = still_stored(shown, profile)
        if not shows_work(stored):
            return None
        record_id = str(record["_id"])
        return StartingResume(
            record_id,
            record["metadata"],
            outcomes.get(record_id, "unknown"),
            removed=len(shown) - len(stored),
        )

    ranked = ranked_documents(corpus, "targeted_resume", query)
    return list(islice(filter(None, (offered(used.record) for used in ranked)), MOST_OFFERED))


def find_starting_entries(
    db_client: DatabaseClient, profile: Mapping[str, Any], resume_id: str
) -> tuple[KeptEntry, ...]:
    """The entries of the resume that a run was asked to start from, as far as they exist."""
    record = db_client.get_resume_entries(resume_id, profile.get("_id"))
    metadata = record.get("metadata") if record else None
    entries: tuple[KeptEntry, ...] = ()
    if record and isinstance(metadata, Mapping) and resume_kind(metadata) == "targeted_resume":
        entries = still_stored(saved_entries(record, profile), profile)
    if not shows_work(entries):
        raise EarlierResumeError(CANNOT_START)
    return entries
