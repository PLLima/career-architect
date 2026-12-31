"""
Jobs in the data of a site: the ones that a page hands to its own programs, and the ones that a
job system answers with. No two sites write them in the same way, so what a part of a job is, is
told by what it is called.
"""

from __future__ import annotations

import re
from collections.abc import Iterable, Iterator, Mapping, Sequence
from dataclasses import dataclass, replace
from typing import Any
from urllib.parse import parse_qs, quote, unquote, urlsplit

from src.utils.job_lists import MAX_JOB_LINE_CHARS, MIN_JOBS, ListedJob
from src.utils.page_tree import address_of
from src.utils.page_values import has_marks, name_in, parts_of, plain, prose_of

# How the parts of a job are called, without `_` and in small letters.
_TITLE = re.compile(r"(?:job|position|posting|requisition)?(?:title|name)|text|jobopeningname")
_PLACE = re.compile(
    r"(?:primary|job|work|standardized)?(?:locations?|place|office|city)(?:name|text|citystate)?"
    r"|locationstext|worklocations|locali[sz]ations?|ville|lieu"
)
_WORKPLACE = re.compile(r"workplace(?:type)?|remote(?:type|status)?|workmode|worklocationoption")
_CONTRACT = re.compile(
    r"(?:employment|contract|job|work|hiring)type|employmentstatuslabel|commitment|contrat"
    r"|typecontrat"
)
_FIELD = re.compile(
    r"department(?:name|label)?|category|team|jobfamily|jobfunction|departement"
)
_COMPANY = re.compile(r"company(?:name)?|hiringorganization|employer(?:name)?|organi[sz]ation")
_SALARY = re.compile(r"salary(?:range)?|compensation|payrange")
_POSTED = re.compile(r"(?:date)?(?:posted|published)(?:on|at|date)?|externalposteddate")
_ADDRESS = re.compile(
    r"(?:absolute|job|hosted|careers|position|canonical|canonicalposition|posting)url|url|link"
    r"|href|jobpath|applyurl"
)
# How data writes what people read in other words: `on_site`, `TELECOMMUTE`.
_CODE = re.compile(r"[a-z]+(?:_[a-z]+)+|[A-Z]+(?:_[A-Z]+)+")
_REMOTE = re.compile(r"\bTELECOMMUTE\b")
# Nothing but a job has one of these next to a title and a place.
_OF_A_JOB = re.compile(
    r".*(?:job|requisition|employment|contract|contrat|depart|posted|published|salary|compensation"
    r"|commitment|workplace).*|reqid|category"
)
# A text about something else than the job, or the same one once more.
_NO_PROSE = re.compile(
    r".*(?:plain|short|meta|seo|sharing|socialmedia|translat|locali[sz]|footer|legal|cookie"
    r"|privacy|consent|disclaimer|question|applicationform|url|image|javascript|css|schema).*"
)
# A part of the posting that needs no heading of its own.
_WHOLE = re.compile(
    r"(?:job|full|external|posting)?(?:description|content|text|body|html)(?:str|html|body)?|value"
)
# How many jobs there are, next to those that the data holds.
_TOTAL = re.compile(
    r"(?:total)?(?:count|found|hits|results?|records|jobs|jobscount|elements)|total(?:size)?"
    r"|numfound"
)
# How a job system calls the list of its jobs.
_LIST = re.compile(r"jobs|jobpostings|postings|positions|requisitionlist|results?|data")
_MIN_PROSE_CHARS = 200
# A shorter number in an address can be anything.
_MIN_NUMBER = 4
# Parts of a posting are not deeper in its data than this.
_MAX_DEPTH = 4
# As many facts about a job of a list say what it is. Some are listed for each place of a country.
_MAX_DETAILS = 6


@dataclass(frozen=True)
class JobPosting:
    """A job as its site describes it."""

    job: ListedJob
    company: str
    # What stands in it line by line, and the length of its own description.
    text: str
    described: int


@dataclass(frozen=True)
class DataJobs:
    """The jobs that some data lists."""

    jobs: tuple[ListedJob, ...] = ()
    # How many there are, when the data says so; 0 when it does not.
    total: int = 0
    # How many entries the list has, also those that are no job.
    held: int = 0
    # What the link asks for and the entries were chosen by, such as `departmentId`.
    chosen_by: frozenset[str] = frozenset()


def _part(entry: Mapping[str, Any], form: re.Pattern[str]) -> str:
    """The first part of an entry that is called like `form` and says something short."""
    found = (name_in(value) for key, value in entry.items() if form.fullmatch(plain(key)))
    text = next((text for text in found if 1 < len(text) <= MAX_JOB_LINE_CHARS), "")
    said = text.replace("_", " ").lower() if _CODE.fullmatch(text) else text
    return _REMOTE.sub("Remote", said)


