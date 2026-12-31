"""The lists that job systems give to programs: whole, and with whatever is said about each job."""

from __future__ import annotations

import json
import unittest

from src.utils.job_boards import is_board
from src.utils.job_harvest import NOT_A_LIST, NOT_ALLOWED
from src.utils.job_wishes import SeenJob, Wanted, judge
from src.utils.open_jobs import MAX_TEXT_CHARS
from src.utils.site_answers import UnreadablePageError
from tests.invented_sites import reader_for

GREENHOUSE = "https://boards-api.greenhouse.io/v1/boards/acme/jobs"
LEVER = "https://api.lever.co/v0/postings/acme?mode=json&skip=0&limit=400"


class JobSystemTest(unittest.TestCase):
    """Those that answer with data."""

    def test_greenhouse_with_what_only_its_extra_fields_say(self) -> None:
        """An internship that is named like the job itself, in a place that stands elsewhere."""
        job = {
            "id": 42,
            "title": " Quantitative  Researcher ",
            "absolute_url": "https://acme.example/jobs?gh_jid=42",
            "company_name": "Acme",
            "location": {"name": "Hybrid"},
            "first_published": "2026-12-07T22:26:44-05:00",
            "application_deadline": "2027-01-31T00:00:00Z",
            "metadata": [
                {"name": "Employment Type", "value": "Intern"},
                {"name": "Job Posting Location", "value": ["Paris, France", "London, UK"]},
                {"name": "Department", "value": "Research"},
                {"name": "Time Type", "value": "Full time"},
                {"name": "Cost Center", "value": "12 - Sales"},
                {"name": "Contact", "value": {"email": "x"}},
            ],
        }
        text = {"title": "Quantitative Researcher", "content": "&lt;p&gt;You know Rust.&lt;/p&gt;"}
        reader = reader_for({GREENHOUSE: {"jobs": [job, "?"]}, f"{GREENHOUSE}/42": text})
        for url in ("https://boards.greenhouse.io/acme", "https://job-boards.greenhouse.io/acme/"):
            harvest = reader.read_list(url)
        self.assertEqual((harvest.total, harvest.is_whole), (1, True))
        found = harvest.jobs[0]
        self.assertEqual((found.title, found.company), ("Quantitative Researcher", "Acme"))
        self.assertEqual(found.places, ("Hybrid", "Paris, France", "London, UK"))
        self.assertEqual((found.contract, found.department), ("Intern", "Research"))
        self.assertEqual((found.posted_at, found.closes_at), ("2026-12-07", "2027-01-31"))
        self.assertEqual(reader.read_text(found), "You know Rust.")
        seen = SeenJob(found.title, found.contract, found.department, places=found.places)
        judged = judge(seen, Wanted(frozenset({"quant"}), frozenset({"internship"})))
        self.assertEqual(judged.left_out, "")
        there = [place.country for place in judged.where]
        self.assertEqual(there, ["France", "United Kingdom"])

    def test_lever_and_ashby_have_the_texts_in_the_list(self) -> None:
        """So no page is opened for them."""
        lever = {
            "text": "Data Engineer",
            "hostedUrl": "https://jobs.lever.co/acme/1",
            "categories": {
                "commitment": "Stage de fin d'études",
                "allLocations": ["Paris", "Lyon"],
                "department": "Tech",
                "team": "Data",
            },
            "workplaceType": "hybrid",
            "createdAt": 1_780_308_447_891,
            "descriptionPlain": "You build pipelines.",
            "lists": [{"text": "Profile", "content": "<li>Python</li><li>SQL</li>"}],
            "additionalPlain": "",
        }
        ashby = {
            "title": "ML Intern",
            "jobUrl": "https://jobs.ashbyhq.com/acme/2",
            "location": "Lausanne",
            "address": {"postalAddress": {"addressCountry": "Switzerland"}},
            "secondaryLocations": [{"location": "Paris, France"}],
            "isRemote": True,
            "employmentType": "Intern",
            "department": "R&D",
            "team": "R&D",
            "publishedAt": "2026-12-01T10:00:00Z",
            "descriptionPlain": "You train models.",
        }
        asked: list[str] = []
        reader = reader_for(
            {
                "https://api.lever.co/v0/postings/acme?mode=json&skip=0&limit=400": [lever],
                "https://api.eu.lever.co/v0/postings/acme?mode=json&skip=0&limit=400": [lever],
                "https://api.ashbyhq.com/posting-api/job-board/acme%20ai": {
                    "jobs": [{**ashby, "isListed": False, "jobUrl": "https://x.example"}, ashby]
                },
            },
            asked,
        )
        found = reader.read_list("https://jobs.lever.co/acme").jobs[0]
        self.assertEqual((found.places, found.workplace), (("Paris", "Lyon"), "hybrid"))
        self.assertEqual(
            (found.contract, found.department), ("Stage de fin d'études", "Tech | Data")
        )
        self.assertEqual(found.posted_at, "2026-06-01")
        self.assertIn("Profile\n", found.text)
        self.assertIn("SQL", found.text)
        self.assertEqual(len(reader.read_list("https://jobs.eu.lever.co/acme").jobs), 1)
        (found,) = reader.read_list("https://jobs.ashbyhq.com/acme%20ai").jobs
        self.assertEqual(found.places, ("Lausanne, Switzerland", "Paris, France"))
        self.assertEqual((found.workplace, found.department), ("Remote", "R&D"))
        before = len(asked)
        self.assertEqual(reader.read_text(found), "You train models.")
        self.assertEqual(len(asked), before)

    def test_what_cannot_be_stored_is_left_out_or_cut(self) -> None:
        """No title, no page, the same page twice, and a text without an end."""
        page = "https://jobs.ashbyhq.com/acme/1"
        jobs = [
            {"title": "", "jobUrl": page},
            {"title": "No page", "jobUrl": "javascript:alert(1)"},
            {"title": "Data\x00 Intern", "jobUrl": page, "descriptionPlain": "a" * 50_000},
            {"title": "The same", "jobUrl": page, "publishedAt": 7, "isRemote": "?"},
            {"title": 12, "jobUrl": None},
        ]
        reader = reader_for({"https://api.ashbyhq.com/posting-api/job-board/acme": {"jobs": jobs}})
        (found,) = reader.read_list("https://jobs.ashbyhq.com/acme").jobs
        self.assertEqual(len(found.text), MAX_TEXT_CHARS)
        self.assertNotIn("\x00", found.title)

    def test_what_job_systems_fill_a_field_with(self) -> None:
        """An answer to a question that nobody sees is no kind of contract, and no place."""
        extra = {
            "Career Page Section": ["Intern", "Games"],
            "Is Contractor Type": "No",
            "Job Level": "6",
            "Career Site": "us",
            "Requisition Type": "Headcount Requisition",
            "Candidate Type": "Intern",
            "Contract Label": "Acme",
        }
        job = {
            "id": 1,
            "title": "Tools Engineer",
            "absolute_url": "https://boards.greenhouse.io/acme/jobs/1",
            "company_name": "Acme",
            "location": {"name": "BLANK,BLANK,Multiple Locations"},
            "metadata": [{"name": name, "value": value} for name, value in extra.items()],
        }
        nowhere = {**job, "absolute_url": f"{job['absolute_url']}2", "location": {"name": "N/A"}}
        reader = reader_for({GREENHOUSE: {"jobs": [job, nowhere]}})
        first, second = reader.read_list("https://boards.greenhouse.io/acme").jobs
        self.assertEqual(first.contract, "Intern | Games")
        self.assertEqual((first.places, second.places), (("Multiple Locations",), ()))

    def test_answers_that_are_no_list(self) -> None:
        """The reason is a sentence for the person."""
        for answer in ({"error": "x"}, "<html>Hello</html>", {"jobs": {"a": 1}}):
            with self.subTest(answer=answer), self.assertRaises(UnreadablePageError) as raised:
                reader_for({GREENHOUSE: answer}).read_list("https://boards.greenhouse.io/acme")
            self.assertEqual(str(raised.exception), NOT_A_LIST)
        with self.assertRaises(UnreadablePageError):
            reader_for({LEVER: {}}).read_list("https://jobs.lever.co/acme")
        with self.assertRaises(UnreadablePageError):
            reader_for({"https://api.ashbyhq.com/posting-api/job-board/acme": []}).read_list(
                "https://jobs.ashbyhq.com/acme"
            )

    def test_a_long_list_of_lever_comes_in_parts(self) -> None:
        """All texts of a large employer are more than one answer can be."""
        part = [
            {"text": f"Engineer {n}", "hostedUrl": f"https://jobs.lever.co/acme/{n}"}
            for n in range(401)
        ]
        following = LEVER.replace("skip=0", "skip=400")
        harvest = reader_for({LEVER: part[:400], following: part[400:]}).read_list(
            "https://jobs.lever.co/acme"
        )
        self.assertEqual((len(harvest.jobs), harvest.is_whole), (401, True))
        # When a later part cannot be read or understood, the first ones are not lost.
        problems: tuple[object, ...] = ({}, 503, 429)
        for problem in problems:
            harvest = reader_for({LEVER: part[:400], following: problem}).read_list(
                "https://jobs.lever.co/acme"
            )
            self.assertEqual((len(harvest.jobs), harvest.is_whole), (400, False))

    def test_workable(self) -> None:
        """One job in two towns, one of which its employer does not show, and one without a mark."""
        job = {
            "title": "Nurse",
            "shortcode": "A1",
            "employment_type": "Part-time",
            "experience": "Entry level",
            "telecommuting": True,
            "department": "Care",
            "function": "Health Care Provider",
            "published_on": "2026-12-07",
            "locations": [
                {"city": "Leeds", "region": "England", "country": "United Kingdom"},
                {"city": "Hull", "country": "United Kingdom", "hidden": True},
            ],
            "description": "<h3>Your day</h3><ul><li>You look after people.</li></ul>",
        }
        address = "https://apply.workable.com/api/v1/widget/accounts/acme?details=true"
        (found,) = (
            reader_for({address: {"name": "Acme Care", "jobs": [job, {"title": "Cook"}]}})
            .read_list("https://apply.workable.com/acme/")
            .jobs
        )
        self.assertEqual(found.url, "https://apply.workable.com/acme/j/A1/")
        self.assertEqual((found.company, found.workplace), ("Acme Care", "Remote"))
        self.assertEqual(found.places, ("Leeds, England, United Kingdom",))
        self.assertEqual(found.contract, "Part-time | Entry level")
        self.assertEqual((found.posted_at, found.text[:8]), ("2026-12-07", "Your day"))

    def test_breezy(self) -> None:
        """It has no texts, so these come from the pages."""
        there = {
            "city": "Toulouse",
            "state": {"name": "Occitanie"},
            "country": {"name": "France"},
            "is_remote": True,
            "remote_details": {"value": "hybrid"},
        }
        job = {
            "name": "Optical Engineer",
            "url": "https://acme.breezy.hr/p/1-optical-engineer",
            "published_date": "2026-10-27T04:38:38.047Z",
            "type": {"name": "Full-Time"},
            "location": there,
            "department": "Optics",
            "company": {"name": "Acme"},
        }
        address = "https://acme.breezy.hr/json"
        (found,) = reader_for({address: [job]}).read_list("https://acme.breezy.hr/").jobs
        self.assertEqual(found.places, ("Toulouse, Occitanie, France",))
        self.assertEqual(found.workplace, "hybrid")
        self.assertEqual((found.contract, found.posted_at), ("Full-Time", "2026-10-27"))
        with self.assertRaises(UnreadablePageError):
            reader_for({address: {}}).read_list("https://acme.breezy.hr/")

    def test_beisen_is_asked_part_by_part(self) -> None:
        """With the days and places that it only gives when it is asked for them."""

        def question(part: int) -> str:
            sends = {
                "PageIndex": part,
                "PageSize": 100,
                "KeyWords": "",
                "SpecialType": 0,
                "DisplayFields": ["Category", "Kind", "LocId", "PostDate"],
            }
            return f"https://acme.zhiye.com/api/Jobad/GetJobAdPageList {json.dumps(sends)}"

        job = {
            "JobAdName": "前端开发实习生",
            "CategoryId": "3",
            "Category": "实习生招聘",
            "Kind": "实习",
            "PostDate": "2026-12-25T16:26:48",
            "EndTime": "0001-01-01T00:00:00",
            "LocNames": ["Shanghai"],
            "Duty": "You write pages.\nYou test them.",
            "Require": "You know JavaScript.",
        }
        jobs = [{**job, "Id": f"a{n}"} for n in range(100)]
        # This one is only for people who work there.
        last = [{**job, "Id": "b1"}, {**job, "Id": "b2", "CategoryId": "4"}]
        asked: list[str] = []
        harvest = reader_for(
            {question(0): {"Count": 102, "Data": jobs}, question(1): {"Count": 102, "Data": last}},
            asked,
        ).read_list("https://acme.zhiye.com/")
        self.assertEqual((len(harvest.jobs), harvest.total, harvest.is_whole), (101, 101, True))
        found = harvest.jobs[-1]
        self.assertEqual(found.url, "https://acme.zhiye.com/intern/detail?jobAdId=b1")
        self.assertEqual((found.posted_at, found.closes_at), ("2026-12-25", ""))
        self.assertEqual(found.places, ("Shanghai, China",))
        self.assertIn("You test them.\n\nYou know JavaScript.", found.text)
        with self.assertRaises(UnreadablePageError):
            reader_for({question(0): {"Code": 500}}).read_list("https://acme.zhiye.com/")

    def test_a_list_of_one_employer(self) -> None:
        """Its jobs do not always name them, and a page of many employers does."""
        for url in (
            "https://boards.greenhouse.io/acme", "https://jobs.lever.co/acme",
            "https://acme.teamtailor.com/jobs", "https://careers.acme.teamtailor.com",
            "https://join.com/companies/acme", "https://acme.bamboohr.com/careers",
            "https://ats.rippling.com/acme/jobs", "https://hrmos.co/pages/acme/jobs",
            "https://acme.wd3.myworkdayjobs.com/en-US/Careers",
        ):  # fmt: skip
            with self.subTest(url=url):
                self.assertTrue(is_board(url))
        for url in (
            "https://careers.example/jobs", "https://www.teamtailor.com/jobs",
            "https://www.gupy.io/", "https://join.com/jobs", "https://apply.workable.com/api",
        ):  # fmt: skip
            with self.subTest(url=url):
                self.assertFalse(is_board(url))


