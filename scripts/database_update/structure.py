"""
The structure of the database, field by field, as `def-database-structure.md` describes it.

A field that is added to a collection is added here, and nowhere else in the update. A name
that ends in "?" can be absent; a list of one shape holds any number of them.
"""

from __future__ import annotations

import datetime
import re
from collections.abc import Callable, Iterator, Mapping
from dataclasses import dataclass
from typing import Any, Final, get_args

from bson.errors import InvalidId
from bson.objectid import ObjectId
from pydantic import BaseModel

from src.api.application_schemas import (
    AnswerOrigin,
    Channel,
    PostingSource,
    PostingStatus,
)
from src.api.profile_schemas import (
    AchievementMetadata,
    EducationMetadata,
    SkillItemInput,
)
from src.api.schemas import CompanyType
from src.db.application_records import read_moment
from src.db.website_slots import DEFAULT_WEBSITE_MAX_PROJECTS
from src.utils.application_status import Stage, State
from src.utils.document_types import COVER_LETTER, RESUME_TYPES
from src.utils.english_texts import BRIEF_PARTS
from src.utils.entry_checks import LANGUAGES
from src.utils.entry_refs import ENTRY_NAMES
from src.utils.match_score import LineKind, Verdict

# Nobody can know what a missing field held, so somebody has to say it.
ASK: Final = object()
# How an answer says that a field stays without a value.
NO_VALUE: Final = "none"

type Path = tuple[str | int, ...]


@dataclass(frozen=True)
class Kind:
    """What one field holds."""

    # How a question calls it.
    what: str
    fits: Callable[[Any], bool]
    # What the app reads in a record without the field, unless nobody can know.
    empty: Any = ASK
    # The same value as it is stored today, or the value as it is.
    tidy: Callable[[Any], Any] = lambda value: value
    # An answer, which comes from a file, as it is stored.
    read: Callable[[Any], Any] = lambda answer: answer
    choices: tuple[str, ...] = ()


type Shape = Kind | Mapping[str, "Shape"] | list["Shape"]


def _as_id(value: Any) -> Any:
    try:
        return ObjectId(value) if isinstance(value, str) else value
    except InvalidId:
        return value


def _read_date(answer: Any) -> Any:
    """A moment from its text; one without a time zone could be another one."""
    try:
        moment = datetime.datetime.fromisoformat(answer)
    except (TypeError, ValueError):
        return answer
    return moment.astimezone(datetime.UTC) if moment.tzinfo else answer


def _moment_text(value: Any) -> Any:
    """A moment as documents store it: the text of the same moment in UTC."""
    if isinstance(value, datetime.datetime):
        return read_moment(value)
    moment = _read_date(value)
    return value if _is_moment(value) or moment is value else moment.isoformat()


def _is_moment(value: Any) -> bool:
    """Whether it is a moment in UTC as the app writes it, because such texts are sorted."""
    if not isinstance(value, str) or not value.endswith("+00:00"):
        return False
    try:
        return datetime.datetime.fromisoformat(value).tzinfo is not None
    except ValueError:
        return False


def _is_number(value: Any) -> bool:
    return isinstance(value, int | float) and not isinstance(value, bool)


def _is_whole(value: Any) -> bool:
    return isinstance(value, int) and not isinstance(value, bool)


def _in_languages(is_text: Callable[[Any], bool]) -> Callable[[Any], bool]:
    def fits(value: Any) -> bool:
        return isinstance(value, dict) and all(
            language in LANGUAGES and is_text(text) for language, text in value.items()
        )

    return fits


def _is_text(value: Any) -> bool:
    return isinstance(value, str)


def _is_sha256(value: Any) -> bool:
    return isinstance(value, str) and re.fullmatch(r"[0-9a-f]{64}", value) is not None


def _is_list_of_texts(value: Any) -> bool:
    return isinstance(value, list) and all(map(_is_text, value))


