"""
What every record becomes: older forms are read by the code of the app, every value passes the
rules of its forms, and the structure says what is missing, unknown or of another type.

Nothing is guessed. What only a person can say is a question, and a record with an open one
stays as it is.
"""

from __future__ import annotations

import dataclasses
from collections.abc import Callable, Iterator, Mapping, Sequence
from typing import Any, Final

from bson.objectid import ObjectId
from pydantic import ValidationError

from scripts.database_update.entries import EntryReader
from scripts.database_update.judgments import (
    NOTHING,
    Judgment,
    entry_title,
    name_path,
    shown,
)
from scripts.database_update.questions import (
    KEEP,
    NOT_ANSWERED,
    REMOVE,
    Answers,
    Question,
)
from scripts.database_update.snapshot import Snapshot
from scripts.database_update.structure import (
    MOMENT_HINT,
    NO_VALUE,
    RESUME_CHOICE,
    STRUCTURE,
    Kind,
    Path,
    Problem,
    Shape,
    bring_in_form,
    expected,
    is_optional_at,
    shape_at,
    with_form,
)
from src.api.application_schemas import (
    MAX_ANSWERS,
    MAX_STEPS,
    AnsweredQuestion,
    ApplicationDetailsInput,
    HistoryStep,
    PostingInput,
)
from src.api.profile_schemas import (
    EMBEDDED_SECTION_NAMES,
    SECTION_MODEL_MAP,
    ProfessionalCoreUpdateRequest,
    validate_section_item_payload,
)
from src.db.application_records import (
    in_current_form,
    read_applied_at,
    read_history,
    read_records,
    read_text,
)
from src.utils.application_status import check_order, check_stage_order
from src.utils.countries import country_name, find_country
from src.utils.document_types import read_type
from src.utils.skill_sorter import normalize_language_code

type Fields = dict[str, Any]
type Rules = Callable[[Fields], tuple[Fields, list[Problem]]]

# How the forms of the app call what a record holds.
_POSTING_NAMES: Final = {
    "company": "company", "title": "title", "country": "country", "description": "description",
    "external_id": "externalId", "status": "status", "brief": "brief",
}  # fmt: skip
_DETAIL_NAMES: Final = {
    "source": "source", "event_name": "eventName", "source_detail": "sourceDetail",
    "sent_documents": "sentDocuments", "channel": "channel",
    "company_research": "companyResearchSummary", "notes": "notes",
}  # fmt: skip
_STEP_NAMES: Final = {name: name for name in ("stage", "state", "date", "note")}
_ANSWER_NAMES: Final = {
    "question": "question", "answer": "answer", "origin": "origin",
    "original_question": "originalQuestion", "original_answer": "originalAnswer",
}  # fmt: skip
_CORE_NAMES: Final = {
    name: name for name in ("name", "contact", "location", "metadata", "i18n_strings")
}
_STEPS: Final[Path] = ("statusHistory",)
_OPTIONAL_ORIGINALS: Final = frozenset({"companyResearchOriginal", "notesOriginal"})


def _problems_of(
    error: ValidationError, shape: Shape, path: Path, names: Mapping[str, str]
) -> Iterator[Problem]:
    """What the rules of a form say, each at the place in the record that it is about."""
    for problem in error.errors():
        place = list(problem["loc"])
        if place:
            place[0] = names.get(str(place[0]), place[0])
        text = str(problem["msg"]).removeprefix("Value error, ")
        where: Path = tuple(place)
        try:
            its_shape = shape_at(shape, where)
        except (KeyError, IndexError):
            # Such as the name of a language: the text as a whole is what can be corrected.
            where = where[:-1]
            its_shape = shape_at(shape, where)
        is_optional = bool(where) and is_optional_at(shape, where)
        yield Problem((*path, *where), text.rstrip(".") + ".", its_shape, is_optional)


def _apply_form(
    fields: Fields,
    form: Callable[[Fields], Mapping[str, Any]],
    names: Mapping[str, str],
    shape: Shape,
    path: Path = (),
) -> tuple[Fields, list[Problem]]:
    """Fields as a form of the app would store them, or what it says about them."""
    given = {name: fields[key] for name, key in names.items() if fields.get(key) is not None}
    try:
        formed = form(given)
    except ValidationError as exc:
        return fields, list(_problems_of(exc, shape, path, names))
    return with_form(fields, {key: formed[name] for name, key in names.items() if name in formed},
                     shape), []  # fmt: skip


