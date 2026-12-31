"""
Reads the list of any site from a description of it: where the jobs are in its answer, and which
part of each says what. So a new site is a few lines of data (`src/data/job_sites.toml`), and
not a function of its own.

A site gives its list in one of these ways:

- `feed`: RSS, Atom or another XML, where a job is an element.
- `data`: JSON, where a job is an entry of a list.
- `page data`: the same data inside of a page, for its programs.
- `postings`: a page with each job in the form that search engines read (schema.org JobPosting).
- `cards`: a page in which every job has a part of its own.
- `list`: a page whose jobs the app finds by itself, as on any page that somebody asks for. Of
  each it knows the `title`, the `url` and the `details`, and which of these are `places`.

What a job says is named by a path. In data and feeds, it goes from part to part
(`employer.name`, `link@href`), and through every entry of a list. In a card, it is a short form
of the selectors that pages use for their looks: `h2 a`, `.place`, `time@datetime`. Of several,
`li:2` or `details:2` is the second one.

Behind a path, ` ~ ` and a regular expression take a part of the text, the first group of it, and
with ` ~~ ` of the text as it is written, with its marks. A text with `{...}` in it puts several
paths together: `{city}, {country}`. Before ` > `, a path leads to several entries that have the
rest: `offices > {city}, {country}`. Behind a `=` is what every job of the site is: `=Remote`.
"""

from __future__ import annotations

import contextlib
import datetime
import html
import operator
import re
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, field, replace
from functools import lru_cache
from typing import Any, Final, Literal, get_args
from urllib.parse import quote, urljoin, urlsplit
from xml.etree import ElementTree as XML

from src.utils.job_boards import data_in
from src.utils.job_feeds import feed_in, name_of, parts_in
from src.utils.job_lists import ListedJob, find_jobs
from src.utils.job_places import countries_of, is_remote
from src.utils.job_sites import site_of
from src.utils.latex_formatting import nfkd_key
from src.utils.listed_days import day_listed
from src.utils.local_time import local_now
from src.utils.narrowed_lists import is_country
from src.utils.open_jobs import OpenJob, joined, said
from src.utils.page_tree import Element, follow_base, read_tree, text_of
from src.utils.page_values import has_marks, parts_of, prose_of, values_in
from src.utils.places import name_of_country, places_named
from src.utils.site_answers import DATA, FEED, PAGE, Answer

Way = Literal["feed", "data", "page data", "postings", "cards", "list"]
WAYS: Final[tuple[Way, ...]] = get_args(Way)
WANTED: Final[Mapping[Way, str]] = {
    "feed": FEED, "data": DATA, "page data": PAGE, "postings": PAGE, "cards": PAGE, "list": PAGE,
}  # fmt: skip
# What can be said about a job.
JOB_PARTS: Final = (
    "title", "url", "company", "places", "workplace", "contract", "department", "posted",
    "closes", "text",
)  # fmt: skip
type Entry = Mapping[str, Any] | Element

# Where the form of schema.org has the parts of a job.
_POSTING: Final[Mapping[str, tuple[str, ...]]] = {
    "title": ("title", "name"),
    "url": ("url", "@id"),
    "company": ("hiringOrganization.name", "hiringOrganization"),
    "places": (
        "jobLocation.address > {addressLocality}, {addressRegion}, {addressCountry}",
        "jobLocation > {address}",
    ),
    "workplace": ("jobLocationType",),
    "contract": ("employmentType",),
    "posted": ("datePosted",),
    "closes": ("validThrough",),
    "text": ("description",),
}
# What the app knows of a job that it finds on a page by itself.
_LISTED: Final[Mapping[str, tuple[str, ...]]] = {
    "title": ("title",), "url": ("url",), "places": ("places",),
}  # fmt: skip
# A list can keep a job for years. One that is older than this counts only while people can
# still apply for it.
_LONGEST_OPEN: Final = datetime.timedelta(days=90)
# What a site adds to an address to know where its visitors are from.
_VISIT = re.compile(
    r"(?<=[?&])(?:utm_\w+|TrackID|LinkSource|deviceType|from_rss)=[^&#]*&?", re.IGNORECASE
)

