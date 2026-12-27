"""
Which entries a saved one-page resume shows, for the list that it gets (`resumeChoice`).

Its page decides. What the page calls by a name that no entry has today is a question, and one
answer counts for every resume with that name. The old list is only compared with the page.
"""

from __future__ import annotations

import hashlib
from collections.abc import Mapping
from dataclasses import dataclass, field
from typing import Any

from scripts.database_update.judgments import ListComparison, entry_title
from scripts.database_update.pages import (
    PageEntry,
    find_entries,
    in_words,
    is_called,
    read_page,
)
from scripts.database_update.questions import NOT_ANSWERED, Answers, Question
from scripts.database_update.structure import NO_VALUE
from src.db.application_records import read_records
from src.utils.entry_refs import ENTRY_NAMES
from src.utils.kept_entries import WrittenResume, choice_to_store, saved_entries

_CALLED = {
    "education": "Education",
    "projects": "Projects",
    "experiences": "Experience",
    "volunteering": "Volunteering",
    "achievements": "Achievements",
    "interests": "Interests",
}


@dataclass
class Shown:
    """The entries of one resume, as far as they are known."""

    # The entries that its page shows under a name that is known, by `_id`.
    found: dict[str, PageEntry] = field(default_factory=dict)
    questions: list[Question] = field(default_factory=list)
    comparison: ListComparison = field(default_factory=ListComparison)
    stored: list[dict[str, Any]] = field(default_factory=list)


def _stored_titles(profile: Mapping[str, Any], sections: tuple[str, ...]) -> dict[str, str]:
    return {
        str(entry["_id"]): f"{_CALLED[section]}: {entry_title(section, entry)}"
        for section in sections
        for entry in read_records(profile.get(section))
        if "_id" in entry
    }


class EntryReader:
    """Reads the entries of resumes for one person."""

    def __init__(
        self, profile: Mapping[str, Any], deleted: Mapping[str, set[str]], answers: Answers
    ) -> None:
        self._profile = profile
        self._deleted = deleted
        self._answers = answers
        self._titles = _stored_titles(profile, tuple(ENTRY_NAMES))

    def _title(self, entry_id: str) -> str:
        return self._titles.get(entry_id, f"an entry that was deleted since ({entry_id})")

    def _ask_for_name(self, shown: PageEntry, candidates: set[str]) -> Question:
        """Which entry a page means by a name that none has today."""
        named = f"{shown.section}|{in_words(shown.name)}|{in_words(shown.role)}"
        digest = hashlib.sha256(named.encode("utf-8")).hexdigest()[:10]
        choices = _stored_titles(self._profile, (shown.section,))
        for entry_id in sorted(self._deleted[shown.section]):
            choices[entry_id] = "an entry that was deleted since, which a resume names"
        choices[NO_VALUE] = "no entry that has an ID, so that the list leaves it out"
        return Question(
            f"resumes/name/{shown.section}/{digest}",
            f'Resumes show "{shown.shown_as}" under {_CALLED[shown.section]}. No entry of the '
            "Career Database is called that today. Which one is it?",
            choices,
            suggested=set(candidates),
        )

    def _ask_for_all(self, resume_id: str, listed: Mapping[str, str]) -> Question:
        """What a resume shows whose page cannot be read."""
        names = "; ".join(map(self._title, listed)) or "nothing"
        return Question(
            f"resumes/{resume_id}/entries",
            "The page of this resume cannot be read, so it does not say which entries it shows. "
            f"Until now, the app reads: {names}. Which ones are on the page?",
            self._titles | {entry_id: self._title(entry_id) for entry_id in listed},
            'a list of choices, such as ["the first one", "the second one"], in any order',
            several=True,
        )

    def _on_page(
        self, page: list[PageEntry], language: str, listed: Mapping[str, str]
    ) -> Shown:
        """The entries that a page names, and questions about names that nobody knows."""
        result = Shown()
        result.found, unknown = find_entries(page, self._profile, language)
        unsure: dict[int, str] = {}
        stored = {
            str(entry.get("_id")): entry
            for section in ENTRY_NAMES
            for entry in read_records(self._profile.get(section))
        }
        for entry_id, shown in list(result.found.items()):
            # A company alone does not say which position it was, unless the old list does.
            if is_called(stored[entry_id], shown, language):
                continue
            if entry_id in listed:
                result.comparison.renamed.append((shown.shown_as, self._title(entry_id)))
            else:
                unsure[len(unknown)] = entry_id
                unknown.append(result.found.pop(entry_id))
        missing = {entry_id for entry_id in listed if entry_id not in result.found}
        for position, shown in enumerate(unknown):
            alike = {one for one in missing if listed[one] == shown.section}
            question = self._ask_for_name(
                shown, {unsure[position]} if position in unsure else alike
            )
            answer = self._answers.to(question)
            if answer is NOT_ANSWERED:
                result.questions.append(question)
            elif answer != NO_VALUE:
                result.found[answer] = shown
                result.comparison.renamed.append((shown.name, self._title(answer)))
            else:
                result.comparison.renamed.append((shown.name, "no entry that is stored"))
        return result

    def read(self, resume: Mapping[str, Any], language: str) -> Shown:
        """The entries that the page of a resume shows, as its new list holds them."""
        entries = saved_entries(resume, self._profile)
        listed = {entry.entry_id: entry.section for entry in entries}
        output = resume.get("finalOutput")
        latex = output.get("rawLatexCode") if isinstance(output, Mapping) else ""
        page = read_page(latex if isinstance(latex, str) else "")
        if page is not None:
            result = self._on_page(page, language, listed)
        else:
            question = self._ask_for_all(str(resume.get("_id")), listed)
            answer = self._answers.to(question)
            if answer is NOT_ANSWERED:
                return Shown(questions=[question])
            result = Shown(found={one: PageEntry("", "") for one in answer})
        ids = [entry_id for entry_id in result.found if entry_id in self._titles]
        kept = choice_to_store(self._profile, "", WrittenResume("", "", language), ids)["entries"]
        # One that was deleted since has no other name than the one on the page.
        known = {entry.entry_id: entry for entry in entries}
        gone = [
            {
                "section": shown.section or known[entry_id].section,
                "id": entry_id,
                "title": shown.name or known[entry_id].title,
            }
            for entry_id, shown in result.found.items()
            if entry_id not in self._titles
        ]
        result.stored = kept + gone
        result.comparison.named = [entry["title"] for entry in gone]
        result.comparison.only_on_page = [
            self._title(one) for one in result.found if one not in listed
        ]
        if not result.questions:
            result.comparison.only_in_list = [
                self._title(one) for one in listed if one not in result.found
            ]
        return result
