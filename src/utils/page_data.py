"""
The jobs that a page holds as data.

Many sites put a job into its page once more for search engines (`JobPosting`), or hand the
list of their jobs to the program that draws the page. Both are there without a browser, also
when the page shows nothing without one. The form of the first is a standard
(https://schema.org/JobPosting); the second is told by what its parts are called.
"""

from __future__ import annotations

import json
import re
from collections.abc import Iterator, Mapping
from dataclasses import dataclass
from typing import Any

from src.utils.job_lists import MAX_JOB_LINE_CHARS, MIN_JOBS, ListedJob
from src.utils.page_tree import Element, address_of, read_tree, text_of

# Where a value can start in a program: at its beginning, or behind what it is given to.
_START_RE = re.compile(r"(?:\A|[=(])\s*(?=[\[{])")
# What is shorter is a setting.
_MIN_DATA_CHARS = 200
# Most starts turn out to be a part of the program. More of them than this are not tried.
_MAX_STARTS = 2_000
# Texts of several lines are often written as they are, against the rules.
_JSON = json.JSONDecoder(strict=False)


def _values_in(root: Element) -> Iterator[Any]:
    """The data in the programs of a page."""
    tried = 0
    for script in root.every("script"):
        source = script.source
        at = 0
        while len(source) - at >= _MIN_DATA_CHARS and (start := _START_RE.search(source, at)):
            at, tried = start.end(), tried + 1
            if tried > _MAX_STARTS:
                return
            try:
                value, end = _JSON.raw_decode(source, at)
            except (ValueError, RecursionError):
                continue
            if end - at >= _MIN_DATA_CHARS:
                yield value
            at = end


def _parts_of(value: Any) -> Iterator[Any]:
    """A value and everything in it."""
    waiting = [value]
    while waiting:
        part = waiting.pop()
        yield part
        if isinstance(part, Mapping):
            waiting.extend(reversed(list(part.values())))
        elif isinstance(part, list):
            waiting.extend(reversed(part))


# How the parts of a job are called in the data of a site, without `_` and in small letters.
_TITLE = re.compile(r"(?:job|position|posting)?(?:title|name)|text")
_PLACE = re.compile(
    r"(?:primary|job|work)?(?:locations?|place|office|city)(?:name|text|citystate)?|ville|lieu"
)
_WORKPLACE = re.compile(r"workplace(?:type)?|remote(?:type|status)?|workmode")
_CONTRACT = re.compile(
    r"(?:employment|contract|job|work|hiring)type|commitment|contrat|typecontrat"
)
_FIELD = re.compile(r"department(?:name)?|category|team|jobfamily|jobfunction|departement")
_ADDRESS = re.compile(r"absoluteurl|joburl|hostedurl|url|link|href|applyurl|canonicalurl")
# Nothing but a job has one of these next to a title and a place.
_OF_A_JOB = re.compile(
    r".*(?:job|requisition|employment|contract|contrat|depart|posted|published|salary|compensation"
    r"|commitment|workplace).*|reqid|category"
)


def _name_in(value: Any) -> str:
    """What a part of a job says, however deep its name is."""
    if isinstance(value, str):
        return " ".join(value.split())
    if isinstance(value, Mapping):
        named = (value.get(key) for key in ("name", "title", "label", "text", "city", "value"))
        return next(filter(None, map(_name_in, named)), "")
    if isinstance(value, list):
        return "; ".join(filter(None, map(_name_in, value[:3])))
    return ""


def _part(entry: Mapping[str, Any], form: re.Pattern[str]) -> str:
    """The first part of an entry that is called like `form` and says something short."""
    found = (_name_in(value) for key, value in entry.items() if form.fullmatch(_plain(key)))
    return next((text for text in found if 1 < len(text) <= MAX_JOB_LINE_CHARS), "")


def _plain(key: Any) -> str:
    return re.sub(r"[^a-z]", "", str(key).lower())


def _page_at(link: str, url: str) -> str:
    address = address_of(link, url) if link.startswith(("https://", "http://", "/")) else None
    return address.geturl() if address else ""


def _listed_in(entry: Any, url: str) -> ListedJob | None:
    """The job of an entry of a list; None when it is something else, such as a department."""
    if not isinstance(entry, Mapping) or not any(_OF_A_JOB.fullmatch(_plain(k)) for k in entry):
        return None
    title, place = _part(entry, _TITLE), _part(entry, _PLACE)
    if not title or not place:
        return None
    link = _part(entry, _ADDRESS)
    details = (place, *(_part(entry, form) for form in (_WORKPLACE, _CONTRACT, _FIELD)))
    return ListedJob(
        title,
        _page_at(link, url),
        tuple(dict.fromkeys(detail for detail in details if detail and detail != title)),
    )