# What an address has as it is. Some sites write one with spaces or with the letters of their
# language, which no program may ask for.
_IN_ADDRESSES: Final = "%/:?#[]@!$&'()*+,;=~"


@dataclass(frozen=True)
class Form:  # pylint: disable=too-many-instance-attributes
    """Where the list of a site has its jobs, and what each of them says."""

    way: Way
    # What leads to the jobs: the name of an element, a path in data, or the selector of a card.
    entries: str = ""
    # By the names of `JOB_PARTS`, the first of these that says something counts. Of the places,
    # all count.
    job: Mapping[str, tuple[str, ...]] = field(default_factory=dict)
    # The path to the number of jobs in the whole list.
    total: str = ""
    # In which order the site writes a day in numbers.
    days: str = "dmy"
    # Only entries for which the first says something are jobs, and none for which the second does.
    only: str = ""
    without: str = ""
    # The English name of the country, when a site has the jobs of one.
    country: str = ""


@dataclass(frozen=True)
class Listed:
    """What one answer of a site has."""

    jobs: Sequence[OpenJob]
    # How many entries there were, also those that are no open job.
    count: int
    # How many jobs the whole list has; 0 when the site does not say it.
    total: int = 0


# -- Paths ----------------------------------------------------------------------------------------

_STEP = re.compile(
    r"(?P<tag>[a-z][\w-]*)?(?P<classes>(?:\.[\w:/-]+?)*)"
    r"(?:\[(?P<name>[\w-]+)(?:(?P<how>[*^$]?=)(?P<value>[^\]]*))?\])?(?::(?P<nth>\d+))?",
    re.IGNORECASE,
)


# How the value of a mark is compared with the one that is meant.
_COMPARED: Final[Mapping[str, Callable[[str, str], bool]]] = {
    "": lambda _held, _meant: True,
    "=": operator.eq,
    "*=": operator.contains,
    "^=": str.startswith,
    "$=": str.endswith,
}


@dataclass(frozen=True)
class _Step:
    """One step of a selector: `li.place[data-kind=town]:2`."""

    tag: str
    classes: frozenset[str]
    name: str
    how: str
    value: str
    # Which of them, counted from 1; 0 for every one.
    nth: int

    def fits(self, element: Element) -> bool:
        """Whether an element is one of those that are meant."""
        its = element.attributes
        if self.tag not in ("", element.tag) or self.classes - set(its.get("class", "").split()):
            return False
        held = its.get(self.name) if self.name else ""
        return held is not None and _COMPARED[self.how](held, self.value)


@lru_cache(maxsize=2_000)
def _steps(selector: str) -> tuple[_Step, ...]:
    """The steps of a selector, or a `ValueError` for one that nobody could follow."""
    steps = []
    for part in selector.split():
        if not (found := _STEP.fullmatch(part)):
            raise ValueError(f"This is no selector: {part}")
        parts = {key: value or "" for key, value in found.groupdict().items()}
        classes = frozenset(filter(None, parts["classes"].split(".")))
        tag, name, nth = parts["tag"].lower(), parts["name"].lower(), int(parts["nth"] or 0)
        steps.append(_Step(tag, classes, name, parts["how"], parts["value"], nth))
    return tuple(steps)


def chosen(root: Element, selector: str) -> list[Element]:
    """The elements in another one that a selector means, in the order of the page."""
    held = [root]
    for step in _steps(selector):
        inside = dict.fromkeys(
            element for part in held for element in part.every() if step.fits(element)
        )
        held = list(inside)
        if step.nth:
            held = held[step.nth - 1:step.nth]
    return held


def _at(entry: Entry, path: str) -> list[Any]:
    """Everything that a path leads to. `.` is the entry itself."""
    if isinstance(entry, Element):
        selector, _, name = path.partition("@")
        found = [entry] if selector.strip() in ("", ".") else chosen(entry, selector)
        if not name:
            return list(found)
        return [one.attributes[name] for one in found if one.attributes.get(name)]
    held: list[Any] = [entry]
    for step in path.split(".") if path != "." else ():
        name, _, nth = step.partition(":")
        inside = (part.get(name) for part in held if isinstance(part, Mapping))
        held = [x for one in inside for x in (one if isinstance(one, list) else [one])]
        held = held[int(nth) - 1:int(nth)] if nth else held
    return [one for one in held if one is not None and one != ""]


