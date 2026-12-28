"""The invented website of `npm run check:app`: the pages that a pasted link can lead to."""

from __future__ import annotations

from typing import Final

import httpx

SITE: Final = "pages.invalid"
# An address of the public internet that belongs to nobody, so that the app accepts it.
ADDRESS: Final = "3ffe::1"
# The app knows how this site shows a job next to a list. Here it is as invented as the other.
LINKEDIN: Final = "www.linkedin.com"
LINKEDIN_ADDRESS: Final = "3ffe::2"


def _page(title: str, text: str) -> str:
    """A page with a script and a menu, which are not part of its text."""
    return (
        f"<html><head><title>{title}</title><script>let menu = 1;</script></head>"
        f"<body><nav>Home</nav><h1>{title}</h1><p>{text}</p></body></html>"
    )


_PAGES: Final = {
    "/jobs/simulation-intern": _page(
        "TEST Simulation Intern",
        "You will build simulators in Python and C++ at a company that exists only here. "
        "You will write tests, measure how exact your results are, and present them to the team "
        "every second week. You are studying computer science or mathematics. The internship "
        "lasts 6 months, and its start date is flexible. Reference TEST-0815.",
    ),
    "/rocket": _page(
        "TEST Rocket Simulator",
        "A small team of students simulated a launch in Python. The rocket has one engine and "
        "two stages, and the simulation follows its height, its speed and its fuel from the "
        "ground to the end of the flight. The team compared the results with those of a model "
        "rocket on a field.",
    ),
    "/login": _page("Sign in", '<input type="password">'),
    "/jobs/view/42/": _page(
        "TEST Simulation Intern",
        "You will build simulators in Python and C++ at a company that exists only here. "
        "This is the page of the job itself, without the list that it was found in. The team is "
        "small, everybody works on the same simulator, and the internship lasts 6 months. You "
        "are studying computer science or mathematics.",
    ),
}
# Only members see it.
_MEMBERS: Final = "/jobs/for-members"


# Which pages the app asked for, and what it said about itself.
visits: list[dict[str, object]] = []


def answer_visit(request: httpx.Request) -> httpx.Response:
    """What the site says to one request. It would like to know its visitor again."""
    path = request.url.path
    visits.append({"path": path, "headers": dict(request.headers)})
    if path == _MEMBERS:
        return httpx.Response(302, headers={"Location": "/login"})
    if path not in _PAGES:
        return httpx.Response(404, html="<h1>Nothing here</h1>")
    return httpx.Response(200, html=_PAGES[path], headers={"Set-Cookie": "visitor=1"})