def page_at(link: str, url: str) -> str:
    """The address of a page that the data of the page at `url` names; empty for none."""
    address = address_of(link, url) if link.startswith(("https://", "http://", "/")) else None
    return address.geturl() if address else ""


def _page_of(entry: Mapping[str, Any], url: str, page: str) -> str:
    """Where the page of a job is. `page` is the form of its address, such as `/jobs/{id}`."""
    if not page:
        return page_at(_part(entry, _ADDRESS), url)
    keys = re.findall(r"{(\w+)}", page)
    values = {key: quote(str(entry.get(key) or ""), safe="/") for key in keys}
    return page.format_map(values) if all(values.values()) else ""


def _listed_in(entry: Any, url: str, page: str) -> ListedJob | None:
    """The job of an entry of a list; None when it is something else, such as a department."""
    if not isinstance(entry, Mapping) or not any(_OF_A_JOB.fullmatch(plain(k)) for k in entry):
        return None
    title, place = _part(entry, _TITLE), _part(entry, _PLACE)
    # What a job system answers with are jobs, also without a place.
    if not title or not (place or page):
        return None
    facts = (_COMPANY, _WORKPLACE, _CONTRACT, _FIELD)
    details = (place, *(_part(entry, form) for form in facts))
    return ListedJob(
        title,
        _page_of(entry, url, page),
        tuple(dict.fromkeys(detail for detail in details if detail and detail != title)),
    )


def _once(jobs: Iterable[ListedJob | None]) -> tuple[ListedJob, ...]:
    """Each job once, with every place that it is listed for."""
    known: dict[str, ListedJob] = {}
    for job in filter(None, jobs):
        same = known.get(job.url or str(job))
        details = dict.fromkeys([*(same.details if same else ()), *job.details])
        known[job.url or str(job)] = replace(job, details=tuple(details)[:_MAX_DETAILS])
    return tuple(known.values())


def _asked_for(entries: Sequence[Any], url: str) -> tuple[Sequence[Any], frozenset[str]]:
    """
    The entries that a link asks for, such as `?departmentId=42`, because a program filters
    them, and the parts that they were chosen by.
    """
    chosen_by = []
    for key, wanted in parse_qs(urlsplit(url).query).items():
        if all(isinstance(entry, Mapping) and key in entry for entry in entries):
            chosen = [e for e in entries if {str(e[key]), name_in(e[key])} & {*wanted}]
            if chosen:
                entries = chosen
                chosen_by.append(key)
    return entries, frozenset(chosen_by)


def _total_next_to(entries: Sequence[Any], holder: Any) -> int:
    """How many jobs the data says that there are, of which `entries` are some; 0 for no word."""
    parts = holder.items() if isinstance(holder, Mapping) else ()
    said = (value for key, value in parts if _TOTAL.fullmatch(plain(key)))
    numbers = (n for n in said if isinstance(n, int) and not isinstance(n, bool))
    return max((n for n in numbers if n >= len(entries)), default=0)


def _lists_in(values: Iterable[Any]) -> Iterator[tuple[Sequence[Any], int]]:
    """Every list in the data, with the number of entries that it says it is a part of."""
    for value in values:
        for part in parts_of(value):
            if isinstance(part, list):
                yield part, 0
            for held in part.values() if isinstance(part, Mapping) else ():
                if isinstance(held, list):
                    yield held, _total_next_to(held, part)


def jobs_in(
    values: Iterable[Any], url: str, *, fewest: int = MIN_JOBS, page: str = ""
) -> DataJobs:
    """
    The longest list of jobs in the data of the page at `url`. `page` is the form of the
    addresses of its jobs, such as `https://acme.example/jobs/{id}`, when the data has none.
    """
    longest = DataJobs()
    of: Sequence[Any] = ()
    for entries, total in _lists_in(values):
        if len(entries) < max(fewest, len(longest.jobs)):
            continue
        jobs = [job for entry in entries if (job := _listed_in(entry, url, page))]
        found = DataJobs(_once(jobs), total, len(entries))
        is_longer = (len(found.jobs), total) > (len(longest.jobs), longest.total)
        if is_longer and len(jobs) >= 0.8 * len(entries):
            longest, of = found, entries
    kept, chosen_by = _asked_for(of, url)
    if len(kept) < len(of):
        chosen = _once(_listed_in(entry, url, page) for entry in kept)
        longest = replace(longest, jobs=chosen, total=0)
    return replace(longest, chosen_by=chosen_by)


def has_no_jobs(answer: Any) -> bool:
    """Whether a job system answers with an empty list of jobs, and not with something else."""
    held = (part.items() for part in parts_of(answer) if isinstance(part, Mapping))
    named = (value for parts in held for key, value in parts if _LIST.fullmatch(plain(key)))
    lists = [value for value in named if isinstance(value, list)]
    return answer == [] or (bool(lists) and not any(lists))


