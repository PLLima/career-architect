"""
What the career sites of large employers are asked for: the newest jobs in the countries that
somebody looks for.

These employers have thousands of jobs all over the world, at addresses of their own. So their
lists are not read to the end, but from the newest job on, country by country, and only as far
as `narrowed_lists.py` says. A job that such a list does not show is not gone (`Asked.is_cut`).
"""

from __future__ import annotations

import datetime
import json
import re
from collections.abc import Callable, Iterator, Mapping, Sequence
from typing import Any, Final
from urllib.parse import quote, urlencode, urljoin, urlsplit

from src.utils.company_sites import company_site
from src.utils.job_boards import Ask, Asked, data_in, teamtailor
from src.utils.job_sitemaps import sitemap
from src.utils.local_time import local_now
from src.utils.narrowed_lists import (
    Sought,
    after,
    countries_among,
    day_in_words,
    english_name,
    in_turn,
    is_country,
    number_in,
)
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
from src.utils.page_tree import Element, read_tree, text_of
from src.utils.site_answers import DATA, PAGE, Answer

# -- SAP SuccessFactors ---------------------------------------------------------------------------

_OF_HOW_MANY = re.compile(r"(\d+)\D+(\d[\d.,\s]*)\D*$")


def _is(element: Element, name: str) -> bool:
    return name in element.attributes.get("class", "").split()


def _first(row: Element, name: str) -> Element | None:
    """The first part of a row with this class."""
    return next((one for one in row.every() if _is(one, name)), None)


def _successfactors(site: str, country: str, start: int = 0) -> Ask:
    """The list as people see it, which is the only one with the newest first."""
    query = {
        "q": "",
        "locationsearch": english_name(country),
        "sortColumn": "referencedate",
        "sortDirection": "desc",
        "startrow": start,
    }

    def read(answer: Answer) -> Asked | None:
        root = read_tree(answer.text)
        if any(one.attributes.get("id") == "noresults" for one in root.every("div")):
            # Below it, the site can show jobs of other countries.
            return Asked([])
        jobs = []
        rows = [row for row in root.every("tr") if _is(row, "data-row")]
        for row in rows:
            title = _first(row, "jobTitle-link")
            if title is None:
                continue
            place = _first(row, "jobLocation")
            field = _first(row, "jobDepartment") or _first(row, "jobFacility")
            day = _first(row, "jobDate")
            jobs.append(
                OpenJob(
                    title=said(text_of(title)),
                    url=urljoin(answer.url, title.attributes.get("href", "")),
                    places=tuple(names(text_of(place))) if place else (),
                    department=said(text_of(field)) if field else "",
                    posted_at=day_in_words(text_of(day)) if day else "",
                )
            )
        label = _first(root, "paginationLabel")
        if not jobs and label is None and not start:
            return None
        found = _OF_HOW_MANY.search(" ".join(text_of(label).split())) if label else None
        total = int(re.sub(r"\D", "", found[2])) if found else len(jobs)
        then = after(start, len(rows), total)
        return Asked(
            jobs,
            total,
            _successfactors(site, country, then) if then else None,
            is_cut=then is None and total > start + len(rows),
        )

    return Ask(f"{site}/search/?{urlencode(query)}", read, PAGE)


# -- Phenom ---------------------------------------------------------------------------------------

_PHENOM_PART: Final = 100


def _phenom(site: str, sought: Sought, start: int = 0, chosen: Sequence[str] = ()) -> Ask:
    """
    `site` ends with the country and the language of its pages: `/global/en`. The first answer
    says how the site writes the names of the countries, and the second has the jobs in them.
    """
    at, region, language = site.rsplit("/", 2)
    is_first = bool(sought.countries) and not chosen

    def read(answer: Answer) -> Asked | None:
        found = part_of({"answer": data_in(answer)}, "answer", "refineSearch")
        entries = entries_in(found.get("data"), "jobs")
        if entries is None:
            return None
        if is_first:
            facets = entries_in(found.get("data"), "aggregations") or []
            shown = next((part_of(f, "value") for f in facets if f.get("field") == "country"), {})
            there = countries_among(shown, sought)
            return Asked((), then=_phenom(site, sought, 0, there) if there else None)
        jobs = [
            OpenJob(
                title=said(entry.get("title")),
                url=f"{site}/job/{quote(said(entry.get('jobSeqNo')), safe='')}",
                places=tuple(names(entry.get("multi_location") or entry.get("cityStateCountry"))),
                contract=joined(entry.get("type"), entry.get("experienceLevel")),
                department=said(entry.get("category")),
                posted_at=day_of(entry.get("postedDate")),
                closes_at=day_of(entry.get("jobPostingEndDate")),
            )
            for entry in entries
            if said(entry.get("jobSeqNo"))
        ]
        total = number_in(found.get("totalHits"))
        then = after(start, len(entries), total)
        return Asked(
            jobs,
            total,
            _phenom(site, sought, then, chosen) if then else None,
            is_cut=then is None and total > start + len(entries),
        )

    sends = {
        "lang": f"{language}_{region}",
        "country": region,
        "deviceType": "desktop",
        "pageName": "search-results",
        "ddoKey": "refineSearch",
        "from": start,
        "size": 1 if is_first else _PHENOM_PART,
        "jobs": True,
        "counts": True,
        "global": True,
        "siteType": "external",
        "keywords": "",
        "sort": {"order": "desc", "field": "postedDate"},
        "sortBy": "",
        "subsearch": "",
        "clearAll": False,
        "jdsource": "facets",
        "isSliderEnable": False,
        "all_fields": ["category", "country", "state", "city", "type"],
        "selected_fields": {"country": list(chosen)} if chosen else {},
        "locationData": {},
    }
    return Ask(f"{at}/widgets", read, DATA, json.dumps(sends))


