"""
The invented lists of jobs that the Job Digest of `npm run check:app` reads: two employers at
job systems that give their list to programs, a page with a list, and one that is gone.
"""

from __future__ import annotations

import json
from html import escape
from typing import Final

import httpx

from src.utils.job_sources import MANY, Source

LEVER: Final = "api.lever.co"
# In the place of every list that the app comes with.
LISTS: Final = (
    Source(
        "trading", "TEST Trading", "https://job-boards.greenhouse.io/test-trading",
        sectors=("trading",), countries=("FR", "GB"), fields=("quant", "marketing"),
    ),
    Source(
        "robotics", "TEST Robotics", "https://jobs.lever.co/test-robotics", sectors=("ai",)
    ),
    Source("gone", "TEST Gone", "https://pages.invalid/not-there", sectors=("software",)),
    Source(
        "site", "TEST Internships", "https://pages.invalid/jobs", sectors=(MANY,),
        is_employer=False,
    ),
)  # fmt: skip
_TRADING: Final = "/v1/boards/test-trading/jobs"
_ROBOTICS: Final = "/v0/postings/test-robotics"
_TEXT: Final = (
    "You will test the strategies of a trading desk that exists only here. You write Python and "
    "C++, and you know statistics and probability. "
)


def _opening(  # pylint: disable=too-many-arguments
    number: int, title: str, place: str, *, kind: str = "Internship", more: str = ""
) -> dict[str, object]:
    """A job as this job system tells it, whose text is only on its own page."""
    return {
        "id": number,
        "title": title,
        "absolute_url": f"https://job-boards.greenhouse.io/test-trading/jobs/{number}",
        "company_name": "TEST Trading",
        "location": {"name": place},
        "first_published": f"2026-12-{number}T09:00:00-05:00",
        "metadata": [{"name": "Employment type", "value": kind}],
        "content": escape(f"<p>{_TEXT * 4}</p><p>{more}</p>"),
    }


_OPENINGS: Final = (
    _opening(
        11, "TEST Quantitative Research Intern", "Paris, France",
        more="The internship lasts 6 months.",
    ),
    _opening(
        12, "TEST Quantitative Trading Intern", "London, United Kingdom",
        more="You are pursuing a PhD in mathematics.",
    ),
    _opening(13, "TEST Marketing Intern", "Paris, France"),
    _opening(14, "TEST Senior Quantitative Researcher", "Paris, France", kind="Full-time"),
)
# It says neither what kind of work it is in a list of its own, nor in which country.
_POSTINGS: Final = (
    {
        "text": "TEST Quantitative Robotics Intern",
        "hostedUrl": "https://jobs.lever.co/test-robotics/1",
        "categories": {"commitment": "Internship", "team": "Research"},
        "createdAt": 1_797_000_000_000,
        "descriptionPlain": _TEXT * 4,
    },
)


def answer_for_trading(path: str) -> httpx.Response | None:
    """The list of the first employer, or one of its jobs."""
    if path == _TRADING:
        listed = [{k: v for k, v in job.items() if k != "content"} for job in _OPENINGS]
        return httpx.Response(200, json={"jobs": listed, "meta": {"total": len(listed)}})
    job = next((job for job in _OPENINGS if path == f"{_TRADING}/{job['id']}"), None)
    return httpx.Response(200, json=job) if job else None


def answer_for_robotics(request: httpx.Request) -> httpx.Response:
    """The list of the second employer, with the text of every job in it."""
    path = request.url.path
    if path == "/robots.txt":
        return httpx.Response(200, text="User-agent: *\nDisallow:\n")
    if path != _ROBOTICS:
        return httpx.Response(404, json={"ok": False})
    return httpx.Response(200, content=json.dumps(_POSTINGS))
