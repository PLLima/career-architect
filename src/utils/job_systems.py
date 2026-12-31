"""
What a job system has to be asked for the jobs of a page that shows nothing without a browser.

The programs of such a page ask the job system for its jobs, and the app asks the same, without
a key or a name. Only an address that somebody pasted leads to a question, or the one job system
that its page names, and what is asked is in that address: the employer, the number of a job,
and the filters.

Greenhouse shows its jobs without a browser, and is only asked for them when its page does not:
many employers have it lead to a site of their own, which often shows nothing.
"""

from __future__ import annotations

import json
import re
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, replace
from typing import Any, Final
from urllib.parse import SplitResult, parse_qs, quote, unquote, urlencode, urlsplit

from src.utils.job_sites import UUID
from src.utils.page_tree import Element
from src.utils.page_values import values_in

# What a link says about how it was found, or how its page looks, and not about the jobs.
_NO_FILTER = re.compile(
    r"utm_.*|source|src|ref(?:errer)?|gh_src|lever-.*|trk.*|fbclid|gclid|lng|lang|locale|hl"
    r"|sort.*|order.*|page|start|offset|limit|mode|pid|embed|lastselectedfacet|locationlevel"
    r"|domain|microsite|triggergobuttons?|gh_jid|error|selectedjobid",
    re.IGNORECASE,
)
_LANGUAGE = r"(?:/[a-z]{2}(?:-[a-z]{2})?)?"
_WORKDAY = r"(?P<host>(?P<tenant>[\w-]+)\.wd\d+\.myworkdayjobs(?:-impl)?\.com)"
_WORKDAY_SITE = rf"(?P<host>wd\d+\.myworkdaysite\.com){_LANGUAGE}/recruiting"
# Where the number of the first job that is asked for stands in a question, or the mark that the
# last answer came with.
_START = "{start}"
_MARK = re.compile(r"[?&]pageToken=[^&]*$")


@dataclass(frozen=True)
class Question:
    """What a job system is asked for the jobs of a page, or for one job."""

    # The interface, and what it is sent, as JSON, when it does not take that in its address.
    address: str
    sends: str = ""
    # The form of the addresses of its jobs, such as `https://acme.example/jobs/{id}`. Empty when
    # the answer names them, or is about one job.
    page: str = ""
    is_job: bool = False
    # How many jobs were there before, and how many there are as far as an answer said it.
    start: int = 0
    total: int = 0
    # The filters of the link that the job system is not told about.
    left_out: frozenset[str] = frozenset()

    @property
    def asked_at(self) -> str:
        """The address with the number of the first job."""
        return self.address.replace(_START, str(self.start))

    @property
    def sent(self) -> str:
        """What is sent, with the number of the first job."""
        return self.sends.replace(f'"{_START}"', str(self.start))

    def after(self, held: int, total: int, mark: str = "") -> Question | None:
        """
        The question for the next jobs, when an answer `held` some; None at the end. A system
        can give a `mark` with its answer, which it wants back for the next one.
        """
        start, total = self.start + held, max(total, self.total)
        has_parts = mark or _START in f"{self.address}{self.sends}"
        if not (has_parts and held) or 0 < total <= start:
            return None
        address = self.address
        if mark:
            address = _MARK.sub("", address)
            address += f"{'&' if '?' in address else '?'}{urlencode({'pageToken': mark})}"
        return replace(self, address=address, start=start, total=total)


def _filters(address: SplitResult) -> dict[str, list[str]]:
    """What a link asks for: `?team=sales` and the like, without what is no filter."""
    asked = parse_qs(address.query)
    return {key: values for key, values in asked.items() if not _NO_FILTER.fullmatch(key)}


def _workday(address: SplitResult, found: re.Match[str]) -> Question:
    """The jobs of a Workday site, with every filter of the link."""
    filters = _filters(address)
    words = " ".join(filters.pop("q", []))
    sends = {"appliedFacets": filters, "limit": 20, "offset": _START, "searchText": words}
    at = f"https://{found['host']}"
    return Question(
        f"{at}/wday/cxs/{found['tenant']}/{found['site']}/jobs",
        json.dumps(sends),
        # The path begins with a slash.
        page=f"{at}/{found['site']}{{externalPath}}",
    )


def _workable(address: SplitResult, found: re.Match[str]) -> Question:
    at = f"https://{found['host']}"
    if job := found["job"]:
        return Question(f"{at}/api/v2/accounts/{found['name']}/jobs/{job}", is_job=True)
    return Question(
        f"{at}/api/v1/widget/accounts/{found['name']}",
        page=f"{at}/{found['name']}/j/{{shortcode}}/",
        left_out=frozenset(_filters(address)),
    )


