"""The report: what differs from the structure, what would be written, and what is left to say."""

from __future__ import annotations

import datetime
from collections import Counter
from collections.abc import Callable, Iterable, Sequence
from dataclasses import dataclass
from typing import Any, Final

from scripts.database_update.conversion import Conversion
from scripts.database_update.judgments import (
    NOTHING,
    Change,
    Judgment,
    name_path,
    shown,
)
from scripts.database_update.questions import Question
from scripts.database_update.structure import STRUCTURE
from scripts.database_update.views import Difference
from src.utils.count_of import count_of

# Why a field changes, where the change alone does not say it.
_REASONS: Final = {
    "applications.status": "the last step says it",
    "applications.appliedAt": "the first step with documents says it",
    "applications.source": "taken over from the posting",
    "applications.eventName": "taken over from the posting",
    "jobPostings.source": "the application says it now",
    "jobPostings.eventName": "the application says it now",
    "jobPostings.brief": "not written yet, so it is absent",
    "jobPostings.briefBasis": "there is no standard form, so it says nothing",
    "resumes.contentRefs": "the list of entries replaces it",
    "resumes.resumeChoice": "the entries on its page",
    "resumes.metadata.generatedAt": "the same moment as text",
    "coverLetters.metadata.generatedAt": "the same moment as text",
}


@dataclass(frozen=True)
class Findings:
    """Everything that a report tells."""

    conversion: Conversion
    questions: Sequence[Question]
    differences: Sequence[Difference]
    name_of: Callable[[str, Any], str]
    unknown_collections: Sequence[str] = ()
    unused_answers: Sequence[str] = ()

    @property
    def judged(self) -> list[Judgment]:
        """Each record that differs, once: as it is written, or as far as it is known."""
        waiting = [one for one in self.conversion.left if one.questions or one.waits]
        return [*self.conversion.written, *waiting]


def _place(judgment: Judgment, change: Change) -> str:
    """Where a change is, the same for every record."""
    names = ["*" if isinstance(part, int) else str(part) for part in change.path]
    return ".".join([judgment.collection, *names])


def _kind_of(change: Change) -> str:
    if change.after is NOTHING:
        return "is taken away"
    return "is added" if change.before is NOTHING else "changes its form"


def _title(text: str) -> list[str]:
    return ["", text, "-" * len(text)]


def _overview(findings: Findings) -> list[str]:
    """How many records of each collection are as they should be."""
    lines = _title("Collections")
    for name in STRUCTURE:
        total = sum(judgment.collection == name for judgment in findings.conversion.left)
        written = sum(judgment.collection == name for judgment in findings.conversion.written)
        waiting = sum(
            judgment.collection == name and bool(judgment.questions or judgment.waits)
            for judgment in findings.conversion.left
        )
        right = total - written - waiting
        lines.append(
            f"{name:15}{count_of(total, 'record'):>12}: {written} can be converted, {waiting} "
            f"waiting for an answer, {right} already in form"
        )
    lines += [
        f"{name}: the structure has no such collection. It stays as it is."
        for name in findings.unknown_collections
    ]
    return lines


def _summary(findings: Findings) -> list[str]:
    """Every kind of change, with the number of records that need it."""
    counted: Counter[tuple[str, str]] = Counter()
    for judgment in findings.judged:
        counted.update({(_place(judgment, one), _kind_of(one)) for one in judgment.changes})
    if not counted:
        return []
    lines = _title("What changes")
    for (place, kind), count in sorted(counted.items()):
        reason = f" ({_REASONS[place]})" if place in _REASONS else ""
        lines.append(f"{count_of(count, 'record'):>12}: {place} {kind}{reason}")
    return lines


def _list_differences(findings: Findings) -> list[str]:
    """How the old lists of entries differ from the pages of their resumes."""
    compared = [one for one in findings.judged if one.comparison is not None]
    if not compared:
        return []
    lines = _title("Old lists of entries, compared with the pages")
    same = 0
    for judgment in compared:
        comparison = judgment.comparison
        assert comparison is not None
        found = [
            *(f"on the page, not in the list: {name}" for name in comparison.only_on_page),
            *(f"in the list, not on the page: {name}" for name in comparison.only_in_list),
            *(
                f'on the page as "{name}", which is {today}'
                for name, today in comparison.renamed
            ),
            *(f'gets the name on the page: "{name}"' for name in comparison.named),
            *(f"on the page under a name to ask about: {one.id}" for one in judgment.questions),
        ]
        same += not found
        if found:
            about = findings.name_of(judgment.collection, judgment.before)
            lines += [f"{judgment.record_id}, {about}", *(f"    {line}" for line in found)]
    lines.append(f"{count_of(same, 'resume')} without a difference.")
    return lines


