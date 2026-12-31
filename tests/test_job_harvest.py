"""Whole lists of open jobs, read without a model, slowly and only where a site allows it."""

from __future__ import annotations

import io
import json
import socket
import threading
import unittest
from contextlib import redirect_stdout
from urllib.parse import parse_qs, urlsplit

from scripts import check_job_sources
from src.utils.job_fields import FIELDS
from src.utils.job_harvest import (
    NOT_A_LIST,
    NOT_ALLOWED,
    JobReader,
    Pace,
    completed,
    jobs_on,
)
from src.utils.job_lists import ListedJob
from src.utils.job_sources import SOURCES, Source, searches_for
from src.utils.open_jobs import Harvest, OpenJob
from src.utils.running_work import RunStoppedError, stoppable_run
from src.utils.site_answers import (
    NOT_FOUND,
    SITE_FAILED,
    TOO_OFTEN,
    Network,
    UnreadablePageError,
)
from tests.invented_sites import reader_for

GREENHOUSE = "https://boards-api.greenhouse.io/v1/boards/acme/jobs"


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
        harvest = reader_for(pages).read_list(site)
        self.assertEqual((len(harvest.jobs), harvest.is_whole), (1_500, True))
        found = harvest.jobs[0]
        self.assertEqual((found.company, found.places), ("Acme 300", ("Lyon, France",)))
        self.assertEqual(found.contract, "6 months")

    def test_a_list_that_ends_early_is_not_whole(self) -> None:
        """So no job counts as gone because it was not read."""
        site = "https://careers.example/jobs"
        harvest = reader_for({site: _page(1, 9, f"{site}?page=2")}).read_list(site)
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
        reader = reader_for({page: f"<title>Engineer</title>{script}<main>Engineer</main>"})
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

    def test_pages_without_a_job(self) -> None:
        """A list in place of a job says nothing about it; a page without a list is none."""
        site = "https://careers.example/jobs"
        about = "https://careers.example/about"
        reader = reader_for({site: _page(1, 9), about: "<title>About</title><p>We are Acme.</p>"})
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
        reader = reader_for({f"{site}/robots.txt": rules, f"{site}/jobs?q=x": _page(1, 9)}, asked)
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
        broken = reader_for({"https://careers.example/robots.txt": 503}, asked)
        for reader, problem in ((offline, NOT_FOUND), (broken, SITE_FAILED)):
            for _ in range(2):
                with self.assertRaises(UnreadablePageError) as raised:
                    reader.read_list("https://careers.example/jobs")
                self.assertEqual(str(raised.exception), problem)
        self.assertEqual(asked, ["https://careers.example/robots.txt"])

    def test_a_site_that_asks_for_a_pause_gets_it(self) -> None:
        """Nothing else is asked of it in the same look, but other sites are."""
        asked: list[str] = []
        other = "https://api.lever.co/v0/postings/acme?mode=json&skip=0&limit=400"
        reader = reader_for({GREENHOUSE: 429, other: []}, asked)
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

    def test_the_lists_of_a_job_system_are_one_site(self) -> None:
        """Whatever they are called: each employer has an address of its own there."""
        waited: list[float] = []
        pace = Pace(clock=lambda: 100.0, wait=waited.append)
        for host in ("acme.teamtailor.com", "beta.teamtailor.com", "acme.recruitee.com"):
            pace.before(host)
        self.assertEqual(waited, [0.5])

    def test_the_pause_that_the_rules_of_a_site_ask_for(self) -> None:
        """It counts when it is longer than the app's own, and never without an end."""
        for rules, seconds in (("Crawl-delay: 4", 4.0), ("Crawl-delay: 9999", 10.0)):
            waited: list[float] = []
            pace = Pace(clock=lambda: 100.0, wait=waited.append)
            site = "https://careers.example"
            sites = {f"{site}/robots.txt": f"User-agent: *\n{rules}", f"{site}/jobs": _page(1, 9)}
            reader_for(sites, pace=pace).read_list(f"{site}/jobs")
            with self.subTest(rules=rules):
                self.assertEqual(waited, [1.0])
                pace.before("careers.example")
                self.assertEqual(waited[-1], 1.0 + seconds)

    def test_a_site_that_leads_to_another_one(self) -> None:
        """The rules of the other one count for what is there."""
        here, there = "https://careers.example/jobs", "https://jobs.example/open"
        asked: list[str] = []
        sites = {here: f"-> {there}", there: _page(1, 9)}
        self.assertEqual(len(reader_for(sites, asked).read_list(here).jobs), 8)
        self.assertIn("https://jobs.example/robots.txt", asked)
        rules = {"https://jobs.example/robots.txt": "User-agent: *\nDisallow: /open"}
        asked.clear()
        with self.assertRaises(UnreadablePageError) as raised:
            reader_for({**sites, **rules}, asked).read_list(here)
        self.assertEqual(str(raised.exception), NOT_ALLOWED)
        self.assertNotIn(there, asked)

    def test_a_look_that_is_stopped_asks_nothing_more(self) -> None:
        """Not even after a pause."""
        stop = threading.Event()
        stop.set()
        asked: list[str] = []
        with stoppable_run(stop), self.assertRaises(RunStoppedError):
            reader_for({GREENHOUSE: {"jobs": []}}, asked).read_list(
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
            self.assertEqual(check_job_sources.main(["IMC"], reader_for({name: found})), 0)
            self.assertEqual(check_job_sources.main(["IMC"], reader_for({name: 404})), 1)
        self.assertIn("  IMC Trading: 1 of 1", said.getvalue())
        self.assertIn("! IMC Trading: This page no longer exists", said.getvalue())


if __name__ == "__main__":
    unittest.main()
