"""
Finds the jobs that a page lists, however the site builds its list.

The links to the jobs of a site look alike (`/jobs/42`, `/offre-emploi/data-engineer`,
`/details/42/data-engineer`), and what a site says about a job stands around its link. So the
links that look alike are one list, and the largest part of the page around each that holds no
other job is what the page says about it. Filters, menus and the categories of a site are no
links to a job, and stay out.
"""

from __future__ import annotations

import re
from bisect import bisect_right
from collections import Counter
from collections.abc import Collection, Iterator, Mapping, Sequence
from dataclasses import dataclass, replace
from itertools import chain, islice
from statistics import median
from urllib.parse import SplitResult, parse_qsl, urlsplit

from src.utils.job_sites import is_job_page, site_of
from src.utils.page_tree import Element, address_of, text_of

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
        "press", "people", "actualites", "evenements", "noticias", "eventos", "apply", "postuler",
    ]
)
# Words of an address for several jobs at once, such as those of a field or a place.
_SEVERAL_WORDS = frozenset(
    [
        "jobs", "offers", "offres", "emplois", "careers", "carrieres", "positions", "vacancies",
        "openings", "opportunities", "postes", "roles", "vagas", "empregos", "empleos", "ofertas",
        "stellen", "stellenangebote", "stages", "internships",
    ]
)
# What people do at a site for jobs besides reading one: `/post-a-job`, `/job-alerts`.
_DEED_WORDS = frozenset(["post", "alert", "alerts", "advertise", "saved"])
# A part of an address that names one job: with a number, or with a title of three words.
_NAME_PART = r"[^/]*\d[^/]*|(?:[^/\W_]+[-_+]){2}[^/]*"
_NAMES_ONE = re.compile(rf"/(?:[^/]*\d[^/]*/[^/\d]*|{_NAME_PART})$|\?.*\d")
# What a card says to act on it, not about its job.
_ACTIONS = re.compile(
    r"(?:apply|postuler|candidatar|bewerben|save|saved|sauvegarder|enregistrer|share|partager|view|"
    r"see|read|learn|voir|en savoir|d[ée]couvrir|details?|ver|keep|garder|pr[ée]parer|"
    r"actively hiring|"
    r"be an early applicant|easy apply|candidature simplifi[ée]e|submit|copy link|email a friend|"
    r"envoyer|enviar|enviando)\b.{0,32}|actions|new|nouveau|novo|neu"
    # The label of a job, and how many of them a part of the list has.
    r"|job|\d+ (?:jobs?|positions?|openings?|offres?|postes?|stellen?|vagas?)",
    re.IGNORECASE,
)
# Of use to somebody who applies for the job, and to nobody who looks for one.
_REFERENCE = re.compile(
    r"(?:(?:job|role|req(?:uisition)?|position)\W+)?(?:r[ée]f(?:[ée]rence)?|id|number|n[°º])\b"
    r".{0,24}\d{3}",
    re.IGNORECASE,
)
MIN_JOBS = 3
# In place of what the addresses of jobs have in common, when their form is that of a job system.
_KNOWN_FORM = "a job at a job system"
_MIN_TITLE_CHARS = 10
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
    # More than there are jobs when some are there several times, such as once for each place.
    cards: frozenset[Element]
    # What the addresses of these jobs have in common, to know one of them again.
    kind: tuple[str, ...]
    # Whether this is a job system with its own jobs, so that nothing else is listed there.
    is_certain: bool = False


def _words(part: str) -> set[str]:
    return set(re.split(r"[^a-zà-ÿ]+", part.lower()))


def _is_word_for_all(part: str) -> bool:
    """Whether a part of an address says that jobs follow, and does not name one of them."""
    words = _words(part)
    # `/stage-ingenieur-logiciel` is the title of one, `/nos-offres-d-emploi` is not.
    is_name = re.fullmatch(_NAME_PART, part) and (
        re.search(r"\d", part) or not _SEVERAL_WORDS & words
    )
    return bool(_JOB_WORDS & words) and not is_name


