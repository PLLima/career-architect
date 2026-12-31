"""
Tests for asking a job system for the jobs of a page that shows nothing without a browser. The
employers and their jobs are invented, and the answers have the form that each system gives them.
"""

import json
import unittest
from collections.abc import Mapping
from typing import Any

import httpx

from src.utils.job_sites import board_on
from src.utils.job_systems import Question, question_for, question_instead
from src.utils.page_content import read_data
from src.utils.page_reader import NO_JOBS, ReadPage, read_page
from src.utils.site_answers import (
    BROWSER_ONLY,
    GONE,
    TOO_OFTEN,
    UnreadablePageError,
)

PUBLIC = "93.184.216.34"
NUMBER = "0a1b2c3d-0a1b-4c5d-8e9f-0a1b2c3d4e5f"
PROSE = "<p>You build engines for small rockets, and you measure them on the test stand. </p>" * 9
EMPTY = "<html><head><title>Jobs</title></head><body><script src=a.js></script></body></html>"
ANYTHING = "User-agent: *\nDisallow:\n"

# An answer, data, a page or the number of a problem.
type Reply = Any
type Replies = Mapping[str, Reply]


class _Systems(httpx.MockTransport):
    """Invented sites. One that is not there answers 404, and one without rules allows all."""

    def __init__(self, replies: Replies) -> None:
        super().__init__(self._answer)
        self._replies = replies
        self.asked: list[str] = []

    def _answer(self, request: httpx.Request) -> httpx.Response:
        at = f"{request.headers['host']}{request.url.path}"
        reply = self._replies.get(at, 404)
        if not at.endswith("/robots.txt"):
            self.asked.append(f"{request.method} {at}")
        if callable(reply) and not isinstance(reply, httpx.Response):
            reply = reply(request)
        if isinstance(reply, httpx.Response):
            return reply
        if isinstance(reply, int):
            return httpx.Response(reply)
        if isinstance(reply, str):
            return httpx.Response(200, headers={"content-type": "text/html"}, text=reply)
        return httpx.Response(200, json=reply)


def _read(link: str, replies: Replies) -> tuple[ReadPage, list[str]]:
    """What is read of a link, and what was asked for."""
    systems = _Systems(replies)
    page = read_page(link, find=lambda _host: [PUBLIC], transport=systems)
    return page, systems.asked


def _listed(page: ReadPage) -> list[tuple[str, str]]:
    return [(job.title, job.url) for job in page.jobs.listed] if page.jobs else []


def _moved(to: str) -> httpx.Response:
    return httpx.Response(302, headers={"location": to})


class TestQuestions(unittest.TestCase):
    """What an address leads to."""

    def test_the_address_of_a_job_system(self) -> None:
        """A list or one job, with or without a language, and nothing for any other address."""
        workday = "https://acme.wd3.myworkdayjobs.com"
        rippling = "https://api.rippling.com/platform/api/ats/v1/board/acme/jobs"
        for link, asked, is_job in (
            (f"{workday}/Careers", f"{workday}/wday/cxs/acme/Careers/jobs", False),
            (f"{workday}/en-US/Careers/", f"{workday}/wday/cxs/acme/Careers/jobs", False),
            (
                "https://wd5.myworkdaysite.com/en-US/recruiting/acme/Careers",
                "https://wd5.myworkdaysite.com/wday/cxs/acme/Careers/jobs",
                False,
            ),
            (
                "https://apply.workable.com/acme/#jobs",
                "https://apply.workable.com/api/v1/widget/accounts/acme",
                False,
            ),
            (
                "https://apply.workable.com/acme/j/0A1B2C3D4E/",
                "https://apply.workable.com/api/v2/accounts/acme/jobs/0A1B2C3D4E",
                True,
            ),
            ("https://ats.rippling.com/acme/jobs", rippling, False),
            (f"https://ats.rippling.com/fr-FR/acme/jobs/{NUMBER}", f"{rippling}/{NUMBER}", True),
            ("https://acme.bamboohr.com/careers", "https://acme.bamboohr.com/careers/list", False),
            (
                "https://acme.bamboohr.com/careers/42?source=x",
                "https://acme.bamboohr.com/careers/42/detail",
                True,
            ),
            ("https://acme.pinpointhq.com", "https://acme.pinpointhq.com/postings.json", False),
            (
                "https://jobs.workable.com/search?location=Lyon&query=a%20b&utm_source=x",
                "https://jobs.workable.com/api/v1/jobs?location=Lyon&query=a+b",
                False,
            ),
            (
                "https://jobs.workable.com/search/saint-%C3%A9tienne",
                "https://jobs.workable.com/api/v1/jobs?location=saint-%C3%A9tienne",
                False,
            ),
            (
                "https://jobs.workable.com/company/0aB1/jobs-at-acme!",
                "https://jobs.workable.com/api/v1/companies/0aB1",
                False,
            ),
            (
                "https://jobs.workable.com/view/0aB1/buyer-(france)-in-lyon-at-acme!",
                "https://jobs.workable.com/api/v1/jobs/0aB1",
                True,
            ),
        ):
            with self.subTest(link=link):
                question = question_for(link)
                assert question
                self.assertEqual((question.asked_at, question.is_job), (asked, is_job))
        for link in (
            "https://careers.example/jobs", "https://acme.wd3.myworkdayjobs.com/",
            "https://acme.wd3.myworkdayjobs.com/Careers/job/Lyon/Engineer_R42",
            "https://apply.workable.com/", "https://apply.workable.com/j/0A1B2C3D4E",
            "https://www.bamboohr.com/careers", "https://ats.rippling.com/acme",
            "https://acme.pinpointhq.com/en/postings/42", "ftp://acme.bamboohr.com/careers",
            "https://jobs.workable.com/", "https://jobs.workable.com/search/lyon/buyer",
            "https://jobs.workable.com/profile",
            "https://evil.example/acme.bamboohr.com/careers",
        ):  # fmt: skip
            with self.subTest(link=link):
                self.assertIsNone(question_for(link))

    def test_the_filters_of_a_link(self) -> None:
        """They are passed on, or named as left out. How a link was found is no filter."""
        question = question_for(
            "https://acme.wd3.myworkdayjobs.com/Careers?q=test%20bench&locations=0a&locations=0b"
            "&source=LinkedIn&utm_medium=social"
        )
        assert question
        self.assertEqual(
            json.loads(question.sent),
            {
                "appliedFacets": {"locations": ["0a", "0b"]},
                "limit": 20,
                "offset": 0,
                "searchText": "test bench",
            },
        )
        self.assertEqual(question.left_out, frozenset())
        question = question_for("https://acme.bamboohr.com/careers?team=5&utm_source=x&source=y")
        assert question
        self.assertEqual(question.left_out, {"team"})

    def test_the_question_for_the_next_jobs(self) -> None:
        """Until the number is reached that an answer said, or no more come."""
        question = Question("https://jobs.example/api?start={start}")
        following = question.after(20, 45)
        assert following
        self.assertEqual(following.asked_at, "https://jobs.example/api?start=20")
        # Later answers of Workday say that there are 0 jobs.
        last = following.after(20, 0)
        assert last
        self.assertIsNone(last.after(5, 0))
        self.assertIsNotNone(question.after(20, 0))
        self.assertIsNone(question.after(0, 0))
        plain = Question("https://jobs.example/api")
        self.assertIsNone(plain.after(20, 45))
        # A system can give a mark for the next part instead.
        for address, asked in (
            ("https://jobs.example/api", "https://jobs.example/api?pageToken=a%2Fb%3D"),
            ("https://jobs.example/api?q=x", "https://jobs.example/api?q=x&pageToken=a%2Fb%3D"),
        ):
            marked = Question(address).after(20, 45, "a/b=")
            assert marked
            self.assertEqual(marked.asked_at, asked)
            another = marked.after(20, 45, "c")
            assert another
            self.assertEqual(another.asked_at, asked.replace("a%2Fb%3D", "c"))
            self.assertIsNone(marked.after(25, 45, "c"))
            self.assertIsNone(marked.after(20, 0))