def _feed(inside: str, *, tag: str = "rss") -> str:
    # Some feeds begin with an empty line, and have characters that no feed may have.
    return f'\n<?xml version="1.0" encoding="UTF-8"?>\n<{tag}>{inside}\x0b</{tag}>'


class FeedTest(unittest.TestCase):
    """Those that answer with a feed, with all jobs and their texts."""

    def test_teamtailor(self) -> None:
        """The employer is the title of the feed, and a job can be in several towns."""
        item = """
            <item><title>Nurse &amp;amp; Carer</title>
            <description>&lt;h2&gt;Your day&lt;/h2&gt;&lt;ul&gt;&lt;li&gt;Care&lt;/li&gt;&lt;/ul&gt;
            </description><pubDate>Mon, 28 Dec 2026 19:35:15 +0100</pubDate>
            <link>https://acme.teamtailor.com/jobs/1-nurse</link><remoteStatus>none</remoteStatus>
            <tt:locations xmlns:tt="https://teamtailor.com/locations">
            <tt:location><tt:name/><tt:city>Oslo</tt:city><tt:country>Norway</tt:country>
            </tt:location><tt:location><tt:name>Bergen</tt:name><tt:city/></tt:location>
            </tt:locations>
            <tt:department xmlns:tt="https://teamtailor.com/locations">Health</tt:department>
            </item><item><title>Cook</title><link/><remoteStatus>hybrid</remoteStatus></item>"""
        feed = _feed(f"<channel><title>Acme</title>{item}</channel>")
        reader = reader_for({"https://acme.teamtailor.com/jobs.rss": feed})
        harvest = reader.read_list("https://acme.teamtailor.com/jobs")
        self.assertEqual((harvest.total, harvest.is_whole), (1, True))
        found = harvest.jobs[0]
        self.assertEqual((found.title, found.company), ("Nurse & Carer", "Acme"))
        self.assertEqual((found.places, found.workplace), (("Oslo, Norway", "Bergen"), ""))
        self.assertEqual((found.posted_at, found.department), ("2026-12-28", "Health"))
        self.assertTrue(found.text.startswith("Your day\n"))

    def test_teamtailor_with_more_jobs_than_one_feed_has(self) -> None:
        """It has 100 at most and does not say that there are more, so the next ones are asked."""

        def feed(first: int, last: int) -> str:
            items = (
                f"<item><title>Nurse {n}</title><link>https://acme.example/jobs/{n}</link></item>"
                for n in range(first, last)
            )
            return _feed(f"<channel><title>Acme</title>{''.join(items)}</channel>")

        asked: list[str] = []
        sites = {
            "https://acme.example/jobs.rss": feed(0, 100),
            "https://acme.example/jobs.rss?offset=100": feed(100, 200),
            "https://acme.example/jobs.rss?offset=200": feed(200, 230),
        }
        # An employer can have the site at its own address, which the list of the sources says.
        reader = reader_for(sites, asked)
        harvest = reader.read_list("https://acme.example/jobs", "teamtailor")
        self.assertEqual((len(harvest.jobs), harvest.is_whole), (230, True))
        self.assertEqual(len([one for one in asked if "jobs.rss" in one]), 3)

    def test_recruitee(self) -> None:
        """Its texts are masked twice."""
        offer = """
            <offer><title>Chef &amp;amp;amp; Manager</title><company-name>Acme</company-name>
            <remote type="boolean">false</remote><hybrid type="boolean">true</hybrid>
            <description>&amp;lt;p&amp;gt;You cook.&amp;lt;/p&amp;gt;</description>
            <requirements>&amp;lt;p&amp;gt;You can cook.&amp;lt;/p&amp;gt;</requirements>
            <city>Venlo</city><state-name>Limburg</state-name><country>Nederland</country>
            <employment-type-code>fulltime_fixed_term</employment-type-code>
            <experience-code>experienced</experience-code><department>Kitchen</department>
            <published-at>2026-11-05 15:26:21 UTC</published-at><close-at>2027-01-31</close-at>
            <careers-url>https://acme.recruitee.com/o/chef{0}</careers-url>{1}</offer>"""
        there = "<location><city>Rome</city><country>Italy</country></location>"
        two = offer.format("-2", f"<locations>{there}</locations>")
        feed = _feed(f"<offers>{offer.format('', '')}{two}</offers>", tag="hash")
        reader = reader_for({"https://acme.recruitee.com/api/offers.xml": feed})
        first, second = reader.read_list("https://acme.recruitee.com/").jobs
        self.assertEqual((first.title, first.company), ("Chef & Manager", "Acme"))
        self.assertEqual(first.places, ("Venlo, Limburg, Nederland",))
        self.assertEqual(second.places, ("Rome, Italy",))
        self.assertEqual(first.workplace, "hybrid")
        self.assertEqual(first.contract, "fulltime fixed term | experienced")
        self.assertEqual((first.posted_at, first.closes_at), ("2026-11-05", "2027-01-31"))
        self.assertEqual(first.text, "You cook.\n\nYou can cook.")

    def test_personio(self) -> None:
        """The text comes in parts, each with its heading."""
        position = """
            <position><id>7</id><subcompany>Acme GmbH</subcompany><office>Berlin</office>
            <additionalOffices><office>Hamburg</office></additionalOffices>
            <department>Finance &amp; Tax</department>
            <recruitingCategory>Office</recruitingCategory><name>Accountant (m/f/d)</name>
            <jobDescriptions><jobDescription><name>Your tasks</name>
            <value><![CDATA[<ul><li>You count.</li></ul>]]></value></jobDescription>
            </jobDescriptions><employmentType>working_student</employmentType>
            <schedule>part-time</schedule><createdAt>2026-11-25T18:31:28+00:00</createdAt>
            </position>"""
        reader = reader_for(
            {"https://acme.jobs.personio.de/xml": _feed(position, tag="workzag-jobs")}
        )
        (found,) = reader.read_list("https://acme.jobs.personio.de/").jobs
        self.assertEqual(found.url, "https://acme.jobs.personio.de/job/7")
        self.assertEqual(found.places, ("Berlin", "Hamburg"))
        self.assertEqual(found.contract, "working student | part-time")
        self.assertEqual(found.department, "Finance & Tax | Office")
        self.assertTrue(found.text.startswith("Your tasks\n"))

    def test_feeds_that_are_not_read(self) -> None:
        """One that declares words of its own can grow without end, and others are no feed."""
        begins = '<?xml version="1.0"?>'
        bomb = f'{begins}<!DOCTYPE x [<!ENTITY a "aaaa">]><rss><channel>&a;</channel></rss>'
        lists = {
            "https://acme.teamtailor.com": "https://acme.teamtailor.com/jobs.rss",
            "https://acme.recruitee.com": "https://acme.recruitee.com/api/offers.xml",
            "https://acme.jobs.personio.com": "https://acme.jobs.personio.com/xml",
        }
        answers = (bomb, "<html><p>Hello", f"{begins}<other/>", f"{begins}<a>", "")
        for url, address in lists.items():
            for answer in answers:
                with self.subTest(url=url, answer=answer):
                    with self.assertRaises(UnreadablePageError) as raised:
                        reader_for({address: answer}).read_list(url)
                    self.assertEqual(str(raised.exception), NOT_A_LIST)

    def test_a_feed_at_the_site_of_the_employer(self) -> None:
        """A job system can lead there, where other rules count."""
        there = "https://jobs.acme.example/jobs.rss"
        item = "<item><title>Cook</title><link>https://jobs.acme.example/jobs/1</link></item>"
        sites = {
            "https://acme.teamtailor.com/jobs.rss": f"-> {there}",
            there: _feed(f"<channel><title>Acme</title>{item}</channel>"),
        }
        url = "https://acme.teamtailor.com/jobs"
        self.assertEqual(len(reader_for(sites).read_list(url).jobs), 1)
        rules = {"https://jobs.acme.example/robots.txt": "User-agent: *\nDisallow: /"}
        with self.assertRaises(UnreadablePageError) as raised:
            reader_for({**sites, **rules}).read_list(url)
        self.assertEqual(str(raised.exception), NOT_ALLOWED)


