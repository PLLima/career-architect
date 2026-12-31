"""
What a job system is asked for all jobs of an employer, and how its answer becomes jobs.

Each of these systems gives its lists to any program that asks for them, most of them with the
text of every job, so that no page has to be opened. What is asked is in the address of the list
that a person opens: the name of the employer there, and nothing else.
"""

from __future__ import annotations

import json
import re
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, replace
from functools import partial
from typing import Any, Final
from urllib.parse import quote, unquote, urlsplit

from src.utils.job_feeds import feed_in, personio_jobs, recruitee_jobs, teamtailor_jobs
from src.utils.open_jobs import (
    OpenJob,
    day_of,
    entries_in,
    joined,
    names,
    part_of,
    place_of,
    said,
)
from src.utils.page_tree import read_tree
from src.utils.page_values import prose_of, values_in
from src.utils.site_answers import DATA, FEED, PAGE, Answer


@dataclass(frozen=True)
class Asked:
    """What a site answered about a list, or about a part of it."""

    jobs: Sequence[OpenJob]
    # How many jobs the whole list has, as far as the answer says it.
    total: int = 0
    # What to ask for the next part.
    then: Ask | None = None
    # Whether the list has older jobs, too, that the app does not ask for.
    is_cut: bool = False


@dataclass(frozen=True)
class Ask:
    """One question to a job system."""

    address: str
    # Returns nothing when the answer is not the list of this system.
    read: Callable[[Answer], Asked | None]
    # In the words of a request.
    wanted: str = DATA
    # What is sent, as JSON, when the address does not say all.
    sends: str = ""
    # What the site wants to know besides, such as the employer whose jobs these are.
    headers: tuple[tuple[str, str], ...] = ()


def data_in(answer: Answer) -> Any:
    """The data in an answer; None when it is something else."""
    try:
        return json.loads(answer.text)
    except (ValueError, RecursionError):
        return None


def _of_data(read: Callable[[Any], list[OpenJob] | None], answer: Answer) -> Asked | None:
    """All jobs of a list that is one answer."""
    jobs = read(data_in(answer))
    return None if jobs is None else Asked(jobs)


# -- Greenhouse -----------------------------------------------------------------------------------

# Employers keep what their own site shows in fields that each of them calls differently. The
# title of an internship often says nothing about it, and only one of these does.
_CONTRACT_NAME = re.compile(
    r"type|categor|section|level|experience|career|candidate|commitment|contract|specialt",
    re.IGNORECASE,
)
_FIELD_NAME = re.compile(
    r"department|discipline|division|job category|\barea\b|crossfilter", re.IGNORECASE
)
_PLACE_NAME = re.compile(r"(?:posting|primary) location", re.IGNORECASE)
_OTHER_NAME = re.compile(r"location type|time type|pay|date|recruitment|manager", re.IGNORECASE)


def _greenhouse_jobs(asked_at: str, data: Any) -> list[OpenJob] | None:
    entries = entries_in(data, "jobs")
    if entries is None:
        return None
    jobs = []
    for entry in entries:
        known: dict[re.Pattern[str], list[str]] = {}
        for extra in entries_in(entry.get("metadata")) or []:
            name = said(extra.get("name"))
            form = next(
                (f for f in (_PLACE_NAME, _FIELD_NAME, _CONTRACT_NAME) if f.search(name)), None
            )
            if form and not _OTHER_NAME.search(name):
                known.setdefault(form, []).extend(names(extra.get("value")))
        there = names(part_of(entry, "location").get("name"))
        jobs.append(
            OpenJob(
                title=said(entry.get("title")),
                url=said(entry.get("absolute_url")),
                company=said(entry.get("company_name")),
                places=(*there, *known.get(_PLACE_NAME, ())),
                contract=" | ".join(known.get(_CONTRACT_NAME, ())),
                department=" | ".join(known.get(_FIELD_NAME, ())),
                posted_at=day_of(entry.get("first_published") or entry.get("updated_at")),
                closes_at=day_of(entry.get("application_deadline")),
                text_at=f"{asked_at}/{entry['id']}" if isinstance(entry.get("id"), int) else "",
            )
        )
    return jobs