# What the data of some pages says instead of nothing.
_UNDEFINED: Final = "$undefined"
# The letters of UTF-8 that were read as those of an older alphabet: "KoÃ§" is "Koç".
_MISREAD = re.compile(r"[ÂÃÄÅ][\u0080-\u00bf]")


def _mended(text: str) -> str:
    """A text as it was meant, when its site has stored the letters in a wrong way."""
    if _MISREAD.search(text):
        with contextlib.suppress(UnicodeError):
            return text.encode("latin-1").decode("utf-8")
    return text


# Marks without a width that come along when a name is copied from another page.
_UNSEEN = re.compile("[\u200b\u2060\ufeff]")


def _text(value: Any) -> str:
    """What a value says, with its lines."""
    if isinstance(value, Element):
        return _UNSEEN.sub("", text_of(value)).strip()
    if isinstance(value, str):
        value = _UNSEEN.sub("", value)
        text = _mended(html.unescape(value)) if "Ã" in value or "&#" in value else value
        text = prose_of(text) if has_marks(text) else text.strip()
        return "" if text == _UNDEFINED else text
    is_number = isinstance(value, (int, float)) and not isinstance(value, bool)
    return str(value) if is_number else ""


_OPEN = re.compile(r"\{([^{}]+)\}")
# What is left between two parts when one of them is empty.
_LEFT_OVER = re.compile(r"^[\s,]+|[\s,]+$|\s*(,)(?:\s*,)+")


def _put_together(entry: Entry, form: str) -> str:
    """Several parts as one text; empty when none of them says anything."""
    is_empty = True

    def part(found: re.Match[str]) -> str:
        nonlocal is_empty
        text = next(filter(None, map(_text, _at(entry, found[1]))), "")
        is_empty = is_empty and not text
        return " ".join(text.split())

    whole = _LEFT_OVER.sub(r"\1", _OPEN.sub(part, form)).strip()
    # A town and its region can have the same name.
    return "" if is_empty else ", ".join(dict.fromkeys(whole.split(", ")))


def _found(expression: str, texts: Sequence[str]) -> list[str]:
    """The first group of an expression, or all that fits, in each text that has it."""
    found = (re.search(expression, text, re.MULTILINE) for text in texts)
    return [next(filter(None, one.groups()), "") or one[0] for one in found if one]


_EXPRESSION = re.compile(r" (~~?) ")


def said_at(entry: Entry, form: str) -> list[str]:
    """Every text that a job says where `form` leads to."""
    if form.startswith("="):
        return [form[1:]]
    path, how, expression = form, "", ""
    if " ~" in form:
        path, how, expression = _EXPRESSION.split(form, maxsplit=1)
    into, _, inside = path.rpartition(" > ")
    if into:
        parts = [part for part in _at(entry, into) if isinstance(part, (Mapping, Element))]
        texts = [text for part in parts for text in said_at(part, inside)]
    elif "{" in path:
        texts = [_put_together(entry, path)]
    elif how == "~~":
        texts = [value for value in _at(entry, path) if isinstance(value, str)]
    else:
        texts = [_text(value) for value in _at(entry, path)]
    return [text for text in (_found(expression, texts) if expression else texts) if text]


def _first(entry: Entry, forms: Sequence[str]) -> str:
    return next((text for form in forms for text in said_at(entry, form)), "")


def _raw(entry: Entry, form: str) -> Any:
    """A value as it is, such as a moment in seconds."""
    if "{" in form or " ~" in form or isinstance(entry, Element):
        return _first(entry, (form,))
    return next(iter(_at(entry, form)), "")


# -- Answers --------------------------------------------------------------------------------------


def _parts_of_element(element: XML.Element) -> dict[str, Any]:
    """
    What an element of a feed says, by the names of its parts, each with every part of this name.
    The mark `href` of a part `link` is `link@href`.
    """
    held: dict[str, list[Any]] = {f"@{key}": [value] for key, value in element.attrib.items()}
    for part in element:
        name = name_of(part)
        inside = _parts_of_element(part) if len(part) else (part.text or "").strip()
        held.setdefault(name, []).append(inside)
        for key, value in part.attrib.items():
            held.setdefault(f"{name}@{key.rpartition('}')[2]}", []).append(value)
    return held


