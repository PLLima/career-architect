"""
The jobs that a page describes to search engines (`JobPosting`), as data of their own or by
naming the elements that it shows them in. The names of the parts are a standard:
https://schema.org/JobPosting.
"""

from __future__ import annotations

import re
from collections.abc import Iterable, Mapping
from typing import Any

from src.utils.job_data import JobPosting, page_at
from src.utils.job_lists import ListedJob
from src.utils.page_tree import Element, text_of
from src.utils.page_values import name_in, parts_of, prose_of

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


def _places_of(posting: Mapping[str, Any]) -> list[str]:
    places = posting.get("jobLocation")
    found = []
    for place in _as_list(places):
        address = place.get("address", place) if isinstance(place, Mapping) else place
        parts = (
            [address.get(f"address{part}") for part in ("Locality", "Region", "Country")]
            if isinstance(address, Mapping)
            else [address]
        )
        found.append(", ".join(dict.fromkeys(filter(None, map(name_in, parts)))))
    if posting.get("jobLocationType") == "TELECOMMUTE":
        found.append("Remote")
    return list(dict.fromkeys(filter(None, found)))[:_MAX_PLACES]


def _salary_of(posting: Mapping[str, Any]) -> str:
    salary = posting.get("baseSalary")
    if not isinstance(salary, Mapping):
        return name_in(salary)
    value = salary.get("value")
    amount: Mapping[str, Any] = value if isinstance(value, Mapping) else {"value": value}
    # A site that does not say it writes 0.
    said = {key: end for key, end in amount.items() if end and str(end).strip("0.,")}
    known = [said[key] for key in ("minValue", "maxValue") if key in said] or [said.get("value")]
    if not all(known):
        return ""
    unit = name_in(amount.get("unitText")).lower()
    numbers = " to ".join(dict.fromkeys(map(str, known)))
    currency = name_in(salary.get("currency") or amount.get("currency"))
    return " ".join(filter(None, [currency, numbers, unit and f"per {unit}"]))


def _date_of(value: Any) -> str:
    """A day without its time; one that is written in another way stays as it is."""
    said = name_in(value)
    day = re.match(r"\d{4}-\d\d-\d\d", said)
    return day[0] if day else said[:40]


def _posting_of(data: Mapping[str, Any], url: str) -> JobPosting | None:
    title, description = name_in(data.get("title")), prose_of(data.get("description"))
    if not title:
        return None
    company, places = name_in(data.get("hiringOrganization")), _places_of(data)
    kinds = data.get("employmentType")
    contract = ", ".join(
        kind.replace("_", " ").capitalize()
        for kind in _as_list(kinds)
        if isinstance(kind, str) and kind
    )
    facts = {
        "Company": company,
        "Place": "; ".join(places),
        "Contract": contract,
        "Salary": _salary_of(data),
        "Posted": _date_of(data.get("datePosted")),
        "Open until": _date_of(data.get("validThrough")),
    }
    more = [
        f"{name}:\n{text}"
        for key, name in _MORE_ABOUT
        if (text := prose_of(data.get(key))) and text not in description
    ]
    head = "\n".join([title, *(f"{name}: {said}" for name, said in facts.items() if said)])
    link = name_in(data.get("url"))
    details = tuple(filter(None, ["; ".join(places), contract, company]))
    return JobPosting(
        ListedJob(title, page_at(link, url), details),
        company,
        "\n\n".join(filter(None, [head, description, *more])),
        len(description),
    )


def _named_value(element: Element) -> Any:
    """What an element that has a name says: an object of its own, a value, or its text."""
    if "itemscope" in element.attributes:
        kind = element.attributes.get("itemtype", "").rstrip("/").rpartition("/")[2]
        found: dict[str, Any] = {"@type": kind}
        waiting = [e for e in reversed(element.children) if isinstance(e, Element)]
        while waiting:
            part = waiting.pop()
            name = part.attributes.get("itemprop", "")
            if name:
                value = _named_value(part)
                known = found.get(name)
                found[name] = value if known is None else [*_as_list(known), value]
            # The names in an object of its own are its own.
            if "itemscope" not in part.attributes:
                waiting += [e for e in reversed(part.children) if isinstance(e, Element)]
        return found
    said = (element.attributes.get(key) for key in ("content", "datetime"))
    return next(filter(None, said), None) or text_of(element)


def _as_list(value: Any) -> list[Any]:
    return value if isinstance(value, list) else [value]


def named_postings(root: Element) -> list[Any]:
    """The jobs whose parts the page names where it shows them, in the form of the data."""
    kinds = ((e, e.attributes.get("itemtype", "")) for e in root.every())
    return [_named_value(e) for e, kind in kinds if kind.rstrip("/").endswith("/JobPosting")]


def postings_in(values: Iterable[Any], url: str) -> tuple[JobPosting, ...]:
    """The jobs that the page at `url` describes to search engines, each once."""
    found: dict[str, JobPosting] = {}
    for value in values:
        for part in parts_of(value):
            kind = part.get("@type") if isinstance(part, Mapping) else None
            if kind == "JobPosting" or (isinstance(kind, list) and "JobPosting" in kind):
                posting = _posting_of(part, url)
                if posting:
                    found.setdefault(posting.text, posting)
    return tuple(found.values())