def _one_of(*choices: str, empty: Any = ASK) -> Kind:
    return Kind(
        "one of the listed choices", lambda value: value in choices, empty, choices=choices
    )


def _choices_of(model: type[BaseModel], field: str) -> tuple[str, ...]:
    """The choices that a form of the app offers for a field."""
    return get_args(model.model_fields[field].annotation)


def _or_nothing(kind: Kind, empty: Any = None) -> Kind:
    """The same, or `null` where there is nothing to say."""
    return Kind(
        f'{kind.what}, or "{NO_VALUE}"',
        lambda value: value is None or kind.fits(value),
        empty,
        kind.tidy,
        lambda answer: None if answer == NO_VALUE else kind.read(answer),
        (*kind.choices, NO_VALUE) if kind.choices else (),
    )


MOMENT_HINT: Final = "a moment with its time zone, such as 2026-12-20T09:30:00+00:00"
_ID = Kind("an ID of 24 characters", lambda v: isinstance(v, ObjectId), tidy=_as_id, read=_as_id)
# Nothing can change the ID of a record, so one of another type is only noted.
_RECORD_ID = Kind("an ID", lambda value: value is not None)
_DATE = Kind(MOMENT_HINT, lambda v: isinstance(v, datetime.datetime), read=_read_date)
_MOMENT = Kind(MOMENT_HINT, _is_moment, tidy=_moment_text, read=_moment_text)
_TEXT = Kind("a text", _is_text, "")
_NUMBER = Kind("a whole number", _is_whole)
_YES_OR_NO = Kind("true or false", lambda value: isinstance(value, bool))
# The website shows no entry that does not say so.
_SHOWN = Kind("true or false", lambda value: isinstance(value, bool), False)
_TEXTS = Kind("a text for each language", _in_languages(_is_text), {})
_BULLETS = Kind("a list of texts for each language", _in_languages(_is_list_of_texts), {})
_MONTH = Kind("a month, such as 2026-06", _is_text)
# `null` means that it goes on, so a missing one says nothing.
_LAST_MONTH = _or_nothing(_MONTH, ASK)

_PERIOD: Shape = {"startDate": _MONTH, "endDate": _LAST_MONTH}
_POSITION: Shape = {"displayOrder": _NUMBER}
_WORK_TEXTS: dict[str, Shape] = {
    "location": _TEXTS,
    "briefDescription": _TEXTS,
    "detailedDescription": _BULLETS,
}

