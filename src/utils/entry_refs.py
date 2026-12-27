"""
Short labels for the entries of a career (`proj-2`), so that a model can name them.

A `ref` is the position of an entry in the sanitized data, which lists the newest first, so
it means the same entry in every language of a run. It is never stored: adding an entry
moves the others.
"""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

from src.utils.latex_scaffold import extract_localized_str

REF_PREFIXES = {
    "education": "edu",
    "projects": "proj",
    "experiences": "exp",
    "volunteering": "vol",
    "achievements": "award",
    "interests": "int",
}
# The texts that tell an entry from the others of its section, its title first.
ENTRY_NAMES = {
    "education": ("institution", "degree"),
    "projects": ("name",),
    "experiences": ("company", "title"),
    "volunteering": ("organization", "roleTitle"),
    "achievements": ("event",),
    "interests": ("title",),
}


def with_entry_refs(data: Mapping[str, Any]) -> dict[str, Any]:
    """A copy of the candidate data whose entries carry a `ref`, the same in every language."""
    labelled = dict(data)
    for section, prefix in REF_PREFIXES.items():
        entries = data.get(section)
        if isinstance(entries, list):
            labelled[section] = [
                {"ref": f"{prefix}-{position}", **entry} if isinstance(entry, dict) else entry
                for position, entry in enumerate(entries, start=1)
            ]
    return labelled


def entries_by_ref(data: Mapping[str, Any], section: str) -> dict[str, dict[str, Any]]:
    """The labelled entries of a section, by their `ref`."""
    entries = data.get(section)
    return {
        str(entry["ref"]): entry
        for entry in (entries if isinstance(entries, list) else [])
        if isinstance(entry, dict) and "ref" in entry
    }


def entry_names(section: str, entry: Mapping[str, Any], language: str) -> list[str]:
    """What an entry is called in one language: its title, then its degree or role."""
    texts = [extract_localized_str(entry.get(key), language) for key in ENTRY_NAMES[section]]
    return [name for name in texts if name]