class TestLists(unittest.TestCase):
    """The jobs of an employer at each system, although its page shows none of them."""

    def test_the_form_of_each_system(self) -> None:
        """Every job with its page and what the system says about it."""
        for link, at, answer, job, details in (
            (
                "https://apply.workable.com/acme/",
                "apply.workable.com/api/v1/widget/accounts/acme",
                {
                    "name": "Acme",
                    "jobs": [
                        {
                            "title": "Buyer", "shortcode": "0A1B", "employment_type": "Full-time",
                            "department": "Sales", "city": "Lyon", "published_on": "2026-12-01",
                        }
                    ],
                },
                "https://apply.workable.com/acme/j/0A1B/",
                ("Lyon", "Full-time", "Sales"),
            ),
            (
                "https://ats.rippling.com/acme/jobs",
                "api.rippling.com/platform/api/ats/v1/board/acme/jobs",
                [
                    {
                        "uuid": NUMBER, "name": "Buyer", "department": {"label": "Sales"},
                        "url": "x", "workLocation": {"label": place},
                    }
                    for place in ("Lyon", "Paris")
                ],
                f"https://ats.rippling.com/acme/jobs/{NUMBER}",
                ("Lyon", "Sales", "Paris"),
            ),
            (
                "https://acme.bamboohr.com/careers",
                "acme.bamboohr.com/careers/list",
                {
                    "meta": {"totalCount": 1},
                    "result": [
                        {
                            "id": "42", "jobOpeningName": "Buyer", "departmentLabel": "Sales",
                            "employmentStatusLabel": "Full-Time", "location": {"city": "Lyon"},
                        }
                    ],
                },
                "https://acme.bamboohr.com/careers/42",
                ("Lyon", "Full-Time", "Sales"),
            ),
            (
                "https://acme.pinpointhq.com/en",
                "acme.pinpointhq.com/postings.json",
                {
                    "data": [
                        {
                            "title": "Buyer", "path": f"/en/postings/{NUMBER}",
                            "location": {"name": "Lyon"}, "employment_type_text": "Full Time",
                            "job": {"department": {"name": "Sales"}},
                        }
                    ]
                },
                f"https://acme.pinpointhq.com/en/postings/{NUMBER}",
                ("Lyon",),
            ),
        ):  # fmt: skip
            with self.subTest(link=link):
                page, asked = _read(link, {at: answer})
                self.assertEqual(_listed(page), [("Buyer", job)])
                assert page.jobs
                self.assertEqual(page.jobs.listed[0].details, details)
                self.assertTrue(page.jobs.is_whole)
                self.assertFalse(page.jobs.is_unfiltered)
                # The page itself, which shows nothing, is not asked for.
                self.assertEqual(asked, [f"GET {at}"])

    def test_a_list_in_parts(self) -> None:
        """Every part is asked for in the same way, with the filters of the link."""
        sent = []

        def jobs(request: httpx.Request) -> Reply:
            body = json.loads(request.content)
            sent.append((request.method, request.headers["content-type"], body["searchText"]))
            first = body["offset"]
            return {
                "total": 0 if first else 45,
                "jobPostings": [
                    {
                        "title": f"Test Engineer {n}", "externalPath": f"/job/Lyon/Test_R{n}",
                        "locationsText": "Lyon", "postedOn": "Posted Today",
                    }
                    for n in range(first, min(first + 20, 45))
                ],
            }  # fmt: skip

        page, asked = _read(
            "https://acme.wd3.myworkdayjobs.com/en-US/Careers?q=test",
            {"acme.wd3.myworkdayjobs.com/wday/cxs/acme/Careers/jobs": jobs},
        )
        assert page.jobs
        self.assertEqual((len(page.jobs.listed), page.jobs.is_whole), (45, True))
        self.assertEqual(
            page.jobs.listed[44].url, "https://acme.wd3.myworkdayjobs.com/Careers/job/Lyon/Test_R44"
        )
        self.assertEqual(sent, [("POST", "application/json", "test")] * 3)
        self.assertEqual(len(asked), 3)

    def test_filters_that_are_left_out_are_said(self) -> None:
        """Unless the jobs themselves say what the filter asks for."""
        jobs = [
            {"title": f"Engineer {n}", "shortcode": f"{n}", "city": "Lyon", "department": team}
            for n, team in enumerate(("Sales", "Sales", "Tests"))
        ]
        replies = {"apply.workable.com/api/v1/widget/accounts/acme": {"jobs": jobs}}
        page, _ = _read("https://apply.workable.com/acme/?contract=full", replies)
        assert page.jobs
        self.assertEqual((len(page.jobs.listed), page.jobs.is_unfiltered), (3, True))
        page, _ = _read("https://apply.workable.com/acme/?department=Sales", replies)
        assert page.jobs
        self.assertEqual((len(page.jobs.listed), page.jobs.is_unfiltered), (2, False))

    def test_an_employer_without_open_jobs(self) -> None:
        """It is said, and not taken for a page that only a browser shows."""
        answers: list[Reply] = [{"result": [], "meta": {"totalCount": 0}}, []]
        for answer in answers:
            with self.subTest(answer=answer), self.assertRaises(UnreadablePageError) as caught:
                _read(
                    "https://acme.bamboohr.com/careers", {"acme.bamboohr.com/careers/list": answer}
                )
            self.assertEqual(str(caught.exception), NO_JOBS)