_PROFESSIONAL: dict[str, Shape] = {
    "_id": _RECORD_ID,
    "name": _TEXT,
    "contact": {
        "email": _TEXT,
        "phone?": _TEXT,
        "website?": _TEXT,
        "linkedin?": _TEXT,
        "github?": _TEXT,
    },
    "location": _TEXTS,
    "metadata": {
        "profilePicturePath": _TEXT,
        "defaultLanguage": _one_of(*LANGUAGES),
        "resumeMaxPages?": _NUMBER,
        "websiteMaxProjects": Kind("a whole number", _is_whole, DEFAULT_WEBSITE_MAX_PROJECTS),
    },
    "i18n_strings": {"tagline": _TEXTS, "about": _TEXTS},
    "focusAreas": [
        {
            "_id": _ID,
            "icon": Kind("the name of an icon", _is_text),
            "title": _TEXTS,
            "description": _TEXTS,
            "metadata": {
                "displayOrder": _NUMBER,
                "isActive": Kind("true or false", lambda value: isinstance(value, bool), True),
            },
        }
    ],
    "skills": [
        {
            "_id": _ID,
            "category": _one_of(*_choices_of(SkillItemInput, "category")),
            "subCategory": Kind("the name of a group of skills", _is_text),
            "name": _TEXTS,
            "proficiencyLevel?": _NUMBER,
            "metadata": _POSITION,
        }
    ],
    "languages": [
        {
            "_id": _ID,
            "language": _TEXTS,
            "level": _TEXTS,
            "frameworkOrStandard": _TEXT,
            "metadata": _POSITION,
        }
    ],
    "experiences": [
        {
            "_id": _ID,
            "companyUrl": _TEXT,
            "timeline": _PERIOD,
            "metadata": {"showOnWebsite": _SHOWN},
            "title": _TEXTS,
            "company": _TEXTS,
            **_WORK_TEXTS,
            "techStackRefs": [_TEXT],
        }
    ],
    "education": [
        {
            "_id": _ID,
            "institutionUrl": _TEXT,
            "timeline": {
                "startDate": _MONTH,
                "courseworkEndDate?": _MONTH,
                "endDate": _LAST_MONTH,
            },
            "metadata": {
                "ongoing": _YES_OR_NO,
                "showOnWebsite": _SHOWN,
                "type": _one_of(*_choices_of(EducationMetadata, "type"), empty=""),
            },
            "degree": _TEXTS,
            "institution": _TEXTS,
            "country": _TEXTS,
            "briefDescription": _TEXTS,
            "highlights": _BULLETS,
            "detailedDescription": _BULLETS,
            "resumeDescription": _TEXTS,
        }
    ],
    "projects": [
        {
            "_id": _ID,
            "url": _TEXT,
            "timeline": _PERIOD,
            "metadata": {"showOnWebsite": _SHOWN, "priorityScore": _NUMBER},
            "name": _TEXTS,
            "briefDescription": _TEXTS,
            "detailedDescription": _BULLETS,
            "techStackRefs": [_TEXT],
        }
    ],
    "volunteering": [
        {
            "_id": _ID,
            "organizationUrl": _TEXT,
            "timeline": _PERIOD,
            "metadata": {"showOnWebsite": _SHOWN},
            "roleTitle": _TEXTS,
            "organization": _TEXTS,
            **_WORK_TEXTS,
        }
    ],
    "achievements": [
        {
            "_id": _ID,
            "link": _TEXT,
            "dateIssued": [_MONTH],
            "metadata": {
                "displayTitle": _TEXTS,
                "linkText": _TEXTS,
                "showOnWebsite": _SHOWN,
                "outcome?": _one_of(*_choices_of(AchievementMetadata, "outcome")),
            },
            "event": _TEXTS,
            "eventType": _TEXTS,
            "awardOrRole": _TEXTS,
            "issuer": _TEXTS,
        }
    ],
    "interests": [
        {
            "_id": _ID,
            "title": _TEXTS,
            "description": _TEXTS,
            "metadata": {"showOnWebsite": _SHOWN, "displayOrder": _NUMBER},
        }
    ],
}


def _document(*types: str) -> dict[str, Shape]:
    """A saved resume or cover letter."""
    return {
        "_id": _RECORD_ID,
        "professionalId": _ID,
        "metadata": {
            "generatedAt": _MOMENT,
            "targetLanguage": _one_of(*LANGUAGES),
            "targetRole": _TEXT,
            "targetCompany": _TEXT,
            "targetCountry": _TEXT,
            "templateUsed": _one_of(*types, empty=types[0] if len(types) == 1 else ASK),
        },
        "finalOutput": {"latexPromptContext": _TEXT, "rawLatexCode": _TEXT, "pdfUrl": _TEXT},
    }


# What a one-page resume shows.
RESUME_CHOICE: Final[Shape] = {
    "entries": [{"section": _one_of(*ENTRY_NAMES), "id": Kind("an ID", _is_text), "title": _TEXT}],
    "about?": _TEXT,
}

MATCH_SCORE: Final[Shape] = {
    "score": Kind("a number", lambda value: value is None or _is_number(value)),
    "lines": [
        {
            "text": _TEXT,
            "kind": _one_of(*get_args(LineKind)),
            "verdict": _one_of(*get_args(Verdict)),
            "proof": [{"section": _TEXT, "id": _TEXT, "title": _TEXT}],
            "note?": _TEXT,
        }
    ],
    "methodVersion": _NUMBER,
    "basis": _TEXT,
    "checkedAt": _DATE,
}

