"""
What nobody but the owner of the data can know, and the file with the answers.

A question keeps its ID as long as it is open, so that answers can be given one after the
other. The file is written once with every question, and read strictly: whatever is not an
answer to one of them is refused, and nothing is converted then.
"""

from __future__ import annotations

import json
from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Final

from scripts.database_update.problems import UpdateError
from src.utils.count_of import count_of

NOT_ANSWERED: Final = object()
# The answers to a field that the structure does not have.
KEEP, REMOVE = "keep", "remove"
_MAX_BYTES = 5_000_000
_HOW = (
    'Replace null after each "answer" and leave everything else as it is. Where there are '
    "choices, the answer is one of the names before the colon. A question that stays null is "
    "asked again."
)


@dataclass
class Question:
    """One thing that has to be decided, for one record or for several of them."""

    id: str
    text: str
    # What the answer can be, each with what it means; without any, `expects` says it.
    choices: Mapping[str, str] = field(default_factory=dict)
    expects: str = ""
    # The answer is a list of the choices.
    several: bool = False
    # What the records themselves suggest.
    suggested: set[str] = field(default_factory=set)
    # The records that wait for the answer.
    asked_by: set[str] = field(default_factory=set)

    @property
    def suggestion(self) -> str:
        """The one answer that every record suggests, or ""."""
        return next(iter(self.suggested)) if len(self.suggested) == 1 else ""

    def refusal(self, answer: Any) -> str:
        """Why an answer cannot be one, or ""."""
        if self.several:
            if isinstance(answer, list) and all(isinstance(one, str) for one in answer):
                unknown = [one for one in answer if one not in self.choices]
                return f"{unknown[0]!r} is not one of the choices." if unknown else ""
            return "The answer has to be a list of choices."
        if self.choices and (not isinstance(answer, str) or answer not in self.choices):
            return "The answer has to be one of the choices."
        return ""


class Answers:
    """The answers that were given, and what is wrong with them."""

    def __init__(self, given: Mapping[str, Any] | None = None) -> None:
        self._given = dict(given or {})
        self._used: set[str] = set()
        self._refused: dict[str, str] = {}

    def to(self, question: Question) -> Any:
        """The answer to a question, or `NOT_ANSWERED`."""
        if question.id not in self._given:
            return NOT_ANSWERED
        self._used.add(question.id)
        answer = self._given[question.id]
        if refusal := question.refusal(answer):
            self.refuse(question, refusal)
            return NOT_ANSWERED
        return answer

    def refuse(self, question: Question, why: str) -> None:
        """Remember that an answer cannot be used."""
        self._refused[question.id] = why

    def check(self) -> None:
        """Stops the update when an answer cannot be used."""
        if self._refused:
            listed = [f"  {name}: {why}" for name, why in sorted(self._refused.items())]
            count = count_of(len(listed), "answer")
            raise UpdateError("\n".join([f"{count} cannot be used:", *listed]))

    @property
    def not_needed(self) -> list[str]:
        """The answers to what nothing asks any more."""
        return sorted(self._given.keys() - self._used)


def merge_questions(questions: Iterable[Question]) -> list[Question]:
    """Each question once, with every record that waits for it."""
    merged: dict[str, Question] = {}
    for question in questions:
        known = merged.setdefault(question.id, question)
        if known is not question:
            known.asked_by |= question.asked_by
            known.suggested &= question.suggested
    return [merged[name] for name in sorted(merged)]


def questions_file(questions: Iterable[Question]) -> bytes:
    """The file to write the answers into."""
    asked = [
        {
            "id": question.id,
            "question": question.text,
            **({"choices": dict(question.choices)} if question.choices else {}),
            **({"expects": question.expects} if question.expects else {}),
            **({"suggestion": question.suggestion} if question.suggestion else {}),
            "answer": None,
        }
        for question in questions
    ]
    content = {"how": _HOW, "questions": asked}
    return (json.dumps(content, ensure_ascii=False, indent=2) + "\n").encode("utf-8")


def _without_repeats(pairs: list[tuple[str, Any]]) -> dict[str, Any]:
    fields = dict(pairs)
    if len(fields) < len(pairs):
        names = [name for name, _ in pairs]
        twice = next(name for name in names if names.count(name) > 1)
        raise ValueError(f'"{twice}" is there twice in the same place')
    return fields


def _refuse_constant(name: str) -> Any:
    raise ValueError(f"{name} is not a value")


def _read_item(item: Any) -> tuple[str, Any]:
    if not isinstance(item, dict) or not isinstance(item.get("id"), str) or "answer" not in item:
        raise ValueError('each question needs its "id" and its "answer"')
    if others := item.keys() - {"id", "question", "choices", "expects", "suggestion", "answer"}:
        raise ValueError(f'"{min(others)}" does not belong into a question')
    return item["id"], item["answer"]


def read_answers(path: Path) -> Answers:
    """The answers in a file. Raises an `UpdateError` for a file that is not as it was written."""
    try:
        if path.stat().st_size > _MAX_BYTES:
            raise ValueError("it is too large")
        content = json.loads(
            path.read_text(encoding="utf-8"),
            object_pairs_hook=_without_repeats,
            parse_constant=_refuse_constant,
        )
        questions = content.get("questions") if isinstance(content, dict) else None
        if not isinstance(questions, list) or content.keys() - {"how", "questions"}:
            raise ValueError('it needs its list of "questions", and nothing else but "how"')
        items = [_read_item(item) for item in questions]
        _without_repeats(items)
    except OSError as exc:
        raise UpdateError(f"The answers in {path} cannot be read: {exc.strerror}.") from exc
    except ValueError as exc:
        raise UpdateError(f"The answers in {path} cannot be used: {exc}.") from exc
    return Answers({name: answer for name, answer in items if answer is not None})