def _greenhouse(name: str) -> Ask:
    at = f"https://boards-api.greenhouse.io/v1/boards/{name}/jobs"
    return Ask(at, partial(_of_data, partial(_greenhouse_jobs, at)))


# -- Lever ----------------------------------------------------------------------------------------

_LEVER_PART: Final = 400


def _lever_jobs(data: Any) -> list[OpenJob] | None:
    entries = entries_in(data)
    if entries is None:
        return None
    jobs = []
    for entry in entries:
        about = part_of(entry, "categories")
        lists = entries_in(entry.get("lists")) or []
        texts = (
            entry.get("descriptionPlain"),
            *(f"{said(part.get('text'))}\n{prose_of(part.get('content'))}" for part in lists),
            entry.get("additionalPlain"),
        )
        jobs.append(
            OpenJob(
                title=said(entry.get("text")),
                url=said(entry.get("hostedUrl")),
                places=tuple(names(about.get("allLocations") or about.get("location"))),
                workplace=said(entry.get("workplaceType")),
                contract=said(about.get("commitment")),
                department=joined(about.get("department"), about.get("team")),
                posted_at=day_of(entry.get("createdAt")),
                text="\n\n".join(text for text in texts if isinstance(text, str) and text.strip()),
            )
        )
    return jobs


def _lever(region: str, name: str, start: int = 0) -> Ask:
    """A long list with all its texts is more than one answer can be, so it comes in parts."""

    def read(answer: Answer) -> Asked | None:
        jobs = _lever_jobs(data_in(answer))
        if jobs is None:
            return None
        is_last = len(jobs) < _LEVER_PART
        return Asked(jobs, then=None if is_last else _lever(region, name, start + _LEVER_PART))

    at = f"https://api.{region}lever.co/v0/postings/{name}"
    return Ask(f"{at}?mode=json&skip={start}&limit={_LEVER_PART}", read)


# -- Ashby ----------------------------------------------------------------------------------------


def _ashby_jobs(data: Any) -> list[OpenJob] | None:
    entries = entries_in(data, "jobs")
    if entries is None:
        return None
    jobs = []
    for entry in entries:
        if entry.get("isListed") is False:
            # Its employer gives the address of this one to some people only.
            continue
        others = entries_in(entry.get("secondaryLocations")) or []
        country = part_of(entry, "address", "postalAddress").get("addressCountry")
        text = entry.get("descriptionPlain")
        jobs.append(
            OpenJob(
                title=said(entry.get("title")),
                url=said(entry.get("jobUrl")),
                places=tuple(
                    filter(
                        None,
                        [
                            place_of(entry.get("location"), country),
                            *(said(other.get("location")) for other in others),
                        ],
                    )
                ),
                workplace="Remote" if entry.get("isRemote") else said(entry.get("workplaceType")),
                contract=said(entry.get("employmentType")),
                department=joined(entry.get("department"), entry.get("team")),
                posted_at=day_of(entry.get("publishedAt")),
                text=text if isinstance(text, str) else "",
            )
        )
    return jobs


def _ashby(name: str) -> Ask:
    return Ask(
        f"https://api.ashbyhq.com/posting-api/job-board/{name}", partial(_of_data, _ashby_jobs)
    )


# -- Workable -------------------------------------------------------------------------------------