def _heading(key: str) -> str:
    """The name of a part as a heading: `minimumQualifications`, `minimum_qualifications`."""
    words = re.sub(r"(?<=[a-z])(?=[A-Z])|[_-]+", " ", key).strip()
    words = re.sub(r" ?\b(?:external|str|html|text)\b ?", " ", words, flags=re.IGNORECASE)
    return " ".join(words.split()).capitalize()


def _prose_in(value: Any, heading: str = "", depth: int = 0) -> Iterator[tuple[str, str]]:
    """The long texts of a job in their order, each with its heading if it has one."""
    if isinstance(value, str):
        if len(value) >= _MIN_PROSE_CHARS or has_marks(value) or "\n" in value.strip():
            yield heading, prose_of(value)
    elif isinstance(value, list) and value and depth < _MAX_DEPTH:
        if all(isinstance(item, str) for item in value):
            points = (prose_of(item).removeprefix("- ") for item in value if item)
            yield heading, "\n".join(f"- {point}" for point in points)
        else:
            for item in value:
                yield from _prose_in(item, heading, depth + 1)
    elif isinstance(value, Mapping) and depth < _MAX_DEPTH:
        # `{"title": "Your profile", "content": "<ul>..."}`
        names = (value.get(key) for key in ("title", "label", "name", "text"))
        named = next((n for n in names if isinstance(n, str) and n and not has_marks(n)), "")
        named = named if depth and len(named) < _MIN_PROSE_CHARS else ""
        for key, part in value.items():
            if part is not named and not _NO_PROSE.fullmatch(plain(key)):
                own = "" if _WHOLE.fullmatch(plain(key)) else _heading(str(key))
                yield from _prose_in(part, named or own or heading, depth + 1)


def _described_in(entry: Mapping[str, Any]) -> str:
    """Everything that is written about a job, each text once."""
    texts: list[str] = []
    for heading, text in _prose_in(entry):
        if text and not any(text in other for other in texts):
            texts = [other for other in texts if other not in text]
            texts.append(f"{heading}:\n{text}" if heading and len(text) > 1 else text)
    return "\n\n".join(texts)


def _posting_in(entry: Any, url: str) -> JobPosting | None:
    """The job of an entry that describes it; None when it is something else."""
    if not isinstance(entry, Mapping) or not any(_OF_A_JOB.fullmatch(plain(k)) for k in entry):
        return None
    title = _part(entry, _TITLE)
    described = _described_in(entry) if title else ""
    if len(described) < _MIN_PROSE_CHARS:
        return None
    facts = {
        "Company": _part(entry, _COMPANY),
        "Place": _part(entry, _PLACE),
        "Workplace": _part(entry, _WORKPLACE),
        "Contract": _part(entry, _CONTRACT),
        "Field": _part(entry, _FIELD),
        "Salary": _part(entry, _SALARY),
        "Posted": _part(entry, _POSTED),
    }
    head = "\n".join([title, *(f"{name}: {said}" for name, said in facts.items() if said)])
    details = tuple(filter(None, [facts["Place"], facts["Contract"], facts["Company"]]))
    return JobPosting(
        ListedJob(title, url, details),
        facts["Company"],
        f"{head}\n\n{described}",
        len(described),
    )


def _names_in(url: str) -> Iterator[frozenset[str]]:
    """
    What the address of a page can name a job by: a part of its path or a value that it asks
    with, or else the beginning or the end of such a part.
    """
    address = urlsplit(url)
    asked = [value for values in parse_qs(address.query).values() for value in values]
    parts = [unquote(part) for part in address.path.split("/")]
    # `/42-data-engineer`, `/data-engineer-42`, `/Data-Engineer_JR42`
    ends = [end for part in parts for end in (part.split("-")[0], re.split("[-_]", part)[-1])]
    for names in ([*parts, *asked], ends):
        numbers = (name for name in names if re.search(r"\d", name))
        yield frozenset(number for number in numbers if len(number) >= _MIN_NUMBER)


def _is_named(entry: Any, names: frozenset[str]) -> bool:
    """Whether one of `names` is that of an entry."""
    said = entry.values() if isinstance(entry, Mapping) else ()
    return any(isinstance(value, str | int) and str(value) in names for value in said)


def posting_in(values: Iterable[Any], url: str, *, is_answer: bool = False) -> JobPosting | None:
    """
    The one job that the page at `url` is about, from its data: the one whose number its address
    has. The answer of a job system for one job (`is_answer`) holds no other.
    """
    parts = [part for value in values for part in parts_of(value)]
    for names in _names_in(url):
        asked = parts if is_answer else (part for part in parts if _is_named(part, names))
        found = filter(None, (_posting_in(part, url) for part in asked))
        posting = max(found, key=lambda posting: posting.described, default=None)
        if posting:
            return posting
    return None
