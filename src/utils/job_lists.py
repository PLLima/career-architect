"""
Finds the jobs that a page lists, however the site builds its list, and where the list goes on.

The links to the jobs of a site look alike (`/jobs/42`, `/offre-emploi/data-engineer`), and what
a site says about a job stands around its link. So the links that look alike are one list, and
the largest part of the page around each that holds no other job is what the page says about it.
Filters, menus and the categories of a site are no links to a job, and stay out.
"""

from __future__ import annotations

import re
from bisect import bisect_right
from collections import Counter
from collections.abc import Iterator, Mapping, Sequence
from dataclasses import dataclass
from itertools import islice
from statistics import median
from urllib.parse import SplitResult, parse_qsl, urlencode, urljoin, urlsplit

from src.utils.page_tree import Element, text_of

# The words for a job in the addresses of its pages, in the languages of the app and a few more.
_JOB_WORDS = frozenset(
    [
        "job", "jobs", "offer", "offers", "offre", "offres", "emploi", "emplois", "career",
        "careers", "carriere", "carrieres", "position", "positions", "vacancy", "vacancies",
        "opening", "openings", "opportunity", "opportunities", "poste", "postes", "role", "roles",
        "vaga", "vagas", "emprego", "empregos", "empleo", "empleos", "oferta", "ofertas",
        "stelle", "stellen", "stellenangebote", "stellenanzeige", "karriere", "requisition",
        "recrutement", "viewjob", "jobdetail", "jobdetails", "stage", "stages", "internship",
        "internships", "alternance",
    ]
)
# What else a site for jobs has pages about.
_OTHER_WORDS = frozenset(
    [
        "news", "blog", "blogs", "article", "articles", "story", "stories", "event", "events",
        "press", "people", "actualites", "evenements", "noticias", "eventos",
    ]
)
# The end of an address that names one job: with a number, or with a title of three words.
_NAMES_ONE = re.compile(r"/[^/]*\d[^/]*(?:/[^/\d]*)?$|(?:[^/\W_]+[-_+]){2}[^/]*$|\?.*\d")
# What a card says to act on it, not about its job.
_ACTIONS = re.compile(
    r"(?:apply|postuler|candidatar|bewerben|save|saved|sauvegarder|enregistrer|share|partager|view|"
    r"see|read|learn|voir|en savoir|d[ée]couvrir|details?|ver|new|nouveau|novo|actively hiring|"
    r"be an early applicant|easy apply|candidature simplifi[ée]e)\b.{0,24}",
    re.IGNORECASE,
)
MIN_JOBS = 3
_MIN_TITLE_CHARS = 10
# No link to a job is longer.
_MAX_ADDRESS_CHARS = 1_000
# A page with more links to jobs is read up to here.
_MAX_LINKS = 3_000
MAX_JOB_LINE_CHARS = 160
_MAX_DETAILS = 5
_HEADINGS = ("h1", "h2", "h3", "h4", "h5", "h6")


# The links to each job, by the address of its page.
type _Links = Mapping[str, Sequence[Element]]


@dataclass(frozen=True)
class ListedJob:
    """A job as a list shows it: its title, its page, and what else its card says."""

    title: str
    url: str
    # Such as the kind of contract and the place, in the words of the site.
    details: tuple[str, ...] = ()


@dataclass(frozen=True)
class JobList:
    """The jobs of a page, and the elements that hold them."""

    jobs: tuple[ListedJob, ...]
    cards: frozenset[Element]
    # What the addresses of these jobs have in common, to know one of them again.
    kind: tuple[str, ...]


def address_of(target: str, url: str) -> SplitResult | None:
    """Where a link of the page at `url` leads; None when it is no address."""
    target = target.strip()
    try:
        return urlsplit(urljoin(url, target)) if len(target) <= _MAX_ADDRESS_CHARS else None
    except ValueError:
        return None


def _words(part: str) -> set[str]:
    return set(re.split(r"[^a-zà-ÿ]+", part.lower()))


