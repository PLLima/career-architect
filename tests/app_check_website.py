"""The invented website of `npm run check:app`: the pages that a pasted link can lead to."""

from __future__ import annotations

import json
from collections.abc import Callable, Mapping
from typing import Final

import httpx

from tests.app_check_employers import LEVER, answer_for_robotics, answer_for_trading

SITE: Final = "pages.invalid"
# The app knows how this site shows a job next to a list. Here it is as invented as the other.
LINKEDIN: Final = "www.linkedin.com"
# An invented employer at a job system whose pages show nothing without a browser, and at one
# whose pages lead to a site of the employer.
JOB_SYSTEM: Final = "test-robotics.bamboohr.com"
BOARDS: Final = "job-boards.greenhouse.io"
BOARDS_INTERFACE: Final = "boards-api.greenhouse.io"
# The search of a job system through the jobs of all employers.
JOB_SEARCH: Final = "jobs.workable.com"


def _page(title: str, text: str) -> str:
    """A page with a script and a menu, which are not part of its text."""
    return (
        f"<html><head><title>{title}</title><script>let menu = 1;</script></head>"
        f"<body><nav>Home</nav><h1>{title}</h1><p>{text}</p></body></html>"
    )


# What tells a posting from a page about something else.
_CONTRACT: Final = "</p><h2>Contract type: Internship</h2><p>"


_POSTING: Final = {
    "@type": "JobPosting",
    "title": "TEST Control Intern",
    "hiringOrganization": {"name": "TEST Example Robotics"},
    "jobLocation": {"address": {"addressLocality": "Toulouse"}},
    "description": "<p>You will keep a robot upright that exists only here.</p>" * 20,
}
_CARDS: Final = "".join(
    f"<article><h2><a href='/offres/{number}'>TEST {title}</a></h2><p>Toulouse</p>"
    f"<a href='/offres/{number}'>Voir l'offre<span> : TEST {title}</span></a>"
    f"<a href='/garder/{number}'>Garder l'offre<span> : TEST {title}</span></a></article>"
    for number, title in enumerate(("Stage Robotique", "Stage Vision", "Stage Calcul"), 51)
)
_PAGES: Final = {
    "/jobs/simulation-intern": _page(
        "TEST Simulation Intern",
        "You will build simulators in Python and C++ at a company that exists only here. "
        "You will write tests, measure how exact your results are, and present them to the team "
        f"every second week. {_CONTRACT}You are studying computer science or mathematics. The "
        "internship lasts 6 months, and its start date is flexible. Reference TEST-0815.",
    ),
    "/rocket": _page(
        "TEST Rocket Simulator",
        "A small team of students simulated a launch in Python. The rocket has one engine and "
        "two stages, and the simulation follows its height, its speed and its fuel from the "
        "ground to the end of the flight. The team compared the results with those of a model "
        "rocket on a field.",
    ),
    "/students": _page(
        "TEST Internships at Example Robotics",
        "Every year, a few students join a team that exists only here. They choose a subject, "
        "get a mentor, and present their work at the end of the summer. Many of them come back "
        "after their studies. Our recruiters visit several schools and answer every question.",
    ),
    "/careers": _page(
        "TEST Careers at Example Robotics",
        "You will work with people who build robots that exist only here. We are a small team "
        "with a large workshop, and everybody can try an idea on a Friday afternoon. The first "
        "week is for looking around, and the second one for your first robot. "
        f"<a href='https://{JOB_SYSTEM}/careers'>Our open positions</a>",
    ),
    "/working-here": _page(
        "TEST Life at Example Robotics Careers",
        "You will find a workshop, a library and a kitchen that exist only here. Every team shows "
        "the others once a month what it has built, and everybody can ask how it was done. New "
        "people get a desk next to somebody who has been here for a while. "
        "<a href='/jobs'>See all openings</a>",
    ),
    # Its links repeat the titles, for people who hear the page.
    "/offres": f"<html><head><title>TEST Offres de stage</title></head>{_CARDS}</html>",
    "/login": _page("Sign in", '<input type="password">'),
    # Where the job system leads to. Only a browser shows something here.
    "/openings": "<html><body><script>start()</script></body></html>",
    # Its text is only there for search engines, and in a browser.
    "/jobs/in-a-browser": (
        f"<html><head><title>{_POSTING['title']}</title><script type='application/ld+json'>"
        f"{json.dumps(_POSTING)}</script></head><body><div id='app'></div></body></html>"
    ),
    "/jobs/view/42/": _page(
        "TEST Simulation Intern",
        "You will build simulators in Python and C++ at a company that exists only here. "
        "This is the page of the job itself, without the list that it was found in. The team is "
        "small, everybody works on the same simulator, and the internship lasts 6 months."
        f"{_CONTRACT}You are studying computer science or mathematics, and you have written a "
        "program that somebody else uses.",
    ),
}
# A list with a filter, in three parts.
_LIST: Final = "/jobs"
_LISTED: Final = tuple(
    f"TEST {kind} Intern {number}"
    for number in range(1, 4)
    for kind in ("Simulation", "Control Software", "Test Automation")
)
_JOBS_IN_A_PART: Final = 3
# Only members see it.
_MEMBERS: Final = "/jobs/for-members"


_OPENINGS: Final = {
    str(number): {
        "jobOpeningName": f"TEST {kind} Trainee",
        "departmentLabel": "Invented Research",
        "location": {"city": "Toulouse"},
    }
    for number, kind in ((41, "Gripper"), (42, "Balance"))
}