def _workable_jobs(board: str, data: Any) -> list[OpenJob] | None:
    entries = entries_in(data, "jobs")
    if entries is None:
        return None
    return [
        OpenJob(
            title=said(entry.get("title")),
            url=f"https://apply.workable.com/{board}/j/{said(entry.get('shortcode'))}/",
            company=said(data.get("name")),
            places=tuple(
                place_of(at.get("city"), at.get("region") or at.get("state"), at.get("country"))
                for at in (entries_in(entry.get("locations")) or [entry])
                if not at.get("hidden")
            ),
            workplace="Remote" if entry.get("telecommuting") else "",
            contract=joined(entry.get("employment_type"), entry.get("experience")),
            department=joined(entry.get("department"), entry.get("function")),
            posted_at=day_of(entry.get("published_on") or entry.get("created_at")),
            text=prose_of(entry.get("description")),
        )
        for entry in entries
        if said(entry.get("shortcode"))
    ]


def _workable(name: str) -> Ask:
    return Ask(
        f"https://apply.workable.com/api/v1/widget/accounts/{name}?details=true",
        partial(_of_data, partial(_workable_jobs, name)),
    )


# -- Breezy ---------------------------------------------------------------------------------------


def _breezy_place(at: Mapping[str, Any]) -> str:
    return place_of(
        at.get("city"), part_of(at, "state").get("name"), part_of(at, "country").get("name")
    )


def _breezy_jobs(data: Any) -> list[OpenJob] | None:
    entries = entries_in(data)
    if entries is None:
        return None
    jobs = []
    for entry in entries:
        first = part_of(entry, "location")
        how = said(part_of(first, "remote_details").get("value"))
        jobs.append(
            OpenJob(
                title=said(entry.get("name")),
                url=said(entry.get("url")),
                company=said(part_of(entry, "company").get("name")),
                places=tuple(
                    filter(None, map(_breezy_place, entries_in(entry.get("locations")) or [first]))
                ),
                workplace=how or ("Remote" if first.get("is_remote") else ""),
                contract=said(part_of(entry, "type").get("name")),
                department=said(entry.get("department")),
                posted_at=day_of(entry.get("published_date")),
            )
        )
    return jobs


def _breezy(name: str) -> Ask:
    return Ask(f"https://{name}.breezy.hr/json", partial(_of_data, _breezy_jobs))


# -- The feeds ------------------------------------------------------------------------------------


def _feed(
    address: str, read: Callable[[Any], list[OpenJob] | None], wanted: str = FEED
) -> Ask:
    def read_feed(answer: Answer) -> Asked | None:
        feed = feed_in(answer)
        jobs = None if feed is None else read(feed)
        return None if jobs is None else Asked(jobs)

    return Ask(address, read_feed, wanted)


# How many jobs a feed of Teamtailor has at most. It says nowhere that there are more.
_TEAMTAILOR_JOBS: Final = 100


def teamtailor(site: str, after: int = 0) -> Ask:
    """The feed of an employer at Teamtailor, also when the site has an address of its own."""
    first = _feed(f"https://{site}/jobs.rss{f'?offset={after}' if after else ''}", teamtailor_jobs)

    def read(answer: Answer) -> Asked | None:
        asked = first.read(answer)
        if asked is None or len(asked.jobs) < _TEAMTAILOR_JOBS:
            return asked
        return replace(asked, then=teamtailor(site, after + len(asked.jobs)))

    return replace(first, read=read)


def _recruitee(name: str) -> Ask:
    return _feed(f"https://{name}.recruitee.com/api/offers.xml", recruitee_jobs)


def _personio(site: str) -> Ask:
    at = f"https://{site}"
    return _feed(f"{at}/xml", partial(personio_jobs, site=at))


# -- Data inside of a page ------------------------------------------------------------------------


def _page_data(answer: Answer, *path: str) -> Mapping[str, Any]:
    """The part of the data of a page that `path` leads to."""
    values = values_in(read_tree(answer.text))
    return next((held for value in values if (held := part_of({"": value}, "", *path))), {})


_GUPY_KINDS: Final = {
    "vacancy_type_effective": "Efetivo",
    "vacancy_type_internship": "Estágio",
    "vacancy_type_apprentice": "Jovem aprendiz",
    "vacancy_type_temporary": "Temporário",
    "vacancy_type_trainee": "Trainee",
}


