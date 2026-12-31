"""The lists of large employers: the newest jobs in the countries that somebody looks for."""

from __future__ import annotations

import datetime
import json
import unittest
from itertools import pairwise
from typing import Any, ClassVar
from unittest.mock import patch
from urllib.parse import unquote_plus

from src.utils.job_harvest import NOT_A_LIST, Pace
from src.utils.narrowed_lists import (
    ANYTHING,
    MOST_JOBS,
    Sought,
    day_in_words,
    with_country,
)
from src.utils.open_jobs import Harvest
from src.utils.site_answers import UnreadablePageError
from tests.invented_sites import reader_for

FRANCE = Sought(("FR",))
IBERIA = Sought(("ES", "PT"))


class Site(dict[str, Any]):
    """
    What a site answers, by what a question has in it: words with a space between them. The
    first of the entries that fits counts.
    """

    def get(self, key: str, default: Any = None) -> Any:
        """The answer to a question, which is its address and what is sent there."""
        if key.endswith("robots.txt"):
            return default
        question = unquote_plus(key).replace(" ", "+")
        fitting = (its for words, its in self.items() if all(w in question for w in words.split()))
        return next(fitting, default)


def _read(
    system: str, url: str, site: dict[str, Any], sought: Sought = ANYTHING
) -> tuple[Harvest, list[str]]:
    """What is read at an invented site, and what it was asked."""
    asked: list[str] = []
    harvest = reader_for(Site(site), asked).read_list(url, system, sought)
    return harvest, [question for question in asked if not question.endswith("robots.txt")]


def _row(number: int, day: str = "") -> str:
    link = f'<a class="jobTitle-link" href="/job/Lyon-Nurse/{number}/">Nurse {number}</a>'
    return (
        f'<tr class="data-row"><td>{link}<span class="visible-phone">{link}</span></td>'
        f'<td><span class="jobLocation"> Lyon, FR, 69003 </span></td>'
        f'<td><span class="jobDepartment">Care</span></td>'
        f'<td><span class="jobDate">{day}</span></td></tr>'
    )


