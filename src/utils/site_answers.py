"""
Asks a site of the public internet for one thing: a page, a PDF, or data.

An address can lead anywhere, also to this computer or its network, so:
- the name of a site is looked up once, and the connection goes to the address that was checked;
- a redirect is checked like the address itself, before it is followed;
- size and time are limited, and the site learns nothing about the person: a request has no
  cookies, no referrer and no name.
"""

from __future__ import annotations

import ipaddress
import re
import socket
import time
from collections.abc import Callable, Iterable, Iterator, Mapping, Sequence
from contextlib import contextmanager
from dataclasses import dataclass

import httpx

from src.utils.attached_files import MAX_UPLOAD_BYTES
from src.utils.connection_errors import (
    CONNECT_ERRORS,
    CONNECT_TIMEOUTS,
    NETWORK_ERRORS,
    TIMEOUTS,
)
from src.utils.running_work import raise_if_stopped

MAX_PAGE_BYTES = MAX_UPLOAD_BYTES
MAX_REDIRECTS = 5
_CONNECT_SECONDS = 5.0

_HEADERS = {
    # Says nothing about who is looking the page up.
    "User-Agent": "Mozilla/5.0 (compatible; CareerArchitect)",
    "Accept-Encoding": "gzip, deflate",
}
# What a site can be asked for, in the words of a request.
PAGE = "text/html,application/pdf,text/plain;q=0.9,*/*;q=0.5"
DATA = "application/json,text/plain;q=0.9,*/*;q=0.5"
PLAIN_TEXT = "text/plain,*/*;q=0.5"
FEED = "application/rss+xml,application/atom+xml,application/xml,text/xml;q=0.9,*/*;q=0.5"
_WEB_PORTS = frozenset({None, 80, 443})
_LOCAL_NAMES = (".localhost", ".local", ".internal")
# IPv6 addresses outside of the first range are not on the public internet, except for those of
# the second, which stand for an IPv4 address.
_PUBLIC_IPV6 = ipaddress.IPv6Network("2000::/3")
_IPV4_AS_IPV6 = ipaddress.IPv6Network("64:ff9b::/96")

PASTE = "paste the text or a screenshot"
NO_LINK = "This is not a complete link to a web page: check it, or paste the text instead."
NOT_PUBLIC = (
    "This address is not on the public internet, so the app does not open it: "
    f"{PASTE} instead."
)
NOT_FOUND = (
    "No site was found at this address: check the link and your internet connection, "
    "or paste the text instead."
)
NOT_REACHED = f"The site could not be reached: try again later, or {PASTE}."
TOO_SLOW = f"The site takes too long to answer: try again later, or {PASTE}."
SITE_FAILED = f"The site could not show this page: try again later, or {PASTE}."
LOGIN = f"This page asks for a login: open it in your browser, and {PASTE}."
BROWSER_ONLY = f"The site shows this page only in a browser: open it there, and {PASTE}."
GONE = "This page no longer exists: if you still have its text or a screenshot, paste that instead."
TOO_LARGE = "This page is larger than 10 MB, so it was not read: paste the part you need."
NO_PAGE = (
    "This link leads to a file that is not a page, such as a picture: attach the file, "
    "or paste its text."
)
TOO_OFTEN = f"The site asks for a pause: try again in a few minutes, or {PASTE}."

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
HTML_TYPES = frozenset({"", "text/html", "application/xhtml+xml"})
PDF_TYPES = frozenset({"application/pdf", "application/x-pdf", "application/octet-stream"})
_DATA_TYPES = frozenset({"application/json", "application/problem+json", "application/xml"})
_FEED_TYPES = frozenset(
    {"application/xml", "application/rss+xml", "application/atom+xml", "application/rdf+xml"}
)
# What an answer can be, besides a page, by what was asked for.
_ALSO: Mapping[str, frozenset[str]] = {DATA: _DATA_TYPES, FEED: _FEED_TYPES}
_CHARSET_RE = re.compile(rb"<meta[^>]+charset\s*=\s*[\"']?\s*([\w-]+)", re.IGNORECASE)

type FindAddresses = Callable[[str], Sequence[str]]


class UnreadablePageError(ValueError):
    """Why a page could not be read and what to do instead, in words for the person."""

    def __init__(self, reason: str, status: int = 0) -> None:
        super().__init__(reason)
        # What the site answered, such as 404; 0 when it did not come to that.
        self.status = status


@dataclass(frozen=True)
class Answer:
    """What a site answered."""

    # Where the redirects led.
    url: str
    # Such as `text/html`, in small letters; empty when the site does not say.
    kind: str
    content: bytes
    charset: str | None = None

    @property
    def text(self) -> str:
        """The content in the character set that the site or the page names."""
        named = _CHARSET_RE.search(self.content[:2_048])
        for encoding in (self.charset, named and named[1].decode("ascii")):
            try:
                if encoding:
                    # Browsers read the first as the second, which has more characters.
                    is_latin = encoding.lower() in {"iso-8859-1", "latin-1", "latin1"}
                    return self.content.decode("cp1252" if is_latin else encoding, "replace")
            except (LookupError, UnicodeError):
                continue
        try:
            return self.content.decode("utf-8")
        except UnicodeDecodeError:
            return self.content.decode("cp1252", "replace")


