"""
Networking Handout context helpers: SSRF-hardened public event/company URL fetching.
"""

from __future__ import annotations

import ipaddress
import logging
import re
import socket
from collections.abc import Callable, Sequence
from html.parser import HTMLParser
from urllib.parse import urlparse

import httpx

from src.utils.attached_files import read_pdf_text

logger = logging.getLogger(__name__)

MAX_URL_FETCH_BYTES = 512 * 1024  # 512 KiB per URL
MAX_URL_REDIRECTS = 5
MAX_URL_EXCERPT_CHARS = 2_400
MAX_EVENT_URLS = 5

_BLOCKED_HOST_SUFFIXES: tuple[str, ...] = (".local", ".internal", ".localhost")
# Says nothing about who is looking the page up.
_USER_AGENT = "Mozilla/5.0 (compatible; CareerArchitect)"
_WHITESPACE_RE = re.compile(r"[ \t]+")
_BLANK_LINES_RE = re.compile(r"\n{3,}")
_EMBEDDED_URL_RE = re.compile(r"(?:https?://|www\.)[^\s<>'\"()]+", re.IGNORECASE)
_TRAILING_URL_PUNCT = ".,;:!?)>]}\"'"


class _ReadableTextExtractor(HTMLParser):
    """Minimal stdlib HTML-to-text parser ignoring scripts, styles, and SVGs."""

    _SKIP_TAGS: frozenset[str] = frozenset(
        {"script", "style", "noscript", "svg", "template", "head"}
    )
    _BLOCK_TAGS: frozenset[str] = frozenset(
        {"p", "div", "section", "article", "li", "br", "h1", "h2", "h3", "h4", "tr"}
    )

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self._skip_depth = 0
        self._parts: list[str] = []

    def handle_starttag(
        self, tag: str, attrs: list[tuple[str, str | None]]
    ) -> None:
        _ = attrs
        lower = tag.lower()
        if lower in self._SKIP_TAGS:
            self._skip_depth += 1
        elif self._skip_depth == 0 and lower in self._BLOCK_TAGS:
            self._parts.append("\n")

    def handle_endtag(self, tag: str) -> None:
        lower = tag.lower()
        if lower in self._SKIP_TAGS and self._skip_depth > 0:
            self._skip_depth -= 1
        elif self._skip_depth == 0 and lower in self._BLOCK_TAGS:
            self._parts.append("\n")

    def handle_data(self, data: str) -> None:
        if self._skip_depth == 0 and data:
            self._parts.append(data)

    def get_text(self) -> str:
        """Return normalized readable text collected from HTML."""
        raw = "".join(self._parts)
        lines = [_WHITESPACE_RE.sub(" ", line).strip() for line in raw.splitlines()]
        joined = "\n".join(lines)
        return _BLANK_LINES_RE.sub("\n\n", joined).strip()


def html_to_readable_text(html: str) -> str:
    """Convert raw HTML into clean, readable plain text."""
    parser = _ReadableTextExtractor()
    parser.feed(html)
    parser.close()
    return parser.get_text()


def _default_resolve_ips(hostname: str) -> list[str]:
    ips: list[str] = []
    for info in socket.getaddrinfo(hostname, None, type=socket.SOCK_STREAM):
        addr = info[4][0]
        if isinstance(addr, str) and addr not in ips:
            ips.append(addr)
    return ips


def _is_public_ip(raw_ip: str) -> bool:
    try:
        ip_obj = ipaddress.ip_address(raw_ip)
    except ValueError:
        return False
    # "::ffff:127.0.0.1" is this computer too.
    ip_obj = getattr(ip_obj, "ipv4_mapped", None) or ip_obj
    return ip_obj.is_global and not ip_obj.is_multicast


def _validate_url_syntax(url: str) -> tuple[str | None, str]:
    """Validate URL characters, scheme, credentials, and return normalized hostname."""
    cleaned = (url or "").strip()
    if not cleaned or any(ch in cleaned for ch in ("\r", "\n", "\0")):
        return (None, "URL is empty or contains invalid characters.")

    parsed = urlparse(cleaned)
    if parsed.scheme not in {"http", "https"}:
        return (None, "Only http:// and https:// URLs are allowed.")
    if parsed.username or parsed.password:
        return (None, "URLs containing embedded credentials are not allowed.")

    host = (parsed.hostname or "").strip().lower()
    if not host or host == "localhost" or host.endswith(_BLOCKED_HOST_SUFFIXES):
        return (None, "Local or internal hostnames are not allowed.")
    return (host, "")


def is_safe_public_url(
    url: str,
    *,
    resolve_ips: Callable[[str], list[str]] | None = None,
) -> tuple[bool, str]:
    """
    Validate that a user-supplied URL uses HTTP(S) and resolves strictly to public
    routable IP addresses (preventing SSRF against localhost or LAN services).
    """
    host, syntax_error = _validate_url_syntax(url)
    if host is None:
        return (False, syntax_error)

    try:
        ipaddress.ip_address(host)
        return (
            (True, "")
            if _is_public_ip(host)
            else (False, "Non-public IP addresses are not allowed.")
        )
    except ValueError:
        pass

    resolver = resolve_ips or _default_resolve_ips
    try:
        resolved = resolver(host)
    except OSError:
        return (False, f"Unable to resolve hostname '{host}'.")

    if not resolved:
        return (False, f"Hostname '{host}' did not resolve to any address.")
    if not all(_is_public_ip(ip) for ip in resolved):
        return (False, f"Hostname '{host}' resolved to a non-public IP address.")
    return (True, "")


