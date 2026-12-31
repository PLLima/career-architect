"""Lists of invented sites, each read from a description of where its jobs are."""

from __future__ import annotations

import datetime
import json
import unittest
from typing import Any

from src.utils.local_time import local_now
from src.utils.open_jobs import OpenJob
from src.utils.page_tree import read_tree
from src.utils.site_answers import Answer
from src.utils.site_forms import Form, Listed, Way, chosen, form_with, jobs_in, said_at

SITE = "https://jobs.example/list?page=1"


def _day(ago: int) -> str:
    """The day so many days ago; a number below 0 is in the future."""
    return (local_now().date() - datetime.timedelta(days=ago)).isoformat()


def _answer(content: Any) -> Answer:
    text = content if isinstance(content, str) else json.dumps(content)
    kind = "text/html" if text.startswith("<") else "application/json"
    return Answer(SITE, kind, text.encode())


def _listed(content: Any, way: Way, job: dict[str, str | tuple[str, ...]], **more: str) -> Listed:
    paths = {name: (path,) if isinstance(path, str) else path for name, path in job.items()}
    listed = jobs_in(form_with(Form(way, job=paths, **more)), _answer(content))
    assert listed is not None
    return listed


def _job(entry: dict[str, Any], job: dict[str, str | tuple[str, ...]], **more: str) -> OpenJob:
    """The one job of a list in data, with a title and an address."""
    whole = {"name": "Nurse", "link": "/jobs/1", **entry}
    jobs = _listed([whole], "data", {"title": "name", "url": "link", **job}, **more).jobs
    return jobs[0]


class PathsTest(unittest.TestCase):
    """What a path leads to, in data and in a page."""

    ENTRY: dict[str, Any] = {  # noqa: RUF012
        "city": "Lyon",
        "offices": [{"city": "Paris", "in": {"name": "France"}}, {"city": "Lagos", "in": None}],
        "tags": ["Night", "Full time"],
        "pay": 1200,
        "is_new": True,
        "text": "<p>Good &amp; kind</p>",
    }

    def test_parts_of_data(self) -> None:
        """Through every entry of a list, or to one of them."""
        for path, said in {
            "city": ["Lyon"],
            "tags": ["Night", "Full time"],
            "tags:2": ["Full time"],
            "offices.city": ["Paris", "Lagos"],
            "offices.in.name": ["France"],
            "pay": ["1200"],
            "is_new": [],
            "gone.name": [],
            "text": ["Good & kind"],
            "=Remote": ["Remote"],
        }.items():
            with self.subTest(path=path):
                self.assertEqual(said_at(self.ENTRY, path), said)

    def test_several_parts_as_one_text(self) -> None:
        """Without the commas of the parts that are empty, and each part once."""
        for path, said in {
            "{city}, {country}": ["Lyon"],
            "{country}, {city}": ["Lyon"],
            "{city}, {city}": ["Lyon"],
            "{country}": [],
            "offices > {city}, {in.name}": ["Paris, France", "Lagos"],
        }.items():
            with self.subTest(path=path):
                self.assertEqual(said_at(self.ENTRY, path), said)

    def test_a_part_of_a_text(self) -> None:
        """The first group, or all that fits; with two signs, of the text with its marks."""
        for path, said in {
            "tags ~ ^(\\w+) time": ["Full"],
            "tags ~ N\\w+": ["Night"],
            "text ~ <p>": [],
            "text ~~ <p>(\\w+)": ["Good"],
        }.items():
            with self.subTest(path=path):
                self.assertEqual(said_at(self.ENTRY, path), said)

    def test_selectors(self) -> None:
        """The short form of what pages use for their looks."""
        page = read_tree(
            '<ul><li class="job new" data-id="7"><a href="/a">A</a></li>'
            '<li class="job"><a href="/b">B</a><span lang="en-GB">x</span></li><li>C</li></ul>'
        )
        for selector, texts in {
            "li": ["A", "Bx", "C"],
            "li:3": ["C"],
            "li.job a": ["A", "B"],
            "li.job.new": ["A"],
            "[data-id]": ["A"],
            "li[data-id=7]": ["A"],
            "li[data-id=8]": [],
            "span[lang^=en]": ["x"],
            "span[lang$=GB]": ["x"],
            "span[lang*=-]": ["x"],
        }.items():
            with self.subTest(selector=selector):
                said = [" ".join(said_at(one, ".")) for one in chosen(page, selector)]
                self.assertEqual([text.replace(" ", "") for text in said], texts)
        self.assertEqual(said_at(page, "li.job a@href"), ["/a", "/b"])
        with self.assertRaisesRegex(ValueError, "no selector"):
            chosen(page, "li > a")