def _workable_search(address: SplitResult, found: re.Match[str]) -> Question:
    """
    Workable's own search through the jobs of all employers, which knows the filters of a link
    by the same names; the jobs of one of them; or one job.
    """
    at = f"https://{found['host']}/api/v1"
    if job := found["job"]:
        return Question(f"{at}/jobs/{job}", is_job=True)
    filters = _filters(address)
    if company := found["company"]:
        return Question(f"{at}/companies/{company}", left_out=frozenset(filters))
    if place := found["place"]:
        filters["location"] = [unquote(place)]
    return Question(f"{at}/jobs?{urlencode(filters, doseq=True)}")


def _rippling(address: SplitResult, found: re.Match[str]) -> Question:
    at = f"https://api.rippling.com/platform/api/ats/v1/board/{found['name']}/jobs"
    if job := found["job"]:
        return Question(f"{at}/{job}", is_job=True)
    page = f"https://ats.rippling.com/{found['name']}/jobs/{{uuid}}"
    return Question(at, page=page, left_out=frozenset(_filters(address)))


def _bamboo(address: SplitResult, found: re.Match[str]) -> Question:
    at = f"https://{found['host']}/careers"
    if job := found["job"]:
        return Question(f"{at}/{job}/detail", is_job=True)
    return Question(f"{at}/list", page=f"{at}/{{id}}", left_out=frozenset(_filters(address)))


def _pinpoint(address: SplitResult, found: re.Match[str]) -> Question:
    at = f"https://{found['host']}"
    return Question(
        f"{at}/postings.json", page=f"{at}{{path}}", left_out=frozenset(_filters(address))
    )


# The address of a list of jobs or of one job, without a slash at its end.
_SYSTEMS: Sequence[tuple[re.Pattern[str], Callable[[SplitResult, re.Match[str]], Question]]] = [
    (re.compile(form, re.IGNORECASE), question)
    for form, question in (
        (rf"{_WORKDAY}{_LANGUAGE}/(?!wday\b)(?P<site>[\w-]+)", _workday),
        (rf"{_WORKDAY_SITE}/(?P<tenant>[\w-]+)/(?P<site>[\w-]+)", _workday),
        (
            r"(?P<host>apply\.workable\.com)/(?P<name>(?!api\b|j\b)[\w-]+)(?:/j/(?P<job>\w+))?",
            _workable,
        ),
        (
            (
                r"(?P<host>jobs\.workable\.com)/(?:search(?:/(?P<place>[^/]+))?"
                r"|view/(?P<job>[\w-]+)(?:/[^/]*)?|company/(?P<company>[\w-]+)(?:/[^/]*)?)"
            ),
            _workable_search,
        ),
        (
            rf"ats\.rippling\.com{_LANGUAGE}/(?P<name>[\w-]+)/jobs(?:/(?P<job>{UUID}))?",
            _rippling,
        ),
        (r"(?P<host>(?!www\.)[\w-]+\.bamboohr\.com)/(?:careers|jobs)(?:/(?P<job>\d+))?", _bamboo),
        (rf"(?P<host>(?!www\.)[\w-]+\.pinpointhq\.com){_LANGUAGE}(?:/postings)?", _pinpoint),
    )
]


def question_for(url: str) -> Question | None:
    """The question for the jobs of the page at `url`, when its address is that of a system."""
    address = urlsplit(url)
    if address.scheme not in {"http", "https"}:
        return None
    here = f"{address.netloc}{address.path.rstrip('/')}"
    matches = ((form.fullmatch(here), question) for form, question in _SYSTEMS)
    return next((question(address, found) for found, question in matches if found), None)


_GREENHOUSE = re.compile(
    r"(?P<host>(?:job-)?boards(?:\.eu)?\.greenhouse\.io)/(?P<name>(?!embed(?:/|$))[\w-]+)"
    r"(?:/jobs/(?P<job>\d+))?",
    re.IGNORECASE,
)


def question_instead(url: str) -> Question | None:
    """
    What a job system is asked when its page at `url` leads somewhere else or shows nothing. It
    has one interface for all its regions.
    """
    address = urlsplit(url)
    found = _GREENHOUSE.fullmatch(f"{address.netloc}{address.path.rstrip('/')}")
    if not found:
        return None
    at = f"https://boards-api.greenhouse.io/v1/boards/{found['name']}/jobs"
    if job := found["job"]:
        return Question(f"{at}/{job}", is_job=True)
    page = f"https://{found['host']}/{found['name']}/jobs/{{id}}"
    return Question(at, page=page, left_out=frozenset(_filters(address)))


