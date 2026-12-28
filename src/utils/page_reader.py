"""
Reads the page of the public internet that somebody asked for, such as a job posting or the
jobs that a company offers.

A link can lead anywhere, also to this computer or its network, so:
- the name of a site is looked up once, and the connection goes to the address that was checked;
- a redirect is checked like the link itself, before it is followed;
- size and time are limited, and the site learns nothing about the person: a request has no
  cookies, no referrer and no name.
No link of a page is followed, except for the next part of a list of jobs at the same site.
"""

from __future__ import annotations

import ipaddress
import re
import socket
import time
from collections.abc import Callable, Iterator, Sequence
from contextlib import contextmanager
from dataclasses import dataclass

import httpx

from src.utils.attached_files import (
    MAX_EXTRACTED_CHARS,
    MAX_UPLOAD_BYTES,
    read_pdf_text,
)
from src.utils.connection_errors import (
    CONNECT_ERRORS,
    CONNECT_TIMEOUTS,
    NETWORK_ERRORS,
    TIMEOUTS,
)
from src.utils.entry_checks import check_line, check_text
from src.utils.job_lists import ListedJob, list_text, that_fit
from src.utils.page_content import ListPart, PageContent, read_html
from src.utils.running_work import raise_if_stopped

# As much of a page as of an attached file: a whole posting with what surrounds it.
MAX_PAGE_CHARS = MAX_EXTRACTED_CHARS
MAX_PAGE_BYTES = MAX_UPLOAD_BYTES
MAX_REDIRECTS = 5
MAX_TITLE_CHARS = 200
MAX_LINK_CHARS = 2_000
# For all of it. A site that says nothing is given up earlier.
MAX_SECONDS = 25.0
_TIMEOUT = httpx.Timeout(8.0, connect=5.0)
# For a list of jobs with all its parts. What was read by then is used.
MAX_LIST_SECONDS = 45.0
MAX_LIST_PARTS = 60

# A page that asks for a password and says no more than this is nothing but a login.
_LOGIN_TEXT = 1_000

_HEADERS = {
    # Says nothing about who is looking the page up.
    "User-Agent": "Mozilla/5.0 (compatible; CareerArchitect)",
    "Accept": "text/html,application/pdf,text/plain;q=0.9,*/*;q=0.5",
    "Accept-Encoding": "gzip, deflate",
}
_WEB_PORTS = frozenset({None, 80, 443})
_LOCAL_NAMES = (".localhost", ".local", ".internal")
# IPv6 addresses outside of the first range are not on the public internet, except for those of
# the second, which stand for an IPv4 address.
_PUBLIC_IPV6 = ipaddress.IPv6Network("2000::/3")
_IPV4_AS_IPV6 = ipaddress.IPv6Network("64:ff9b::/96")

_PASTE = "paste the text or a screenshot"
NO_LINK = "This is not a complete link to a web page: check it, or paste the text instead."
TOO_LONG = "This link is too long to be opened: paste the text of the page instead."
NOT_PUBLIC = (
    "This address is not on the public internet, so the app does not open it: "
    f"{_PASTE} instead."
)
NOT_FOUND = (
    "No site was found at this address: check the link and your internet connection, "
    "or paste the text instead."
)
NOT_REACHED = f"The site could not be reached: try again later, or {_PASTE}."
TOO_SLOW = f"The site takes too long to answer: try again later, or {_PASTE}."
SITE_FAILED = f"The site could not show this page: try again later, or {_PASTE}."
LOGIN = f"This page asks for a login: open it in your browser, and {_PASTE}."
BROWSER_ONLY = f"The site shows this page only in a browser: open it there, and {_PASTE}."
GONE = "This page no longer exists: if you still have its text or a screenshot, paste that instead."
NO_TEXT = f"The app finds no text on this page: open it in your browser, and {_PASTE}."
NO_PDF_TEXT = f"The app finds no text in this PDF: open it in your browser, and {_PASTE}."
TOO_LARGE = "This page is larger than 10 MB, so it was not read: paste the part you need."
NO_PAGE = (
    "This link leads to a file that is not a page, such as a picture: attach the file, "
    "or paste its text."
)
TOO_OFTEN = f"The site asks for a pause: try again in a few minutes, or {_PASTE}."