class TestOneJob(unittest.TestCase):
    """The posting of a job, from the answer of its system."""

    def test_the_form_of_each_system(self) -> None:
        """Every part of it, below its facts."""
        for link, at, answer in (
            (
                "https://apply.workable.com/acme/j/0A1B2C3D4E/",
                "apply.workable.com/api/v2/accounts/acme/jobs/0A1B2C3D4E",
                {
                    "shortcode": "0A1B2C3D4E", "title": "Buyer", "location": {"city": "Lyon"},
                    "published": "2026-12-01",
                    "description": PROSE, "requirements": "<ul><li>Two years</li></ul>",
                },
            ),
            (
                f"https://ats.rippling.com/acme/jobs/{NUMBER}",
                f"api.rippling.com/platform/api/ats/v1/board/acme/jobs/{NUMBER}",
                {
                    "uuid": NUMBER, "name": "Buyer", "workLocations": ["Lyon"],
                    "employmentType": {"label": "SALARIED_FT"},
                    "description": {"company": "<p>Acme</p>", "role": f"{PROSE}<p>Two years</p>"},
                },
            ),
            (
                "https://acme.bamboohr.com/careers/42",
                "acme.bamboohr.com/careers/42/detail",
                {
                    "result": {
                        "jobOpening": {
                            "jobOpeningName": "Buyer", "location": {"city": "Lyon"},
                            "description": f"{PROSE}<p>Two years</p>",
                        }
                    }
                },
            ),
        ):  # fmt: skip
            with self.subTest(link=link):
                page, _ = _read(link, {at: answer})
                self.assertEqual(page.title, "Buyer")
                self.assertTrue(page.text.startswith("Buyer\nPlace: Lyon\n"))
                self.assertIn("engines for small rockets", page.text)
                self.assertIn("Two years", page.text)
                self.assertIsNone(page.jobs)

    def test_a_short_link(self) -> None:
        """It leads to the address that says which employer it is."""
        page, asked = _read(
            "https://apply.workable.com/j/0A1B2C3D4E",
            {
                "apply.workable.com/j/0A1B2C3D4E": _moved("/acme/j/0A1B2C3D4E/"),
                "apply.workable.com/acme/j/0A1B2C3D4E/": EMPTY,
                "apply.workable.com/api/v2/accounts/acme/jobs/0A1B2C3D4E": {
                    "title": "Buyer", "published": "2026-12-01", "description": PROSE,
                },
            },
        )  # fmt: skip
        self.assertEqual((page.title, len(asked)), ("Buyer", 3))


