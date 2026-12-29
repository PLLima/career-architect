"""
What the addresses of job systems say. Many employers have their jobs at one of them, and each
system writes the address of a job in one way, whatever the job and the employer are called.
"""

from __future__ import annotations

import re
from collections.abc import Iterator
from html import unescape
from urllib.parse import SplitResult, parse_qsl, urlsplit

# How several job systems number their jobs.
UUID = r"[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}"
_LANGUAGE = r"(?:[a-z]{2}(?:-[a-z]{2})?/)?"
# The page of one job, without what the site adds behind it, such as `/apply`.
_JOB_PAGE_RE = re.compile(
    "|".join(
        [
            rf"[\w-]+\.recruitee\.com/{_LANGUAGE}o/[^/]+",
            r"[\w-]+\.breezy\.hr/p/[^/]+",
            r"(?:job-)?boards(?:\.eu)?\.greenhouse\.io/[^/]+/jobs/\d+",
            rf"jobs(?:\.eu)?\.lever\.co/[^/]+/{UUID}",
            rf"jobs\.ashbyhq\.com/[^/]+/{UUID}",
            r"jobs\.smartrecruiters\.com/[^/]+/\d+(?:-[^/]*)?",
            rf"[\w.-]+\.teamtailor\.com/{_LANGUAGE}jobs/\d+(?:-[^/]*)?",
            r"[\w-]+\.jobs\.personio\.(?:de|com)/job/\d+",
            r"apply\.workable\.com/(?:[^/]+/)?j/[0-9a-f]+",
            r"jobs\.workable\.com/view/[\w-]+(?:/[^/]*)?",
            rf"[\w-]+\.pinpointhq\.com/{_LANGUAGE}postings/{UUID}",
            r"[\w-]+\.bamboohr\.com/careers/\d+",
            rf"ats\.rippling\.com/{_LANGUAGE}[^/]+/jobs/{UUID}",
            r"[\w-]+\.applytojob\.com/apply/\w+(?:/[^/]+)?",
            r"jobs\.jobvite\.com/(?:[^/]+/)+job/\w+",
        ]
    ),
    re.IGNORECASE,
)


# Many countries have names of sites below an ending of two parts: `example.com.br`.
_ENDING_RE = re.compile(r"(?:ac|co|com|edu|gob|gouv|gov|net|or|org)\.[a-z]{2}$")


def site_of(address: SplitResult) -> str:
    """The name of a site without what stands in front of it, such as `example.com`."""
    host = address.hostname or ""
    parts = 3 if _ENDING_RE.search(host) else 2
    return ".".join(host.split(".")[-parts:])


def is_job_page(address: SplitResult) -> bool:
    """Whether an address is known to be that of the page of one job at a job system."""
    return bool(_JOB_PAGE_RE.fullmatch(f"{address.hostname}{address.path.rstrip('/')}"))


# The job systems that keep all employers at one address, with their names behind it.
_SHARED_RE = re.compile(
    r"(?:job-)?boards(?:\.eu)?\.greenhouse\.io|jobs(?:\.eu)?\.lever\.co|jobs\.ashbyhq\.com"
    r"|(?:apply|jobs)\.workable\.com|(?:careers|jobs)\.smartrecruiters\.com"
    r"|ats\.rippling\.com"
    r"|jobs\.jobvite\.com",
    re.IGNORECASE,
)


def names_no_employer(address: SplitResult) -> bool:
    """Whether an address is that of a job system, without the employer whose jobs are meant."""
    return not address.path.strip("/") and bool(_SHARED_RE.fullmatch(address.hostname or ""))


