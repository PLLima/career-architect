"""
Which entries were on the earlier resumes that got further, for similar positions.

It is no more than a tie-break. That a resume got further has many reasons, such as who else
applied, the timing and the letter, and it does not show what each entry did: an entry that
is on every resume is on every one that got further, too. Seen as a reason to choose, it
would only repeat old choices, so the model gets it for entries that fit equally well.
"""

from __future__ import annotations

from collections import Counter
from collections.abc import Mapping
from dataclasses import dataclass, field
from typing import Any, Final

from src.utils.company_research import BASELINE_STRATEGIES
from src.utils.document_corpus import (
    CorpusQuery,
    DocumentKind,
    HistoricalCorpus,
    used_documents,
)
from src.utils.kept_entries import saved_entries
from src.utils.role_words import is_similar_role

# What fewer resumes have in common can be chance.
ENOUGH_RESUMES: Final = 3


@dataclass(frozen=True)
class TrackRecord:
    """How many resumes got further, and how many of them showed each entry, by `_id`."""

    resumes: int = 0
    shown: Mapping[str, int] = field(default_factory=dict)


def read_track_record(
    corpus: HistoricalCorpus, strategy: str, role: str, profile: Mapping[str, Any]
) -> TrackRecord:
    """
    The entries of the resumes in `corpus` that were for a `role` like this one and got
    further. It is empty when there are too few of them to say anything, and for a resume that
    answers no position.
    """
    if strategy in BASELINE_STRATEGIES or not role.strip():
        return TrackRecord()
    kind: DocumentKind = (
        "networking_resume" if strategy == "networking_resume" else "targeted_resume"
    )
    choices = [
        {entry.entry_id for entry in saved_entries(used.record, profile)}
        for used in used_documents(corpus, kind, CorpusQuery(company="", role=role, country=""))
        if used.standing.got_further
        if is_similar_role(role, str(used.metadata.get("targetRole") or ""))
    ]
    # A resume whose entries nobody can tell any more is no resume that lacks them.
    readable = [ids for ids in choices if ids]
    if len(readable) < ENOUGH_RESUMES:
        return TrackRecord()
    return TrackRecord(len(readable), Counter(entry_id for ids in readable for entry_id in ids))