def _is_posting(value: Any) -> bool:
    kind = value.get("@type") if isinstance(value, Mapping) else None
    return "JobPosting" in (kind if isinstance(kind, list) else [kind])


def _in_data(data: Any, path: str) -> list[Entry] | None:
    """The entries of a list that `path` leads to; None when it leads to no list."""
    held = data
    for name in path.split(".") if path else ():
        held = held.get(name) if isinstance(held, Mapping) else None
    if not isinstance(held, list):
        return None
    return [entry for entry in held if isinstance(entry, Mapping)]


def _whole(data: Any) -> Entry:
    return data if isinstance(data, Mapping) else {}


def _in_feed(form: Form, answer: Answer) -> _Found:
    feed = feed_in(answer)
    if feed is None:
        return None, {}
    found: list[Entry] = [_parts_of_element(part) for part in parts_in(feed, form.entries)]
    return found, _parts_of_element(feed) if form.total else {}


def _in_answer(form: Form, answer: Answer) -> _Found:
    data = data_in(answer)
    return _in_data(data, form.entries), _whole(data)


def _in_page_data(form: Form, answer: Answer) -> _Found:
    """The first list with something in it, however deep in the data of the page it is."""
    empty: _Found = (None, {})
    for value in values_in(read_tree(answer.text)):
        for part in parts_of(value):
            entries = _in_data(part, form.entries)
            if entries:
                return entries, _whole(part)
            if entries is not None:
                empty = [], _whole(part)
    return empty


def _in_postings(_form: Form, answer: Answer) -> _Found:
    root = read_tree(answer.text)
    values = (part for value in values_in(root) for part in parts_of(value))
    return [value for value in values if _is_posting(value)], root


def _in_cards(form: Form, answer: Answer) -> _Found:
    root = read_tree(answer.text)
    return list(chosen(root, form.entries)), root


def _is_place(text: str, country: str) -> bool:
    """Whether a detail says where a job is: a town counts in the country of the site."""
    if countries_of([text]) or is_remote([text]):
        return True
    named = (place for part in re.split(r"[,/()]| - ", text) for place in places_named(part))
    return bool(country) and any(name_of_country(place.country) == country for place in named)


def _in_list(form: Form, answer: Answer) -> _Found:
    root = read_tree(answer.text)
    follow_base(root, answer.url)
    listed = find_jobs(root, answer.url)

    def entry(job: ListedJob) -> Entry:
        places = [detail for detail in job.details if _is_place(detail, form.country)]
        return {
            "title": job.title, "url": job.url, "details": list(job.details), "places": places,
        }  # fmt: skip

    return [entry(job) for job in listed.jobs] if listed else [], root


# The entries of an answer, or None when it is no such list; and the whole of it.
type _Found = tuple[list[Entry] | None, Entry]
_READERS: Final[Mapping[Way, Callable[[Form, Answer], _Found]]] = {
    "feed": _in_feed, "data": _in_answer, "page data": _in_page_data, "postings": _in_postings,
    "cards": _in_cards, "list": _in_list,
}  # fmt: skip


def _with_country(places: Sequence[str], country: str) -> tuple[str, ...]:
    """
    Places with the country that every job of a site is in, unless they name another one: a
    small town is known only with it, and many towns have a namesake abroad.
    """
    if not country:
        return tuple(places)
    named = (
        place if any(map(is_country, place.split(","))) else f"{place}, {country}"
        for place in map(said, places)
    )
    return tuple(named) or (country,)


def _address(entry: Entry, form: Form, url: str) -> str:
    """The page of a job, without what the site wants to know about its visitors."""
    address = quote(urljoin(url, _first(entry, form.job["url"])), safe=_IN_ADDRESSES)
    if address.startswith("http://") and site_of(urlsplit(address)) == site_of(urlsplit(url)):
        address = f"https://{address.removeprefix('http://')}"
    return _VISIT.sub("", address).rstrip("?&")