# An address of an employer at a job system, wherever a page writes it: in a link, in the
# address of a frame or a program, or in its data. Behind it, the address of all its jobs.
_NO_NAME = r"(?:api|embed|j|js|login|www|jobs|careers|static|assets|app|help)"
_NAME = rf"(?P<name>(?!{_NO_NAME}(?![\w-]))[\w-]+)"
# Some have a dot in it, such as `acme.ai`. One at the end is that of a sentence.
_DOTTED = rf"(?P<name>(?!{_NO_NAME}(?:\.\w+)?(?![\w.-]))[\w-]+(?:\.[\w-]+)*)"
_BOARDS = [
    (re.compile(form, re.IGNORECASE), board)
    for form, board in (
        (
            (
                r"(?:job-)?boards(?P<eu>\.eu)?\.greenhouse\.io/embed/job_(?:board|app)(?:/js)?"
                rf"\?(?:[^\"'\s<>]*&)?for={_NAME}"
            ),
            "https://job-boards{eu}.greenhouse.io/{name}",
        ),
        (
            rf"(?:job-)?boards(?P<eu>\.eu)?\.greenhouse\.io/{_NAME}",
            "https://job-boards{eu}.greenhouse.io/{name}",
        ),
        (
            rf"boards-api(?P<eu>\.eu)?\.greenhouse\.io/v1/boards/{_NAME}",
            "https://job-boards{eu}.greenhouse.io/{name}",
        ),
        (rf"jobs(?P<eu>\.eu)?\.lever\.co/{_DOTTED}", "https://jobs{eu}.lever.co/{name}"),
        (
            rf"api(?P<eu>\.eu)?\.lever\.co/v0/postings/{_DOTTED}",
            "https://jobs{eu}.lever.co/{name}",
        ),
        (rf"jobs\.ashbyhq\.com/{_DOTTED}", "https://jobs.ashbyhq.com/{name}"),
        (
            rf"api\.ashbyhq\.com/posting-api/job-board/{_DOTTED}",
            "https://jobs.ashbyhq.com/{name}",
        ),
        (rf"apply\.workable\.com/{_NAME}", "https://apply.workable.com/{name}/"),
        (
            rf"(?:apply|www)\.workable\.com/api/(?:v\d/)?(?:widget/)?accounts/{_NAME}",
            "https://apply.workable.com/{name}/",
        ),
        (rf"ats\.rippling\.com/{_LANGUAGE}{_NAME}/jobs", "https://ats.rippling.com/{name}/jobs"),
        (
            rf"(?:careers|jobs)\.smartrecruiters\.com/{_NAME}",
            "https://careers.smartrecruiters.com/{name}",
        ),
        (
            (
                r"(?P<host>[\w-]+\.wd\d+\.myworkdayjobs\.com)/(?:[a-z]{2}-[a-z]{2}/)?"
                r"(?P<name>(?!wday\b)[\w-]+)"
            ),
            "https://{host}/{name}",
        ),
        (
            (
                r"(?P<host>[\w-]+(?:\.[\w-]+)*\.oraclecloud\.com)/hcmUI/CandidateExperience"
                r"/(?P<language>[\w-]+)/sites/(?P<name>\w+)"
            ),
            "https://{host}/hcmUI/CandidateExperience/{language}/sites/{name}/jobs",
        ),
        (rf"{_NAME}\.recruitee\.com", "https://{name}.recruitee.com/"),
        (rf"{_NAME}\.breezy\.hr", "https://{name}.breezy.hr/"),
        (rf"{_NAME}\.pinpointhq\.com", "https://{name}.pinpointhq.com/"),
        (
            rf"{_NAME}(?P<region>\.[a-z]{{2}})?\.teamtailor\.com",
            "https://{name}{region}.teamtailor.com/jobs",
        ),
        (rf"{_NAME}\.bamboohr\.com", "https://{name}.bamboohr.com/careers"),
        (rf"{_NAME}\.applytojob\.com", "https://{name}.applytojob.com/apply"),
        (rf"{_NAME}\.jobs\.personio\.(?P<end>de|com)", "https://{name}.jobs.personio.{end}/"),
    )
]
# Looked for first, because a page can be long. An address begins a little before it.
_SYSTEM_RE = re.compile(
    r"\.(?:greenhouse\.io|lever\.co|ashbyhq\.com|workable\.com|rippling\.com|smartrecruiters\.com"
    r"|myworkdayjobs\.com|oraclecloud\.com|recruitee\.com|breezy\.hr|pinpointhq\.com"
    r"|teamtailor\.com|bamboohr\.com|applytojob\.com|personio\.(?:de|com))\b",
    re.IGNORECASE,
)
_BEGINNING_RE = re.compile(r"[\w.-]*$")
# What a link to such a place asks for.
_QUERY_RE = re.compile(r"/?\?([^\"'\s<>#\\]{1,500})")
# How a page of an employer names the job that it shows out of its job system.
_JOB_IN_QUERY = {
    "gh_jid": ("greenhouse.io", r"\d+", "/jobs/"),
    "ashby_jid": ("ashbyhq.com", UUID, "/"),
}


def _boards_in(source: str) -> Iterator[tuple[str, str]]:
    """Every address of an employer at a job system, and what the link to it asks for."""
    text = unescape(source).replace("\\/", "/")
    for system in _SYSTEM_RE.finditer(text):
        name, end = max(0, system.start() - 80), system.end() + 700
        before = _BEGINNING_RE.search(text, name, system.start())
        place = text[before.start() if before else system.start():end]
        matches = ((form.match(place), board) for form, board in _BOARDS)
        found, board = next(((found, board) for found, board in matches if found), (None, ""))
        if found:
            behind = _QUERY_RE.match(place, found.end())
            parts = {key: part or "" for key, part in found.groupdict().items()}
            yield board.format_map(parts), behind[1] if behind else ""


def board_on(source: str, url: str) -> str:
    """
    Where a job system has the jobs of the employer whose page this is, or the one job that the
    page is about. Empty when it names no such place, or several: then it is not known which of
    them is meant.
    """
    boards: dict[str, str] = {}
    queries: set[str] = set()
    for address, query in _boards_in(source):
        boards.setdefault(address.lower(), address)
        queries.add(query)
    address = next(iter(boards.values()), "")
    here, there = urlsplit(url), urlsplit(address)
    if len(boards) != 1 or site_of(here) == site_of(there):
        return ""
    for key, value in parse_qsl(here.query):
        system, number, between = _JOB_IN_QUERY.get(key, ("", "", ""))
        if system and site_of(there) == system and re.fullmatch(number, value):
            return f"{address.rstrip('/')}{between}{value}"
    # Every link to it asks for the same, such as the jobs of one country.
    query = queries.pop() if len(queries) == 1 else ""
    return f"{address}?{query}" if query else address