# -- Radancy --------------------------------------------------------------------------------------

_RADANCY_PART: Final = 100


def _radancy_jobs(answer: Answer, root: Element, country: str) -> list[OpenJob]:
    jobs = []
    for link in root.every("a"):
        if "data-job-id" not in link.attributes:
            continue
        title = next(iter(link.every("h2", "h3")), link)
        place, day, field = (
            _first(link, name) for name in ("job-location", "job-date-posted", "job-category")
        )
        found = re.fullmatch(r"(\d{2})/(\d{2})/(\d{4})", text_of(day).strip()) if day else None
        where = [*names(text_of(place))] if place else []
        jobs.append(
            OpenJob(
                title=said(text_of(title)),
                url=urljoin(answer.url, link.attributes.get("href", "")),
                # The list has only the town and the region.
                places=tuple(place_of(one, country) for one in where or [""] if one or country),
                department=said(text_of(field)) if field else "",
                posted_at=f"{found[3]}-{found[1]}-{found[2]}" if found else "",
            )
        )
    return jobs


def _radancy(site: str, sought: Sought, facet: tuple[str, str] = ("", ""), page: int = 1) -> Ask:
    """`site` ends with the language of its pages, if it has one: `/en`."""
    number, country = facet
    is_first = bool(sought.countries) and not number
    query = {
        "ActiveFacetID": number or "0", "CurrentPage": page, "RecordsPerPage": _RADANCY_PART,
        "Distance": 50, "RadiusUnitType": 0, "Keywords": "", "Location": "",
        "ShowRadius": "False", "IsPagination": "False", "CustomFacetName": "", "FacetTerm": "",
        "FacetType": 0,
    }  # fmt: skip
    if number:
        its = "FacetFilters[0]"
        query |= {
            f"{its}.ID": number, f"{its}.FacetType": 2, f"{its}.Count": 1,
            f"{its}.Display": country, f"{its}.IsApplied": "true", f"{its}.FieldName": "",
        }  # fmt: skip
    query |= {
        "SearchResultsModuleName": "Search Results", "SearchFiltersModuleName": "Search Filters",
        "SortCriteria": 1, "SortDirection": 1, "SearchType": 5, "PostalCode": "",
        "ResultsType": 0,
    }  # fmt: skip

    def read(answer: Answer) -> Asked | None:
        data = data_in(answer)
        if not isinstance(data, Mapping) or not isinstance(data.get("results"), str):
            return None
        if is_first:
            shown = {
                one.attributes.get("data-display", ""): one.attributes.get("data-id", "")
                for one in read_tree(str(data.get("filters") or "")).every("input", "button")
                if one.attributes.get("data-facet-type") == "2"
            }
            there = [(shown[name], name) for name in countries_among(shown, sought)]
            asks = [_radancy(site, sought, one) for one in there if one[0]]
            return Asked((), then=in_turn(asks))
        root = read_tree(data["results"])
        jobs = _radancy_jobs(answer, root, country)
        # Some sites count their other pages, too, and say apart how many jobs there are.
        counts = [
            one.attributes.get(f"data-total-{what}", "")
            for what in ("job-results", "results")
            for one in root.every("section")
        ]
        total = next((int(count) for count in counts if count.isdigit()), len(jobs))
        start = (page - 1) * _RADANCY_PART
        then = after(start, len(jobs) and _RADANCY_PART, total)
        return Asked(
            jobs,
            total,
            _radancy(site, sought, facet, page + 1) if then else None,
            is_cut=then is None and total > start + len(jobs),
        )

    return Ask(f"{site}/search-jobs/results?{urlencode(query)}", read, DATA)