def extract_urls_from_text(text: str) -> list[str]:
    """
    Extract explicit `http://`, `https://`, and `www.` URLs embedded inside
    freeform networking notes or context text without matching tech tokens or
    filenames (e.g. `Node.js`, `brochure.pdf`).
    """
    if not text:
        return []
    raw_matches = [
        match.group(0).rstrip(_TRAILING_URL_PUNCT)
        for match in _EMBEDDED_URL_RE.finditer(text)
    ]
    return normalize_event_urls(raw_matches)


def normalize_event_urls(urls: Sequence[str]) -> list[str]:
    """Deduplicate and cap event/company reference URLs."""
    normalized: list[str] = []
    seen: set[str] = set()
    for raw in urls:
        candidate = raw.strip()
        if not candidate:
            continue
        if not candidate.lower().startswith(("http://", "https://")):
            candidate = f"https://{candidate}"
        if candidate not in seen:
            seen.add(candidate)
            normalized.append(candidate)
            if len(normalized) >= MAX_EVENT_URLS:
                break
    return normalized


def _get_public_page(
    client: httpx.Client,
    url: str,
    *,
    resolve_ips: Callable[[str], list[str]] | None,
) -> tuple[httpx.Response, bytes] | None:
    """
    The page at `url` and its first bytes, checking every redirect *before*
    following it: a public address may point at a service of this computer.
    """
    headers = {
        "User-Agent": _USER_AGENT,
        "Accept": "text/html,application/pdf,text/plain;q=0.9,*/*;q=0.5",
    }
    current = url
    for _ in range(MAX_URL_REDIRECTS + 1):
        safe, reason = is_safe_public_url(current, resolve_ips=resolve_ips)
        if not safe:
            logger.warning("Skipping disallowed event URL '%s': %s", current, reason)
            return None
        with client.stream("GET", current, headers=headers, follow_redirects=False) as response:
            if response.is_redirect:
                current = str(response.url.join(response.headers["location"]))
                continue
            if response.status_code != 200:
                return None
            content = bytearray()
            for chunk in response.iter_bytes():
                content += chunk
                if len(content) >= MAX_URL_FETCH_BYTES:
                    break
            return response, bytes(content[:MAX_URL_FETCH_BYTES])
    return None


def fetch_event_urls_context(
    urls: Sequence[str],
    *,
    http_client: httpx.Client | None = None,
    resolve_ips: Callable[[str], list[str]] | None = None,
    timeout: float = 8.0,
) -> tuple[str, tuple[str, ...]]:
    """
    Safely fetch public event, booth, or company career URLs and extract concise
    readable excerpts for Networking Handout role discovery.
    """
    candidates = normalize_event_urls(urls)
    if not candidates:
        return ("", ())

    excerpts: list[str] = []
    fetched: list[str] = []
    for url in candidates:
        try:
            if http_client is not None:
                page = _get_public_page(http_client, url, resolve_ips=resolve_ips)
            else:
                with httpx.Client(timeout=timeout) as client:
                    page = _get_public_page(client, url, resolve_ips=resolve_ips)
            if page is None:
                continue
            response, raw_content = page
            content_type = (response.headers.get("content-type") or "").lower()
            if "application/pdf" in content_type or raw_content.startswith(b"%PDF-"):
                extracted = read_pdf_text(raw_content)
            elif "text/plain" in content_type or "text/markdown" in content_type:
                extracted = raw_content.decode("utf-8", errors="replace").strip()
            else:
                extracted = html_to_readable_text(
                    raw_content.decode("utf-8", errors="replace")
                )

            if extracted:
                snippet = extracted[:MAX_URL_EXCERPT_CHARS].strip()
                final_url = str(response.url)
                excerpts.append(f"[Source URL: {final_url}]\n{snippet}")
                fetched.append(final_url)
        except Exception as exc:  # noqa: BLE001  # pylint: disable=broad-exception-caught
            logger.debug("Unable to fetch event URL '%s': %s", url, exc)

    return ("\n\n".join(excerpts), tuple(fetched))


def assemble_networking_job_description(
    *,
    base_jd: str,
    event_name: str = "",
    event_urls: Sequence[str] = (),
    extract_embedded_urls: bool = False,
    http_client: httpx.Client | None = None,
    resolve_ips: Callable[[str], list[str]] | None = None,
) -> str:
    """
    Combine optional event name, safely fetched public event/company URL excerpts
    (from explicit `event_urls` and, when enabled, URLs pasted inside `base_jd`),
    and user notes into a structured context string for research and Stage 1.
    """
    cleaned_event = (event_name or "").strip()
    combined_urls: list[str] = list(event_urls)
    if extract_embedded_urls and base_jd:
        combined_urls.extend(extract_urls_from_text(base_jd))
    cleaned_urls = normalize_event_urls(combined_urls)
    cleaned_jd = (base_jd or "").strip()

    if not cleaned_event and not cleaned_urls:
        return base_jd

    header_lines: list[str] = ["[Networking Event Context]"]
    if cleaned_event:
        header_lines.append(f"- Event / Occasion: {cleaned_event}")
    if cleaned_urls:
        header_lines.append(f"- Reference URLs: {', '.join(cleaned_urls)}")

    url_context, _ = fetch_event_urls_context(
        cleaned_urls, http_client=http_client, resolve_ips=resolve_ips
    )

    sections = ["\n".join(header_lines)]
    if url_context:
        sections.append(url_context)
    if cleaned_jd:
        sections.append(cleaned_jd)
    return "\n\n".join(sections)