_STATUS_PROBLEMS = {
    **dict.fromkeys((401, 407), LOGIN),
    # The last one is what LinkedIn answers to anything but a browser.
    **dict.fromkeys((403, 451, 999), BROWSER_ONLY),
    429: TOO_OFTEN,
    **dict.fromkeys((404, 410), GONE),
}
_LOGIN_ADDRESS_RE = re.compile(
    r"^(?:accounts?|auth|idp|login|signin|sso)\.|/(?:authwall|log-?in|sign-?in|sso|uas)(?:[/.]|$)",
    re.IGNORECASE,
)
_HTML_TYPES = frozenset({"", "text/html", "application/xhtml+xml"})
_PDF_TYPES = frozenset({"application/pdf", "application/x-pdf", "application/octet-stream"})
_CHARSET_RE = re.compile(rb"<meta[^>]+charset\s*=\s*[\"']?\s*([\w-]+)", re.IGNORECASE)

type FindAddresses = Callable[[str], Sequence[str]]


class UnreadablePageError(ValueError):
    """Why a page could not be read and what to do instead, in words for the person."""


@dataclass(frozen=True)
class ReadJobs:
    """The jobs of a list that were read."""

    listed: tuple[ListedJob, ...]
    # How many the site has, when it says so.
    total: int
    # Whether these are all of them, as far as the site says.
    is_whole: bool


@dataclass(frozen=True)
class ReadPage:
    """What a page says."""

    # As it was asked for, whatever it led to.
    url: str
    title: str
    text: str
    # Whether the page goes on after `text`.
    is_cut: bool = False
    # Where the text is from, when that is not the page asked for but the one that it is about.
    read_at: str = ""
    # Set for a list of jobs, which is the first part of `text` then.
    jobs: ReadJobs | None = None


def find_addresses(host: str) -> list[str]:
    """Look the name of a site up."""
    found = socket.getaddrinfo(host, None, type=socket.SOCK_STREAM)
    return list(dict.fromkeys(str(address[0]) for *_, address in found))


def is_public_address(raw: str) -> bool:
    """Whether an address is on the public internet, whichever way it is written."""
    try:
        address = ipaddress.ip_address(raw)
    except ValueError:
        return False
    if isinstance(address, ipaddress.IPv6Address):
        if address.ipv4_mapped is not None:
            address = address.ipv4_mapped
        elif address in _IPV4_AS_IPV6:
            address = ipaddress.IPv4Address(int(address) & 0xFFFFFFFF)
        elif address not in _PUBLIC_IPV6:
            return False
    return address.is_global and not address.is_multicast


def _public_addresses(url: httpx.URL, find: FindAddresses) -> Sequence[str]:
    """The addresses of a site. One that is not public is enough to refuse them all."""
    if url.scheme not in {"http", "https"} or not url.host or url.userinfo:
        raise UnreadablePageError(NO_LINK)
    host = url.host.lower().rstrip(".")
    if url.port not in _WEB_PORTS or f".{host}".endswith(_LOCAL_NAMES):
        raise UnreadablePageError(NOT_PUBLIC)
    try:
        addresses = [str(ipaddress.ip_address(host))]
    except ValueError:
        try:
            addresses = list(find(url.raw_host.decode("ascii")))
        # A name can be too long to be looked up, too.
        except (OSError, UnicodeError) as exc:
            raise UnreadablePageError(NOT_FOUND) from exc
    if not addresses:
        raise UnreadablePageError(NOT_FOUND)
    if not all(map(is_public_address, addresses)):
        raise UnreadablePageError(NOT_PUBLIC)
    return addresses


@contextmanager
def _answer_of(
    url: httpx.URL, *, find: FindAddresses, transport: httpx.BaseTransport | None
) -> Iterator[httpx.Response]:
    """
    What the site answers, asked for at an address that was checked. The site still hears its
    own name, and has to prove that it is the one of that name.
    """
    problem: Exception = UnreadablePageError(NOT_REACHED)
    # A new client each time, so that no cookie or connection goes from one site to the next. It
    # connects by itself: a proxy would look the name up again.
    with httpx.Client(transport=transport, timeout=_TIMEOUT, trust_env=False) as client:
        for address in _public_addresses(url, find):
            raise_if_stopped()
            request = client.build_request(
                "GET",
                url.copy_with(host=address),
                headers={**_HEADERS, "Host": url.netloc.decode("ascii")},
                extensions={"sni_hostname": url.raw_host.decode("ascii")},
            )
            try:
                response = client.send(request, stream=True)
            except (*CONNECT_ERRORS, *CONNECT_TIMEOUTS) as exc:
                problem = exc
                continue
            try:
                yield response
            finally:
                response.close()
            return
    raise problem