def _kind_of(address: SplitResult) -> tuple[str, ...] | None:
    """What the address of a job has in common with those of the others; None for no job."""
    if is_job_page(address):
        return (site_of(address), _KNOWN_FORM, "1")
    # One like `/offers/list:sort/DATE` does something with the list.
    is_page = address.scheme in {"http", "https"} and ":" not in address.path
    return _kind_by_words(address) if is_page else None


_BEFORE_EMPLOYER = frozenset({"companies", "company", "employers", "entreprises"})


def _kind_by_words(address: SplitResult) -> tuple[str, ...] | None:
    """The kind of an address that says in a word that it is about jobs."""
    site = site_of(address)
    parts = [part for part in address.path.split("/") if part]
    named = [at for at, part in enumerate(parts) if _is_word_for_all(part)]
    if any(_DEED_WORDS & _words(parts[at]) for at in named):
        return None
    # `/jobs/42`: what names one job stands behind the word for all of them.
    before = [at for at in named if at < len(parts) - 1]
    if before:
        # `/companies/acme/jobs/42`: the jobs of all employers of a site are of one kind.
        employers = {at + 1 for at, part in enumerate(parts) if part in _BEFORE_EMPLOYER}
        same = ("*" if at in employers else part for at, part in enumerate(parts[: before[-1]]))
        return (site, *same, parts[before[-1]], str(len(parts) - before[-1] - 1))
    has_number = any(re.search(r"\d", part) for part in parts)
    if named and re.search(r"\d", address.query) and not has_number:
        return (site, *parts, *sorted(key for key, _ in parse_qsl(address.query)))
    # `jobs.example.com/acme/42`, `jobs.example.com/details/42/data-engineer`
    is_other = any(_OTHER_WORDS & _words(part) for part in parts)
    if len(parts) > 1 and _JOB_WORDS & _words(address.hostname or "") and not is_other:
        names = (at for at, part in enumerate(parts) if at and re.fullmatch(_NAME_PART, part))
        first = next(names, len(parts) - 1)
        return (site, *parts[:first], str(len(parts) - first))
    return None


def _page_of(address: SplitResult, kind: tuple[str, ...]) -> str:
    """The address without what follows the visitor, which differs from link to link."""
    has_id_in_path = kind[-1].isdigit()
    return address._replace(fragment="", query="" if has_id_in_path else address.query).geturl()


def _names_one(page: str) -> bool:
    """Whether an address is that of one job, and not of those of a field or a place."""
    page = page.removesuffix("/")
    before, last = ["", *re.split(r"[/?]", page)][-2:]
    is_several = _SEVERAL_WORDS & _words(last) and not re.search(r"\d", before + last)
    return bool(_NAMES_ONE.search(page)) and not is_several


def _is_content(link: Element) -> bool:
    return not any(element.is_skipped or element.tag == "header" for element in link.around())


# Cards in a list are compact; a much larger element holding the same job is a detail pane.
_COMPACT_CARD_CHARS = 900


def _cards_of(links_to: _Links) -> dict[str, list[Element]]:
    """
    The largest elements around the links to each job that hold no link to another one.
    In split-pane portals (a list beside one open job), a card inside the shared list container
    outranks an isolated detail pane that links back to the selected job.
    """
    jobs_in: dict[Element, set[str]] = {}
    for page, links in links_to.items():
        for link in links:
            for element in (link, *link.around()):
                jobs_in.setdefault(element, set()).add(page)
    raw: dict[str, dict[Element, int]] = {}
    parents: Counter[Element] = Counter()
    for page, links in links_to.items():
        around: dict[Element, int] = {}
        for link in links:
            card = link
            for element in link.around():
                if len(jobs_in[element]) > 1:
                    break
                card = element
            around[card] = len(text_of(card))
        raw[page] = around
        for parent in {card.parent for card in around if card.parent is not None}:
            parents[parent] += 1
    cards: dict[str, list[Element]] = {}
    for page, around in raw.items():
        ranked = sorted(
            around.items(),
            key=lambda item: (
                parents[item[0].parent] >= 2 if item[0].parent is not None else False,
                item[1] <= _COMPACT_CARD_CHARS,
                item[1],
            ),
            reverse=True,
        )
        cards[page] = [card for card, _ in ranked]
    return cards


