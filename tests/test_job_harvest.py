"""Whole lists of open jobs, read without a model, slowly and only where a site allows it."""

from __future__ import annotations

import io
import json
import socket
import threading
import unittest
from collections.abc import Mapping
from contextlib import redirect_stdout
from typing import Any
from urllib.parse import parse_qs, urlsplit

import httpx

from scripts import check_job_sources
from src.utils.job_fields import FIELDS
from src.utils.job_harvest import (
    MAX_TEXT_CHARS,
    NOT_A_LIST,
    NOT_ALLOWED,
    Harvest,
    JobReader,
    OpenJob,
    Pace,
    completed,
    is_board,
    jobs_on,
)
from src.utils.job_lists import ListedJob
from src.utils.job_sources import SOURCES, Source, searches_for
from src.utils.job_wishes import SeenJob, Wanted, judge
from src.utils.running_work import RunStoppedError, stoppable_run
from src.utils.site_answers import (
    NOT_FOUND,
    SITE_FAILED,
    TOO_OFTEN,
    Network,
    UnreadablePageError,
)

PUBLIC = "93.184.216.34"
GREENHOUSE = "https://boards-api.greenhouse.io/v1/boards/acme/jobs"


def _reader(sites: Mapping[str, Any], asked: list[str] | None = None) -> JobReader:
    """A reader for invented sites: by address, an answer or the number of a problem."""

    def answer(request: httpx.Request) -> httpx.Response:
        address = f"https://{request.headers['Host']}{request.url.raw_path.decode()}"
        if asked is not None:
            asked.append(address)
        held = sites.get(address, 404)
        if isinstance(held, int):
            return httpx.Response(held)
        if isinstance(held, str):
            kind = "text/plain" if address.endswith("robots.txt") else "text/html"
            return httpx.Response(200, text=held, headers={"content-type": kind})
        return httpx.Response(200, json=held)

    network = Network(lambda _host: [PUBLIC], httpx.MockTransport(answer))
    return JobReader(network, Pace(wait=lambda _seconds: None))


