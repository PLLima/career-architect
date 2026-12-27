"""
Networking Handout context: the event, and what the pages linked in the notes say.
"""

from __future__ import annotations

import logging
import re
from collections.abc import Sequence

from src.utils.page_reader import UnreadablePageError, read_page

logger = logging.getLogger(__name__)

MAX_URL_EXCERPT_CHARS = 2_400
MAX_EVENT_URLS = 5

_EMBEDDED_URL_RE = re.compile(r"(?:https?://|www\.)[^\s<>'\"()]+", re.IGNORECASE)
_TRAILING_URL_PUNCT = ".,;:!?)>]}\"'"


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


def fetch_event_urls_context(urls: Sequence[str]) -> str:
    """What the public event, booth, or company pages at `urls` say, in short excerpts."""
    excerpts: list[str] = []
    for url in normalize_event_urls(urls):
        try:
            page = read_page(url)
        except UnreadablePageError as exc:
            logger.info("An event page could not be read: %s", exc)
        else:
            excerpts.append(f"[Source URL: {url}]\n{page.text[:MAX_URL_EXCERPT_CHARS].strip()}")
    return "\n\n".join(excerpts)


def assemble_networking_job_description(
    *,
    base_jd: str,
    event_name: str = "",
    event_urls: Sequence[str] = (),
    extract_embedded_urls: bool = False,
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

    url_context = fetch_event_urls_context(cleaned_urls)

    sections = ["\n".join(header_lines)]
    if url_context:
        sections.append(url_context)
    if cleaned_jd:
        sections.append(cleaned_jd)
    return "\n\n".join(sections)