class TestPagesThatNameTheirSystem(unittest.TestCase):
    """Employers can have a job system under their own name."""

    @staticmethod
    def _page_with(name: str) -> str:
        said = json.dumps({"domain": "acme.example", "settings": "x" * 200})
        return EMPTY.replace("<body>", f"<body><code id={name} style='display:none'>{said}</code>")

    def test_eightfold(self) -> None:
        """Its page says which of its two interfaces it uses."""
        link = "https://jobs.acme.example/careers"
        jobs = [
            {"id": n, "name": f"Buyer {n}", "location": "Lyon", "department": "Sales"}
            for n in (7, 8)
        ]
        asked: list[str] = []

        def answer(request: httpx.Request) -> Reply:
            asked.append(str(request.url.params))
            found = {"positions": jobs, "count": 2}
            return {"data": found} if "pcsx" in request.url.path else found

        for name, path in (("pcsx-data", "pcsx/search"), ("smartApplyData", "apply/v2/jobs")):
            with self.subTest(name=name):
                page, _ = _read(
                    f"{link}?query=buyer&location=Lyon&start=30&domain=other.example",
                    {
                        "jobs.acme.example/careers": self._page_with(name),
                        f"jobs.acme.example/api/{path}": answer,
                    },
                )
                self.assertEqual(_listed(page)[0], ("Buyer 7", f"{link}/job/7"))
                self.assertEqual(
                    asked.pop(), "query=buyer&location=Lyon&start=0&domain=acme.example&num=10"
                )
        for name, path in (
            ("pcsx-data", "pcsx/position_details"),
            ("smartApplyData", "apply/v2/jobs/7"),
        ):
            with self.subTest(job=name):
                page, _ = _read(
                    f"{link}/job/7-buyer?domain=acme.example",
                    {
                        "jobs.acme.example/careers/job/7-buyer": self._page_with(name),
                        f"jobs.acme.example/api/{path}": {
                            "id": 7, "name": "Buyer", "department": "Sales",
                            "jobDescription": PROSE,
                        },
                    },
                )  # fmt: skip
                self.assertEqual(page.title, "Buyer")

    def test_oracle_recruiting(self) -> None:
        """Its page says where the interface is, and under which number it has the employer."""
        page_of_site = EMPTY.replace(
            "<body>",
            '<body><div data-apibaseurl="https://acme.oraclecloud.example:443" '
            'data-sitenumber="CX_7"></div>',
        )
        at = "acme.oraclecloud.example/hcmRestApi/resources/latest"
        finders = []

        def jobs(request: httpx.Request) -> Reply:
            finders.append(request.url.params["finder"])
            found = {"Id": "42", "Title": "Buyer", "PrimaryLocation": "Lyon", "PostedDate": "2026"}
            return {"items": [{"TotalJobsCount": 1, "requisitionList": [found]}]}

        link = "https://careers.acme.example/en/sites/people"
        replies = {
            "careers.acme.example/en/sites/people/jobs": page_of_site,
            "careers.acme.example/en/sites/people/job/42": page_of_site,
            f"{at}/recruitingCEJobRequisitions": jobs,
            f"{at}/recruitingCEJobRequisitionDetails": {
                "items": [
                    {
                        "Id": "42", "Title": "Buyer", "PrimaryLocation": "Lyon",
                        "ExternalDescriptionStr": PROSE, "JobFamily": "Sales",
                    }
                ],
            },
        }  # fmt: skip
        filters = "keyword=a%22b&selectedTitlesFacet=1%3B2&mode=location"
        page, _ = _read(f"{link}/jobs?{filters}", replies)
        self.assertEqual(_listed(page), [("Buyer", f"{link}/job/42")])
        self.assertEqual(
            finders,
            ['findReqs;siteNumber=CX_7,limit=200,offset=0,keyword="ab",selectedTitlesFacet="1;2"'],
        )
        _read(f"{link}/jobs?sortBy=POSTING_DATES_DESC", replies)
        newest = "findReqs;siteNumber=CX_7,limit=200,offset=0,sortBy=POSTING_DATES_DESC"
        self.assertEqual(finders[-1], newest)
        page, _ = _read(f"{link}/job/42", replies)
        self.assertEqual((page.title, page.text[:18]), ("Buyer", "Buyer\nPlace: Lyon\n"))

    def test_data_at_the_address_of_a_list(self) -> None:
        """It is tried where the page shows nothing, and only there."""
        found = [
            {"title": f"Buyer {n}", "city": "Lyon", "job_path": f"/en/jobs/{n}/buyer"}
            for n in range(3)
        ]
        at = "jobs.acme.example/en/search"
        data = {"hits": 3, "jobs": found}
        page, _ = _read(f"https://{at}?country=FRA", {at: EMPTY, f"{at}.json": data})
        self.assertEqual(_listed(page)[0], ("Buyer 0", "https://jobs.acme.example/en/jobs/0/buyer"))
        # An address that nobody named says nothing about the page when it is not there.
        with self.assertRaises(UnreadablePageError) as caught:
            _read(f"https://{at}", {at: EMPTY})
        self.assertEqual(str(caught.exception), BROWSER_ONLY)
        _, asked = _read(f"https://{at}", {at: EMPTY.replace("<body>", f"<body>{PROSE * 3}")})
        self.assertEqual(asked, [f"GET {at}"])


