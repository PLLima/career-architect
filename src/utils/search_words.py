"""
The words with which job sites are searched for a field of work or a kind of job, in the language
of the site (`src/data/search_words.tsv`). The app reads some sites with them (`many_employers.py`)
and prepares the searches that a person opens (`open_yourself.py`).

`job_fields.txt` has far more words, because it has to know every title. To search, a few that
find most of a field are better: most sites look for one expression only.
"""

from __future__ import annotations

from collections.abc import Mapping
from functools import lru_cache
from pathlib import Path
from typing import Final

from src.utils.job_levels import ChosenLevel

WORDS_FILE: Final = Path(__file__).resolve().parent.parent / "data" / "search_words.tsv"
# In a language without words of its own, most lists still have jobs with English titles.
FALLBACK_LANGUAGE: Final = "en"
# The kinds of jobs that a title names. Nobody writes "for people with experience" in one.
LEVELS_WITH_WORDS: Final[tuple[ChosenLevel, ...]] = (
    "internship", "apprenticeship", "student_job", "graduate", "doctoral", "volunteering",
)  # fmt: skip


@lru_cache(maxsize=1)
def _words() -> Mapping[tuple[str, str], tuple[str, ...]]:
    """The words by what they stand for and their language."""
    held = {}
    for line in WORDS_FILE.read_text(encoding="utf-8").splitlines():
        if line and not line.startswith("#"):
            key, language, words = line.split("\t")
            held[key, language] = tuple(words.split("|"))
    return held


def search_languages() -> frozenset[str]:
    """The languages in which there are words."""
    return frozenset(language for _, language in _words())


def search_words(key: str, language: str) -> tuple[str, ...]:
    """
    The words for a field of `FIELDS` or for a kind of job, the best one first; none for a kind
    that nobody searches by a word, such as jobs for people with experience.
    """
    words = _words()
    return words.get((key, language)) or words.get((key, FALLBACK_LANGUAGE), ())
