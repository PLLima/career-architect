"""
The five types of documents the app writes, under the names the database keeps.

Records of earlier versions name a type after its layout or its year ("tech_financial_2026",
"french_in-person_2026"), and a letter after the application it belongs to. They are read as
one of the five, so that no list ever offers a sixth.
"""

from __future__ import annotations

from typing import Final

COVER_LETTER: Final = "cover_letter"
RESUME_TYPES: Final = (
    "master_cv",
    "generalist_online_resume",
    "targeted_resume",
    "networking_resume",
)
DOCUMENT_TYPES: Final = (*RESUME_TYPES, COVER_LETTER)

# Earlier names, which may end in a year or a version, and the type each stands for.
_KNOWN_NAMES: Final = {
    **{name: name for name in DOCUMENT_TYPES},
    "tech_financial": "targeted_resume",
    "online_ats": "targeted_resume",
    "general": "targeted_resume",
    "in_person": "networking_resume",
    "french_in-person": "networking_resume",
    "anglo_saxon_in-person": "networking_resume",
}


def read_type(name: str, *, is_letter: bool = False) -> str:
    """The type of a saved document, whatever version of the app named it."""
    if is_letter:
        return COVER_LETTER
    cleaned = name.strip().lower()
    for known, document_type in _KNOWN_NAMES.items():
        if cleaned == known or cleaned.startswith(f"{known}_"):
            return document_type
    return cleaned


def stored_type(document_type: str, strategy: str) -> str:
    """The type a new document is saved under."""
    return read_type(strategy, is_letter=document_type == COVER_LETTER)