class TestPagesThatNameABoard(unittest.TestCase):
    """The careers page of an employer leads to the job system where its jobs are."""

    LINK = "https://acme.example/careers"
    BOARD = "job-boards.greenhouse.io/acme"
    # The page is about working there. Its menu and its button are no sentences.
    SENTENCE = "You build engines for small rockets with a small team. "
    ABOUT = f"<h1>Work with us</h1><p>{SENTENCE * 9}</p>"
    LISTED = "".join(f"<a href='/acme/jobs/420{n}'>Test Engineer {n}</a><br>" for n in range(6))

    def _page(self, names: str) -> str:
        return EMPTY.replace("<body>", f"<body>{self.ABOUT}{names}")

    def test_the_ways_to_name_a_board(self) -> None:
        """In a link, a frame, a program, or data, also with its marks masked."""
        oracle = "acme.fa.em2.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX_1"
        for named, board in (
            ("boards.greenhouse.io/acme", self.BOARD),
            ("boards.greenhouse.io/acme/jobs/42", self.BOARD),
            ("boards.greenhouse.io/embed/job_board/js?for=acme", self.BOARD),
            ("boards.greenhouse.io/embed/job_board?b=x&amp;for=acme", self.BOARD),
            ("boards-api.greenhouse.io\\/v1\\/boards\\/acme\\/jobs", self.BOARD),
            ("job-boards.eu.greenhouse.io/acme", "job-boards.eu.greenhouse.io/acme"),
            ("jobs.lever.co/acme?location=Paris", "jobs.lever.co/acme?location=Paris"),
            ("api.eu.lever.co/v0/postings/acme", "jobs.eu.lever.co/acme"),
            ("jobs.ashbyhq.com/acme/embed", "jobs.ashbyhq.com/acme"),
            ("api.ashbyhq.com/posting-api/job-board/acme", "jobs.ashbyhq.com/acme"),
            ("jobs.ashbyhq.com/acme.ai/", "jobs.ashbyhq.com/acme.ai"),
            ("jobs.ashbyhq.com/careers.acme.io.", "jobs.ashbyhq.com/careers.acme.io"),
            ("apply.workable.com/careers-at-acme", "apply.workable.com/careers-at-acme/"),
            ("jobs-at-acme.breezy.hr/", "jobs-at-acme.breezy.hr/"),
            ("apply.workable.com/acme/j/0A1B/", "apply.workable.com/acme/"),
            ("apply.workable.com/api/v1/widget/accounts/acme", "apply.workable.com/acme/"),
            ("ats.rippling.com/en-GB/acme/jobs", "ats.rippling.com/acme/jobs"),
            ("jobs.smartrecruiters.com/Acme/42-buyer", "careers.smartrecruiters.com/Acme"),
            ("acme.wd3.myworkdayjobs.com/en-US/Jobs", "acme.wd3.myworkdayjobs.com/Jobs"),
            (f"{oracle}/", f"{oracle}/jobs"),
            ("acme.recruitee.com/o/buyer", "acme.recruitee.com/"),
            ("acme.breezy.hr", "acme.breezy.hr/"),
            ("acme.pinpointhq.com/en", "acme.pinpointhq.com/"),
            ("acme.na.teamtailor.com/", "acme.na.teamtailor.com/jobs"),
            ("acme.bamboohr.com/js/embed.js", "acme.bamboohr.com/careers"),
            ("acme.applytojob.com/apply", "acme.applytojob.com/apply"),
            ("acme.jobs.personio.com/?language=en", "acme.jobs.personio.com/?language=en"),
        ):
            with self.subTest(named=named):
                self.assertEqual(
                    board_on(f'<a href="https://{named}">Jobs</a>', self.LINK), f"https://{board}"
                )

    def test_pages_that_name_none(self) -> None:
        """Or several, the system itself, or their own."""
        for named in (
            ("jobs.lever.co/acme", "jobs.lever.co/other"),
            ("www.bamboohr.com/careers", "help.workable.com/x"),
            ("apply.workable.com/", "boards.greenhouse.io/embed", "jobs.lever.co/embed.js"),
            ("acme.example/jobs.lever.co", "acme.example/careers"),
        ):
            with self.subTest(named=named):
                links = "".join(f"<a href='https://{address}'>Jobs</a>" for address in named)
                self.assertEqual(board_on(links, self.LINK), "")
        own = "<a href='https://jobs.lever.co/acme'></a>"
        self.assertEqual(board_on(own, "https://jobs.lever.co/acme/42"), "")

    def test_the_jobs_come_from_the_board(self) -> None:
        """With what the page says about working there, and where they were read."""
        names = "<a href='https://boards.greenhouse.io/acme'>Open positions</a>"
        replies = {"acme.example/careers": self._page(names), self.BOARD: self.LISTED}
        page, asked = _read(self.LINK, replies)
        self.assertEqual(_listed(page)[0], ("Test Engineer 0", f"https://{self.BOARD}/jobs/4200"))
        self.assertEqual((page.title, page.read_at), ("Jobs", f"https://{self.BOARD}"))
        self.assertIn("You build engines", page.text)
        self.assertNotIn("Open positions", page.text)
        self.assertEqual(asked, ["GET acme.example/careers", f"GET {self.BOARD}"])

    def test_a_page_with_some_of_the_jobs(self) -> None:
        """Those of the board are used when the page itself says that there are more."""
        for named, title, count in (
            ("View all jobs", "Test Engineer", 6),
            ("Visit us", "Test Engineer", 4),
            # The board is that of one of the employers whose jobs the site shows.
            ("View all jobs", "Welding Engineer", 4),
        ):
            with self.subTest(named=named, title=title):
                some = "".join(f"<a href='/jobs/{n}'>{title} {n}</a><br>" for n in range(4))
                page = f"{some}<a href='https://{self.BOARD}'>{named}</a>"
                replies = {"acme.example/careers": page, self.BOARD: self.LISTED}
                self.assertEqual(len(_listed(_read(self.LINK, replies)[0])), count)

    def test_the_job_that_a_page_shows_out_of_its_system(self) -> None:
        """Its number is in the address, and its text only in the frame."""
        frame = "<iframe src='https://boards.greenhouse.io/embed/job_app?for=acme'></iframe>"
        replies = {
            "acme.example/careers": f"<script></script>{frame}",
            f"{self.BOARD}/jobs/42": f"<title>Buyer</title><h1>Buyer</h1>{PROSE * 3}",
        }
        page, _ = _read(f"{self.LINK}?gh_jid=42", replies)
        self.assertEqual((page.title, page.read_at), ("Buyer", f"https://{self.BOARD}/jobs/42"))
        self.assertIsNone(page.jobs)
        ashby = "<script src='https://jobs.ashbyhq.com/acme/embed'></script>"
        self.assertEqual(
            board_on(ashby, f"{self.LINK}?ashby_jid={NUMBER}"),
            f"https://jobs.ashbyhq.com/acme/{NUMBER}",
        )
        self.assertEqual(
            board_on(ashby, f"{self.LINK}?ashby_jid=../x&gh_jid=42"),
            "https://jobs.ashbyhq.com/acme",
        )

    def test_a_board_that_says_nothing_to_use(self) -> None:
        """The page is read as it is: the board is closed, empty, not allowed, or leads on."""
        names = "<a href='https://boards.greenhouse.io/acme'>Open positions</a>"
        third = EMPTY.replace("<body>", "<body><a href='https://jobs.lever.co/acme'>Jobs</a>")
        for board, count in ((404, 3), (EMPTY, 2), (third, 2)):
            with self.subTest(board=board):
                page, asked = _read(
                    self.LINK, {"acme.example/careers": self._page(names), self.BOARD: board}
                )
                self.assertIn("You build engines", page.text)
                # The system itself is asked, too, when its page is not there.
                self.assertEqual((page.jobs, page.read_at, len(asked)), (None, "", count))
        closed = httpx.Response(200, text="User-agent: *\nDisallow: /acme")
        _, asked = _read(
            self.LINK,
            {
                "acme.example/careers": self._page(names),
                "job-boards.greenhouse.io/robots.txt": closed,
                self.BOARD: self.LISTED,
            },
        )
        self.assertEqual(asked, ["GET acme.example/careers"])

    def test_a_board_that_leads_to_the_page(self) -> None:
        """It is not asked a second time for what it just led to."""
        names = "<a href='https://acme.recruitee.com/o/buyer'>Buyer</a>"
        there = httpx.Response(302, headers={"location": self.LINK})
        replies = {"acme.recruitee.com/": there, "acme.example/careers": self._page(names)}
        page, asked = _read("https://acme.recruitee.com/", replies)
        self.assertEqual((page.read_at, len(asked)), ("", 2))

    def test_pages_that_are_about_something_else(self) -> None:
        """A posting that is read well, and an article that is not about jobs, stay as they are."""
        names = "<a href='https://boards.greenhouse.io/acme'>Our jobs</a>"
        article = self._page(names).replace("Jobs</title>", "Rockets</title>")
        posting = self._page(f"<p>Contract type: Internship</p>{names}")
        for link, body in (
            ("https://acme.example/blog/rockets", article),
            ("https://acme.example/careers/buyer", posting),
        ):
            with self.subTest(link=link):
                replies = {link.removeprefix("https://"): body, self.BOARD: self.LISTED}
                page, asked = _read(link, replies)
                self.assertEqual((page.jobs, len(asked)), (None, 1))