# -- Workday --------------------------------------------------------------------------------------

_WORKDAY_PART: Final = 20
# Its sites are asked slowly, and a look has other ones to read.
_WORKDAY_MOST: Final = 100


def _days_ago(text: str) -> int | None:
    """How old a job is, as Workday says it: "Posted 3 Days Ago"."""
    if "today" in text.casefold():
        return 0
    if "yesterday" in text.casefold():
        return 1
    found = re.search(r"(\d+)(\+?) days? ago", text, re.IGNORECASE)
    return int(found[1]) if found and not found[2] else None


def _workday(
    url: str, sought: Sought, today: Callable[[int], str], start: int = 0, facet: Any = None
) -> Ask:
    """`url` is that of the list: `https://acme.wd3.myworkdayjobs.com/Careers`."""
    address = urlsplit(url)
    tenant, name = str(address.hostname).split(".")[0], address.path.rstrip("/").split("/")[-1]
    at = f"{address.scheme}://{address.netloc}"
    is_first = bool(sought.countries) and facet is None

    def read(answer: Answer) -> Asked | None:
        data = data_in(answer)
        entries = entries_in(data, "jobPostings")
        if entries is None:
            return None
        if is_first:
            chosen = _workday_countries(data.get("facets"), sought)
            # Without such a filter, the newest of all countries have to do.
            narrowed = chosen or ({} if chosen is None else None)
            then = None if narrowed is None else _workday(url, sought, today, 0, narrowed)
            return Asked((), then=then)
        jobs = []
        for entry in entries:
            path, age = said(entry.get("externalPath")), _days_ago(said(entry.get("postedOn")))
            # "3 Locations" says nothing.
            where = [one for one in names(entry.get("locationsText")) if not one[:1].isdigit()]
            jobs.append(
                OpenJob(
                    title=said(entry.get("title")),
                    url=f"{at}/{name}{path}" if path.startswith("/") else "",
                    places=tuple(where),
                    workplace=said(entry.get("remoteType")),
                    contract=said(entry.get("timeType")),
                    posted_at="" if age is None else today(age),
                )
            )
        total = number_in(data.get("total"))
        following = start + _WORKDAY_PART
        # Only the first part says how many there are.
        is_last = len(entries) < _WORKDAY_PART or (not start and total <= _WORKDAY_PART)
        goes_on = not is_last and following < _WORKDAY_MOST
        return Asked(
            jobs,
            total,
            _workday(url, sought, today, following, facet) if goes_on else None,
            is_cut=not (is_last or goes_on),
        )

    sends = {
        "appliedFacets": facet or {}, "limit": _WORKDAY_PART, "offset": start, "searchText": "",
    }  # fmt: skip
    return Ask(f"{at}/wday/cxs/{tenant}/{name}/jobs", read, DATA, json.dumps(sends))


def _workday_countries(facets: Any, sought: Sought) -> dict[str, list[str]] | None:
    """The filter for the countries; an empty one without a job there, None without a filter."""
    for facet in _facets_in(facets):
        values = entries_in(facet, "values") or []
        shown = {said(value.get("descriptor")): said(value.get("id")) for value in values}
        known = [name for name in shown if is_country(name)]
        # Its name differs, but a list with mostly countries is the one of the countries.
        if known and 2 * len(known) > len(shown):
            there = [shown[name] for name in countries_among(shown, sought)]
            return {said(facet.get("facetParameter")): there} if there else {}
    return None


def _facets_in(facets: Any) -> Iterator[Mapping[str, Any]]:
    """Every filter of a list, also those that are inside of another one."""
    for facet in entries_in(facets) or []:
        yield facet
        yield from _facets_in(facet.get("values"))


# -- Which system a site has ----------------------------------------------------------------------


def _days_before(age: int) -> str:
    return (local_now().date() - datetime.timedelta(days=age)).isoformat()


def career_site(system: str, url: str, sought: Sought) -> Ask | None:
    """
    What the career site at `url` is asked for; None when its list is read as any other. The
    address says nothing about the system, so the list of the sources does.
    """
    site = url.rstrip("/")
    countries = sought.countries or ("",)
    ask: Ask | None
    match system:
        case "successfactors":
            ask = in_turn([_successfactors(site, country) for country in countries])
        case "phenom":
            ask = _phenom(site, sought)
        case "radancy":
            ask = _radancy(site, sought)
        case "workday":
            ask = _workday(site, sought, _days_before)
        case "sitemap":
            ask = sitemap(url)
        case "teamtailor":
            ask = teamtailor(urlsplit(url).netloc)
        case _:
            name = str(urlsplit(url).hostname).removesuffix(".jobs")
            ask = company_site(system, name, sought)
    return ask