def _posting_rules(record: Fields) -> tuple[Fields, list[Problem]]:
    result, problems = _apply_form(
        record,
        lambda given: PostingInput.model_validate(given).model_dump(),
        _POSTING_NAMES,
        STRUCTURE["jobPostings"],
    )
    if isinstance(brief := result.get("brief"), dict):
        # A part without lines is left out, and so is a standard form without parts.
        parts = {part: lines for part, lines in brief.items() if lines != []}
        result = {name: value for name, value in result.items() if name != "brief"}
        result |= {"brief": parts} if parts else {}
    if result.get("brief") is None:
        # Both are stored together: which text no form was written from says nothing.
        result = {name: value for name, value in result.items() if name != "briefBasis"}
    return result, problems


def _items_rules(
    record: Fields, field: str, model: Any, names: Mapping[str, str], most: int
) -> tuple[Fields, list[Problem]]:
    """The items of a list, each checked by its own form."""
    items = record.get(field)
    if not isinstance(items, list):
        return record, []
    shape = shape_at(STRUCTURE["applications"], (field, 0))
    formed: list[Any] = []
    problems: list[Problem] = []
    for position, item in enumerate(items):
        if isinstance(item, dict):
            item, found = _apply_form(
                item,
                lambda given: model.model_validate(given).model_dump(),
                names,
                shape,
                (field, position),
            )
            problems += found
            # A day that is not known is absent.
            item = {name: value for name, value in item.items() if name != "date" or value}
        formed.append(item)
    if len(items) > most:
        text = f"It has more than {most} items."
        problems.append(Problem((field,), text, STRUCTURE["applications"][field]))
    return {**record, field: formed}, problems


def _order_problems(record: Fields) -> Iterator[Problem]:
    """Steps and stages that follow each other in a way that cannot be."""
    shape = STRUCTURE["applications"]
    steps = record.get("statusHistory")
    if steps == []:
        text = "It has no step, so nothing says where the application stands."
        yield Problem(_STEPS, text, shape["statusHistory"])
    try:
        check_order((read_text(step, "stage"), read_text(step, "date")) for step in steps or [])
    except (AttributeError, TypeError):
        # What is no step is said by the structure.
        pass
    except ValueError as exc:
        yield Problem(_STEPS, str(exc), shape["statusHistory"])
    try:
        check_stage_order(record.get("stageOrder") or [])
    except ValueError as exc:
        yield Problem(("stageOrder",), str(exc), shape["stageOrder?"])


def _application_rules(record: Fields) -> tuple[Fields, list[Problem]]:
    shape = STRUCTURE["applications"]
    result, problems = _items_rules(record, "statusHistory", HistoryStep, _STEP_NAMES, MAX_STEPS)
    result, found = _items_rules(
        result, "answeredQuestions", AnsweredQuestion, _ANSWER_NAMES, MAX_ANSWERS
    )
    problems += found
    links = {
        name: str(record[key])
        for name, key in (("resume_id", "resumeId"), ("cover_letter_id", "coverLetterId"))
        if record.get(key)
    }
    event = record.get("eventName")
    has_other_source = bool(event) and record.get("source") != "event"
    if has_other_source:
        text = "It names an event, and the application was not found at one."
        problems.append(Problem(("eventName",), text, shape["eventName"]))
    result, found = _apply_form(
        result,
        lambda given: ApplicationDetailsInput.model_validate(given | links).model_dump(),
        _DETAIL_NAMES,
        shape,
    )
    if has_other_source:
        # The form empties it, which would lose the name without a word.
        result["eventName"] = event
    # Only what was sent is compared with other fields, so a remark about the whole is about it.
    sent = ("sentDocuments",)
    problems += [
        one if one.path else Problem(sent, one.text, shape_at(shape, sent)) for one in found
    ]
    problems += _order_problems(result)
    match, broken = bring_in_form(result.get("matchScore"), shape["matchScore?"])
    if result.get("matchScore") is not None and broken:
        text = "The match cannot be read, and the app shows it as not checked."
        problems.append(Problem(("matchScore",), text))
        # It is one thing: nobody can answer for its parts.
        del result["matchScore"]
    elif match is not None and "matchScore" in result:
        result["matchScore"] = match
    # Original texts that were left empty are omitted instead of stored as "".
    result = {
        name: value
        for name, value in result.items()
        if not (name in _OPTIONAL_ORIGINALS and value == "")
    }
    return result, problems