# What a list says instead of the name of an employer who does not want to be known, and how many
# jobs somebody has: "121 offres".
_NAMELESS = re.compile(
    r"\W*(?:private\W*)?|(?:not |un)(?:disclosed|specified)|n\W?a"
    r"|(?:(?:empresa|societe|ste|company|firma) )?(?:conf?idenc?[ct]i[ae]l\w*|anonym\w*|privada)"
    r"|empresa lider\b.*|a leading company\b.*"
    r"|\d[\d ,.]*(?:offres?(?: d.?emploi)?|jobs?|vagas?|ofertas?|empleos?|vacantes?|oferte|offerte?"
    r"|(?:offene )?stellen(?:angebote?|anzeigen?)?|vacanc(?:y|ies)|vacatures?|(?:open )?positions?)"
)
# A name in digits is short, such as 1688; a longer one is the number of a company or a telephone.
_LONGEST_NUMBER: Final = 6


def _company_of(entry: Entry, form: Form) -> str:
    """The employer as the list names it; empty when it says that it does not."""
    name = said(_first(entry, form.job.get("company", ())))
    is_number = len(name) > _LONGEST_NUMBER and not any(map(str.isalpha, name))
    return "" if is_number or _NAMELESS.fullmatch(nfkd_key(name)) else name


def _job_of(entry: Entry, form: Form, url: str, today: datetime.date) -> OpenJob:
    def one(name: str) -> str:
        return said(_first(entry, form.job.get(name, ())))

    def every(name: str) -> str:
        return joined(*(text for path in form.job.get(name, ()) for text in said_at(entry, path)))

    def day(name: str) -> str:
        days = (day_listed(_raw(entry, path), form.days) for path in form.job.get(name, ()))
        return next(filter(None, days), "")

    company = _company_of(entry, form)
    places = [text for path in form.job.get("places", ()) for text in said_at(entry, path)]
    # In a list without marks, an employer named after a town looks like a place.
    places = [place for place in places if said(place) != company]
    return OpenJob(
        title=one("title"),
        url=_address(entry, form, url),
        company=company,
        places=_with_country(list(dict.fromkeys(places)), form.country),
        workplace=every("workplace"),
        contract=every("contract"),
        department=every("department"),
        # In a time zone further east, it is tomorrow already.
        posted_at=min(day("posted"), today.isoformat()),
        closes_at=day("closes"),
        text=_first(entry, form.job.get("text", ())),
    )


def _is_open(job: OpenJob, today: datetime.date) -> bool:
    """Whether people can still apply for a job, as far as its list says it."""
    if job.closes_at:
        return job.closes_at >= today.isoformat()
    return not job.posted_at or job.posted_at >= (today - _LONGEST_OPEN).isoformat()


def _says(entry: Entry, form: str) -> bool:
    """Whether a part of an entry says something, or yes to what it is called."""
    is_plain = "{" not in form and " ~" not in form
    return any(_at(entry, form)) if is_plain else bool(_first(entry, (form,)))


def _is_job(entry: Entry, form: Form) -> bool:
    if form.only and not _says(entry, form.only):
        return False
    return not (form.without and _says(entry, form.without))


def _number(text: str) -> int:
    """How many jobs a site says that it has: "1.344 Stellen" are 1344."""
    found = re.search(r"\d[\d.,\s\u00a0\u202f]*", text)
    return int(re.sub(r"\D", "", found[0])) if found else 0


def jobs_in(form: Form, answer: Answer) -> Listed | None:
    """The jobs in an answer; None when it is not the list that `form` describes."""
    entries, whole = _READERS[form.way](form, answer)
    if entries is None:
        return None
    today = local_now().date()
    jobs = [_job_of(entry, form, answer.url, today) for entry in entries if _is_job(entry, form)]
    total = _number(_first(whole, (form.total,))) if form.total else 0
    return Listed([job for job in jobs if _is_open(job, today)], len(entries), total)


def form_with(form: Form) -> Form:
    """A form with everything that its way of writing a list always has."""
    known = {"postings": _POSTING, "list": _LISTED}.get(form.way, {})
    return replace(form, job={**known, **form.job})