def _gupy(name: str) -> Ask:
    at = f"https://{name}.gupy.io"

    def read(answer: Answer) -> Asked | None:
        page = _page_data(answer, "props", "pageProps")
        entries = entries_in(page, "jobs")
        if entries is None:
            return None
        jobs = []
        for entry in entries:
            there = part_of(entry, "workplace", "address")
            kind = said(entry.get("type"))
            jobs.append(
                OpenJob(
                    title=said(entry.get("title")),
                    url=f"{at}/jobs/{entry.get('id')}",
                    company=said(part_of(page, "careerPage").get("name")),
                    places=(place_of(there.get("city"), there.get("state"), there.get("country")),),
                    workplace=said(part_of(entry, "workplace").get("workplaceType")),
                    contract=_GUPY_KINDS.get(kind, kind.removeprefix("vacancy_type_")),
                    department=said(entry.get("department")),
                )
            )
        return Asked(jobs)

    return Ask(f"{at}/", read, PAGE)


def _join(name: str, number: int = 1) -> Ask:
    """The system JOIN, which shows five jobs on a page."""
    at = f"https://join.com/companies/{name}"

    def read(answer: Answer) -> Asked | None:
        page = _page_data(answer, "pageData")
        there = part_of(page, "jobs")
        entries, parts = entries_in(there, "items"), part_of(there, "pagination")
        if entries is None:
            return None
        jobs = [
            OpenJob(
                title=said(entry.get("title")),
                url=f"{at}/{said(entry.get('idParam'))}",
                company=said(part_of(page, "company").get("name")),
                places=(
                    place_of(
                        part_of(entry, "city").get("cityName"),
                        part_of(entry, "city").get("countryName"),
                    ),
                ),
                workplace=said(entry.get("workplaceType")).replace("_", " "),
                contract=said(part_of(entry, "employmentType").get("name")),
                department=said(part_of(entry, "category").get("name")),
            )
            for entry in entries
        ]
        last, total = parts.get("pageCount"), parts.get("total")
        is_last = not (isinstance(last, int) and number < last and jobs)
        return Asked(
            jobs,
            total if isinstance(total, int) else 0,
            None if is_last else _join(name, number + 1),
        )

    return Ask(at if number == 1 else f"{at}?page={number}", read, PAGE)


def _talentio(site: str) -> Ask:
    def read(answer: Answer) -> Asked | None:
        groups = entries_in(_page_data(answer, "recruitmentOpenPageHome"), "recruitmentPageGroups")
        if groups is None:
            return None
        pages = (
            page for group in groups for page in entries_in(group, "recruitmentOpenPages") or []
        )
        return Asked(
            [
                OpenJob(title=said(page.get("name")), url=said(page.get("publishedUrl")))
                for page in pages
            ]
        )

    return Ask(f"https://{site}", read, PAGE)


# -- Beisen, for many employers of China ----------------------------------------------------------

_BEISEN_PART: Final = 100
# By the kind of a job: for people with experience, for graduates, for interns. Whoever works
# there already sees jobs of a fourth kind.
_BEISEN_PAGES: Final = {"1": "social", "2": "campus", "3": "intern"}