def _kind_of(address: SplitResult) -> tuple[str, ...] | None:
    """What the address of a job has in common with those of the others; None for no job."""
    if address.scheme not in {"http", "https"}:
        return None
    parts = [part for part in address.path.split("/") if part]
    site = ".".join((address.hostname or "").split(".")[-2:])
    named = [at for at, part in enumerate(parts) if _JOB_WORDS & _words(part)]
    # `/jobs/42`: what names one job stands behind the word for all of them.
    before = [at for at in named if at < len(parts) - 1]
    if before:
        return (site, *parts[: before[-1] + 1], str(len(parts) - before[-1] - 1))
    if named and address.query:
        return (site, *parts, *sorted(key for key, _ in parse_qsl(address.query)))
    # `jobs.example.com/acme/42`
    is_other = any(_OTHER_WORDS & _words(part) for part in parts)
    if len(parts) > 1 and _JOB_WORDS & _words(address.hostname or "") and not is_other:
        return (site, *parts[:-1], "1")
    return None


def _page_of(address: SplitResult, kind: tuple[str, ...]) -> str:
    """The address without what follows the visitor, which differs from link to link."""
    has_id_in_path = kind[-1].isdigit()
    return address._replace(fragment="", query="" if has_id_in_path else address.query).geturl()


def _is_content(link: Element) -> bool:
    return not any(element.is_skipped or element.tag == "header" for element in link.around())


def _cards_of(links_to: _Links) -> dict[str, Element]:
    """The largest element around the links to each job that holds no link to another one."""
    jobs_in: dict[Element, set[str]] = {}
    for page, links in links_to.items():
        for link in links:
            for element in (link, *link.around()):
                jobs_in.setdefault(element, set()).add(page)
    cards: dict[str, Element] = {}
    for page, links in links_to.items():
        around = {}
        for link in links:
            card = link
            for element in link.around():
                if len(jobs_in[element]) > 1:
                    break
                card = element
            around[card] = len(text_of(card))
        # A job that is there twice, such as below a picture, has the card that says more.
        cards[page] = max(around, key=around.__getitem__)
    return cards


def _title_in(card: Element, links: Sequence[Element]) -> str:
    named = [
        *card.every(*_HEADINGS),
        *(e for e in card.every() if "title" in e.attributes.get("class", "").lower()),
        *sorted(links, key=lambda link: -len(text_of(link))),
        card,
    ]
    for element in named:
        lines = [line for line in text_of(element).splitlines() if line]
        if lines and not _ACTIONS.fullmatch(lines[0]):
            return lines[0]
    return next((link.attributes.get("aria-label", "").strip() for link in links), "")


def _part_of(card: Element, cards: frozenset[Element], heads: dict[Element, str]) -> str:
    """The heading of the part of the list that a card is in, such as a place or a department."""
    for element in card.around():
        if element not in heads:
            inside = list(element.every())
            # The heading of the whole list says nothing about one of its jobs.
            is_part = 0 < sum(e in cards for e in inside) < len(cards)
            named = (e for e in inside if e.tag in _HEADINGS) if is_part else iter(())
            heads[element] = next(
                (text_of(e) for e in named if not cards.intersection([e, *e.around()])), ""
            )
        if heads[element]:
            return heads[element]
    return ""


def _job_in(card: Element, page: str, links: Sequence[Element], part: str) -> ListedJob:
    title = _title_in(card, links)[:MAX_JOB_LINE_CHARS]
    buttons = frozenset(card.every("button"))
    said = text_of(card, without=buttons).splitlines()
    # In a table, a job is one line.
    said = [line.removeprefix(f"{title} ") for line in said]
    lines = dict.fromkeys([*part.splitlines(), *said])
    details = [
        line
        for line in lines
        if 1 < len(line) <= MAX_JOB_LINE_CHARS and line != title and not _ACTIONS.fullmatch(line)
    ]
    return ListedJob(title, page, tuple(details[:_MAX_DETAILS]))


