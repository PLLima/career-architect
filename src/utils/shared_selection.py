"""
One choice of entries for a resume written in several languages.

The Reasoner chooses the entries once, in the first language. The other languages take the
same entries from the Career Database, so only the summary and the reasons are translated,
and no language can end up with other entries.
"""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass, field, replace
from typing import Any, Literal

from src.utils.fact_checks import unsourced_numbers
from src.utils.resume_content import ResumeChoice, one_line


class EarlierResumeError(ValueError):
    """A run cannot take its entries from a saved resume; the text is for the user."""


@dataclass(frozen=True)
class LeadBlueprint:
    """The first language's blueprint, and what it chose."""

    language: str
    text: str
    # Without entries when the blueprint names none that is stored: it was rewritten by hand.
    choice: ResumeChoice = field(default_factory=ResumeChoice)


@dataclass(frozen=True)
class KeptEntry:
    """An entry of the Career Database, with the English title people know it by."""

    entry_id: str
    section: str
    title: str


@dataclass(frozen=True)
class SavedPlan:
    """A blueprint that was saved, and the entries on it under the names they had then."""

    text: str = ""
    entries: tuple[KeptEntry, ...] = ()


@dataclass(frozen=True)
class EarlierResume:
    """A saved resume whose entries the next one can keep (see `kept_entries.py`)."""

    saved_at: str
    entries: tuple[KeptEntry, ...]
    # Titles of its entries that were deleted since, and the entries stored since.
    removed: tuple[str, ...] = ()
    added: tuple[KeptEntry, ...] = ()
    # The saved blueprint of each language that shows these entries.
    plans: Mapping[str, SavedPlan] = field(default_factory=dict)
    # Whether the summaries still say what the Career Database says.
    summary_kept: bool = False


# The entries of the last resume saved, with or without its summary, or of a chosen one.
Kept = Literal["", "all", "entries", "chosen"]


@dataclass
class SharedSelection:
    """
    The choice shared by one run's languages; empty until the first one is written, unless
    the run keeps the entries of an `earlier` resume, or starts from those of one that was
    for another position (`starting_ids`, by `_id`).
    """

    lead: LeadBlueprint | None = None
    earlier: EarlierResume | None = None
    starting_ids: frozenset[str] = frozenset()
    # The `_id` of each entry chosen, to remember with a saved resume.
    entry_ids: tuple[str, ...] = ()

    def kept_from_earlier(self, language: str) -> Kept:
        """What this language keeps of an earlier resume: its entries, or its summary too."""
        if self.earlier is None:
            return "chosen" if self.starting_ids else ""
        return "all" if self.kept_plan(language) else "entries"

    def kept_plan(self, language: str) -> SavedPlan | None:
        """The saved blueprint whose summary this language keeps; None when a model writes it."""
        kept = self.earlier if self.earlier and self.earlier.summary_kept else None
        return kept.plans.get(language) if kept else None


def written_text(value: Any, sources: str) -> str:
    """A text of a model on one line; empty when it has a number its sources never mention."""
    text = one_line(value) if isinstance(value, str) else ""
    return "" if unsourced_numbers(text, sources) else text


def translated_choice(
    answer: Mapping[str, Any], choice: ResumeChoice, reference: str
) -> ResumeChoice:
    """
    The same choice with the model's translated summary and reasons.

    `reference` is the profile's own summary in the target language; it stands in for a
    summary that is missing or cannot be trusted.
    """
    raw = answer.get("reasons")
    given = raw if isinstance(raw, dict) else {}
    reasons = {
        ref: written_text(given.get(ref), reason) for ref, reason in choice.reasons.items()
    }
    summary = written_text(answer.get("summary"), f"{choice.summary}\n{reference}")
    return replace(
        choice,
        summary=summary or reference,
        reasons={ref: reason for ref, reason in reasons.items() if reason},
        # Shortened details are in the first language, so the others show the stored ones.
        bullets={},
    )