def _document_rules(collection: str) -> Rules:
    is_letter = collection == "coverLetters"

    def rules(record: Fields) -> tuple[Fields, list[Problem]]:
        metadata = record.get("metadata")
        if not isinstance(metadata, dict):
            return record, []
        forms: dict[str, Callable[[str], str]] = {
            "targetLanguage": normalize_language_code,
            "templateUsed": lambda name: read_type(name, is_letter=is_letter),
            # "none" stands for no country, and a name that no list has stays as it is.
            "targetCountry": lambda name: country_name(name) if find_country(name) else name,
        }
        formed = {
            name: forms[name](value) if name in forms and isinstance(value, str) else value
            for name, value in metadata.items()
        }
        return {**record, "metadata": formed}, []

    return rules


def _entry_rules(section: Any, entry: Fields, path: Path) -> tuple[Fields, list[Problem]]:
    """An entry of the Career Database as its form would store it."""
    shape = shape_at(STRUCTURE["professionals"], (section, 0))
    try:
        formed = validate_section_item_payload(section, entry)
    except ValidationError as exc:
        problems = []
        for problem in _problems_of(exc, shape, (), {}):
            if not problem.path:
                # It says which text is needed, in at least one language.
                needed = SECTION_MODEL_MAP[section].REQUIRED_TEXTS
                name = next(name for name in needed if not any((entry.get(name) or {}).values()))
                problem = Problem((name,), problem.text, shape_at(shape, (name,)))
            problems.append(dataclasses.replace(problem, path=(*path, *problem.path)))
        return entry, problems
    return with_form(entry, formed, shape), []


def _professional_rules(record: Fields) -> tuple[Fields, list[Problem]]:
    result, problems = _apply_form(
        record,
        lambda given: ProfessionalCoreUpdateRequest.model_validate(given).model_dump(),
        _CORE_NAMES,
        STRUCTURE["professionals"],
    )
    skills = record.get("skills")
    knows_skills = isinstance(skills, list)
    skill_ids = {
        str(skill["_id"]) for skill in read_records(skills) if skill.get("_id") is not None
    }
    for section in EMBEDDED_SECTION_NAMES:
        entries = record.get(section)
        if not isinstance(entries, list):
            continue
        formed: list[Any] = []
        for position, entry in enumerate(entries):
            if isinstance(entry, dict):
                entry, found = _entry_rules(section, entry, (section, position))
                problems += found
                if knows_skills and isinstance(links := entry.get("techStackRefs"), list):
                    # Saving an entry leaves out a skill that was deleted since.
                    kept = [link for link in links if str(link) in skill_ids]
                    entry = {**entry, "techStackRefs": kept}
            formed.append(entry)
        result = {**result, section: formed}
    return result, problems


def _no_rules(record: Fields) -> tuple[Fields, list[Problem]]:
    """No form shows a company: it is looked up again when its record cannot be read."""
    return record, []


_RULES: Final[dict[str, Rules]] = {
    "applications": _application_rules,
    "jobPostings": _posting_rules,
    "resumes": _document_rules("resumes"),
    "coverLetters": _document_rules("coverLetters"),
    "professionals": _professional_rules,
    "companies": _no_rules,
}


def _put(record: Any, path: Path, value: Any) -> Any:
    """A copy of a record with `value` at a path, or without the field for `REMOVE`."""
    if not path:
        return value
    name, *rest = path
    if isinstance(record, list):
        items = list(record)
        items[int(name)] = _put(items[int(name)], tuple(rest), value)
        return items
    fields = dict(record) if isinstance(record, dict) else {}
    if not rest and value is REMOVE:
        fields.pop(str(name), None)
    else:
        fields[str(name)] = _put(fields.get(str(name)), tuple(rest), value)
    return fields


def _value_at(record: Any, path: Path) -> Any:
    for part in path:
        try:
            record = record[part]
        except (KeyError, IndexError, TypeError):
            return NOTHING
    return record


def _is_inside(path: Path, other: Path) -> bool:
    """Whether two paths lead to the same place, or one of them to a part of the other."""
    return all(one == another for one, another in zip(path, other, strict=False))


def _once(problems: Sequence[Problem]) -> list[Problem]:
    """Each problem once: the structure and the rules can say the same about one place."""
    kept: list[Problem] = []
    for problem in problems:
        if not any(_is_inside(problem.path, one.path) for one in kept):
            kept.append(problem)
    return kept