def _headings_in(card: Element) -> list[str]:
    return [text_of(heading) for heading in card.every(*_HEADINGS)]


def _titles_in(part: Element) -> list[str]:
    """What a part of a page marks as a title."""
    named = (e for e in part.every() if "title" in e.attributes.get("class", "").lower())
    return [*_headings_in(part), *map(text_of, named)]


def _repeats_another(text: str, texts: Collection[str]) -> bool:
    """Whether a button says the title of its job once more: "See the job: Data Engineer"."""
    return bool(_ACTIONS.match(text)) and any(o and o != text and o in text for o in texts)


def _title_in(card: Element, links: Sequence[Element], labels: Collection[str]) -> str:
    """The title of the job of a card. A heading that every card has is none, but a label."""
    # What stands next to a title in the same link is no part of it.
    texts = [text_of(link, apart="\n") for link in links]
    named = [
        *(title for link in links for title in _titles_in(link)),
        *sorted((t for t in texts if not _repeats_another(t, texts)), key=len, reverse=True),
        # The heading of a part of the list is here, too, when the job is the only one there.
        *(title for title in _titles_in(card) if title not in labels),
        text_of(card),
    ]
    firsts = (next(filter(None, text.splitlines()), "") for text in named)
    titles = (line for line in firsts if line and not _ACTIONS.fullmatch(line))
    hidden = (link.attributes.get("aria-label", "").strip() for link in links)
    return next(titles, next(hidden, ""))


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


def _says_something(line: str, title: str, page: str) -> bool:
    """Whether a line of a card is about its job, and not its title again or a button."""
    is_button = _ACTIONS.fullmatch(line) or (title in line and _ACTIONS.match(line))
    is_label = line.endswith(":")
    is_known = line == title or page.endswith(f"/{line}") or _REFERENCE.match(line)
    return 1 < len(line) <= MAX_JOB_LINE_CHARS and not (is_button or is_label or is_known)


def _is_said_in(line: str, lines: Sequence[str]) -> bool:
    """Whether another line says all that this one does, such as “Acme, Lyon” for “Lyon”."""
    longer = (other for other in lines if line in other and line != other)
    return any(re.search(rf"(?<!\w){re.escape(line)}(?!\w)", other) for other in longer)


def _job_in(
    card: Element, page: str, links: Sequence[Element], part: str, labels: Collection[str]
) -> ListedJob:
    """The job of a card, with every line that says something about it."""
    title = _title_in(card, links, labels)[:MAX_JOB_LINE_CHARS]
    buttons = {e for e in card.every("button", "a") if _ACTIONS.fullmatch(text_of(e))}
    said = text_of(card, without=buttons | set(card.every("button"))).splitlines()
    # In a table, a job is one line.
    said = [line.removeprefix(f"{title} ") for line in said]
    lines = [
        line
        for line in dict.fromkeys([*part.splitlines(), *said])
        if _says_something(line, title, page) and line not in labels
    ]
    return ListedJob(title, page, tuple(x for x in lines if not _is_said_in(x, lines)))


def _with_few_details(jobs: Sequence[ListedJob]) -> Iterator[ListedJob]:
    """The first details of each job. What all of them have in common does not count."""
    shared = frozenset(_shared(jobs))
    for job in jobs:
        own = [detail for detail in job.details if detail not in shared][:_MAX_DETAILS]
        kept = (detail for detail in job.details if detail in shared or detail in own)
        yield replace(job, details=tuple(kept))