def _content_of(response: httpx.Response, ends_at: float) -> bytes:
    """All of an answer, unless it is too much or takes too long."""
    content = bytearray()
    for chunk in response.iter_bytes():
        raise_if_stopped()
        content += chunk
        if len(content) > MAX_PAGE_BYTES:
            raise UnreadablePageError(TOO_LARGE)
        if time.monotonic() > ends_at:
            raise UnreadablePageError(TOO_SLOW)
    return bytes(content)


def _decoded(content: bytes, charset: str | None) -> str:
    """The text in the character set that the site or the page names."""
    named = _CHARSET_RE.search(content[:2_048])
    for encoding in (charset, named and named[1].decode("ascii")):
        try:
            if encoding:
                # Browsers read the first as the second, which has more characters.
                is_latin = encoding.lower() in {"iso-8859-1", "latin-1", "latin1"}
                return content.decode("cp1252" if is_latin else encoding, errors="replace")
        except (LookupError, UnicodeError):
            continue
    try:
        return content.decode("utf-8")
    except UnicodeDecodeError:
        return content.decode("cp1252", errors="replace")


def _content_at(
    url: httpx.URL,
    ends_at: float,
    first: ListPart | None = None,
    *,
    find: FindAddresses,
    transport: httpx.BaseTransport | None,
) -> PageContent:
    """
    What the page at `url` says, or why there is nothing to use. `first` is the first part of
    the list that goes on there.
    """
    for _ in range(MAX_REDIRECTS + 1):
        if time.monotonic() > ends_at:
            raise UnreadablePageError(TOO_SLOW)
        with _answer_of(url, find=find, transport=transport) as answer:
            if answer.has_redirect_location:
                url = url.join(answer.headers["location"])
                if _LOGIN_ADDRESS_RE.search(f"{url.host}{url.path}"):
                    raise UnreadablePageError(LOGIN)
                continue
            if not answer.is_success:
                raise UnreadablePageError(_STATUS_PROBLEMS.get(answer.status_code, SITE_FAILED))
            kind = answer.headers.get("content-type", "").partition(";")[0].strip().lower()
            if not (kind.startswith("text/") or kind in _HTML_TYPES | _PDF_TYPES):
                raise UnreadablePageError(NO_PAGE)
            content = _content_of(answer, ends_at)
        return _read_content(content, kind, answer.charset_encoding, str(url), first)
    raise UnreadablePageError(SITE_FAILED)


def _read_content(
    content: bytes, kind: str, charset: str | None, url: str, first: ListPart | None
) -> PageContent:
    """What a page or a PDF says, or why there is nothing to use."""
    if content.startswith(b"%PDF-") or kind == "application/pdf":
        try:
            return PageContent("", read_pdf_text(content))
        except ValueError as exc:
            raise UnreadablePageError(NO_PDF_TEXT) from exc
    if b"\0" in content[:1_024] or kind in _PDF_TYPES:
        raise UnreadablePageError(NO_PAGE)
    if kind not in _HTML_TYPES:
        return PageContent("", _decoded(content, charset))
    page = read_html(_decoded(content, charset), url, first)
    if page.asks_password and len(page.text) < _LOGIN_TEXT:
        raise UnreadablePageError(LOGIN)
    if page.needs_browser:
        raise UnreadablePageError(BROWSER_ONLY)
    return page


def _by_page(part: ListPart | None) -> dict[str, ListedJob]:
    """The jobs of a list by their pages, because a site shows some in several parts."""
    return {job.url or str(job): job for job in part.jobs} if part else {}