def _questions(findings: Findings) -> list[str]:
    if not findings.questions:
        return []
    lines = _title(f"Questions ({len(findings.questions)})")
    for question in findings.questions:
        lines += [question.id, f"    {question.text}"]
        lines += [f"    {name}: {meaning}" for name, meaning in question.choices.items()]
        if question.expects:
            lines.append(f"    The answer is {question.expects}.")
        if question.suggestion:
            lines.append(f"    The records suggest: {question.suggestion}")
        lines.append(f"    {count_of(len(question.asked_by), 'record')} waiting for it.")
    return lines


def _views(findings: Findings) -> list[str]:
    """What the app shows afterwards."""
    lines = _title("What the app shows")
    unexpected = [str(one) for one in findings.differences if not one.is_announced]
    expected = [str(one) for one in findings.differences if one.is_announced]
    if not findings.differences:
        lines.append(
            "The same before and after: every application, posting and document, how far each "
            "one got, the entries of each resume, and the profile."
        )
    if expected:
        lines += ["Different, because of the changes above:", *(f"    {one}" for one in expected)]
    if unexpected:
        lines += ["DIFFERENT WITHOUT A REASON, so nothing can be written:"]
        lines += [f"    {one}" for one in unexpected]
    return lines


def _details(findings: Findings) -> list[str]:
    """Every record with every change."""
    lines = _title("Every record that changes")
    if not findings.judged:
        lines.append("None.")
    for judgment in findings.judged:
        about = findings.name_of(judgment.collection, judgment.before)
        lines.append(f"{judgment.collection} {judgment.record_id}, {about}")
        for change in judgment.changes:
            where = name_path(judgment.after, change.path)
            if change.after is NOTHING:
                where = name_path(judgment.before, change.path)
                lines.append(f"    {where} is taken away. It holds {shown(change.before)}.")
            elif where == "resumeChoice":
                entries = change.after["entries"]
                count = count_of(len(entries), "entry", "entries")
                lines.append(f"    {where} is added with {count}:")
                lines += [f"        {one['section']}: {one['title']}" for one in entries]
            elif change.before is NOTHING:
                lines.append(f"    {where} is added: {shown(change.after)}")
            else:
                lines.append(f"    {where}: {shown(change.before)} becomes {shown(change.after)}")
        if judgment.questions:
            lines.append("    Not converted before every question about it has an answer.")
        elif judgment.waits:
            lines.append("    Not converted before its application is.")
    return lines


def _notes(findings: Findings) -> list[str]:
    noted = [(one, note) for one in findings.conversion.left for note in one.notes]
    if not noted:
        return []
    lines = _title("Good to know")
    return lines + [
        f"{one.collection} {one.record_id}, {findings.name_of(one.collection, one.before)}: {note}"
        for one, note in noted
    ]


def result_of(findings: Findings) -> str:
    """The whole result in one sentence."""
    if findings.conversion.is_done and not findings.conversion.written:
        return "Every record has the form of today. There is nothing to do."
    ready = count_of(len(findings.conversion.written), "record")
    open_questions = len(findings.questions)
    asked = f"{count_of(open_questions, 'question')} {'is' if open_questions == 1 else 'are'}"
    return f"{ready} can be converted, and {asked if open_questions else 'no question is'} left."


def write_report(findings: Findings, now: datetime.datetime) -> str:
    """The whole report, which holds private data."""
    total = len(findings.conversion.left)
    lines = [
        "The database, compared with its structure",
        f"{now:%B} {now.day}, {now.year}, {now:%H:%M}. {count_of(total, 'record')} read.",
        "",
        result_of(findings),
        *_overview(findings),
        *_summary(findings),
        *_questions(findings),
        *_unused(findings.unused_answers),
        *_list_differences(findings),
        *_views(findings),
        *_notes(findings),
        *_details(findings),
    ]
    return "\n".join(lines) + "\n"


def _unused(names: Iterable[str]) -> list[str]:
    listed = [f"    {name}" for name in names]
    return [*_title("Answers that nothing asks for any more"), *listed] if listed else []