def _links_to_jobs(
    root: Element, url: str
) -> Iterator[tuple[Element, SplitResult, tuple[str, ...]]]:
    """The links of a page that could lead to a job, with the kind of their address."""
    here = urlsplit(url)
    for link in root.every("a"):
        address = address_of(link.attributes.get("href", ""), url)
        kind = _kind_of(address) if address else None
        if not address or not kind or not _is_content(link):
            continue
        # The filters of a list lead to the same page again.
        if address.path != here.path or not kind[-1].isdigit():
            yield link, address, kind


def _lists_in(root: Element, url: str, like: tuple[str, ...]) -> Iterator[JobList]:
    """
    Every group of links that look alike and could be a list of jobs. Those that look `like` the
    ones of its first page are one, however few they are.
    """
    groups: dict[tuple[str, ...], dict[str, list[Element]]] = {}
    for link, address, kind in islice(_links_to_jobs(root, url), _MAX_LINKS):
        groups.setdefault(kind, {}).setdefault(_page_of(address, kind), []).append(link)
    for kind, links_to in groups.items():
        # The page of a company can name a few of its jobs, and be about something else.
        is_certain = kind[:2] == (site_of(urlsplit(url)), _KNOWN_FORM)
        # The categories of a site have short names (`/jobs/marketing`), or say that they are
        # some (`/jobs/marketing-jobs-lyon`).
        named = [page for page in links_to if _KNOWN_FORM in kind or _names_one(page)]
        fewest = 1 if kind == like or is_certain else MIN_JOBS
        cards = _cards_of(links_to) if len(named) >= max(fewest, 0.6 * len(links_to)) else {}
        held, heads = frozenset(chain(*cards.values())), dict[Element, str]()
        firsts = [card for card, *_ in cards.values()] or [root]
        labels = frozenset.intersection(*(frozenset(_headings_in(card)) for card in firsts))
        jobs = [
            _job_in(card, page, links_to[page], _part_of(card, held, heads), labels)
            for page, (card, *_) in cards.items()
        ]
        titled = [job for job in jobs if re.search(r"[^\W\d]{3}", job.title)]
        length = median(len(job.title) for job in titled) if titled else 0
        # The facts of one job are links, too ("Contract", "Brand"), and shorter than titles.
        is_list = kind == like or is_certain or length >= _MIN_TITLE_CHARS
        if is_list and len(titled) >= max(fewest, 0.6 * len(jobs)):
            yield JobList(tuple(_with_few_details(titled)), held, kind, is_certain)


def _weight(found: JobList) -> float:
    """Which list of a page is that of its jobs: long titles, and more said about each."""
    said = sum(bool(job.details) for job in found.jobs)
    return (len(found.jobs) + said) * min(median(len(job.title) for job in found.jobs), 30)


def find_jobs(root: Element, url: str, like: tuple[str, ...] = ()) -> JobList | None:
    """
    The jobs that a page lists, or None when it lists fewer than three. A job system can list
    fewer, and so can a later part of a list: its jobs are of the kind `like`, as those of the
    first part.
    """
    found = list(_lists_in(root, url, like))
    same = (jobs for jobs in found if jobs.kind == like)
    return next(same, None) or max(found, key=_weight, default=None)


def is_of_kind(url: str, kind: tuple[str, ...]) -> bool:
    """Whether an address is that of one of the jobs in a list, and not that of the list."""
    address = urlsplit(url)
    is_one = _KNOWN_FORM in kind or _names_one(_page_of(address, kind))
    return _kind_of(address) == kind and is_one


def is_about_jobs(url: str, title: str) -> bool:
    """Whether a page says in its address or its title that it is about jobs."""
    address = urlsplit(url)
    return bool(_JOB_WORDS & _words(f"{address.hostname} {address.path} {title}"))


def names_a_job(url: str) -> bool:
    """Whether an address looks like that of the page of one job."""
    kind = _kind_of(urlsplit(url))
    return kind is not None and is_of_kind(url, kind)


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