_POSTING: dict[str, Shape] = {
    "_id": _RECORD_ID,
    "professionalId": _ID,
    "company": _TEXT,
    "title": _TEXT,
    "country": _TEXT,
    "description": _TEXT,
    "brief?": {f"{part}?": [_TEXT] for part in BRIEF_PARTS},
    # Which text the standard form was written from; an older one does not say it.
    "briefBasis?": Kind("a SHA-256 in hexadecimal", _is_sha256),
    "externalId?": _TEXT,
    "status": _one_of(*get_args(PostingStatus), empty="unknown"),
    "fetchedAt": _DATE,
}

_APPLICATION: dict[str, Shape] = {
    "_id": _RECORD_ID,
    "professionalId": _ID,
    "jobPostingId": _ID,
    "resumeId": _or_nothing(_ID),
    "coverLetterId": _or_nothing(_ID),
    "source": _or_nothing(_one_of(*get_args(PostingSource))),
    "eventName": _TEXT,
    "sourceDetail?": _TEXT,
    "sentDocuments": [_one_of("resume", COVER_LETTER)],
    "channel": _or_nothing(_one_of(*get_args(Channel))),
    "stageOrder?": [_one_of(*get_args(Stage))],
    "statusHistory": [
        {
            "stage": _one_of(*get_args(Stage)),
            "state": _one_of(*get_args(State)),
            "date?": Kind("a day, such as 2026-09-30", _is_text),
            "note": _TEXT,
        }
    ],
    "companyResearchSummary": _TEXT,
    "answeredQuestions": [
        {
            "question": _TEXT,
            "answer": _TEXT,
            "origin": _one_of(*get_args(AnswerOrigin)),
            "originalQuestion?": _TEXT,
            "originalAnswer?": _TEXT,
        }
    ],
    "notes": _TEXT,
    "companyResearchOriginal?": _TEXT,
    "notesOriginal?": _TEXT,
    "matchScore?": MATCH_SCORE,
    "createdAt": _DATE,
    "updatedAt": _DATE,
}

_COMPANY: dict[str, Shape] = {
    "_id": _RECORD_ID,
    "nameKey": _TEXT,
    "name": _TEXT,
    "type": _one_of(*get_args(CompanyType)),
    "originCountry": _TEXT,
    "summary": _TEXT,
    "sources": [_TEXT],
    "focus": {"role": _TEXT, "text": _TEXT},
    "researchedAt": _or_nothing(_DATE),
}

# The Job Digest has had one form only, and the app checks its records whenever it reads them, so
# there is nothing to convert. What cannot be read there is found again by the next look.
NEVER_CONVERTED: Final = ("jobDigests", "foundJobs", "digestSources")

# Every collection that is converted, in this order: an application takes over what its posting
# still says before the posting loses it.
STRUCTURE: Final[dict[str, dict[str, Shape]]] = {
    "applications": _APPLICATION,
    "jobPostings": _POSTING,
    "resumes": {**_document(*RESUME_TYPES), "resumeChoice?": RESUME_CHOICE},
    "coverLetters": _document(COVER_LETTER),
    "professionals": _PROFESSIONAL,
    "companies": _COMPANY,
}


@dataclass(frozen=True)
class Problem:
    """A place in a record that is not as it should be, and that only a person can put right."""

    path: Path
    text: str
    # What belongs there; `None` for a field that the structure does not have.
    shape: Shape | None = None
    is_optional: bool = False


def _named_shapes(shape: Mapping[str, Shape]) -> dict[str, tuple[Shape, bool]]:
    """The shape of each field, and whether it can be absent."""
    return {name.removesuffix("?"): (its, name.endswith("?")) for name, its in shape.items()}


def expected(shape: Shape) -> str:
    """What belongs in a place, in words."""
    if isinstance(shape, Kind):
        return shape.what
    return "a list" if isinstance(shape, list) else "a group of fields"