def answer_for_employer(request: httpx.Request) -> httpx.Response:
    """What the job system says: nothing in its pages, and everything to who asks it."""
    path = request.url.path
    visits.append({"path": request.url.raw_path.decode(), "headers": dict(request.headers)})
    if path == "/robots.txt":
        return httpx.Response(200, text="User-agent: *\nDisallow:\n")
    if path == "/careers/list":
        found = [{"id": number, **opening} for number, opening in _OPENINGS.items()]
        return httpx.Response(200, json={"meta": {"totalCount": len(found)}, "result": found})
    opening = _OPENINGS.get(path.removeprefix("/careers/").removesuffix("/detail"))
    if opening and path.endswith("/detail"):
        text = "<p>You will teach a robot to hold an egg that exists only here.</p>" * 9
        job = {**opening, "description": text}
        return httpx.Response(200, json={"result": {"jobOpening": job}})
    return httpx.Response(200, html="<html><body><script>start()</script></body></html>")


def answer_for_boards(request: httpx.Request) -> httpx.Response:
    """What the other job system says: its page leads away, and its interface has the jobs."""
    path = request.url.path
    visits.append({"path": request.url.raw_path.decode(), "headers": dict(request.headers)})
    if path == "/robots.txt":
        return httpx.Response(200, text="User-agent: *\nDisallow: /embed/\n")
    if trading := answer_for_trading(path):
        return trading
    if path == "/test-robotics":
        return httpx.Response(302, headers={"Location": f"https://{SITE}/openings"})
    if path != "/v1/boards/test-robotics/jobs":
        return httpx.Response(404, json={"status": 404})
    jobs = [
        {"id": int(number), "title": job["jobOpeningName"], "internal_job_id": 1, **job}
        for number, job in _OPENINGS.items()
    ]
    return httpx.Response(200, json={"jobs": jobs, "meta": {"total": len(jobs)}})


_FOUND: Final = tuple(
    {
        "id": f"0a1b2c3d-0a1b-4c5d-8e9f-0a1b2c3d4e5{number}",
        "title": f"TEST {kind} Assistant",
        "company": {"title": f"TEST {kind} Company"},
        "locations": ["Toulouse, France"],
        "workplace": "on_site",
        "description": "<p>You will paint a robot that exists only here.</p>" * 9,
    }
    for number, kind in enumerate(("Color", "Brush", "Canvas"))
)


def answer_search(request: httpx.Request) -> httpx.Response:
    """What the search says: two jobs, a mark for the third one, and all about one of them."""
    path = request.url.path
    visits.append({"path": request.url.raw_path.decode(), "headers": dict(request.headers)})
    if path == "/robots.txt":
        return httpx.Response(200, text="User-agent: *\nDisallow: /search\n")
    if path == "/api/v1/jobs":
        answer = {"title": "TEST Search", "totalSize": len(_FOUND)}
        if request.url.params.get("pageToken") == "next":
            return httpx.Response(200, json={**answer, "jobs": _FOUND[2:]})
        return httpx.Response(200, json={**answer, "jobs": _FOUND[:2], "nextPageToken": "next"})
    job = next((job for job in _FOUND if path == f"/api/v1/jobs/{job['id']}"), None)
    if job:
        return httpx.Response(200, json=job)
    return httpx.Response(200, html="<html><body><script>start()</script></body></html>")


def _answer_for_robotics(request: httpx.Request) -> httpx.Response:
    visits.append({"path": request.url.raw_path.decode(), "headers": dict(request.headers)})
    return answer_for_robotics(request)


# Which pages the app asked for, and what it said about itself.
visits: list[dict[str, object]] = []


def _part_of_list(number: int) -> str:
    """Three jobs of the list, with the filters around them and links to the other parts."""
    first = (number - 1) * _JOBS_IN_A_PART
    jobs = "".join(
        f"<article><h3><a href='{_LIST}/listed-{at + 1}'>{_LISTED[at]}</a></h3>"
        f"<p>Internship</p><p>Lyon</p><button>Save</button></article>"
        for at in range(first, first + _JOBS_IN_A_PART)
    )
    fields = "".join(
        f"<li><a href='{_LIST}?field={at}'>{name}</a></li>"
        for at, name in enumerate(("Invented Finance", "Invented Marketing", "Invented Law"))
    )
    parts = "".join(
        f"<a href='?page={at}'>{at}</a>" for at in range(1, len(_LISTED) // _JOBS_IN_A_PART + 1)
    )
    return (
        "<html><head><title>TEST Jobs at Example Robotics</title></head><body>"
        f"<h1>{len(_LISTED)} jobs</h1><ul>{fields}</ul>{jobs}<p>{parts}</p></body></html>"
    )


def answer_visit(request: httpx.Request) -> httpx.Response:
    """What the site says to one request. It would like to know its visitor again."""
    path = request.url.path
    visits.append({"path": request.url.raw_path.decode(), "headers": dict(request.headers)})
    if path == _LIST:
        return httpx.Response(200, html=_part_of_list(int(request.url.params.get("page", "1"))))
    if path == _MEMBERS:
        return httpx.Response(302, headers={"Location": "/login"})
    if path not in _PAGES:
        return httpx.Response(404, html="<h1>Nothing here</h1>")
    return httpx.Response(200, html=_PAGES[path], headers={"Set-Cookie": "visitor=1"})


# Every invented site, by name: its address, and what it says. The addresses are on the public
# internet and belong to nobody, so that the app accepts them.
WEBSITES: Final[Mapping[str, tuple[str, Callable[[httpx.Request], httpx.Response]]]] = {
    name: (f"3ffe::{number}", answer)
    for number, (name, answer) in enumerate(
        (
            (SITE, answer_visit),
            (LINKEDIN, answer_visit),
            (JOB_SYSTEM, answer_for_employer),
            (BOARDS, answer_for_boards),
            (BOARDS_INTERFACE, answer_for_boards),
            (JOB_SEARCH, answer_search),
            (LEVER, _answer_for_robotics),
        ),
        start=1,
    )
}