class PageDataTest(unittest.TestCase):
    """Those whose page holds the whole list as data, and shows only a part of it."""

    @staticmethod
    def _page(data: object, mark: str = "__NEXT_DATA__") -> str:
        return f'<script id="{mark}" type="application/json">{json.dumps(data)}</script>{" " * 200}'

    def test_gupy(self) -> None:
        """Its kinds of contract have names of the system."""
        jobs = [
            {
                "id": number,
                "title": "Analista de Dados",
                "type": kind,
                "department": "Tecnologia",
                "workplace": {
                    "address": {"city": "Recife", "state": "Pernambuco", "country": "Brasil"},
                    "workplaceType": "hybrid",
                },
            }
            for number, kind in enumerate(("vacancy_type_internship", "vacancy_type_other"))
        ]
        props = {"careerPage": {"name": "Acme", "about": "We are Acme. " * 20}, "jobs": jobs}
        page = self._page({"props": {"pageProps": props}})
        first, second = (
            reader_for({"https://acme.gupy.io/": page}).read_list("https://acme.gupy.io/").jobs
        )
        self.assertEqual((first.url, first.company), ("https://acme.gupy.io/jobs/0", "Acme"))
        self.assertEqual(first.places, ("Recife, Pernambuco, Brasil",))
        self.assertEqual((first.workplace, first.contract), ("hybrid", "Estágio"))
        self.assertEqual(second.contract, "other")
        with self.assertRaises(UnreadablePageError):
            reader_for({"https://acme.gupy.io/": "<p>Hello"}).read_list("https://acme.gupy.io/")

    def test_join_page_after_page(self) -> None:
        """Five jobs on each."""

        def page(number: int, *names: str) -> str:
            items = [
                {
                    "idParam": f"{name}-1",
                    "title": name,
                    "workplaceType": "ONSITE",
                    "city": {"cityName": "Lausanne", "countryName": "Switzerland"},
                    "employmentType": {"name": "Employee"},
                    "category": {"name": "Finance"},
                }
                for name in names
            ]
            parts = {"page": number, "pageCount": 2, "total": 3}
            about = {"name": "Acme", "desc": "We are Acme. " * 20}
            jobs = {"items": items, "pagination": parts}
            return self._page({"pageData": {"jobs": jobs, "company": about}}, "island-page-data")

        at = "https://join.com/companies/acme"
        sites = {at: page(1, "Clerk", "Cook"), f"{at}?page=2": page(2, "Nurse")}
        harvest = reader_for(sites).read_list(at)
        self.assertEqual((len(harvest.jobs), harvest.is_whole), (3, True))
        self.assertEqual(harvest.jobs[2].url, f"{at}/Nurse-1")
        self.assertEqual(harvest.jobs[0].places, ("Lausanne, Switzerland",))
        with self.assertRaises(UnreadablePageError):
            reader_for({at: "<p>Hello"}).read_list(at)

    def test_talentio(self) -> None:
        """The list is in an attribute of its page, group by group."""
        at = "https://open.talentio.com/r/1/c/acme/homes/7"
        page = "https://open.talentio.com/r/1/c/acme/pages/1"
        pages = [{"name": "Engineer", "publishedUrl": page}]
        home = {"recruitmentPageGroups": [{"recruitmentOpenPages": pages}, {}], "x": "y" * 200}
        data = json.dumps({"recruitmentOpenPageHome": home}).replace('"', "&quot;")
        reader = reader_for({at: f'<div data-react-props="{data}"></div>'})
        self.assertEqual([job.title for job in reader.read_list(at).jobs], ["Engineer"])
        with self.assertRaises(UnreadablePageError):
            reader_for({at: "<p>Hello"}).read_list(at)