class JobTest(unittest.TestCase):
    """What the app makes of the parts of a job."""

    def test_the_address(self) -> None:
        """Whole, encrypted, and without what counts the visitors."""
        for link, url in {
            "/jobs/1": "https://jobs.example/jobs/1",
            "http://jobs.example/1?utm_source=x&id=2": "https://jobs.example/1?id=2",
            "http://other.example/1": "http://other.example/1",
            "/jobs/1?utm_source=x": "https://jobs.example/jobs/1",
            "/jobs/a b/é%20c": "https://jobs.example/jobs/a%20b/%C3%A9%20c",
        }.items():
            with self.subTest(link=link):
                self.assertEqual(_job({"link": link}, {}).url, url)

    def test_the_company(self) -> None:
        """As the list says it, and nothing when the employer does not want to be known."""
        for name, company in {
            "Acme &#38; Sons": "Acme & Sons",
            "KoÃ§ Holding": "Koç Holding",
            "$undefined": "",
            "Confidential": "",
            "(Private)": "",
            "Société anonyme": "",
            "Empresa líder en salud": "",
            "-": "",
            "N/A": "",
            "Private Eye Care": "Private Eye Care",
            "121 offres": "",
            "1,204 Jobs": "",
            "3 offene Stellen": "",
            "801 Service": "801 Service",
            "77.647.740-0": "",
            "1688": "1688",
            "\u200bLake Traders\ufeff": "Lake Traders",
        }.items():
            with self.subTest(name=name):
                self.assertEqual(_job({"by": name}, {"company": "by"}).company, company)

    def test_the_places(self) -> None:
        """A town is known only with the country that all jobs of the site are in."""
        for place, places in {
            "Nakuru": ("Nakuru, Kenya",),
            "Kampala, Uganda": ("Kampala, Uganda",),
            "": ("Kenya",),
        }.items():
            with self.subTest(place=place):
                job = _job({"at": place}, {"places": "at"}, country="Kenya")
                self.assertEqual(job.places, places)
        self.assertEqual(_job({"at": "Nakuru"}, {"places": "at"}).places, ("Nakuru",))
        entry = {"by": "University of Lyon", "at": ["University of Lyon", "Lyon"]}
        job = _job(entry, {"company": "by", "places": "at"})
        self.assertEqual((job.company, job.places), ("University of Lyon", ("Lyon",)))

    def test_several_paths(self) -> None:
        """The first that says something, but every place and every kind of contract."""
        entry = {"b": "Acme", "c": "Other", "x": "Lyon", "y": "Paris", "k": ["Night", "Night"]}
        job = _job(entry, {"company": ("a", "b", "c"), "places": ("x", "y"), "contract": "k"})
        self.assertEqual((job.company, job.places), ("Acme", ("Lyon", "Paris")))
        self.assertEqual(job.contract.count("Night"), 1)

    def test_days(self) -> None:
        """A moment in seconds, a day in the order of the site, and never one after today."""
        now = datetime.datetime.combine(local_now().date(), datetime.time(12), datetime.UTC)
        seconds = int((now - datetime.timedelta(days=2)).timestamp())
        self.assertEqual(_job({"on": seconds}, {"posted": "on"}).posted_at, _day(2))
        self.assertEqual(_job({"on": _day(-1)}, {"posted": "on"}).posted_at, _day(0))
        month_first = local_now().date().strftime("%m/%d/%Y")
        job = _job({"on": month_first}, {"posted": "{on}"}, days="mdy")
        self.assertEqual(job.posted_at, _day(0))

    def test_what_is_over(self) -> None:
        """An old job counts only while people can still apply for it."""
        entries = [
            {"name": "New", "on": _day(3)},
            {"name": "Unknown"},
            {"name": "Old", "on": _day(200)},
            {"name": "Old, but open", "on": _day(200), "until": _day(-5)},
            {"name": "Closed", "on": _day(3), "until": _day(1)},
        ]
        job: dict[str, str | tuple[str, ...]] = {
            "title": "name", "url": "=/1", "posted": "on", "closes": "until",
        }  # fmt: skip
        listed = _listed(entries, "data", job)
        self.assertEqual([one.title for one in listed.jobs], ["New", "Unknown", "Old, but open"])
        self.assertEqual(listed.count, 5)