class TestAPageThatLeadsToTheList(unittest.TestCase):
    """The list that a careers page leads to is read, at its own site or at a job system."""

    LINK = "https://acme.example/careers"
    JOBS = "acme.example/careers/jobs"
    SENTENCE = "You build engines for small rockets with a small team. "
    ABOUT = (
        f"<h1>Work with us</h1><p>{SENTENCE * 9}</p><a href='/careers/jobs'>See all openings</a>"
    )
    LISTED = "".join(f"<a href='/careers/jobs/420{n}'>Test Engineer {n}</a><br>" for n in range(6))
    WELCOME = EMPTY.replace("<body>", f"<body>{ABOUT}")

    def test_the_list_of_the_same_site(self) -> None:
        """With all its parts, and with what the page says about working there."""
        more = self.LISTED.replace("420", "430").replace("Test", "Fluid")

        def jobs(request: httpx.Request) -> Reply:
            is_first = "page" not in request.url.params
            return self.LISTED + "<a href='?page=2'>2</a>" if is_first else more

        page, asked = _read(self.LINK, {"acme.example/careers": self.WELCOME, self.JOBS: jobs})
        assert page.jobs
        self.assertEqual((len(page.jobs.listed), page.jobs.is_whole), (12, True))
        self.assertEqual((page.title, page.read_at), ("Jobs", f"https://{self.JOBS}"))
        self.assertIn("You build engines", page.text)
        self.assertEqual(asked, ["GET acme.example/careers", *[f"GET {self.JOBS}"] * 2])

    def test_a_list_that_is_at_a_job_system(self) -> None:
        """The page behind the link leads on to it, and nothing after that does."""
        board = "job-boards.greenhouse.io/acme"
        frame = "<script src='https://boards.greenhouse.io/embed/job_board/js?for=acme'></script>"
        listed = self.LISTED.replace("/careers/", "/acme/")
        page, asked = _read(
            self.LINK, {"acme.example/careers": self.WELCOME, self.JOBS: frame, board: listed}
        )
        self.assertEqual((len(_listed(page)), page.read_at), (6, f"https://{board}"))
        self.assertEqual(asked, [f"GET {at}" for at in ("acme.example/careers", self.JOBS, board)])

    def test_a_link_that_leads_to_nothing_to_use(self) -> None:
        """The page is read as it is: nothing is there, it is one like this, or not allowed."""
        next_one = self.WELCOME.replace("/careers/jobs", "/careers/others")
        for there in (404, EMPTY, self.WELCOME, next_one, _moved(self.LINK)):
            with self.subTest(there=there):
                page, asked = _read(
                    self.LINK, {"acme.example/careers": self.WELCOME, self.JOBS: there}
                )
                self.assertIn("You build engines", page.text)
                self.assertEqual((page.jobs, page.read_at), (None, ""))
                self.assertTrue(page.has_no_posting)
                self.assertNotIn("GET acme.example/careers/others", asked)
        closed = httpx.Response(200, text="User-agent: *\nDisallow: /careers/jobs")
        replies = {"acme.example/careers": self.WELCOME, self.JOBS: self.LISTED}
        page, asked = _read(self.LINK, {**replies, "acme.example/robots.txt": closed})
        self.assertEqual((page.jobs, asked), (None, ["GET acme.example/careers"]))


class TestASearchThroughAllEmployers(unittest.TestCase):
    """Workable has one of its own, next to the lists of its customers."""

    SEARCH = "jobs.workable.com/search"
    INTERFACE = "jobs.workable.com/api/v1/jobs"

    @staticmethod
    def _job(number: int) -> dict[str, Any]:
        return {
            "id": f"{NUMBER[:-1]}{number}",
            "title": f"Test Engineer {number}",
            "url": f"https://jobs.workable.com/view/0a{number}/test-engineer",
            "company": {"title": f"Acme {number}", "description": PROSE},
            "locations": ["TELECOMMUTE", "Lyon, France"],
            "employmentType": "Full-time",
            "workplace": "on_site",
            "description": PROSE,
        }

    def test_the_whole_list(self) -> None:
        """Each answer has a mark for the next one, and each job names its employer."""

        def jobs(request: httpx.Request) -> Reply:
            first = {"": 0, "a/b=": 3, "c": 6}[request.url.params.get("pageToken", "")]
            self.assertEqual(request.url.params["location"], "Lyon")
            answer = {
                "title": "Workable",
                "totalSize": 8,
                "jobs": [self._job(n) for n in range(first, min(first + 3, 8))],
            }
            return answer | ({"nextPageToken": "c" if first else "a/b="} if first < 6 else {})

        page, asked = _read(f"https://{self.SEARCH}?location=Lyon", {self.INTERFACE: jobs})
        assert page.jobs
        self.assertEqual((len(page.jobs.listed), page.jobs.is_whole), (8, True))
        self.assertEqual(asked, [f"GET {self.INTERFACE}"] * 3)
        self.assertEqual((page.title, page.read_at), ("Workable", ""))
        self.assertEqual(
            page.jobs.listed[7].details,
            ("Remote; Lyon, France", "Acme 7", "on site", "Full-time"),
        )
        self.assertTrue(page.text.startswith("Every job: Remote; Lyon, France, on site, Full-time"))

    def test_the_job_that_is_selected(self) -> None:
        """It is what somebody looks at, and not the list next to it. The row names its page."""
        job = self._job(5)
        link = f"https://{self.SEARCH}?location=Lyon&selectedJobId={job['id']}"
        page, asked = _read(link, {f"{self.INTERFACE}/{job['id']}": job})
        self.assertEqual(asked, [f"GET {self.INTERFACE}/{job['id']}"])
        self.assertEqual(
            (page.title, page.read_at),
            ("Test Engineer 5 | Acme 5", f"https://jobs.workable.com/view/{job['id']}"),
        )
        self.assertIn("You build engines for small rockets", page.text)
        self.assertIsNone(page.jobs)
        # Without one, or with something else in its place, it is the list.
        for selected in ("", "../profile", "42"):
            with self.subTest(selected=selected):
                link = f"https://{self.SEARCH}?location=Lyon&selectedJobId={selected}"
                page, asked = _read(link, {self.INTERFACE: {"jobs": [job]}})
                self.assertEqual((len(_listed(page)), page.read_at), (1, ""))
                self.assertEqual(asked, [f"GET {self.INTERFACE}"])

    def test_one_employer(self) -> None:
        """All of its jobs, below its name."""
        answer = {"title": "Acme", "totalSize": 2, "jobs": [self._job(1), self._job(2)]}
        page, _ = _read(
            "https://jobs.workable.com/company/0aB1/jobs-at-acme",
            {"jobs.workable.com/api/v1/companies/0aB1": answer},
        )
        self.assertEqual((page.title, len(_listed(page))), ("Acme", 2))