def _links_to_jobs(
    root: Element, url: str
) -> Iterator[tuple[Element, SplitResult, tuple[str, ...]]]:
    """The links of a page that could lead to a job, with the kind of their address."""
    for link in root.every("a"):
        address = address_of(link.attributes.get("href", ""), url)
        kind = _kind_of(address) if address else None
        if address and kind and _is_content(link):
            yield link, address, kind


def _lists_in(root: Element, url: str) -> Iterator[JobList]:
    """Every group of links that look alike and could be a list of jobs."""
    groups: dict[tuple[str, ...], dict[str, list[Element]]] = {}
    for link, address, kind in islice(_links_to_jobs(root, url), _MAX_LINKS):
        groups.setdefault(kind, {}).setdefault(_page_of(address, kind), []).append(link)
    for kind, links_to in groups.items():
        named = [page for page in links_to if _NAMES_ONE.search(page.removesuffix("/"))]
        # The categories of a site have short names (`/jobs/marketing`).
        cards = _cards_of(links_to) if len(named) >= max(MIN_JOBS, 0.6 * len(links_to)) else {}
        held, heads = frozenset(cards.values()), dict[Element, str]()
        jobs = [
            _job_in(card, page, links_to[page], _part_of(card, held, heads))
            for page, card in cards.items()
        ]
        titled = [job for job in jobs if re.search(r"[^\W\d]{3}", job.title)]
        length = median(len(job.title) for job in titled) if titled else 0
        # The facts of one job are links, too ("Contract", "Brand"), and shorter than titles.
        if len(titled) >= max(MIN_JOBS, 0.6 * len(jobs)) and length >= _MIN_TITLE_CHARS:
            yield JobList(tuple(titled), held, kind)


def _weight(found: JobList) -> float:
    """Which list of a page is that of its jobs: long titles, and more said about each."""
    said = sum(bool(job.details) for job in found.jobs)
    return (len(found.jobs) + said) * min(median(len(job.title) for job in found.jobs), 30)


def find_jobs(root: Element, url: str) -> JobList | None:
    """The jobs that a page lists, or None when it lists fewer than three."""
    return max(_lists_in(root, url), key=_weight, default=None)


# `/page/2`; the number of a job stands in a path, too.
_PAGE_IN_PATH = re.compile(r"(/(?:page|p[aá]gina|seite|p)[/-]?)(\d+)(?=/|$)", re.IGNORECASE)
# `?page=2`, or the job that a page of the list starts with. Other numbers are those of filters.
_PAGE_IN_QUERY = re.compile(
    r"(?:current|results?)?[_-]?page(?:[_-]?(?:num(?:ber)?|no|index))?|paged|p|pg|pagina|seite",
    re.IGNORECASE,
)
_START_IN_QUERY = re.compile(r"from|offset|skip|start(?:[_-]?(?:row|at|index))?", re.IGNORECASE)
_PAGE_IN_LABEL = re.compile(r"\bp[aá]g(?:e|ina)\s+(\d{1,4})\b", re.IGNORECASE)


def _numbered(address: SplitResult) -> tuple[tuple[object, ...], int]:
    """
    An address without the number of its page of a list, and that number, or 0: the pages of
    one list differ there and nowhere else.
    """
    numbers = [number for _, number in _PAGE_IN_PATH.findall(address.path)]
    rest = []
    for key, value in parse_qsl(address.query, keep_blank_values=True):
        is_number = _PAGE_IN_QUERY.fullmatch(key) or _START_IN_QUERY.fullmatch(key)
        if value.isdecimal() and is_number:
            numbers.append(value)
        else:
            rest.append((key, value))
    path = _PAGE_IN_PATH.sub("", address.path).rstrip("/")
    return (address.scheme, address.netloc, path, *sorted(rest)), int(numbers[-1]) if numbers else 0


def _on_page(address: SplitResult, number: int) -> str:
    """An address with another number of its page. One that counts jobs stays as it is."""
    query = [
        (key, str(number) if value.isdecimal() and _PAGE_IN_QUERY.fullmatch(key) else value)
        for key, value in parse_qsl(address.query, keep_blank_values=True)
    ]
    path = _PAGE_IN_PATH.sub(rf"\g<1>{number}", address.path)
    return address._replace(path=path, query=urlencode(query)).geturl()


