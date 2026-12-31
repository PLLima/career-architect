"""
Reads the feeds in which job systems give all jobs of an employer to other programs, with their
texts: Teamtailor (RSS), Recruitee and Personio (XML of their own).

A feed comes from the internet. One that declares entities of its own is refused, because these
can grow without end, and none is looked up anywhere else.
"""

from __future__ import annotations

import html
import re
from collections.abc import Iterator
from typing import Final
from xml.etree import ElementTree as XML

from src.utils.open_jobs import OpenJob, day_of, joined, place_of, said
from src.utils.page_values import prose_of
from src.utils.site_answers import Answer

_DECLARES = re.compile(rb"<!(?:DOCTYPE|ENTITY)", re.IGNORECASE)
# Characters that no XML may have, and some feeds do.
_FORBIDDEN = re.compile(rb"[\x00-\x08\x0b\x0c\x0e-\x1f]")
_WORKPLACES: Final = ("remote", "hybrid", "on-site")


def feed_in(answer: Answer) -> XML.Element | None:
    """The feed in an answer; None when it is something else, or not safe to read."""
    # Some begin with an empty line, which the rules forbid.
    source = _FORBIDDEN.sub(b"", answer.content).lstrip(b"\xef\xbb\xbf \t\r\n")
    if not source.startswith(b"<") or _DECLARES.search(source):
        return None
    try:
        return XML.fromstring(source)
    except (XML.ParseError, LookupError, ValueError):
        return None


def _name_of(element: XML.Element) -> str:
    """The name of a part without the address of its vocabulary."""
    return element.tag.rpartition("}")[2] if isinstance(element.tag, str) else ""


def parts_in(element: XML.Element, name: str) -> Iterator[XML.Element]:
    """Every part of this name inside of another one, however deep."""
    return (part for part in element.iter() if _name_of(part) == name and part is not element)


def text_in(element: XML.Element, *path: str) -> str:
    """What the part right inside of another one says, which `path` leads to."""
    held = element
    for name in path:
        inside = next((part for part in held if _name_of(part) == name), None)
        if inside is None:
            return ""
        held = inside
    return (held.text or "").strip()


def teamtailor_jobs(feed: XML.Element) -> list[OpenJob] | None:
    """All jobs of an employer at Teamtailor, with their texts."""
    if _name_of(feed) != "rss":
        return None
    return [
        OpenJob(
            title=said(html.unescape(text_in(item, "title"))),
            url=text_in(item, "link"),
            company=said(html.unescape(text_in(feed, "channel", "title"))),
            places=tuple(
                filter(
                    None,
                    (
                        place_of(text_in(at, "city") or text_in(at, "name"), text_in(at, "country"))
                        for at in parts_in(item, "location")
                    ),
                )
            ),
            workplace=text_in(item, "remoteStatus").replace("none", ""),
            department=joined(text_in(item, "department"), text_in(item, "role")),
            posted_at=day_of(text_in(item, "pubDate")),
            text=prose_of(text_in(item, "description")),
        )
        for item in parts_in(feed, "item")
    ]


def _plain(text: str) -> str:
    """A name that a feed has masked once more than it has to."""
    return said(html.unescape(html.unescape(text)))


def recruitee_jobs(feed: XML.Element) -> list[OpenJob] | None:
    """All jobs of an employer at Recruitee, with their texts."""
    offers = next(parts_in(feed, "offers"), None)
    if offers is None:
        return None
    jobs = []
    for offer in offers:
        texts = (text_in(offer, name) for name in ("description", "requirements"))
        there = [
            place_of(*(_plain(text_in(at, name)) for name in ("city", "state", "country")))
            for locations in parts_in(offer, "locations")
            for at in locations
        ]
        alone = place_of(*(_plain(text_in(offer, n)) for n in ("city", "state-name", "country")))
        jobs.append(
            OpenJob(
                title=_plain(text_in(offer, "title")),
                url=text_in(offer, "careers-url"),
                company=_plain(text_in(offer, "company-name")),
                places=tuple(filter(None, there)) or (alone,),
                workplace=next((w for w in _WORKPLACES if text_in(offer, w) == "true"), ""),
                # "fulltime_fixed_term"
                contract=joined(
                    *(
                        text_in(offer, name).replace("_", " ")
                        for name in ("employment-type-code", "experience-code")
                    )
                ),
                department=_plain(text_in(offer, "department")),
                posted_at=day_of(text_in(offer, "published-at")),
                closes_at=day_of(text_in(offer, "close-at")),
                text="\n\n".join(filter(None, (prose_of(html.unescape(text)) for text in texts))),
            )
        )
    return jobs


def personio_jobs(feed: XML.Element, site: str) -> list[OpenJob] | None:
    """All jobs of an employer at Personio, with their texts. Their pages are at `site`."""
    if _name_of(feed) != "workzag-jobs":
        return None
    jobs = []
    for position in parts_in(feed, "position"):
        texts = (
            f"{said(text_in(part, 'name'))}\n{prose_of(text_in(part, 'value'))}"
            for part in parts_in(position, "jobDescription")
        )
        # The first one, and those of `additionalOffices`.
        offices = (said(office.text) for office in parts_in(position, "office"))
        jobs.append(
            OpenJob(
                title=said(text_in(position, "name")),
                url=text_in(position, "applyUrl") or f"{site}/job/{text_in(position, 'id')}",
                company=said(text_in(position, "subcompany")),
                places=tuple(filter(None, offices)),
                contract=joined(
                    *(
                        said(text_in(position, name).replace("_", " "))
                        for name in ("employmentType", "seniority", "schedule")
                    )
                ),
                department=joined(
                    said(text_in(position, "department")),
                    said(text_in(position, "recruitingCategory")),
                ),
                posted_at=day_of(text_in(position, "createdAt")),
                text="\n\n".join(texts),
            )
        )
    return jobs
