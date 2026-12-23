"""
Where a drafted link comes from. A model can write a link that looks right and leads
nowhere, or to somebody else, so an entry only gets one that the candidate's own text or
profile already names. The rest is left out and shown, for the candidate to decide.
"""

from __future__ import annotations

import re
from collections.abc import Mapping
from typing import Any

from src.api.profile_schemas import LINK_FIELDS, ProfileSectionName
from src.db.entry_similarity import normalize_link
from src.utils.contact_checks import HOST_PATTERN, MAX_LINK_CHARS, check_link

_LINK_IN_TEXT_RE = re.compile(
    rf"(?<![\w.-])(?:https?://)?{HOST_PATTERN}(?::\d{{1,5}})?(?:[/?#][^\s\"<>\\^`{{|}}]*)?",
    re.IGNORECASE,
)
# Sites that host everybody's pages: their start page says nothing about anyone.
SHARED_HOST_RE = re.compile(
    r"(?:^|\.)(?:github\.com|githubusercontent\.com|shields\.io|linkedin\.com|npmjs\.com|"
    r"pypi\.org|opensource\.org|choosealicense\.com|creativecommons\.org|localhost)$",
    re.IGNORECASE,
)
# What follows a link in a sentence or in Markdown.
_AFTER_LINK = ".,;:!?*_'\")]"


def _links_in(text: str) -> list[str]:
    """
    The links written in `text`. A sentence or Markdown may go on right behind one, and a
    link may itself end in a bracket, so each possible ending counts.
    """
    links: list[str] = []
    for match in _LINK_IN_TEXT_RE.finditer(text):
        for link in match.group(0).split("]("):
            links.append(link)
            while links[-1] and links[-1][-1] in _AFTER_LINK:
                links.append(links[-1][:-1])
    return links


def _stored_links(profile: Mapping[str, Any]) -> list[str]:
    contact = profile.get("contact")
    links = list(contact.values()) if isinstance(contact, Mapping) else []
    for section, field in LINK_FIELDS.items():
        entries = profile.get(section)
        for entry in entries if isinstance(entries, list) else []:
            if isinstance(entry, Mapping):
                links.append(entry.get(field))
    return [link for link in links if isinstance(link, str)]


def _comparable(link: str) -> str:
    return normalize_link(link).removesuffix(".git")


def _without_query(link: str) -> str:
    return re.split(r"[?#]", link, maxsplit=1)[0].rstrip("/")


def _site(link: str) -> str:
    return re.split(r"[/:?#]", link, maxsplit=1)[0]


class KnownLinks:
    """The links that the input or the stored profile names."""

    def __init__(self, text: str = "", profile: Mapping[str, Any] | None = None) -> None:
        written = [*_links_in(text), *_stored_links(profile or {})]
        links = {_comparable(link) for link in written}
        # The start page of an organization's site is no guess, unlike that of a site
        # which hosts everybody's pages.
        sites = {site for site in map(_site, links) if not SHARED_HOST_RE.search(site)}
        self._links = links | {_without_query(link) for link in links} | sites

    def __contains__(self, link: object) -> bool:
        return isinstance(link, str) and _comparable(link) in self._links


def with_known_link(
    section: ProfileSectionName,
    item: Mapping[str, Any],
    known: KnownLinks,
    stored: Mapping[str, Any] | None = None,
) -> tuple[dict[str, Any], str]:
    """
    The drafted `item` with a link that can be trusted: its own when it is known, else the
    one of the `stored` entry it changes, else none. Also the link that was left out.
    """
    checked = dict(item)
    field = LINK_FIELDS.get(section)
    drafted = str(checked.get(field) or "").strip() if field else ""
    if not field or not drafted:
        return checked, ""
    try:
        link = check_link(drafted)
    except ValueError:
        link = ""
    if link and link in known:
        return {**checked, field: link}, ""
    before = (stored or {}).get(field)
    try:
        kept = check_link(before) if isinstance(before, str) else ""
    except ValueError:
        kept = ""
    return {**checked, field: kept}, link or drafted[:MAX_LINK_CHARS]