def jobs_in_data(root: Element, url: str) -> tuple[ListedJob, ...]:
    """The longest list of jobs that the page hands to its own programs."""
    longest: tuple[ListedJob, ...] = ()
    for value in _values_in(root):
        for part in _parts_of(value):
            if isinstance(part, list) and len(part) >= max(MIN_JOBS, len(longest) + 1):
                jobs = tuple(filter(None, (_listed_in(entry, url) for entry in part)))
                if len(jobs) >= 0.8 * len(part) and len(jobs) > len(longest):
                    longest = jobs
    return longest


@dataclass(frozen=True)
class JobPosting:
    """A job as its site describes it to search engines."""

    job: ListedJob
    company: str
    # What stands in it line by line, and the length of its own description.
    text: str
    described: int


# What a posting says besides its description, by its name in the standard.
_MORE_ABOUT = (
    ("responsibilities", "Responsibilities"),
    ("qualifications", "Qualifications"),
    ("skills", "Skills"),
    ("experienceRequirements", "Experience"),
    ("educationRequirements", "Education"),
    ("jobBenefits", "Benefits"),
)
_MAX_PLACES = 5


def _prose(value: Any) -> str:
    """The text of a part that is written as a page of its own, often with its marks masked."""
    text = "\n".join(map(_prose, value)) if isinstance(value, list) else value
    if isinstance(text, Mapping):
        return _name_in(text)
    if not isinstance(text, str):
        return ""
    for _ in range(2):
        if not re.search(r"<[a-z/][^>]{0,500}>|&[a-z]+;|&#", text, re.IGNORECASE):
            break
        # Lines without marks between them are lines.
        text = text_of(read_tree(text if "<" in text else text.replace("\n", "<br>")))
    return text.strip()


def _places_of(posting: Mapping[str, Any]) -> list[str]:
    places = posting.get("jobLocation")
    found = []
    for place in places if isinstance(places, list) else [places]:
        address = place.get("address", place) if isinstance(place, Mapping) else place
        parts = (
            [address.get(f"address{part}") for part in ("Locality", "Region", "Country")]
            if isinstance(address, Mapping)
            else [address]
        )
        found.append(", ".join(dict.fromkeys(filter(None, map(_name_in, parts)))))
    if posting.get("jobLocationType") == "TELECOMMUTE":
        found.append("Remote")
    return list(dict.fromkeys(filter(None, found)))[:_MAX_PLACES]


def _salary_of(posting: Mapping[str, Any]) -> str:
    salary = posting.get("baseSalary")
    if not isinstance(salary, Mapping):
        return _name_in(salary)
    value = salary.get("value")
    amount: Mapping[str, Any] = value if isinstance(value, Mapping) else {"value": value}
    ends = [amount.get(key) for key in ("minValue", "maxValue")]
    known = [end for end in ends if end] or [amount.get("value")]
    if not all(known):
        return ""
    unit = _name_in(amount.get("unitText")).lower()
    numbers = " to ".join(dict.fromkeys(map(str, known)))
    currency = _name_in(salary.get("currency") or amount.get("currency"))
    return " ".join(filter(None, [currency, numbers, unit and f"per {unit}"]))


def _posting_of(data: Mapping[str, Any], url: str) -> JobPosting | None:
    title, description = _name_in(data.get("title")), _prose(data.get("description"))
    if not title:
        return None
    company, places = _name_in(data.get("hiringOrganization")), _places_of(data)
    kinds = data.get("employmentType")
    contract = ", ".join(
        kind.replace("_", " ").capitalize()
        for kind in (kinds if isinstance(kinds, list) else [kinds])
        if isinstance(kind, str) and kind
    )
    facts = {
        "Company": company,
        "Place": "; ".join(places),
        "Contract": contract,
        "Salary": _salary_of(data),
        "Posted": _name_in(data.get("datePosted"))[:10],
        "Open until": _name_in(data.get("validThrough"))[:10],
    }
    more = [
        f"{name}:\n{text}"
        for key, name in _MORE_ABOUT
        if (text := _prose(data.get(key))) and text not in description
    ]
    head = "\n".join([title, *(f"{name}: {said}" for name, said in facts.items() if said)])
    link = _name_in(data.get("url"))
    details = tuple(filter(None, ["; ".join(places), contract, company]))
    return JobPosting(
        ListedJob(title, _page_at(link, url), details),
        company,
        "\n\n".join(filter(None, [head, description, *more])),
        len(description),
    )


def postings_in_data(root: Element, url: str) -> tuple[JobPosting, ...]:
    """The jobs that the page describes to search engines, each once."""
    found: dict[str, JobPosting] = {}
    for value in _values_in(root):
        for part in _parts_of(value):
            kind = part.get("@type") if isinstance(part, Mapping) else None
            if kind == "JobPosting" or (isinstance(kind, list) and "JobPosting" in kind):
                posting = _posting_of(part, url)
                if posting:
                    found.setdefault(posting.text, posting)
    return tuple(found.values())