class BoardTest(unittest.TestCase):
    """The open interfaces of job systems."""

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
        reader = _reader({GREENHOUSE: {"jobs": [job, "?"]}, f"{GREENHOUSE}/42": text})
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
        reader = _reader(
            {
                "https://api.lever.co/v0/postings/acme?mode=json": [lever],
                "https://api.eu.lever.co/v0/postings/acme?mode=json": [lever],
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
        reader = _reader({"https://api.ashbyhq.com/posting-api/job-board/acme": {"jobs": jobs}})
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
        reader = _reader({GREENHOUSE: {"jobs": [job, nowhere]}})
        first, second = reader.read_list("https://boards.greenhouse.io/acme").jobs
        self.assertEqual(first.contract, "Intern | Games")
        self.assertEqual((first.places, second.places), (("Multiple Locations",), ()))

    def test_answers_that_are_no_list(self) -> None:
        """The reason is a sentence for the person."""
        for answer in ({"error": "x"}, "<html>Hello</html>", {"jobs": {"a": 1}}):
            with self.subTest(answer=answer), self.assertRaises(UnreadablePageError) as raised:
                _reader({GREENHOUSE: answer}).read_list("https://boards.greenhouse.io/acme")
            self.assertEqual(str(raised.exception), NOT_A_LIST)
        with self.assertRaises(UnreadablePageError):
            _reader({"https://api.lever.co/v0/postings/acme?mode=json": {}}).read_list(
                "https://jobs.lever.co/acme"
            )
        with self.assertRaises(UnreadablePageError):
            _reader({"https://api.ashbyhq.com/posting-api/job-board/acme": []}).read_list(
                "https://jobs.ashbyhq.com/acme"
            )


def _page(first: int, last: int, following: str = "") -> str:
    jobs = "".join(
        f"<li><h3><a href='/jobs/{n}-engineer'>Software Engineer Intern {n}</a></h3>"
        f"<p>Acme {n} · Lyon, France</p><p>6 months</p></li>"
        for n in range(first, last)
    )
    link = f"<a rel='next' href='{following}'>Next</a>" if following else ""
    return f"<title>Jobs</title><main><ul>{jobs}</ul>{link}</main>"


class PageListTest(unittest.TestCase):
    """Any other list, read like a page that somebody asked for."""

    def test_a_list_is_read_to_its_end(self) -> None:
        """Also when it is far too long for a model."""
        site = "https://careers.example/jobs"
        pages = {
            f"{site}{f'?page={n}' if n > 1 else ''}": _page(
                n * 300, n * 300 + 300, f"{site}?page={n + 1}" if n < 5 else ""
            )
            for n in range(1, 6)
        }
        harvest = _reader(pages).read_list(site)
        self.assertEqual((len(harvest.jobs), harvest.is_whole), (1_500, True))
        found = harvest.jobs[0]
        self.assertEqual((found.company, found.places), ("Acme 300", ("Lyon, France",)))
        self.assertEqual(found.contract, "6 months")

    def test_a_list_that_ends_early_is_not_whole(self) -> None:
        """So no job counts as gone because it was not read."""
        site = "https://careers.example/jobs"
        harvest = _reader({site: _page(1, 9, f"{site}?page=2")}).read_list(site)
        self.assertEqual((len(harvest.jobs), harvest.is_whole), (8, False))

    def test_the_page_of_a_job(self) -> None:
        """Its data also names the company, the place and the contract that its list left out."""
        page = "https://careers.example/jobs/7-engineer"
        said = {
            "@type": "JobPosting",
            "title": "Engineer",
            "hiringOrganization": {"name": "Acme"},
            "jobLocation": {"address": {"addressLocality": "Lyon", "addressCountry": "FR"}},
            "employmentType": "INTERN",
            "description": "<p>You write Rust.</p>" + "<p>We build engines.</p>" * 90,
        }
        script = f"<script type='application/ld+json'>{json.dumps(said)}</script>"
        reader = _reader({page: f"<title>Engineer</title>{script}<main>Engineer</main>"})
        found = reader.read_job(OpenJob("Engineer", page))
        self.assertIn("You write Rust.", found.text)
        self.assertEqual(found.company, "Acme")
        self.assertIn("Lyon", found.places[0])
        self.assertEqual(found.contract.casefold(), "intern")
        known = OpenJob("Engineer", page, company="Beta", places=("Paris",), contract="Stage")
        found = reader.read_job(known)
        self.assertEqual((found.company, found.places), ("Beta", ("Paris",)))

    def test_a_text_completes_what_a_list_said(self) -> None:
        """The facts that the page reader writes above a text count, and only there."""
        text = "Company: Acme\nPlace: Lyon, France\nContract: Internship\n\nYou write Rust."
        job = completed(OpenJob("Engineer", "https://careers.example/jobs/7"), text)
        self.assertEqual((job.company, job.places), ("Acme", ("Lyon, France",)))
        self.assertEqual((job.contract, job.text), ("Internship", text))
        said = completed(OpenJob("Engineer", job.url, "Beta", ("Paris",), contract="CDI"), text)
        self.assertEqual((said.company, said.places, said.contract), ("Beta", ("Paris",), "CDI"))
        plain = completed(OpenJob("Engineer", job.url), "You write Rust.")
        self.assertEqual((plain.company, plain.places, plain.contract), ("", (), ""))

    def test_cards_that_name_the_employer_and_then_the_town(self) -> None:
        """Also a town that the app does not know, and an employer that sounds like a country."""
        for line, company, place in (
            ("Acme · Le-Plessis-Robinson", "Acme", "Le-Plessis-Robinson"),
            ("Beta ID · Toulouse", "Beta ID", "Toulouse"),
        ):
            details = ("Stage 6 mois Bac +5", line, "Début janvier 2027")
            card = ListedJob("Data Analyst H/F", "https://www.stage.fr/jobs/1", details)
            with self.subTest(line=line):
                job = next(iter(jobs_on([card])))
                self.assertEqual((job.company, job.places), (company, (place,)))
                self.assertEqual(job.contract, "Stage 6 mois Bac +5 | Début janvier 2027")

    def test_a_page_with_one_job_is_not_its_card(self) -> None:
        """Everything on the page stands next to it, which says nothing about the contract."""
        around = tuple(f"Something else {number}" for number in range(12))
        page = "https://careers.example/jobs/1"
        card = ListedJob("Engineer", page, ("Acme · Lyon, France", *around))
        job = next(iter(jobs_on([card])))
        self.assertEqual((job.company, job.places, job.contract), ("Acme", ("Lyon, France",), ""))

    def test_a_list_of_one_employer(self) -> None:
        """Its jobs do not always name them, and a page of many employers does."""
        self.assertTrue(is_board("https://boards.greenhouse.io/acme"))
        self.assertTrue(is_board("https://jobs.lever.co/acme"))
        self.assertFalse(is_board("https://careers.example/jobs"))

    def test_pages_without_a_job(self) -> None:
        """A list in place of a job says nothing about it; a page without a list is none."""
        site = "https://careers.example/jobs"
        about = "https://careers.example/about"
        reader = _reader({site: _page(1, 9), about: "<title>About</title><p>We are Acme.</p>"})
        self.assertEqual(reader.read_text(OpenJob("Engineer", site)), "")
        with self.assertRaises(UnreadablePageError) as raised:
            reader.read_list(about)
        self.assertEqual(str(raised.exception), NOT_A_LIST)


class PolitenessTest(unittest.TestCase):
    """How sites are asked for what nobody clicked on."""

    def test_the_rules_of_a_site_are_kept_and_asked_for_once(self) -> None:
        """Also for the list itself, which nobody opened."""
        asked: list[str] = []
        rules = "User-agent: *\nDisallow: /jobs?\nDisallow: /jobs/"
        site = "https://careers.example"
        reader = _reader({f"{site}/robots.txt": rules, f"{site}/jobs?q=x": _page(1, 9)}, asked)
        for _ in range(2):
            with self.assertRaises(UnreadablePageError) as raised:
                reader.read_list(f"{site}/jobs?q=x")
            self.assertEqual(str(raised.exception), NOT_ALLOWED)
        with self.assertRaises(UnreadablePageError):
            reader.read_text(OpenJob("Engineer", f"{site}/jobs/7"))
        self.assertEqual(asked, [f"{site}/robots.txt"])

    def test_a_site_that_cannot_show_its_rules_did_not_forbid_anything(self) -> None:
        """Without a connection, no site says what programs may ask for. Nothing else is asked."""
        asked: list[str] = []

        def nobody(_host: str) -> list[str]:
            raise socket.gaierror(-3, "Temporary failure in name resolution")

        offline = JobReader(Network(nobody), Pace(wait=lambda _seconds: None))
        broken = _reader({"https://careers.example/robots.txt": 503}, asked)
        for reader, problem in ((offline, NOT_FOUND), (broken, SITE_FAILED)):
            for _ in range(2):
                with self.assertRaises(UnreadablePageError) as raised:
                    reader.read_list("https://careers.example/jobs")
                self.assertEqual(str(raised.exception), problem)
        self.assertEqual(asked, ["https://careers.example/robots.txt"])

    def test_a_site_that_asks_for_a_pause_gets_it(self) -> None:
        """Nothing else is asked of it in the same look, but other sites are."""
        asked: list[str] = []
        other = "https://api.lever.co/v0/postings/acme?mode=json"
        reader = _reader({GREENHOUSE: 429, other: []}, asked)
        for board in ("acme", "acme", "beta"):
            with self.assertRaises(UnreadablePageError) as raised:
                reader.read_list(f"https://boards.greenhouse.io/{board}")
            self.assertEqual((str(raised.exception), raised.exception.status), (TOO_OFTEN, 429))
        self.assertEqual(asked.count(GREENHOUSE), 1)
        self.assertEqual(len([a for a in asked if "greenhouse" in a]), 2)
        self.assertEqual(reader.read_list("https://jobs.lever.co/acme"), Harvest((), 0, True))

    def test_requests_to_one_site_have_a_pause_between_them(self) -> None:
        """Each system its own, and none between two sites."""
        waited: list[float] = []
        pace = Pace(clock=lambda: 100.0, wait=waited.append)
        for host in ("a.example", "b.example", "a.example", "a.example"):
            pace.before(host)
        self.assertEqual(waited, [1.0, 2.0])
        waited.clear()
        for _ in range(2):
            pace.before("boards-api.greenhouse.io")
            pace.before("acme.wd3.myworkdayjobs.com")
            pace.before("api.lever.co")
        # Lever asks for a second in its rules.
        self.assertEqual([round(seconds, 1) for seconds in waited], [0.3, 2.0, 1.0])

    def test_a_look_that_is_stopped_asks_nothing_more(self) -> None:
        """Not even after a pause."""
        stop = threading.Event()
        stop.set()
        asked: list[str] = []
        with stoppable_run(stop), self.assertRaises(RunStoppedError):
            _reader({GREENHOUSE: {"jobs": []}}, asked).read_list(
                "https://boards.greenhouse.io/acme"
            )
        self.assertEqual(asked, [])


class SourceTest(unittest.TestCase):
    """Where the app looks, and the searches it prepares."""

    def test_the_sources(self) -> None:
        """Each has a key of its own, and an address that a person can open."""
        self.assertEqual(len({source.key for source in SOURCES}), len(SOURCES))
        for source in SOURCES:
            with self.subTest(source=source.name):
                self.assertRegex(source.url, r"^https://[\w./-]+$")
                self.assertRegex(source.key, r"^[\w.-]+$")
                self.assertNotIn(":", source.name)
        employer = next(source for source in SOURCES if source.is_employer)
        self.assertEqual(employer.lists_for({"quant"}, {"internship"}), (employer.url,))

    def test_a_site_with_many_employers_is_searched(self) -> None:
        """For the fields and levels of the person only; it can have no list for them."""
        site = next(source for source in SOURCES if not source.is_employer)
        lists = site.lists_for({"quant", "data"}, {"internship", "apprenticeship"})
        asked = [parse_qs(urlsplit(url).query) for url in lists]
        self.assertEqual({query["type"][0] for query in asked}, {"stage", "alternance"})
        self.assertIn("quantitatif", {query["q"][0] for query in asked})
        self.assertNotIn("logiciel", {query["q"][0] for query in asked})
        self.assertEqual(site.lists_for({"quant"}, {"regular"}), [])

    def test_searches_for_sites_that_no_program_may_read(self) -> None:
        """With words instead of the filters of a site, which hide what employers left out."""
        searches = searches_for({"quant"}, {"internship"}, ["France", "Japan"])
        by_site = {(search.site, search.country): search.url for search in searches}
        self.assertIn(("Welcome to the Jungle", "France"), by_site)
        self.assertNotIn(("Welcome to the Jungle", "Japan"), by_site)
        linkedin = parse_qs(urlsplit(by_site["LinkedIn", "France"]).query)
        self.assertEqual(linkedin["location"], ["France"])
        self.assertEqual(
            linkedin["keywords"],
            ["(quantitative OR quant OR trading) AND (intern OR internship OR stage OR stagiaire)"],
        )
        self.assertNotIn("f_JT", linkedin)
        self.assertTrue(by_site["Indeed", "France"].startswith("https://fr.indeed.com/"))

    def test_searches_without_a_country_or_a_level(self) -> None:
        """Whoever takes any job is not limited to those for beginners."""
        searches = searches_for(set(FIELDS), {"internship", "regular"}, [])
        self.assertLess({"software", "quant"}, {search.field for search in searches})
        linkedin = parse_qs(urlsplit(searches[0].url).query)
        self.assertNotIn("location", linkedin)
        self.assertNotIn("intern", linkedin["keywords"][0])

    def test_the_check_of_the_sources(self) -> None:
        """It says which one has a problem, or belongs to somebody else."""
        source = Source("acme", "Acme Capital", "https://boards.greenhouse.io/acme", "quant")
        job = OpenJob("Engineer", "https://x.example/1", company="Acme")
        self.assertEqual(
            check_job_sources.describe(source, Harvest((job,), 1, True)),
            "  Acme Capital: 1 of 1 (Acme)",
        )
        other = Harvest((OpenJob("Welder", "https://x.example/1", company="Zenith"),), 1, True)
        self.assertTrue(check_job_sources.describe(source, other).startswith("? "))
        self.assertTrue(check_job_sources.describe(source, Harvest((), 0, True)).startswith("? "))
        name = "https://boards-api.greenhouse.io/v1/boards/imc/jobs"
        found = {"jobs": [{"title": "Trader", "absolute_url": "https://imc.example/1"}]}
        said = io.StringIO()
        with redirect_stdout(said):
            self.assertEqual(check_job_sources.main(["IMC"], _reader({name: found})), 0)
            self.assertEqual(check_job_sources.main(["IMC"], _reader({name: 404})), 1)
        self.assertIn("  IMC Trading: 1 of 1", said.getvalue())
        self.assertIn("! IMC Trading: This page no longer exists", said.getvalue())


if __name__ == "__main__":
    unittest.main()