class Judge:
    """Decides what every record of a snapshot becomes."""

    def __init__(self, snapshot: Snapshot, answers: Answers) -> None:
        self._snapshot = snapshot
        self._answers = answers

    def judge_all(self) -> list[Judgment]:
        """What every record becomes, in the order in which they are written."""
        special: dict[str, Callable[[Fields], Judgment]] = {
            "applications": self._judge_application,
            "jobPostings": self._judge_posting,
            "resumes": self._judge_resume,
        }
        judgments = [
            special[name](record) if name in special else self._settle(name, record, record)
            for name in STRUCTURE
            for record in self._snapshot.records[name]
        ]
        for judgment in judgments:
            for question in judgment.questions:
                question.asked_by.add(f"{judgment.collection}/{judgment.record_id}")
        return judgments

    def name_of(self, collection: str, record: Mapping[str, Any]) -> str:
        """What a record is about, for people."""
        if collection == "applications":
            posting = self._snapshot.posting_of(record)
            return self.name_of("jobPostings", posting) if posting else "a posting that is gone"
        if collection in {"resumes", "coverLetters"}:
            metadata = record.get("metadata")
            about = metadata if isinstance(metadata, dict) else {}
            described = ("templateUsed", "targetLanguage", "targetRole", "targetCompany")
            return ", ".join(filter(None, (read_text(about, name) for name in described)))
        names = ("title", "company") if collection == "jobPostings" else ("name",)
        return " at ".join(filter(None, (read_text(record, name) for name in names)))

    def _question(self, collection: str, record: Fields, problem: Problem) -> Question:
        """What has to be said about one place of a record."""
        where = name_path(record, problem.path)
        value = shown(_value_at(record, problem.path))
        about = self.name_of(collection, record)
        section = str(problem.path[0])
        if collection == "professionals" and len(problem.path) > 1:
            entry = _value_at(record, problem.path[:2])
            about = entry_title(section, entry) if isinstance(entry, dict) else about
        text = f'{collection}, "{about}", {where}: {problem.text} It holds {value}.'
        identifier = f"{collection}/{record.get('_id')}/{where}"
        if problem.shape is None:
            choices = {REMOVE: "take the field away", KEEP: "leave it as it is"}
            return Question(identifier, text, choices)
        choices = {}
        if isinstance(problem.shape, Kind):
            choices = {choice: choice or "nothing" for choice in problem.shape.choices}
        what = expected(problem.shape)
        if problem.is_optional:
            what += f', or "{NO_VALUE}" to leave the field out'
            choices |= {NO_VALUE: "leave the field out"} if choices else {}
        question = Question(identifier, text, choices, "" if choices else what)
        record_id = record.get("_id")
        if MOMENT_HINT in what and isinstance(record_id, ObjectId):
            # The database wrote down when it got the record.
            question.suggested = {record_id.generation_time.isoformat()}
        return question

    def _settle(self, collection: str, before: Fields, after: Fields) -> Judgment:
        """Brings a record in form, with the answers that were given for it."""
        judgment = Judgment(collection, before, after)
        if not isinstance(before.get("_id"), ObjectId):
            judgment.notes.append("Its ID is not one that the app gives, and no ID can be changed.")
        answered: set[str] = set()
        while True:
            formed, problems = _RULES[collection](judgment.after)
            formed, missing = bring_in_form(formed, STRUCTURE[collection])
            judgment.after, judgment.questions = formed, []
            for problem in _once([*missing, *problems]):
                if problem.path == ("matchScore",):
                    # It was only taken out to look at the rest.
                    formed["matchScore"] = before["matchScore"]
                question = self._question(collection, formed, problem)
                answer = self._answers.to(question)
                if answer == KEEP and problem.shape is None:
                    continue
                if question.id in answered:
                    self._answers.refuse(question, problem.text)
                    answer = NOT_ANSWERED
                if answer is NOT_ANSWERED:
                    judgment.questions.append(question)
                    continue
                answered.add(question.id)
                judgment.after = _put(formed, problem.path, _as_stored(problem, answer))
                break
            else:
                break
        is_visible = not all(change.is_same_to_the_app for change in judgment.changes)
        judgment.may_differ = {"record", "day"} if answered or is_visible else set()
        if any(change.path[0] == "matchScore" for change in judgment.changes):
            # The app reads a match as a whole or not at all.
            judgment.may_differ.add("match")
        return judgment

    def _judge_application(self, record: Fields) -> Judgment:
        posting = self._snapshot.posting_of(record)
        judgment = self._settle("applications", record, in_current_form(record, posting or {}))
        if posting is None:
            judgment.notes.append("Its job posting is no longer in the database.")
        question = self._ask_about_status(record)
        if question is not None and self._answers.to(question) is NOT_ANSWERED:
            judgment.questions.append(question)
        return judgment

    def _ask_about_status(self, record: Fields) -> Question | None:
        """Whether the steps are right where an older field says something else."""
        history = read_history(record)
        stored, last = record.get("status"), history[-1] if history else {}
        said: list[str] = []
        status = stored if isinstance(stored, dict) and stored.get("stage") else last
        if any(status.get(name) != last.get(name) for name in ("stage", "state")):
            said.append(f"status {shown(status)}")
        sent_on = read_text(record, "appliedAt")
        if sent_on and sent_on != read_applied_at(history):
            said.append(f"appliedAt {shown(sent_on)}")
        if not said:
            return None
        return Question(
            f"applications/{record.get('_id')}/steps",
            f'applications, "{self.name_of("applications", record)}": It says '
            f"{' and '.join(said)}, and its steps say something else. The app shows the steps, "
            f"the last one being {shown(last)}. If they are wrong, correct them in the app "
            "before you answer.",
            {"steps": "the steps are right, and the other value goes"},
        )

    def _judge_posting(self, record: Fields) -> Judgment:
        applications = self._snapshot.applications_of(record)
        moved = {"source", "eventName"} & record.keys()
        after = {name: value for name, value in record.items() if name not in moved}
        judgment = self._settle("jobPostings", record, after)
        # An application that does not say yet how it was found reads it here.
        judgment.waits = bool(moved) and any("source" not in one for one in applications)
        if not applications:
            judgment.notes.append(
                "No application belongs to it. The app removes such a posting the next time that "
                "an application is deleted."
            )
        return judgment

    def _judge_resume(self, record: Fields) -> Judgment:
        choice = record.get("resumeChoice")
        has_list = isinstance(choice, dict) and isinstance(choice.get("entries"), list)
        is_readable = has_list and not bring_in_form(choice, RESUME_CHOICE)[1]
        left_out = {"contentRefs"} | (set() if is_readable else {"resumeChoice"})
        after = {name: value for name, value in record.items() if name not in left_out}
        judgment = self._settle("resumes", record, after)
        about = f"resumes/{record.get('_id')}/metadata"
        if any(question.id.startswith(about) for question in judgment.questions):
            # Its type and its language say how its entries are read.
            return judgment
        metadata = judgment.after["metadata"]
        if metadata["templateUsed"] == "master_cv":
            # It shows everything, so it has no list of its entries.
            judgment.after.pop("resumeChoice", None)
            judgment.may_differ.add("entries")
            return judgment
        if is_readable:
            return judgment
        profile = self._snapshot.profile_of(record)
        if profile is None:
            return self._ask_about_owner(record, judgment)
        reader = EntryReader(profile, self._snapshot.deleted_entries, self._answers)
        entries = reader.read(record, metadata["targetLanguage"])
        judgment.questions += entries.questions
        judgment.after["resumeChoice"] = {"entries": entries.stored}
        judgment.comparison = entries.comparison
        found = entries.comparison
        if choice is not None or found.only_in_list or found.only_on_page or found.named:
            judgment.may_differ.add("entries")
        return judgment

    def _ask_about_owner(self, record: Fields, judgment: Judgment) -> Judgment:
        """A resume whose person is not in the database: nothing can say what its entries are."""
        question = Question(
            f"resumes/{record.get('_id')}/person",
            f'resumes, "{self.name_of("resumes", record)}": The person whose resume it is, is not '
            "in the database, so its entries cannot be found.",
            {KEEP: "leave the resume as it is"},
        )
        if self._answers.to(question) is NOT_ANSWERED:
            judgment.questions.append(question)
        else:
            judgment.after = judgment.before
        return judgment


def _as_stored(problem: Problem, answer: Any) -> Any:
    """An answer as it goes into the record."""
    if problem.shape is None or (problem.is_optional and answer == NO_VALUE):
        return REMOVE
    return problem.shape.read(answer) if isinstance(problem.shape, Kind) else answer
