"""Sites that are invented, for the tests of whatever reads lists of jobs."""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

import httpx

from src.utils.job_harvest import JobReader, Pace
from src.utils.site_answers import Network

PUBLIC = "93.184.216.34"


def _kind_of(address: str, text: str) -> str:
    if address.endswith("robots.txt"):
        return "text/plain"
    return "application/rss+xml" if text.lstrip().startswith("<?xml") else "text/html"


def reader_for(
    sites: Mapping[str, Any], asked: list[str] | None = None, pace: Pace | None = None
) -> JobReader:
    """
    A reader for invented sites: by address, an answer, the number of a problem, or the address
    that the site leads to, as `-> https://...`. What is sent to a site follows its address in
    `sites` and in `asked`, behind a space.
    """

    def answer(request: httpx.Request) -> httpx.Response:
        address = f"https://{request.headers['Host']}{request.url.raw_path.decode()}"
        question = " ".join(filter(None, (address, request.content.decode())))
        if asked is not None:
            asked.append(question)
        held = sites.get(question, 404)
        if isinstance(held, int):
            return httpx.Response(held)
        if isinstance(held, str) and held.startswith("-> "):
            return httpx.Response(302, headers={"location": held.removeprefix("-> ")})
        if isinstance(held, str):
            headers = {"content-type": _kind_of(address, held)}
            return httpx.Response(200, text=held, headers=headers)
        return httpx.Response(200, json=held)

    network = Network(lambda _host: [PUBLIC], httpx.MockTransport(answer))
    return JobReader(network, pace or Pace(wait=lambda _seconds: None))