class TestAPageThatLeadsAway(unittest.TestCase):
    """Greenhouse is asked itself when its page leads to a site of the employer."""

    BOARD = "job-boards.greenhouse.io/acme"
    INTERFACE = "boards-api.greenhouse.io/v1/boards/acme/jobs"
    OWN = "acme.example/careers"

    def _replies(self, own: Reply, answer: Reply, behind: str = "") -> Replies:
        """The page of the system leads to one of the employer, and its interface has `answer`."""
        away = _moved(f"https://{self.OWN}")
        return {
            f"{self.BOARD}{behind}": away,
            self.OWN: own,
            f"{self.INTERFACE}{behind.removeprefix('/jobs')}": answer,
        }

    @staticmethod
    def _job(number: int) -> dict[str, Any]:
        return {
            "id": number,
            "title": f"Test Engineer {number}",
            "company_name": "Acme",
            "location": {"name": "Lyon"},
            "internal_job_id": number + 1,
            "absolute_url": f"https://acme.example/careers?gh_jid={number}",
        }

    def test_its_list(self) -> None:
        """Whatever the site of the employer shows, also when it shows nothing or an error."""
        answer = {"jobs": [self._job(4200), self._job(4201)], "meta": {"total": 2}}
        for own in (EMPTY, 403, 404, 429, 520, EMPTY.replace("<body>", f"<body>{PROSE * 9}")):
            with self.subTest(own=own):
                page, asked = _read(f"https://{self.BOARD}", self._replies(own, answer))
                listed = [
                    (f"Test Engineer {n}", f"https://{self.BOARD}/jobs/{n}") for n in (4200, 4201)
                ]
                self.assertEqual(_listed(page), listed)
                assert page.jobs
                self.assertEqual((page.jobs.is_whole, page.read_at), (True, ""))
                self.assertEqual(asked[-1], f"GET {self.INTERFACE}")

    def test_its_filters_are_left_out(self) -> None:
        """And what says how somebody found the list is no filter."""
        answer = {"jobs": [self._job(4200)]}
        for query, is_unfiltered in (("departments[]=5", True), ("gh_src=x&error=true", False)):
            with self.subTest(query=query):
                page, _ = _read(f"https://{self.BOARD}?{query}", self._replies(EMPTY, answer))
                assert page.jobs
                self.assertEqual(page.jobs.is_unfiltered, is_unfiltered)

    def test_one_job(self) -> None:
        """With its whole text, whose marks are masked in the answer."""
        content = PROSE.replace("<", "&lt;").replace(">", "&gt;")
        answer = {**self._job(4200), "content": content}
        for region in ("", ".eu"):
            with self.subTest(region=region):
                board = self.BOARD.replace(".greenhouse", f"{region}.greenhouse")
                link = f"https://{board}/jobs/4200?gh_jid=4200"
                replies = {
                    f"{board}/jobs/4200": _moved(f"https://{self.OWN}"),
                    self.OWN: EMPTY,
                    f"{self.INTERFACE}/4200": answer,
                }
                page, _ = _read(link, replies)
                self.assertEqual(page.title, "Test Engineer 4200 | Acme")
                self.assertIn("Place: Lyon\n\nYou build engines for small rockets", page.text)
                self.assertFalse(page.jobs or page.has_no_posting)

    def test_a_job_that_is_gone(self) -> None:
        """The site of the employer shows its list, itself or an error instead."""
        for own in (EMPTY.replace("<body>", f"<body>{PROSE * 9}"), EMPTY, 520):
            with self.subTest(own=own), self.assertRaises(UnreadablePageError) as caught:
                _read(f"https://{self.BOARD}/jobs/42", self._replies(own, 404, "/jobs/42"))
            self.assertEqual(str(caught.exception), GONE)

    def test_an_employer_without_open_jobs(self) -> None:
        """Its site can be about anything else."""
        with self.assertRaises(UnreadablePageError) as caught:
            _read(f"https://{self.BOARD}", self._replies(EMPTY, {"jobs": [], "meta": {"total": 0}}))
        self.assertEqual(str(caught.exception), NO_JOBS)

    def test_a_system_that_says_nothing_to_use(self) -> None:
        """The page of the employer is read as before, or its own problem is said."""
        text = EMPTY.replace("<body>", f"<body>{PROSE * 9}")
        closed = httpx.Response(200, text="User-agent: *\nDisallow: /v1/")
        for answer in (500, "Hello", {"error": "none"}):
            for own, problem in ((text, ""), (EMPTY, BROWSER_ONLY), (429, TOO_OFTEN)):
                with self.subTest(answer=answer, problem=problem):
                    replies = self._replies(own, answer)
                    if problem:
                        with self.assertRaises(UnreadablePageError) as caught:
                            _read(f"https://{self.BOARD}", replies)
                        self.assertEqual(str(caught.exception), problem)
                    else:
                        self.assertIn("rockets", _read(f"https://{self.BOARD}", replies)[0].text)
        rules = {"boards-api.greenhouse.io/robots.txt": closed}
        page, asked = _read(f"https://{self.BOARD}", {**self._replies(text, {}), **rules})
        self.assertIn("rockets", page.text)
        self.assertEqual(asked, [f"GET {self.BOARD}", f"GET {self.OWN}"])

    def test_a_page_that_shows_its_jobs(self) -> None:
        """Nothing else is asked for, and other addresses at the system are no list."""
        jobs = "".join(f"<a href='/acme/jobs/420{n}'>Test Engineer {n}</a><br>" for n in range(4))
        page, asked = _read(f"https://{self.BOARD}", {self.BOARD: jobs})
        self.assertEqual((len(_listed(page)), asked), (4, [f"GET {self.BOARD}"]))
        for other in ("embed/job_board?for=acme", "acme/jobs", "acme/jobs/x", "", "embed"):
            with self.subTest(other=other):
                self.assertIsNone(question_instead(f"https://boards.greenhouse.io/{other}"))

    def test_a_careers_page_whose_board_leads_back(self) -> None:
        """The page shows some of the jobs, and the system has all of them."""
        some = "".join(f"<a href='/jobs/420{n}'>Test Engineer 420{n}</a><br>" for n in range(3))
        own = f"{some}<a href='/x'>View all jobs</a><script src='https://{self.BOARD}'></script>"
        answer = {"jobs": [self._job(4200 + n) for n in range(9)]}
        page, _ = _read(f"https://{self.OWN}", self._replies(own, answer))
        self.assertEqual((len(_listed(page)), page.read_at), (9, f"https://{self.BOARD}"))