def next_part(root: Element, url: str) -> str | None:
    """
    The address of the page on which a list goes on, or None at its end: the one that the page
    names, or the one with the next number. A page may only have buttons with these numbers, and
    leave some of them out ("1 2 3 … 15").
    """
    here = urlsplit(url)._replace(fragment="")
    form, number = _numbered(here)
    following = max(number, 1) + 1
    later: dict[int, SplitResult] = {}
    for element in root.every("link", "a"):
        found_at = address_of(element.attributes.get("href", ""), url)
        address = found_at._replace(fragment="") if found_at else here
        if address.netloc != here.netloc or address == here:
            continue
        if "next" in element.attributes.get("rel", "").lower().split():
            return address.geturl()
        found = _numbered(address)
        # The first page is this one, whose address has no number yet.
        is_first = not number and found[1] == 1 and text_of(element) == "1"
        if element.tag == "a" and found[0] == form and found[1] > number and not is_first:
            later.setdefault(found[1], address)
    if later:
        nearest = min(later)
        return _on_page(later[nearest], min(nearest, following))
    labels = (button.attributes.get("aria-label", "") for button in root.every("button"))
    if any(int(shown) >= following for text in labels for shown in _PAGE_IN_LABEL.findall(text)):
        rest = [(key, value) for key, value in parse_qsl(here.query) if key != "page"]
        return here._replace(query=urlencode([*rest, ("page", following)])).geturl()
    return None


# "234 offres", "Showing 1-10 of 1,234 open jobs", "2 000+ postes"
_COUNT_RE = re.compile(
    r"(?<![\d.,])(\d{1,3}(?:[ \u00a0\u202f.,]\d{3}){1,2}|\d{1,7})\+?\s+(?:[^\W\d]+\s+){0,2}"
    r"(?:jobs?|roles?|openings?|positions?|vacanc(?:y|ies)|results?|offres?|postes?|emplois?"
    r"|r[ée]sultats?|vagas?|resultados?|ofertas?)\b",
    re.IGNORECASE,
)


def count_said(text: str) -> int:
    """How many jobs a page says that it has; 0 when it does not say."""
    return max((int(re.sub(r"\D", "", said)) for said in _COUNT_RE.findall(text)), default=0)


def is_of_kind(url: str, kind: tuple[str, ...]) -> bool:
    """Whether an address is that of one of the jobs in a list, and not that of the list."""
    return _kind_of(urlsplit(url)) == kind


def _shared(jobs: Sequence[ListedJob]) -> tuple[str, ...]:
    """The details that every job has, such as the contract that somebody filtered by."""
    return tuple(d for d in jobs[0].details if all(d in job.details for job in jobs))


def list_text(jobs: Sequence[ListedJob]) -> str:
    """
    Each job on a line of its own. Jobs with the same details stand below them, so that a long
    list stays short; one that is there several times is there once, with their number.
    """
    shared = _shared(jobs) if len(jobs) > 1 else ()
    groups: dict[tuple[str, ...], Counter[str]] = {}
    for job in jobs:
        details = tuple(detail for detail in job.details if detail not in shared)
        groups.setdefault(details, Counter())[job.title] += 1
    alone, together = [], []
    for details, titles in groups.items():
        lines = [title if n == 1 else f"{title} ({n} times)" for title, n in titles.items()]
        if details and len(lines) > 1:
            together.append("\n".join([f"{', '.join(details)}:", *(f"- {line}" for line in lines)]))
        else:
            alone += [f"- {' | '.join([line, *details])}" for line in lines]
    every = [f"Every job: {', '.join(shared)}"] if shared else []
    return "\n\n".join(filter(None, [*every, *together, "\n".join(alone)]))


def that_fit(jobs: Sequence[ListedJob], limit: int) -> Sequence[ListedJob]:
    """The first jobs whose list is no longer than `limit`."""
    count = bisect_right(range(1, len(jobs) + 1), limit, key=lambda n: len(list_text(jobs[:n])))
    return jobs[:count]
