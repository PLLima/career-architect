"""
What the career sites of a few very large companies are asked for. Each of them has an interface
of its own, with the newest jobs first.
"""

from __future__ import annotations

import json
import re
from collections.abc import Mapping, Sequence
from typing import Any, Final
from urllib.parse import urlencode

from src.utils.job_boards import Ask, Asked, data_in
from src.utils.narrowed_lists import (
    Sought,
    after,
    day_in_words,
    english_name,
    in_turn,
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
from src.utils.page_values import prose_of
from src.utils.places import three_letters_of
from src.utils.site_answers import DATA, PAGE, Answer


def _text(*parts: Any) -> str:
    """The parts of a text, which some sites keep apart."""
    return "\n\n".join(prose_of(part) for part in parts if isinstance(part, str) and part.strip())


# -- Amazon ---------------------------------------------------------------------------------------

_AMAZON_PART: Final = 100


def _amazon(countries: Sequence[str], start: int = 0) -> Ask:
    known = [("normalized_country_code[]", code) for code in map(three_letters_of, countries)]
    query = urlencode(
        [
            *(pair for pair in known if pair[1]),
            ("sort", "recent"),
            ("result_limit", str(_AMAZON_PART)),
            ("offset", str(start)),
        ]
    )

    def read(answer: Answer) -> Asked | None:
        data = data_in(answer)
        entries = entries_in(data, "jobs")
        if entries is None:
            return None
        jobs = [
            OpenJob(
                url=f"https://www.amazon.jobs{said(entry.get('job_path'))}",
                title=said(entry.get("title")),
                places=tuple(names(entry.get("normalized_location"))),
                contract=joined(entry.get("job_schedule_type")),
                department=joined(entry.get("job_category"), entry.get("job_family")),
                posted_at=day_in_words(said(entry.get("posted_date"))),
                text=_text(
                    entry.get("description"),
                    entry.get("basic_qualifications"),
                    entry.get("preferred_qualifications"),
                ),
            )
            for entry in entries
        ]
        total = number_in(data.get("hits"))
        then = after(start, len(entries), total)
        return Asked(
            jobs,
            total,
            _amazon(countries, then) if then else None,
            is_cut=then is None and total > start + len(entries),
        )

    return Ask(f"https://www.amazon.jobs/en/search.json?{query}", read)


# -- Google ---------------------------------------------------------------------------------------

_GOOGLE: Final = "https://www.google.com/about/careers/applications/jobs/results/"
_GOOGLE_DATA = re.compile(r"AF_initDataCallback\(\{key: 'ds:1'.*?\bdata:", re.DOTALL)
# The site lets programs read the first page of a search only, so there are several searches.
_GOOGLE_LEVELS: Final = ("", "EARLY")


def _at(entry: Any, place: int) -> Any:
    """A part of a job by its number, which is all that this site calls it by."""
    return entry[place] if isinstance(entry, list) and len(entry) > place else None


def _google_jobs(answer: Answer) -> Asked | None:
    begins = _GOOGLE_DATA.search(answer.text)
    if begins is None:
        return None
    try:
        data, _ = json.JSONDecoder().raw_decode(answer.text, begins.end())
    except (ValueError, RecursionError):
        return None
    jobs = []
    for entry in _at(data, 0) or []:
        number, title, places = _at(entry, 0), said(_at(entry, 1)), _at(entry, 9)
        if not (isinstance(number, str) and number.isdigit() and title):
            continue
        since = _at(_at(entry, 12), 0)
        jobs.append(
            OpenJob(
                title=title,
                url=f"{_GOOGLE}{number}",
                company=said(_at(entry, 7)),
                places=tuple(
                    filter(None, (said(_at(place, 0)) for place in places or [])),
                )
                if isinstance(places, list)
                else (),
                contract={1: "early", 2: "mid"}.get(number_in(_at(entry, 20)), ""),
                posted_at=day_of(number_in(since) * 1_000),
                text=_text(*(_at(_at(entry, part), 1) for part in (10, 3, 4))),
            )
        )
    total = number_in(_at(data, 2)) or len(jobs)
    return Asked(jobs, total, is_cut=total > len(jobs))


def _google(country: str, level: str) -> Ask:
    asked = {"location": english_name(country), "target_level": level, "sort_by": "date"}
    query = urlencode({name: value for name, value in asked.items() if value})
    return Ask(f"{_GOOGLE}?{query}", _google_jobs, PAGE)


# -- IBM ------------------------------------------------------------------------------------------

_IBM_PART: Final = 30
_IBM_FIELDS: Final = ("title", "url", "description", "dcdate", *(
    f"field_keyword_{number}" for number in ("05", "08", "17", "18", "19")
))  # fmt: skip


def _ibm(country: str, start: int = 0) -> Ask:
    def read(answer: Answer) -> Asked | None:
        found = part_of({"answer": data_in(answer)}, "answer", "hits")
        entries = entries_in(found, "hits")
        if entries is None:
            return None
        jobs = []
        for entry in (part_of(held, "_source") for held in entries):
            its = {name: said(entry.get(f"field_keyword_{name}")) for name in ("05", "19")}
            jobs.append(
                OpenJob(
                    title=said(entry.get("title")),
                    url=said(entry.get("url")),
                    places=tuple(filter(None, [its["19"] or its["05"]])),
                    workplace=said(entry.get("field_keyword_17")),
                    contract=said(entry.get("field_keyword_18")),
                    department=said(entry.get("field_keyword_08")),
                    posted_at=day_of(entry.get("dcdate")),
                )
            )
        total = number_in(part_of(found, "total").get("value"))
        then = after(start, len(entries), total)
        return Asked(
            jobs,
            total,
            _ibm(country, then) if then else None,
            is_cut=then is None and total > start + len(entries),
        )

    there = [{"term": {"field_keyword_05": english_name(country)}}] if country else []
    sends = {
        "appId": "careers",
        "scopes": ["careers2"],
        "lang": "zz",
        "size": _IBM_PART,
        "from": start,
        "sort": [{"dcdate": "desc"}],
        "query": {"bool": {"must": []}},
        "post_filter": {"bool": {"must": there}},
        "_source": ["_id", *_IBM_FIELDS],
    }
    return Ask("https://www-api.ibm.com/search/api/v2", read, sends=json.dumps(sends))


# -- Tencent --------------------------------------------------------------------------------------

_TENCENT_PART: Final = 100
_CHINESE_DAY = re.compile(r"(\d{4})年(\d{1,2})月(\d{1,2})日")


def _tencent(region: str, page: int = 1) -> Ask:
    """The jobs that are written in English, or all of those in China."""
    language = "zh-cn" if region == "cn" else "en-us"

    def read(answer: Answer) -> Asked | None:
        data = part_of({"answer": data_in(answer)}, "answer", "Data")
        if "Count" not in data:
            return None
        entries = entries_in(data, "Posts") or []
        jobs = []
        for entry in entries:
            day = said(entry.get("LastUpdateTime"))
            found = _CHINESE_DAY.fullmatch(day)
            in_china = f"{found[1]}-{int(found[2]):02}-{int(found[3]):02}" if found else ""
            number = said(entry.get("PostId"))
            jobs.append(
                OpenJob(
                    title=said(entry.get("RecruitPostName")),
                    url=f"https://careers.tencent.com/{language}/jobdesc.html?postId={number}",
                    places=(place_of(entry.get("LocationName"), entry.get("CountryName")),),
                    department=joined(entry.get("CategoryName")),
                    posted_at=in_china or day_in_words(day),
                    text=_text(entry.get("Responsibility")),
                )
            )
        total, start = number_in(data.get("Count")), (page - 1) * _TENCENT_PART
        then = after(start, len(entries) and _TENCENT_PART, total)
        return Asked(
            jobs,
            total,
            _tencent(region, page + 1) if then else None,
            is_cut=then is None and total > start + len(entries),
        )

    query = {
        "countryId": "", "keyword": "", "pageIndex": page, "pageSize": _TENCENT_PART,
        "language": language, "area": region,
    }  # fmt: skip
    at = "https://careers.tencent.com/tencentcareer/api/post/Query"
    return Ask(f"{at}?{urlencode(query)}", read, DATA)


# -- Employers with a site ending in .jobs --------------------------------------------------------


def _direct_employers(name: str, country: str, page: int = 1, start: int = 0) -> Ask:
    """`name` is that of the site: `aecom` for https://aecom.jobs."""

    def read(answer: Answer) -> Asked | None:
        data = data_in(answer)
        entries = entries_in(data, "jobs")
        if entries is None:
            return None
        jobs = [
            OpenJob(
                title=said(entry.get("title_exact")),
                url=f"https://{name}.jobs/{said(entry.get('guid'))}/job/",
                places=(place_of(entry.get("location_exact"), entry.get("country_exact")),),
                posted_at=day_of(entry.get("date_new")),
                text=_text(entry.get("description")),
            )
            for entry in entries
            if said(entry.get("guid"))
        ]
        total = number_in(part_of(data, "pagination").get("total"))
        then = after(start, len(entries), total)
        return Asked(
            jobs,
            total,
            _direct_employers(name, country, page + 1, then) if then else None,
            is_cut=then is None and total > start + len(entries),
        )

    asked = {"location": english_name(country), "page": page, "sort": "date"}
    query = urlencode({key: value for key, value in asked.items() if value})
    at = "https://prod-search-api.jobsyn.org/api/v1/solr/search"
    return Ask(f"{at}?{query}", read, headers=(("x-origin", f"{name}.jobs"),))


def company_site(system: str, name: str, sought: Sought) -> Ask | None:
    """What one of these companies is asked for; None for a site of another kind."""
    countries = sought.countries or ("",)
    levels = (*_GOOGLE_LEVELS, *(["INTERN_AND_APPRENTICE"] if sought.internships else []))
    regions = [region for region in ("cn", "us") if region == "us" or "CN" in countries]
    asks: Mapping[str, Sequence[Ask]] = {
        "amazon": [_amazon(sought.countries)],
        "google": [_google(country, level) for country in countries for level in levels],
        "ibm": [_ibm(country) for country in countries],
        "tencent": [_tencent(region) for region in regions],
        "directemployers": [_direct_employers(name, country) for country in countries],
    }
    return in_turn(asks.get(system, ()))