class TestWhatAnInterfaceDoesNotSay(unittest.TestCase):
    """The page is read as before, and the person learns what is known."""

    LINK = "https://acme.bamboohr.com/careers/42"
    AT = "acme.bamboohr.com/careers/42/detail"

    def _problem(self, link: str, replies: Replies) -> str:
        with self.assertRaises(UnreadablePageError) as caught:
            _read(link, replies)
        return str(caught.exception)

    def test_a_site_that_does_not_allow_it(self) -> None:
        """Nothing is asked for that its rules leave out, or while it cannot show them."""
        text = EMPTY.replace("<body>", f"<body>{PROSE * 3}")
        for rules in (
            httpx.Response(200, text="User-agent: *\nDisallow: /careers/42/"),
            httpx.Response(503),
        ):
            with self.subTest(status=rules.status_code):
                page, asked = _read(
                    self.LINK,
                    {
                        "acme.bamboohr.com/robots.txt": rules,
                        "acme.bamboohr.com/careers/42": text,
                        self.AT: {"title": "Never read"},
                    },
                )
                self.assertEqual(asked, ["GET acme.bamboohr.com/careers/42"])
                self.assertIn("small rockets", page.text)

    def test_what_the_system_knows_about_an_empty_page(self) -> None:
        """That the job is gone, or that it wants a pause. Anything else needs a browser."""
        for reply, problem in (
            (404, GONE), (410, GONE), (429, TOO_OFTEN), (500, BROWSER_ONLY),
            ("Hello", BROWSER_ONLY), ({"error": "none"}, BROWSER_ONLY),
            (_moved("https://www.bamboohr.com/"), BROWSER_ONLY),
        ):  # fmt: skip
            with self.subTest(reply=reply):
                replies = {"acme.bamboohr.com/careers/42": EMPTY, self.AT: reply}
                self.assertEqual(self._problem(self.LINK, replies), problem)

    def test_a_job_or_an_employer_that_is_gone(self) -> None:
        """The system shows its list or itself instead, which is not what was asked for."""
        jobs = "".join(f"<a href='/acme/jobs/420{n}'>Test Engineer {n}</a>" for n in range(4))
        for link, to in (
            ("https://job-boards.greenhouse.io/acme/jobs/4200", "/acme?error=true"),
            ("https://acme.bamboohr.com/careers", "https://www.bamboohr.com/"),
        ):
            with self.subTest(link=link):
                here, there = httpx.URL(link), httpx.URL(link).join(to)
                replies = {
                    f"{here.host}{here.path}": _moved(to),
                    f"{there.host}{there.path}": EMPTY.replace("<body>", f"<body>{jobs}{PROSE}"),
                }
                self.assertEqual(self._problem(link, replies), GONE)

    def test_a_part_that_does_not_come(self) -> None:
        """What was read until then is used, and it is said that there is more."""

        def jobs(request: httpx.Request) -> Reply:
            if json.loads(request.content)["offset"]:
                return 429
            found = [
                {"title": f"Test Engineer {n}", "externalPath": f"/job/a_{n}", "postedOn": "Today"}
                for n in range(20)
            ]
            return {"total": 45, "jobPostings": found}

        page, asked = _read(
            "https://acme.wd3.myworkdayjobs.com/Careers",
            {"acme.wd3.myworkdayjobs.com/wday/cxs/acme/Careers/jobs": jobs},
        )
        assert page.jobs
        self.assertEqual((len(page.jobs.listed), page.jobs.total), (20, 45))
        self.assertFalse(page.jobs.is_whole)
        self.assertEqual(len(asked), 2)

    def test_answers_that_are_nothing_to_use(self) -> None:
        """No data, data without a job, and one that is nested without an end."""
        link = "https://jobs.example/1"
        for source in ("", "<html>", "{}", '{"jobs": "none"}', "[" * 100_000, '[{"title": "x"}]'):
            for is_job in (True, False):
                with self.subTest(source=source[:20], is_job=is_job):
                    self.assertIsNone(read_data(source, link, Question(link, is_job=is_job)))


if __name__ == "__main__":
    unittest.main()