def _missing(shape: Shape) -> Any:
    """What the app reads where a field is missing, or `ASK`."""
    if isinstance(shape, Kind):
        return shape.empty
    return [] if isinstance(shape, list) else {}


def _or_empty(value: Any, shape: Shape) -> Any:
    """A value, or what a missing one stands for where there is nothing."""
    if value is not None or (isinstance(shape, Kind) and shape.fits(None)):
        return value
    empty = _missing(shape)
    return None if empty is ASK else empty


def _bring_group(
    value: dict[str, Any], shape: Mapping[str, Shape], path: Path
) -> Iterator[tuple[str, Any, list[Problem]]]:
    known = _named_shapes(shape)
    for name, item in value.items():
        its_shape, is_optional = known.get(name, (None, False))
        if its_shape is None:
            yield name, item, [Problem((*path, name), "The structure has no such field.")]
        # An optional field that is empty is absent.
        elif not (is_optional and item is None):
            brought, problems = bring_in_form(
                _or_empty(item, its_shape), its_shape, (*path, name), is_optional=is_optional
            )
            yield name, brought, problems
    for name, (its_shape, is_optional) in known.items():
        if name in value or is_optional:
            continue
        empty = _missing(its_shape)
        if empty is ASK:
            yield name, ASK, [Problem((*path, name), "The field is missing.", its_shape)]
        else:
            brought, problems = bring_in_form(empty, its_shape, (*path, name))
            yield name, brought, problems


def bring_in_form(
    value: Any, shape: Shape, path: Path = (), *, is_optional: bool = False
) -> tuple[Any, list[Problem]]:
    """
    A value in its form of today, as far as nothing has to be guessed, and what is left to say.
    What only its form tells apart changes: an ID that is a text, or a field that is empty.
    """
    wrong = Problem(path, f"It should be {expected(shape)}.", shape, is_optional)
    if isinstance(shape, Kind):
        tidied = shape.tidy(value)
        return tidied, [] if shape.fits(tidied) else [wrong]
    problems: list[Problem] = []
    if isinstance(shape, list):
        if not isinstance(value, list):
            return value, [wrong]
        items = []
        for position, item in enumerate(value):
            brought, found = bring_in_form(item, shape[0], (*path, position))
            items.append(brought)
            problems += found
        return items, problems
    if not isinstance(value, dict):
        return value, [wrong]
    fields: dict[str, Any] = {}
    for name, brought, found in _bring_group(value, shape, path):
        if brought is not ASK:
            fields[name] = brought
        problems += found
    return fields, problems


def shape_at(shape: Shape, path: Path) -> Shape:
    """What belongs at a path. Raises a `KeyError` for one that the structure does not have."""
    for part in path:
        if isinstance(shape, Kind):
            raise KeyError(part)
        shape = shape[0] if isinstance(shape, list) else _named_shapes(shape)[str(part)][0]
    return shape


def is_optional_at(shape: Shape, path: Path) -> bool:
    """Whether the field at a path can be absent."""
    group = shape_at(shape, path[:-1])
    return isinstance(group, Mapping) and f"{path[-1]}?" in group


def with_form(stored: Any, formed: Any, shape: Shape) -> Any:
    """
    A stored value in the form that the app gave it. What the structure does not know, and the
    app would leave out without a word, stays to be asked about.
    """
    are_lists = isinstance(stored, list) and isinstance(formed, list)
    if isinstance(shape, list) and are_lists and len(stored) == len(formed):
        return [with_form(*items, shape[0]) for items in zip(stored, formed, strict=True)]
    if isinstance(shape, Mapping) and isinstance(stored, dict) and isinstance(formed, dict):
        known = _named_shapes(shape)
        return {
            name: with_form(item, formed[name], known[name][0])
            if name in formed and name in known
            else item
            for name, item in stored.items()
        }
    return formed