def _beisen(name: str, part: int = 0) -> Ask:
    at = f"https://{name}.zhiye.com"

    def read(answer: Answer) -> Asked | None:
        data = data_in(answer)
        entries = entries_in(data, "Data")
        if entries is None:
            return None
        jobs = []
        for entry in entries:
            page = _BEISEN_PAGES.get(str(entry.get("CategoryId")))
            if page is None:
                continue
            texts = (entry.get("Duty"), entry.get("Require"))
            jobs.append(
                OpenJob(
                    title=said(entry.get("JobAdName")),
                    url=f"{at}/{page}/detail?jobAdId={said(entry.get('Id'))}",
                    places=tuple(f"{place}, China" for place in names(entry.get("LocNames"))),
                    contract=joined(entry.get("Category"), entry.get("Kind")),
                    posted_at=day_of(entry.get("PostDate")),
                    closes_at=day_of(entry.get("EndTime")),
                    text="\n\n".join(prose_of(text) for text in texts if isinstance(text, str)),
                )
            )
        total = data.get("Count")
        is_last = len(entries) < _BEISEN_PART
        return Asked(
            jobs,
            total if isinstance(total, int) and is_last is False else 0,
            None if is_last else _beisen(name, part + 1),
        )

    sends = {
        "PageIndex": part,
        "PageSize": _BEISEN_PART,
        "KeyWords": "",
        "SpecialType": 0,
        # Without these, the answer leaves them empty.
        "DisplayFields": ["Category", "Kind", "LocId", "PostDate"],
    }
    return Ask(f"{at}/api/Jobad/GetJobAdPageList", read, sends=json.dumps(sends))


# -- Which list is at which system ----------------------------------------------------------------

_NAME = r"(?P<name>(?!www\.)[\w-]+)"
_BOARDS: Final[tuple[tuple[re.Pattern[str], Callable[[str], Ask]], ...]] = tuple(
    (re.compile(form, re.IGNORECASE), ask)
    for form, ask in (
        (
            r"(?:job-)?boards(?:\.eu)?\.greenhouse\.io/(?P<name>(?!embed$)[\w-]+)",
            _greenhouse,
        ),
        (r"jobs\.lever\.co/(?P<name>[\w.-]+)", partial(_lever, "")),
        (r"jobs\.eu\.lever\.co/(?P<name>[\w.-]+)", partial(_lever, "eu.")),
        (r"jobs\.ashbyhq\.com/(?P<name>[^/]+)", _ashby),
        (r"apply\.workable\.com/(?P<name>(?!api$|j$)[\w-]+)", _workable),
        (rf"{_NAME}\.breezy\.hr", _breezy),
        (r"(?P<name>(?!www\.)[\w.-]+\.teamtailor\.com)(?:/jobs)?", teamtailor),
        (rf"{_NAME}\.recruitee\.com", _recruitee),
        (r"(?P<name>(?!www\.)[\w-]+\.jobs\.personio\.(?:de|com))", _personio),
        (rf"{_NAME}\.gupy\.io", _gupy),
        (r"join\.com/companies/(?P<name>[\w.-]+)", _join),
        (r"(?P<name>open\.talentio\.com/r/1/c/[\w.-]+/homes/\d+)", _talentio),
        (rf"{_NAME}\.zhiye\.com", _beisen),
    )
)
# Other systems whose lists belong to one employer each, and are read as pages.
_EMPLOYER_PAGES: Final = re.compile(
    r"[\w-]+\.(?:bamboohr\.com|pinpointhq\.com|softgarden\.io|applytojob\.com|bizneo\.com"
    r"|(?:wd\d+\.)?myworkdayjobs\.com)(?:/.*)?"
    r"|(?:ats\.rippling\.com|jobs\.jobvite\.com|hrmos\.co/pages|herp\.careers/v1)/.+",
    re.IGNORECASE,
)


def _here(url: str) -> str:
    address = urlsplit(url)
    return f"{address.netloc}{address.path.rstrip('/')}"


def board_at(url: str) -> Ask | None:
    """What a job system is asked for the list at `url`; None when it is a page like any other."""
    here = _here(url)
    for form, ask in _BOARDS:
        if found := form.fullmatch(here):
            name = found["name"]
            is_plain = re.fullmatch(r"[\w./-]+", name, re.ASCII)
            return ask(name if is_plain else quote(unquote(name), safe=""))
    return None


def is_board(url: str) -> bool:
    """Whether a list belongs to one employer, whose jobs a job system shows."""
    return board_at(url) is not None or _EMPLOYER_PAGES.fullmatch(_here(url)) is not None