def find_addresses(host: str) -> list[str]:
    """Look the name of a site up."""
    found = socket.getaddrinfo(host, None, type=socket.SOCK_STREAM)
    return list(dict.fromkeys(str(address[0]) for *_, address in found))


@dataclass(frozen=True)
class Network:
    """How a site is found and reached. A test puts invented sites in the place of real ones."""

    find: FindAddresses | None = None
    transport: httpx.BaseTransport | None = None
    # Called with the name of a site before each request to it, to wait for its turn.
    before: Callable[[str], None] | None = None
    # Called with the address at another site to which a site leads, before it is asked for.
    may_go: Callable[[str], None] | None = None
    # How much of an answer is read. The list of a large employer has the text of every job.
    max_bytes: int = MAX_PAGE_BYTES
    # How long a site may say nothing. Some write the list of all their jobs only when it is
    # asked for.
    patience: float = 8.0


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
    url: httpx.URL, network: Network, headers: Mapping[str, str], sends: str
) -> Iterator[httpx.Response]:
    """
    What the site answers, asked for at an address that was checked. The site still hears its
    own name, and has to prove that it is the one of that name.
    """
    find = network.find or find_addresses
    problem: Exception = UnreadablePageError(NOT_REACHED)
    # A new client each time, so that no cookie or connection goes from one site to the next. It
    # connects by itself: a proxy would look the name up again.
    limits = httpx.Timeout(network.patience, connect=_CONNECT_SECONDS)
    with httpx.Client(transport=network.transport, timeout=limits, trust_env=False) as client:
        for address in _public_addresses(url, find):
            raise_if_stopped()
            request = client.build_request(
                "POST" if sends else "GET",
                url.copy_with(host=address),
                content=sends or None,
                headers={**_HEADERS, **headers, "Host": url.netloc.decode("ascii")},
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


def _content_of(response: httpx.Response, ends_at: float, most: int) -> bytes:
    """All of an answer, unless it is too much or takes too long."""
    content = bytearray()
    for chunk in response.iter_bytes():
        raise_if_stopped()
        content += chunk
        if len(content) > most:
            raise UnreadablePageError(TOO_LARGE)
        if time.monotonic() > ends_at:
            raise UnreadablePageError(TOO_SLOW)
    return bytes(content)


def _follow(
    url: httpx.URL, ends_at: float, network: Network, headers: dict[str, str], sends: str
) -> Answer:
    wanted = headers["Accept"]
    if sends:
        headers["Content-Type"] = "application/json"
    kinds = HTML_TYPES | PDF_TYPES | _ALSO.get(wanted, frozenset())
    for _ in range(MAX_REDIRECTS + 1):
        if time.monotonic() > ends_at:
            raise UnreadablePageError(TOO_SLOW)
        if network.before:
            network.before(url.host)
        with _answer_of(url, network, headers, sends) as answer:
            if answer.has_redirect_location:
                if wanted == DATA:
                    # Data is where it was asked for. Anywhere else is a page that says no.
                    raise UnreadablePageError(SITE_FAILED, answer.status_code)
                here, url = url, url.join(answer.headers["location"])
                if _LOGIN_ADDRESS_RE.search(f"{url.host}{url.path}"):
                    raise UnreadablePageError(LOGIN)
                if network.may_go and url.host != here.host:
                    network.may_go(str(url))
                continue
            if not answer.is_success:
                status = answer.status_code
                raise UnreadablePageError(_STATUS_PROBLEMS.get(status, SITE_FAILED), status)
            kind = answer.headers.get("content-type", "").partition(";")[0].strip().lower()
            if not (kind.startswith("text/") or kind in kinds):
                raise UnreadablePageError(NO_PAGE)
            content = _content_of(answer, ends_at, network.max_bytes)
        return Answer(str(url), kind, content, answer.charset_encoding)
    raise UnreadablePageError(SITE_FAILED)


def ask_site(
    address: str,
    ends_at: float,
    network: Network,
    *,
    wanted: str = PAGE,
    sends: str = "",
    headers: Iterable[tuple[str, str]] = (),
) -> Answer:
    """
    What is at `address`, or an `UnreadablePageError` that says why there is nothing to use.
    `ends_at` is the moment on the monotonic clock when it takes too long. `DATA` can be asked
    for with a question, which `sends` holds as JSON, and with what a site wants to know besides.
    """
    try:
        said = {**dict(headers), "Accept": wanted}
        return _follow(httpx.URL(address), ends_at, network, said, sends)
    except httpx.InvalidURL as exc:
        raise UnreadablePageError(NO_LINK) from exc
    except TIMEOUTS as exc:
        raise UnreadablePageError(TOO_SLOW) from exc
    except NETWORK_ERRORS as exc:
        raise UnreadablePageError(NOT_REACHED) from exc
    except httpx.HTTPError as exc:
        raise UnreadablePageError(SITE_FAILED) from exc