class SuccessFactorsTest(unittest.TestCase):
    """The list that people see, which has the newest first."""

    URL = "https://jobs.acme.example"

    def test_every_part_for_each_country(self) -> None:
        """Each job once, although the page has its title twice."""
        label = '<span class="paginationLabel">Results <b>1 – 2</b> of <b>3</b></span>'
        parts = {
            "locationsearch=Spain startrow=0": label + _row(1, "Dec 30, 2026") + _row(2),
            "locationsearch=Spain startrow=2": label + _row(3),
            "locationsearch=Portugal": '<span class="paginationLabel"></span>',
        }
        site = {key: f"<table>{rows}</table>" for key, rows in parts.items()}
        harvest, asked = _read("successfactors", f"{self.URL}/", site, IBERIA)
        self.assertEqual([job.title for job in harvest.jobs], ["Nurse 1", "Nurse 2", "Nurse 3"])
        first = harvest.jobs[0]
        self.assertEqual(first.url, f"{self.URL}/job/Lyon-Nurse/1/")
        self.assertEqual((first.places, first.department), (("Lyon, FR, 69003",), "Care"))
        self.assertEqual((first.posted_at, harvest.jobs[1].posted_at), ("2026-12-30", ""))
        self.assertTrue(harvest.is_whole)
        self.assertEqual(len(asked), 3)
        self.assertIn("sortColumn=referencedate&sortDirection=desc", asked[0])

    def test_a_long_list_is_read_as_far_as_its_newest_jobs(self) -> None:
        """What is older is not gone, so the list does not count as whole."""
        rows = "".join(map(_row, range(100)))
        label = '<span class="paginationLabel">Résultats 1 – 100 sur 1.344</span>'
        page = f"<table>{label}{rows}</table>"
        harvest, asked = _read("successfactors", self.URL, {"startrow": page})
        self.assertEqual(len(asked), MOST_JOBS // 100)
        self.assertEqual((harvest.total, harvest.is_whole, harvest.is_newest), (1_344, False, True))

    def test_no_job_in_the_country(self) -> None:
        """The site says so, and shows some from elsewhere below."""
        page = f'<div id="noresults">No open positions</div><table>{_row(1)}</table>'
        harvest, _ = _read("successfactors", self.URL, {"startrow": page}, FRANCE)
        self.assertEqual((harvest.jobs, harvest.is_whole), ((), True))

    def test_a_site_that_builds_its_list_in_the_browser(self) -> None:
        """It says that there is no list, instead of that there are no jobs."""
        with self.assertRaisesRegex(UnreadablePageError, NOT_A_LIST):
            _read("successfactors", self.URL, {"startrow": "<main></main>"})


class PhenomTest(unittest.TestCase):
    """Two questions: how the site writes the countries, and the jobs in them."""

    URL = "https://careers.acme.example/global/en"

    @staticmethod
    def _answer(jobs: list[Any], total: int) -> dict[str, Any]:
        shown = [{"field": "city", "value": {"Lyon": 1}}, {"field": "country", "value": {
            "FRANCE": 120, "Korea, Republic of": 4,
        }}]  # fmt: skip
        return {"refineSearch": {"totalHits": total, "data": {"jobs": jobs, "aggregations": shown}}}

    def test_the_jobs_of_a_country(self) -> None:
        """By the name that the site gives it."""
        job = {
            "title": "Welder", "jobSeqNo": "ACME1/EN", "multi_location": ["Lyon, France"],
            "type": "Full time", "experienceLevel": "Graduate", "category": "Industry",
            "postedDate": "2026-12-21T00:00:00.000+0000",
        }  # fmt: skip
        site = {
            '"size":+1,': self._answer([], 124),
            '"from":+0, ["FRANCE"]': self._answer([job, {"title": "Without a page"}], 2),
        }
        harvest, asked = _read("phenom", self.URL, site, FRANCE)
        found = harvest.jobs[0]
        self.assertEqual(len(harvest.jobs), 1)
        self.assertEqual(found.url, f"{self.URL}/job/ACME1%2FEN")
        self.assertEqual((found.places, found.posted_at), (("Lyon, France",), "2026-12-21"))
        self.assertEqual((found.contract, found.department), ("Full time | Graduate", "Industry"))
        self.assertTrue(asked[0].startswith("https://careers.acme.example/widgets "))
        self.assertIn('"lang": "en_global", "country": "global"', asked[0])

    def test_no_job_in_the_country(self) -> None:
        """Then nothing else is asked, and the list is whole."""
        harvest, asked = _read("phenom", self.URL, {"widgets": self._answer([], 9)}, IBERIA)
        self.assertEqual((harvest.jobs, harvest.is_whole, len(asked)), ((), True, 1))

    def test_everywhere(self) -> None:
        """Without a country, one question is enough. Something else is no list."""
        jobs = [{"title": f"Job {number}", "jobSeqNo": str(number)} for number in range(100)]
        site = {"widgets": self._answer(jobs, 1_000)}
        harvest, asked = _read("phenom", self.URL, site)
        self.assertEqual((len(asked), harvest.is_newest), (MOST_JOBS // 100, True))
        with self.assertRaisesRegex(UnreadablePageError, NOT_A_LIST):
            _read("phenom", self.URL, {"widgets": {"refineSearch": None}})


class RadancyTest(unittest.TestCase):
    """Data with pieces of a page in it."""

    URL = "https://careers.acme.example/en"
    FILTERS = (
        '<input data-facet-type="2" data-id="3017382" data-display="France">'
        '<input data-facet-type="1" data-id="7" data-display="Spain">'
    )

    def test_the_jobs_of_a_country(self) -> None:
        """The list leaves the country out, and counts its other pages as well."""
        job = (
            '<a href="/en/job/lyon/baker/87/104" data-job-id="104"><h2>Baker</h2>'
            '<span class="job-location">Lyon, Rhône</span><span class="job-category">Food</span>'
            '<span class="job-date-posted">12/30/2026</span></a><a href="/en/about">About</a>'
        )
        section = '<section data-total-results="39" data-total-job-results="1">'
        site = {
            "ActiveFacetID=0": {"results": "", "filters": self.FILTERS},
            "FacetFilters[0].ID=3017382": {"results": f"{section}{job}</section>"},
        }
        harvest, asked = _read("radancy", self.URL, site, FRANCE)
        found = harvest.jobs[0]
        self.assertEqual((found.title, found.places), ("Baker", ("Lyon, Rhône, France",)))
        self.assertEqual(found.url, f"{self.URL}/job/lyon/baker/87/104")
        self.assertEqual((found.posted_at, found.department), ("2026-12-30", "Food"))
        self.assertEqual((harvest.total, harvest.is_whole, len(asked)), (1, True, 2))

    def test_no_job_there_and_no_list(self) -> None:
        """A filter of another kind is not one for countries."""
        site = {"results": {"results": "", "filters": self.FILTERS}}
        self.assertEqual(_read("radancy", self.URL, site, IBERIA)[0].jobs, ())
        with self.assertRaisesRegex(UnreadablePageError, NOT_A_LIST):
            _read("radancy", self.URL, {"results": {"error": "?"}})

    def test_a_long_list(self) -> None:
        """Part by part, by the number of the page."""
        links = "".join(f'<a href="/en/job/{n}" data-job-id="{n}">Cook {n}</a>' for n in range(100))
        section = f'<section data-total-results="350">{links}</section>'
        harvest, asked = _read("radancy", self.URL, {"results": {"results": section}})
        self.assertIn("CurrentPage=3", asked[-1])
        self.assertEqual((len(asked), harvest.is_newest), (3, True))
        self.assertEqual(harvest.jobs[0].places, ())


class WorkdayTest(unittest.TestCase):
    """Its sites are asked slowly, so only a hundred jobs are read."""

    URL = "https://acme.wd3.myworkdayjobs.com/en-US/Careers"
    # The filter for the countries can be inside of another one.
    FACETS: ClassVar[list[Any]] = [
        {"facetParameter": "jobFamily", "values": [{"descriptor": "Sales", "id": "1"}]},
        {"facetParameter": "places", "values": [{
            "facetParameter": "locationCountry",
            "values": [{"descriptor": "France", "id": "f1"}, {"descriptor": "Poland", "id": "p1"}],
        }]},
    ]  # fmt: skip

    @staticmethod
    def _jobs(count: int) -> list[dict[str, str]]:
        ages = ("Posted Today", "Posted Yesterday", "Posted 3 Days Ago", "Posted 30+ Days Ago")
        return [
            {
                "title": f"Driver {number}",
                "externalPath": f"/job/Lyon/Driver_{number}",
                "locationsText": "3 Locations" if number else "Lyon",
                "postedOn": ages[number % 4],
                "remoteType": "Hybrid",
                "timeType": "Full time",
            }
            for number in range(count)
        ]

    def test_the_jobs_of_a_country(self) -> None:
        """By the number of the country, and with the day that an age means."""
        site = {
            '"appliedFacets":+{}': {"jobPostings": [], "total": 50, "facets": self.FACETS},
            '"locationCountry":+["f1"]': {"jobPostings": self._jobs(4), "total": 4},
        }
        with patch("src.utils.career_sites.local_now") as now:
            now.return_value = datetime.datetime(2027, 1, 2, tzinfo=datetime.UTC)
            harvest, asked = _read("workday", self.URL, site, FRANCE)
        first = harvest.jobs[0]
        self.assertTrue(asked[0].startswith("https://acme.wd3.myworkdayjobs.com/wday/cxs/acme/"))
        self.assertEqual(
            first.url, "https://acme.wd3.myworkdayjobs.com/Careers/job/Lyon/Driver_0"
        )
        self.assertEqual((first.places, harvest.jobs[1].places), (("Lyon",), ()))
        self.assertEqual((first.workplace, first.contract), ("Hybrid", "Full time"))
        days = [job.posted_at for job in harvest.jobs]
        self.assertEqual(days, ["2027-01-02", "2027-01-01", "2026-12-30", ""])
        self.assertTrue(harvest.is_whole)

    def test_no_job_there_no_filter_and_no_list(self) -> None:
        """Without a filter for countries, the newest jobs of all of them have to do."""
        site: dict[str, Any] = {"jobs": {"jobPostings": [], "total": 9, "facets": self.FACETS}}
        harvest, asked = _read("workday", self.URL, site, IBERIA)
        self.assertEqual((harvest.jobs, len(asked)), ((), 1))
        site = {"jobs": {"jobPostings": self._jobs(20), "total": 500, "facets": None}}
        harvest, asked = _read("workday", self.URL, site, FRANCE)
        self.assertEqual((len(asked), harvest.is_newest), (6, True))
        with self.assertRaisesRegex(UnreadablePageError, NOT_A_LIST):
            _read("workday", self.URL, {"jobs": {}}, FRANCE)


class CompanyTest(unittest.TestCase):
    """Companies with an interface of their own."""

    def test_amazon(self) -> None:
        """The text is in three parts, and a country has three letters."""
        job = {
            "title": "Picker", "job_path": "/en/jobs/1/picker", "normalized_location": "Lyon, FRA",
            "posted_date": "December 30, 2026", "job_schedule_type": "full-time",
            "description": "You pack.", "basic_qualifications": "- Care<br/>- Speed",
            "preferred_qualifications": None, "job_category": "Operations",
        }  # fmt: skip
        site = {"normalized_country_code[]=FRA offset=0": {"hits": 1, "jobs": [job]}}
        harvest, asked = _read("amazon", "https://www.amazon.jobs", site, FRANCE)
        found = harvest.jobs[0]
        self.assertEqual(found.url, "https://www.amazon.jobs/en/jobs/1/picker")
        self.assertEqual((found.posted_at, found.places), ("2026-12-30", ("Lyon, FRA",)))
        self.assertIn("You pack.", found.text)
        self.assertIn("Speed", found.text)
        self.assertEqual((harvest.is_whole, len(asked)), (True, 1))
        many = {"hits": 10_000, "jobs": [{**job, "job_path": f"/{n}"} for n in range(100)]}
        self.assertTrue(_read("amazon", "https://www.amazon.jobs", {"offset": many})[0].is_newest)
        self._is_no_list("amazon", {"hits": 1})

    def _is_no_list(self, system: str, answer: Any) -> None:
        with self.assertRaisesRegex(UnreadablePageError, NOT_A_LIST):
            _read(system, "https://acme.jobs", {"https": answer})

    def test_google(self) -> None:
        """The site calls the parts of a job by numbers, and shows the first page only."""
        job: list[Any] = [None] * 21
        job[0], job[1], job[7], job[20] = "123", "Technician", "YouTube", 1
        job[3] = [None, "<ul><li>Repair</li></ul>"]
        job[4], job[10] = [None, "Skill"], [None, "Us"]
        job[9], job[12] = [["Paris, France", []], None], [1_798_329_600, 0]
        data = json.dumps([[job, ["no number", "Title"], None], None, 21, 20])
        page = f"<script>AF_initDataCallback({{key: 'ds:1', hash: '2', data:{data}, x: {{}}}});"
        site = {"location=France": f"<html>{page}</script>"}
        sought = Sought(("FR",), levels=("internship",))
        harvest, asked = _read("google", "https://www.google.com", site, sought)
        found = harvest.jobs[0]
        self.assertEqual((found.title, found.company), ("Technician", "YouTube"))
        self.assertEqual((found.places, found.posted_at), (("Paris, France",), "2026-12-27"))
        self.assertEqual(found.contract, "early")
        self.assertEqual(found.text.split(), ["Us", "-", "Repair", "Skill"])
        self.assertEqual((len(harvest.jobs), len(asked)), (1, 3))
        self.assertIn("target_level=INTERN_AND_APPRENTICE", asked[-1])
        self.assertTrue(harvest.is_newest)
        for broken in ("<html></html>", "AF_initDataCallback({key: 'ds:1', data:[[}"):
            self._is_no_list("google", broken)

    def test_ibm(self) -> None:
        """The country is a filter by its English name."""
        about = {
            "title": "Consultant", "url": "https://careers.ibm.example/1", "dcdate": "2026-12-27",
            "field_keyword_05": "France", "field_keyword_17": "Hybrid", "field_keyword_18": "Entry",
            "field_keyword_08": "Consulting",
        }  # fmt: skip
        answer = {"hits": {"total": {"value": 1}, "hits": [{"_source": about}]}}
        harvest, _ = _read("ibm", "https://www.ibm.com", {'"France"': answer}, FRANCE)
        found = harvest.jobs[0]
        self.assertEqual((found.places, found.workplace), (("France",), "Hybrid"))
        self.assertEqual((found.contract, found.posted_at), ("Entry", "2026-12-27"))
        self._is_no_list("ibm", {})

    def test_tencent(self) -> None:
        """Those in China come in Chinese, and only for who looks there."""
        job = {
            "RecruitPostName": "工程师", "PostId": "1", "LocationName": "深圳", "CountryName": "中国",
            "LastUpdateTime": "2026年12月3日", "Responsibility": "写代码",
        }  # fmt: skip
        english = {**job, "RecruitPostName": "Engineer", "LastUpdateTime": "October 12,2026"}
        site = {
            "area=cn": {"Data": {"Count": 1, "Posts": [job]}},
            "area=us": {"Data": {"Count": 1, "Posts": [{**english, "PostId": "2"}]}},
        }
        url = "https://careers.tencent.com"
        harvest, _ = _read("tencent", url, site, Sought(("CN",)))
        days = [job.posted_at for job in harvest.jobs]
        self.assertEqual(days, ["2026-12-03", "2026-10-12"])
        self.assertEqual((harvest.total, harvest.jobs[0].places), (2, ("深圳, 中国",)))
        self.assertEqual(len(_read("tencent", url, site, FRANCE)[0].jobs), 1)
        empty = {"area=us": {"Data": {"Count": 0, "Posts": None}}}
        self.assertEqual(_read("tencent", url, empty, FRANCE)[0].jobs, ())
        self._is_no_list("tencent", {"Data": None})

    def test_direct_employers(self) -> None:
        """One interface for many employers, which each question names."""
        job = {
            "title_exact": "Teacher", "guid": "AB12", "location_exact": "Lyon",
            "country_exact": "France", "date_new": "2026-12-28T10:00:00Z", "description": "Teach.",
        }  # fmt: skip
        answer = {"jobs": [job, {"title_exact": "?"}], "pagination": {"total": 2}}
        site = {"location=France page=1": answer}
        found = _read("directemployers", "https://acme.jobs", site, FRANCE)[0].jobs
        self.assertEqual([job.url for job in found], ["https://acme.jobs/AB12/job/"])
        self.assertEqual((found[0].places, found[0].text), (("Lyon, France",), "Teach."))
        self._is_no_list("directemployers", {})


class PagesTest(unittest.TestCase):
    """Career sites that are read as pages, but not to their end."""

    @staticmethod
    def _page(first: int) -> str:
        jobs = "".join(
            f'<li><a href="/jobs/{1_000 + n}/nurse">Nurse for ward {n}</a><p>Lyon</p></li>'
            for n in range(first, first + 10)
        )
        following = f'<a href="/jobs?page={first // 10 + 2}">Next</a>'
        return f"<html><title>Jobs</title><body><ul>{jobs}</ul>{following}</body></html>"

    def test_only_the_first_pages(self) -> None:
        """So what is missing there is not gone."""
        # The long numbers come first, because an address with "page=20" has "page=2" in it.
        site = {f"page={number + 1}": self._page(number * 10) for number in range(59, 0, -1)}
        site["jobs"] = self._page(0)
        harvest, asked = _read("pages", "https://acme.example/jobs", site)
        self.assertEqual((len(harvest.jobs), len(asked)), (210, 21))
        self.assertEqual((harvest.is_whole, harvest.is_newest), (False, False))

    def test_eightfold_wants_a_rest(self) -> None:
        """More than other sites, whatever its address is."""
        waited: list[float] = []
        reader = reader_for(
            {"https://jobs.acme.example/careers": self._page(0)},
            pace=Pace(clock=lambda: 0.0, wait=waited.append),
        )
        reader.read_list("https://jobs.acme.example/careers", "eightfold")
        self.assertIn(4.0, [round(later - before, 1) for before, later in pairwise(waited)])


class NarrowedTest(unittest.TestCase):
    """What the lists have in common."""

    def test_the_country_in_an_address(self) -> None:
        """Where the address has a place for it, or without that part."""
        url = "https://acme.example/jobs?sort=new&location={country}"
        self.assertEqual(with_country(url, "GB"), f"{url[:-9]}United%20Kingdom")
        self.assertEqual(with_country(url, ""), "https://acme.example/jobs?sort=new")
        for query in ("location={country}&sort=new", "a[]={country}&sort=new"):
            url = f"https://acme.example/jobs?{query}"
            self.assertEqual(with_country(url, ""), "https://acme.example/jobs?sort=new")
        only = "https://acme.example/jobs?location={country}"
        self.assertEqual(with_country(only, ""), "https://acme.example/jobs")

    def test_a_system_that_nobody_knows(self) -> None:
        """Its list is read as any other."""
        with self.assertRaises(UnreadablePageError):
            _read("other", "https://acme.example/jobs", {})

    def test_days_in_words(self) -> None:
        """As sites in English write them, and as data has them."""
        self.assertEqual(day_in_words("Posted Sept 3, 2026"), "2026-09-03")
        self.assertEqual(day_in_words("2026-09-03T10:00"), "2026-09-03")
        self.assertEqual(day_in_words("Bald 3, 2026"), "")


if __name__ == "__main__":
    unittest.main()