def _all_jobs(first: ListPart, read_part: Callable[[str], ListPart | None]) -> ReadJobs:
    """
    The jobs of a list with those of its next parts, until there are no more or the text is
    full. A part that cannot be read ends it, and what was read until then is used.
    """
    jobs, is_new = _by_page(first), True
    following, seen = first.following, set[str]()
    while following and following not in seen and len(seen) < MAX_LIST_PARTS:
        if len(list_text(tuple(jobs.values()))) > MAX_PAGE_CHARS:
            break
        seen.add(following)
        try:
            part = read_part(following)
        except (UnreadablePageError, httpx.HTTPError, httpx.InvalidURL):
            break
        known, was_new = len(jobs), is_new
        jobs |= _by_page(part)
        is_new = len(jobs) > known
        # A site can show the same part under two numbers, and count on after the last one.
        following = part.following if part and (is_new or was_new) else None
    listed = tuple(that_fit(tuple(jobs.values()), MAX_PAGE_CHARS))
    # Without a word of the site, their number is known at the end of the list.
    total = max(first.said, len(jobs) if following is None else 0)
    is_whole = following is None and len(listed) == total and not first.goes_on
    return ReadJobs(listed, total if total > len(listed) else 0, is_whole)


# LinkedIn shows a job on a page of its own, or next to the list that it was found in. The rest
# of such an address tells LinkedIn where and by whom it was found.
_LINKEDIN_JOB_RE = re.compile(
    r"^/(?:comm/)?jobs/"
    r"(?:view/(?:[^/?]*-)?(\d+)/?(?:\?|$)|[^?]*\?(?:.*&)?currentJobId=(\d+)(?:&|$))"
)


def _page_meant(url: httpx.URL) -> httpx.URL:
    """The page of the job that a link to LinkedIn shows; any other address stays as it is."""
    found = _LINKEDIN_JOB_RE.search(url.raw_path.decode("ascii"))
    if not found or not re.search(r"(?:^|\.)linkedin\.com$", url.host):
        return url
    return httpx.URL(f"https://www.linkedin.com/jobs/view/{found[1] or found[2]}/")


def _read(link: str, find: FindAddresses, transport: httpx.BaseTransport | None) -> ReadPage:
    if len(link) > MAX_LINK_CHARS:
        raise UnreadablePageError(TOO_LONG)
    if re.search(r"\s", link):
        raise UnreadablePageError(NO_LINK)
    asked = httpx.URL(link)
    url = _page_meant(asked)
    started = time.monotonic()
    content = _content_at(url, started + MAX_SECONDS, find=find, transport=transport)
    jobs, text = None, content.text
    first = content.listed
    if first:
        ends_at = started + MAX_LIST_SECONDS

        def read_part(address: str) -> ListPart | None:
            part = _content_at(httpx.URL(address), ends_at, first, find=find, transport=transport)
            return part.listed

        jobs = _all_jobs(first, read_part)
        text = f"{list_text(jobs.listed)}\n\n{text}"
    # Without characters that the database cannot store.
    text = check_text(text, len(text)).strip()
    if not text:
        raise UnreadablePageError(NO_TEXT)
    return ReadPage(
        url=link,
        title=check_line(content.title, len(content.title))[:MAX_TITLE_CHARS].strip(),
        text=text[:MAX_PAGE_CHARS].strip(),
        # A list says itself how much of it is there.
        is_cut=len(text) > MAX_PAGE_CHARS and jobs is None,
        read_at="" if url.path.strip("/") == asked.path.strip("/") else str(url),
        jobs=jobs,
    )


def read_page(
    link: str,
    *,
    find: FindAddresses | None = None,
    transport: httpx.BaseTransport | None = None,
) -> ReadPage:
    """
    The page at `link`, or an `UnreadablePageError` that says why not. It ends when nobody waits
    for it any more (`run_for_page`).
    """
    try:
        return _read(link, find or find_addresses, transport)
    except httpx.InvalidURL as exc:
        raise UnreadablePageError(NO_LINK) from exc
    except TIMEOUTS as exc:
        raise UnreadablePageError(TOO_SLOW) from exc
    except NETWORK_ERRORS as exc:
        raise UnreadablePageError(NOT_REACHED) from exc
    except httpx.HTTPError as exc:
        raise UnreadablePageError(SITE_FAILED) from exc