def _data_of(root: Element, name: str) -> Mapping[str, Any]:
    """The data in the hidden element that is called `name`."""
    holders = [element for element in root.every("code") if element.attributes.get("id") == name]
    values = values_in(Element("", children=[*holders]))
    return next((value for value in values if isinstance(value, Mapping)), {})


def _eightfold(root: Element, address: SplitResult) -> Question | None:
    """
    The jobs of a site of Eightfold, which runs under the name of the employer. It has an older
    and a newer interface, and its page has the data of the one that it uses.
    """
    is_new = bool(_data_of(root, "pcsx-data"))
    domain = str(_data_of(root, "pcsx-data" if is_new else "smartApplyData").get("domain"))
    if not re.fullmatch(r"[\w-]+(?:\.[\w-]+)+", domain):
        return None
    at = f"https://{address.netloc}"
    asked = parse_qs(address.query)
    named = re.search(r"/careers/job/(\d+)", address.path)
    if job := named[1] if named else "".join(filter(str.isdecimal, asked.get("pid", [""])[0])):
        path = f"pcsx/position_details?position_id={job}&" if is_new else f"apply/v2/jobs/{job}?"
        return Question(f"{at}/api/{path}domain={domain}", is_job=True)
    own = {"domain": domain, "num": 10}
    query = urlencode({**asked, **own, "start": _START}, doseq=True, safe="{}")
    return Question(
        f"{at}/api/{'pcsx/search' if is_new else 'apply/v2/jobs'}?{query}",
        page=f"{at}/careers/job/{{id}}",
    )


# The filters of a link to Oracle Recruiting that its interface knows by the same names.
_ORACLE_FILTER = re.compile(
    r"keyword|location(?:id)?|radius(?:unit)?|selected\w+facet", re.IGNORECASE
)


# Without it, the order is one that nobody can see through.
_ORACLE_NEWEST: Final = "POSTING_DATES_DESC"


def _oracle(root: Element, address: SplitResult) -> Question | None:
    """
    The jobs of a site of Oracle Recruiting. It can run under the name of the employer, and its
    page says at which address and under which number the system has it.
    """
    named = (
        (element.attributes.get("data-apibaseurl", ""), element.attributes["data-sitenumber"])
        for element in root.every()
        if "data-sitenumber" in element.attributes
    )
    base, site = next(named, ("", ""))
    found = re.match(r"(?:/[\w-]+)*?/sites/[\w-]+(?=/|$)", address.path)
    if not (found and base.startswith("https://") and re.fullmatch(r"\w+", site)):
        return None
    at = f"{base.rstrip('/')}/hcmRestApi/resources/latest"
    if job := re.search(r"/(?:job|requisitions|preview)/(\d[\w-]*)", address.path):
        finder = quote(f'ById;Id="{job[1]}",siteNumber={site}', safe=";=,")
        details = "recruitingCEJobRequisitionDetails"
        return Question(f"{at}/{details}?expand=all&onlyData=true&finder={finder}", is_job=True)
    asked_for = _filters(address).items()
    filters = {key: ";".join(values).replace('"', "") for key, values in asked_for}
    known = {key: value for key, value in filters.items() if _ORACLE_FILTER.fullmatch(key)}
    asked = [f"siteNumber={site}", "limit=200", f"offset={_START}"]
    asked += [f'{key}="{value}"' for key, value in known.items()]
    if parse_qs(address.query).get("sortBy") == [_ORACLE_NEWEST]:
        asked.append(f"sortBy={_ORACLE_NEWEST}")
    finder = quote(f"findReqs;{','.join(asked)}", safe=";=,{}")
    return Question(
        f"{at}/recruitingCEJobRequisitions?onlyData=true"
        f"&expand=requisitionList.secondaryLocations&finder={finder}",
        page=f"https://{address.netloc}{found[0]}/job/{{Id}}",
        left_out=frozenset(filters.keys() - known.keys()),
    )


def data_beside(url: str) -> Question | None:
    """
    Some sites give the data of a list at its own address, when `.json` stands behind it. No
    page says so, and an answer that there is no such address says nothing about the list.
    """
    address = urlsplit(url)
    path = address.path.rstrip("/")
    if not re.search(r"/(?:search|jobs|postings|openings|positions)$", path):
        return None
    asked = {**parse_qs(address.query), "offset": _START}
    query = urlencode(asked, doseq=True, safe="{}")
    return Question(address._replace(path=f"{path}.json", query=query, fragment="").geturl())


def question_on(root: Element, url: str) -> Question | None:
    """The question that the page at `url` leads to, whatever its address is."""
    address = urlsplit(url)
    return _eightfold(root, address) or _oracle(root, address)