class WaysTest(unittest.TestCase):
    """Each way in which a site gives its list."""

    def test_a_feed(self) -> None:
        """The parts of an element by their names, also the marks of a part."""
        feed = (
            '<?xml version="1.0"?><jobs total="1,204"><job id="9"><title>Cook</title>'
            '<link href="https://jobs.example/9"/><at><town>Lyon</town></at></job></jobs>'
        )
        job: dict[str, str | tuple[str, ...]] = {
            "title": "title", "url": "link@href", "places": "at.town", "department": "@id",
        }  # fmt: skip
        listed = _listed(feed, "feed", job, entries="job", total="@total")
        found = listed.jobs[0]
        self.assertEqual((found.title, found.url), ("Cook", "https://jobs.example/9"))
        self.assertEqual((found.places, found.department, listed.total), (("Lyon",), "9", 1_204))
        self.assertIsNone(jobs_in(Form("feed", "job"), _answer("no jobs today")))

    def test_data(self) -> None:
        """With the entries that are jobs only."""
        rows = [
            {"name": "Cook", "link": "/1", "is_job": True},
            {"name": "A course", "link": "/2", "is_job": False},
            {"name": "An ad", "link": "/3", "is_job": True, "ad": "yes"},
            "no entry",
        ]
        job: dict[str, str | tuple[str, ...]] = {"title": "name", "url": "link"}
        data = {"found": {"rows": rows, "count": "3 jobs"}}
        more = {"entries": "found.rows", "total": "found.count"}
        listed = _listed(data, "data", job, **more, only="is_job", without="{ad}")
        self.assertEqual([one.title for one in listed.jobs], ["Cook"])
        self.assertEqual((listed.count, listed.total), (3, 3))
        self.assertIsNone(jobs_in(Form("data", "found.gone"), _answer(data)))
        self.assertIsNone(jobs_in(Form("data", "rows"), _answer("[]")))

    def test_data_in_a_page(self) -> None:
        """The first list that has something in it, or else an empty one."""
        page = (
            '<html><script id="__NEXT_DATA__" type="application/json">%s</script><p>Jobs</p></html>'
        )
        job: dict[str, str | tuple[str, ...]] = {"title": "name", "url": "link"}
        # Short data in a page is never a list of jobs, so there is no look at it.
        about = {"about": "A site with jobs for everybody. " * 8}
        rows = [{"name": "Cook", "link": "/1"}]
        held = {**about, "props": [{"jobs": []}, {"jobs": rows, "all": 40}]}
        listed = _listed(page % json.dumps(held), "page data", job, entries="jobs", total="all")
        self.assertEqual(([one.title for one in listed.jobs], listed.total), (["Cook"], 40))
        nothing = _listed(
            page % json.dumps({**about, "jobs": []}), "page data", job, entries="jobs"
        )
        self.assertEqual(nothing.count, 0)
        other = _answer(page % json.dumps(about))
        self.assertIsNone(jobs_in(Form("page data", "jobs"), other))

    def test_postings(self) -> None:
        """What the form of schema.org says needs no path."""
        posting = {
            "@type": "JobPosting",
            "title": "Cook",
            "url": "/1",
            "hiringOrganization": {"name": "Acme"},
            "jobLocation": {"address": {"addressLocality": "Lyon", "addressCountry": "FR"}},
            "datePosted": _day(1),
            "employmentType": ["FULL_TIME"],
            "description": "You cook for the guests of a small hotel. " * 5,
        }
        page = f'<html><script type="application/ld+json">{json.dumps([posting, {}])}</script>'
        job = _listed(f"{page}</html>", "postings", {}).jobs[0]
        self.assertEqual((job.title, job.company, job.places), ("Cook", "Acme", ("Lyon, FR",)))
        self.assertEqual((job.posted_at, job.contract), (_day(1), "FULL_TIME"))
        self.assertTrue(job.text.startswith("You cook for the guests"))

    def test_cards(self) -> None:
        """Each job in a part of its own."""
        page = (
            '<h1>2 jobs</h1><div class="job"><h2><a href="/1">Cook</a></h2><i>Lyon</i></div>'
            '<div class="job"><h2><a href="/2">Nurse</a></h2></div>'
        )
        job: dict[str, str | tuple[str, ...]] = {"title": "h2", "url": "h2 a@href", "places": "i"}
        listed = _listed(f"<main>{page}</main>", "cards", job, entries="div.job", total="h1")
        self.assertEqual([one.title for one in listed.jobs], ["Cook", "Nurse"])
        self.assertEqual((listed.jobs[0].places, listed.total), (("Lyon",), 2))

    def test_a_page_that_the_app_understands_by_itself(self) -> None:
        """Of what it finds beside a title, only what is a place counts as one."""
        rows = "".join(
            f'<li><a href="/jobs/{number}">{title}</a><p>{by}</p><p>{town}</p></li>'
            for number, (title, by, town) in enumerate([
                ("Night nurse", "Acme", "Nairobi"),
                ("Head cook", "Sample Foods", "Mombasa"),
                ("Truck driver", "Example Freight", "Remote"),
            ])
        )
        page = f"<html><body><ul>{rows}</ul></body></html>"
        jobs = _listed(page, "list", {"company": "details:1"}, country="Kenya").jobs
        self.assertEqual([one.title for one in jobs], ["Night nurse", "Head cook", "Truck driver"])
        self.assertEqual(jobs[0].company, "Acme")
        self.assertEqual(jobs[0].places, ("Nairobi, Kenya",))
        self.assertEqual(_listed("<html><p>Hello</p></html>", "list", {}).count, 0)


if __name__ == "__main__":
    unittest.main()
