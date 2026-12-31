"""
Tests for what a web page is about: the jobs of a list, however a site builds it, one job, or
something else. Every page here is invented.
"""

import json
import unittest
from collections.abc import Sequence
from typing import Any

from src.utils.job_lists import ListedJob, list_text, that_fit
from src.utils.job_systems import Question
from src.utils.list_pages import count_said
from src.utils.page_content import ListPart, PageContent, read_html
from src.utils.page_tree import read_tree, text_of

SITE = "https://careers.example"
LIST = f"{SITE}/jobs"
TITLES = ("Embedded Engineer", "Data Engineer Intern", "Test Engineer")
PROSE = "We build engines for small rockets, and we look for people who like to measure things. "


def _page(body: str, title: str = "Jobs at Acme", head: str = "") -> str:
    return f"<html><head><title>{title}</title>{head}</head><body>{body}</body></html>"


def _card(number: int, title: str, *facts: str) -> str:
    said = "".join(f"<span>{fact}</span><br>" for fact in facts)
    return (
        f"<article><h3><a href='/jobs/{number}'>{title}</a></h3>{said}"
        f"<a href='/jobs/{number}?from=list'>Apply now</a><button>Save</button></article>"
    )


def _data(value: Any) -> str:
    return f'<script type="application/ld+json">{json.dumps(value)}</script>'


def _posting(**parts: Any) -> dict[str, Any]:
    return {
        "@context": "https://schema.org/",
        "@type": "JobPosting",
        "title": "Embedded Engineer",
        "description": f"<p>{PROSE * 20}</p><ul><li>Rust &amp; C++</li></ul>",
        **parts,
    }


def _read(body: str, url: str = LIST, **parts: str) -> PageContent:
    return read_html(_page(body, **parts), url)


def _jobs(page: PageContent) -> tuple[ListedJob, ...]:
    """The jobs of a page; none when it is no list."""
    return page.listed.jobs if page.listed else ()


def _titles(page: PageContent) -> list[str]:
    return [job.title for job in _jobs(page)]


def _list_in(body: str, url: str = LIST, **parts: str) -> ListPart:
    listed = _read(body, url, **parts).listed
    assert listed is not None
    return listed


class TestTree(unittest.TestCase):
    """A page as a tree, however well it is written."""

    def test_the_text_of_an_element(self) -> None:
        """Without what is no text of the page, and without what is asked to be left out."""
        root = read_tree(
            "<title>No</title><nav>Menu</nav><div role=dialog>Cookies</div>"
            "<main><h1>One\n line</h1><p>Two</p><select><option>Filter</select><hr>"
            "<ul><li>A<li>B</ul></li><table><tr><td>x<td>y<tr><td>z</table></main>"
        )
        self.assertEqual(text_of(root).split(), ["One", "line", "Two", "A", "B", "x", "y", "z"])
        self.assertIn("\nx y\n", text_of(root))
        titles = frozenset(root.every("h1"))
        self.assertEqual(text_of(root, without=titles).split()[0], "Two")
        item, other = list(root.every("li"))
        self.assertIs(item.parent, other.parent)

    def test_the_points_of_a_list(self) -> None:
        """Each begins with a mark, however deep its text is, and nothing else does."""
        root = read_tree(
            "<p>Tasks</p><ul><li><div><p>Paint <b>walls</b></p><p>with care</p></div></li>"
            "<li> </li><li>Clean<ul><li>brushes</ul></ul><p>Bye</p>"
        )
        self.assertEqual(
            list(filter(None, text_of(root, points=True).split("\n"))),
            ["Tasks", "- Paint walls", "with care", "- Clean", "- brushes", "Bye"],
        )
        self.assertNotIn("-", text_of(root))

    def test_a_page_that_never_ends_going_deeper(self) -> None:
        """What is deeper than any page that people read stays on one level."""
        root = read_tree("<div>" * 5_000 + "deep")
        self.assertEqual(text_of(root), "deep")
        self.assertLess(max(len(list(e.around())) for e in root.every()), 500)


class TestListsOfJobs(unittest.TestCase):
    """The jobs, with what the site says about each, and none of its filters."""

    def test_cards_with_filters_around_them(self) -> None:
        """The names of filters and categories are no jobs, and buttons say nothing about one."""
        filters = "".join(
            f"<li><a href='/jobs?field={n}'>{name} (12)</a></li>"
            for n, name in enumerate(("Finance and Accounting", "Human Resources", "Marketing"))
        )
        cards = "".join(_card(n, title, "Internship", "Lyon") for n, title in enumerate(TITLES))
        page = _read(
            f"<header><a href='/jobs/about-our-careers'>Our jobs in short</a></header>"
            f"<ul>{filters}</ul><p>{PROSE}</p><main><h1>3 jobs</h1>{cards}</main>"
        )
        self.assertEqual(
            _jobs(page),
            tuple(
                ListedJob(title, f"{SITE}/jobs/{n}", ("Internship", "Lyon"))
                for n, title in enumerate(TITLES)
            ),
        )
        # Of the rest, only sentences count.
        self.assertEqual(page.text, PROSE.strip())
        assert page.listed is not None
        self.assertEqual((page.listed.said, page.listed.following), (3, None))

    def test_a_table_and_a_list_in_sections(self) -> None:
        """A place that stands once above its jobs belongs to each of them."""
        rows = "".join(
            f"<tr><td><a href='/en/offers/{title.replace(' ', '-')}-{n}'>{title}</a></td>"
            f"<td>Paris</td></tr>"
            for n, title in enumerate(TITLES)
        )
        table = _read(f"<table><tr><th>Job</th><th>Place</th></tr>{rows}</table>")
        self.assertEqual(_titles(table), list(TITLES))
        self.assertEqual({job.details for job in _jobs(table)}, {("Paris",)})
        sections = ""
        for place in ("Toulouse", "Nantes"):
            items = "".join(
                f"<li><a href='/jobs/{place}-{n}'>{t}</a></li>" for n, t in enumerate(TITLES)
            )
            sections += f"<section><h2>{place}</h2><ul>{items}</ul></section>"
        found = _jobs(_read(f"<h1>All our jobs</h1>{sections}"))
        self.assertEqual([job.details for job in found], [("Toulouse",)] * 3 + [("Nantes",)] * 3)

    def test_addresses_that_name_a_job_in_other_ways(self) -> None:
        """In the query, or at a site that is for jobs only."""
        for form in ("/viewjob?id={}", "https://jobs.example/acme/{}", "/emploi/offre/{}/apply"):
            with self.subTest(form=form):
                links = "".join(
                    f"<li><a href='{form.format(n + 100)}'>{t}</a></li>"
                    for n, t in enumerate(TITLES)
                )
                self.assertEqual(_titles(_read(f"<ul>{links}</ul>")), list(TITLES))

    def test_a_number_in_the_middle_of_an_address(self) -> None:
        """What names a job starts there, whatever its title says, and also after `/jobs/`."""
        titles = (*TITLES, "Internship in Machine Learning", "Marketing Internships")
        for site, folder in (("https://jobs.example", "/en/details"), (SITE, "/en/jobs")):
            links = "".join(
                f"<li><a href='{folder}/{n}00-{n}/{t.lower().replace(' ', '-')}?team=A{n}'>{t}</a>"
                f"</li>"
                for n, t in enumerate(titles)
            )
            with self.subTest(site=site):
                page = _read(f"<ul>{links}</ul>", f"{site}/en/search?team=A")
                self.assertEqual(_titles(page), list(titles))
                self.assertEqual(
                    _jobs(page)[1].url, f"{site}{folder}/100-1/data-engineer-intern"
                )

    def test_links_to_several_jobs_at_once(self) -> None:
        """Fields of work are no jobs, even when their addresses look like titles."""
        fields = ("engineering", "customer-service", "human-resources", "marketing")
        for form in ("/jobs/{}-jobs-lyon", "/offres-emploi/{}-emplois", "/jobs/list:sort/{}-1-a"):
            links = "".join(
                f"<li><a href='{form.format(field)}'>{field.title()} in Lyon</a></li>"
                for field in fields
            )
            with self.subTest(form=form):
                self.assertEqual(_jobs(_read(f"<ul>{links}</ul>")), ())

    def test_links_that_do_something_with_the_list(self) -> None:
        """Its filters lead to its own page, and an advertisement of a job is none."""
        cards = "".join(_card(n, title) for n, title in enumerate(TITLES))
        filters = "".join(f"<a href='/jobs/open?field={n}'>Field number {n}</a>" for n in range(9))
        posts = "".join(f"<a href='/post-a-job?code={n}'>Post a job now {n}</a>" for n in range(9))
        page = _read(f"{filters}{posts}{cards}", f"{LIST}/open")
        self.assertEqual(_titles(page), list(TITLES))

    def test_a_page_whose_links_start_from_another_address(self) -> None:
        """As a browser follows them."""
        cards = "".join(
            f"<li><a href='results/{n}-job'>{title}</a></li>" for n, title in enumerate(TITLES)
        )
        for base, start in (("/about/jobs/", f"{SITE}/about/jobs/"), ("https://[no", f"{SITE}/")):
            with self.subTest(base=base):
                page = _read(f"<ul>{cards}</ul>", f"{SITE}/jobs", head=f"<base href='{base}'>")
                urls = [job.url for job in _jobs(page)]
                self.assertEqual(urls[0], f"{start}results/0-job")

    def test_what_a_card_says_about_its_job(self) -> None:
        """Without the names of icons, buttons and references, and nothing twice."""
        cards = "".join(
            f"<li><a href='/jobs/e-{n}-x'><span>{title}</span><span>New York</span></a>"
            f"<div><i class='material-icons'>bar_chart</i><span>Level</span><b>Intern {n}</b></div>"
            f"<h4>Minimum qualifications</h4><p>Remote</p><p>Remote, two days a week</p>"
            f"<p>Reference: 2026-0{n}123</p><p>Closing date:</p><p>e-{n}-x</p>"
            f"<a href='/jobs/e-{n}-x'>Share {title}</a><a href='/apply/{n}'>Apply now</a>"
            f"<button>Copy the address</button></li>"
            for n, title in enumerate(TITLES)
        )
        self.assertEqual(
            _jobs(_read(f"<ul>{cards}</ul>"))[1],
            ListedJob(
                "Data Engineer Intern",
                f"{SITE}/jobs/e-1-x",
                ("New York", "Level Intern 1", "Remote, two days a week"),
            ),
        )

    def test_buttons_that_say_the_title_once_more(self) -> None:
        """Some are for people who hear the page, and longer than the title itself."""
        cards = "".join(
            f"<article><h2><a href='/job/{n}/x-{n}/'>{title}</a></h2><p>Acme · Lyon</p>"
            f"<a href='/job/{n}/x-{n}/'>Voir l'offre<span> : {title}</span></a>"
            f"<a href='/help/?job={n}'>Préparer ma candidature</a>"
            f"<a href='/saved/{n}/'><span>Garder l'offre : {title}</span></a></article>"
            for n, title in enumerate(("Data Engineer", "Rust Developer", "Quant Analyst"), 101)
        )
        self.assertEqual(
            [job.title for job in _jobs(_read(f"<main>{cards}</main>"))],
            ["Data Engineer", "Rust Developer", "Quant Analyst"],
        )
        self.assertNotIn("offre", list_text(_jobs(_read(f"<main>{cards}</main>"))))

    def test_a_job_that_is_alone_in_its_part_of_the_list(self) -> None:
        """Its title is what its link says, and not the heading of the part or its count."""
        places = ["Lyon", "Paris", "Nantes"]
        parts = "".join(
            f"<section><header><h2>{place}</h2><span class=title>1 job</span></header>"
            f"<a href='/jobs/{n}'><p>{title}</p><p>Remote</p></a></section>"
            for n, (place, title) in enumerate(zip(places, TITLES, strict=True))
        )
        page = _read(parts)
        self.assertEqual(_titles(page), list(TITLES))
        self.assertEqual([job.details[0] for job in _jobs(page)], places)

    def test_a_job_that_a_list_shows_once_for_each_of_its_places(self) -> None:
        """The site counts it several times, and it is one job. The rest says nothing of it."""
        sites = "".join(
            f"<section><h2>{place}</h2>{''.join(map(_card, range(3), TITLES))}</section>"
            for place in ("Lyon", "Paris")
        )
        listed = _list_in(f"<h1>6 jobs</h1>{sites}")
        self.assertEqual((len(listed.jobs), listed.said, listed.goes_on), (3, 3, False))
        more = _list_in(f"<h1>6 jobs</h1>{sites}<button>Load more</button>")
        self.assertEqual((more.said, more.goes_on), (6, True))

    def test_the_jobs_of_a_job_system(self) -> None:
        """Known by the form of their addresses, however few and however short their names."""
        number = "0a1b2c3d-0a1b-4c5d-8e9f-0a1b2c3d4e5f"
        for host, page, job in (
            ("acme.recruitee.com", "/", "/o/buyer"),
            ("acme.recruitee.com", "/fr", "/fr/o/buyer"),
            ("acme.breezy.hr", "/", "/p/0a1b2c3d4e5f-buyer"),
            ("job-boards.greenhouse.io", "/acme", "/acme/jobs/4200"),
            ("boards.eu.greenhouse.io", "/acme", "/acme/jobs/4200"),
            ("jobs.lever.co", "/acme", f"/acme/{number}"),
            ("jobs.ashbyhq.com", "/acme", f"/acme/{number}"),
            ("acme.teamtailor.com", "/jobs", "/jobs/4200-buyer"),
            ("acme.na.teamtailor.com", "/de/jobs", "/de/jobs/4200-buyer"),
            ("acme.jobs.personio.de", "/", "/job/4200"),
            ("careers.smartrecruiters.com", "/Acme", "https://jobs.smartrecruiters.com/Acme/42-a"),
            ("acme.applytojob.com", "/apply", "/apply/a1B2c3/Buyer"),
            ("jobs.jobvite.com", "/acme/jobs", "/acme/job/oA1b2cfwX"),
        ):
            with self.subTest(host=host, page=page):
                body = f"<script></script><h2>Sales</h2><a href='{job}'>Buyer</a>"
                found = _read(body, f"https://{host}{page}")
                self.assertEqual(_titles(found), ["Buyer"])
                # The page of the job itself is none.
                url = job if job.startswith("https") else f"https://{host}{job}"
                self.assertIsNone(_read(f"{body}<p>{PROSE * 9}</p>", url).listed)
        # Elsewhere, two of them are part of a page about something else.
        job = f"https://jobs.lever.co/acme/{number[:-1]}"
        links = "".join(f"<a href='{job}{n}'>Buyer</a>" for n in "12")
        self.assertIsNone(_read(f"{links}<p>{PROSE * 9}</p>", f"{SITE}/about").listed)

    def test_what_all_jobs_share_takes_no_place(self) -> None:
        """Five facts of its own are kept of each job, next to those that every job has."""
        cards = "".join(
            _card(n, title, "Internship", "Full time", *(f"Fact {f} of {n}" for f in "abcdefg"))
            for n, title in enumerate(TITLES)
        )
        self.assertEqual(
            _jobs(_read(cards))[0].details,
            ("Internship", "Full time", *(f"Fact {f} of 0" for f in "abcde")),
        )

    def test_a_link_without_a_title(self) -> None:
        """A picture, or a word such as “Apply”: the title is what the card calls so."""
        cards = "".join(
            f"<li><p class='card-title'>{title}</p><a href='/jobs/{n}'>Apply</a></li>"
            for n, title in enumerate(TITLES)
        )
        self.assertEqual(_titles(_read(f"<ul>{cards}</ul>")), list(TITLES))
        pictures = "".join(
            f"<li><a href='/jobs/{n}' aria-label='{title}'><img src='a.png'></a></li>"
            for n, title in enumerate(TITLES)
        )
        self.assertEqual(_titles(_read(f"<ul>{pictures}</ul>")), list(TITLES))

    def test_what_is_no_list_of_jobs(self) -> None:
        """Too few, the facts of one job, categories, a menu, and links that lead nowhere."""
        two = "".join(_card(n, title) for n, title in enumerate(TITLES[:2]))
        facts = "".join(
            f"<a href='/jobs/by-{name.lower()}-{n}'>{name}</a>"
            for n, name in enumerate(("Contract", "Brand", "Field"))
        )
        menu = "".join(f"<a href='/jobs/{n}'>{title}</a>" for n, title in enumerate(TITLES))
        for body in (
            two,
            facts,
            menu.replace("/jobs/0", "/jobs/a").replace("/jobs/1", "/jobs/b"),
            f"<nav>{menu}</nav>",
            menu.replace("/jobs", "https://[broken/jobs"),
            menu.replace("/jobs", "mailto:jobs"),
            menu.replace("/jobs", "/news"),
            menu.replace("/jobs/", f"/jobs/{'x' * 2_000}"),
        ):
            with self.subTest(body=body[:60]):
                self.assertEqual(_jobs(_read(f"<p>{PROSE}</p>{body}")), ())

    def test_a_page_about_something_else_that_names_some_jobs(self) -> None:
        """The page of a company with three jobs is read as what it is."""
        cards = "".join(_card(n, title) for n, title in enumerate(TITLES))
        body = f"{f'<p>{PROSE}</p>' * 20}{cards}"
        page = _read(body, f"{SITE}/about")
        self.assertEqual(_jobs(page), ())
        self.assertIn("Embedded Engineer", page.text)


class TestNextPart(unittest.TestCase):
    """Where a list goes on."""

    def _following(self, links: str, url: str = LIST) -> str | Question | None:
        cards = "".join(_card(n, title) for n, title in enumerate(TITLES))
        return _list_in(f"{cards}{links}", url).following

    def test_the_ways_to_go_on(self) -> None:
        """Said by the page, with the next number, or with nothing but a button."""
        numbers = "".join(f"<a href='?page={n}'>{n}</a>" for n in (3, 1, 2, 9))
        for links, url, following in (
            ("<a rel='nofollow next' href='?from=10'>Next</a>", LIST, f"{LIST}?from=10"),
            (numbers, LIST, f"{LIST}?page=2"),
            (numbers, f"{LIST}?page=2", f"{LIST}?page=3"),
            (numbers, f"{LIST}?page=9", None),
            ("<a href='/jobs/page/2/'>2</a>", LIST, f"{LIST}/page/2/"),
            ("<a href='/jobs/page/2'>2</a>", f"{LIST}/page/2", None),
            ("<button aria-label='Go to page 2'>2</button>", LIST, f"{LIST}?page=2"),
            (
                "<button aria-label='Page 4'>4</button>",
                f"{LIST}?q=rust&page=3",
                f"{LIST}?q=rust&page=4",
            ),
            ("<button aria-label='Page 4'>4</button>", f"{LIST}?page=4", None),
            # Some pages are left out between those that are shown.
            ("<button aria-label='Page 15'>15</button>", f"{LIST}?page=4", f"{LIST}?page=5"),
            ("<a href='/jobs?q=a&page=15'>15</a>", f"{LIST}?page=4&q=a", f"{LIST}?q=a&page=5"),
            ("<a href='/jobs/page/15'>15</a>", f"{LIST}/page/4", f"{LIST}/page/5"),
            ("<a href='/jobs?from=50'>Last</a>", f"{LIST}?from=20", f"{LIST}?from=50"),
            # Another list, another site, and no address.
            ("<a href='/news?page=2'>2</a><a href='?field=a&page=2'>2</a>", LIST, None),
            ("<a rel=next href='https://other.example/jobs?page=2'>Next</a>", LIST, None),
            ("<a rel=next href='https://[broken'>Next</a>", LIST, None),
            # Nothing but its text says where it leads, and the number is that of a job.
            ("<a href='?size=25&startIndex=26'>Next »</a>", LIST, f"{LIST}?size=25&startIndex=26"),
            ("<a href='/list?page=2' aria-label='Next page'></a>", LIST, f"{SITE}/list?page=2"),
            ("<a href='/news/next-rocket'>Next</a><a href='#'>Next</a>", LIST, None),
            # The site forgot what comes before the number.
            ("<a class=next href='/jobs&p=2'>Next</a>", LIST, f"{LIST}?p=2"),
            ("<link rel=next href='/jobsq=a&page=2'>", f"{LIST}?q=a", f"{LIST}?q=a&page=2"),
            # It adds something to the address of each page, also to that of the first one.
            (
                "<a href='?site=7&page=1'>1</a><a href='?site=7&page=2'>2</a>",
                LIST,
                f"{LIST}?site=7&page=2",
            ),
            ("", LIST, None),
        ):
            with self.subTest(links=links[:50], url=url):
                self.assertEqual(self._following(links, url), following)

    def test_more_jobs_that_only_a_browser_gets(self) -> None:
        """A list with a button for more of them is not all there."""
        for more, goes_on in (
            ("<button>Load more</button>", True),
            ("<a href='#'>View more jobs</a>", True),
            ("<button title='Page suivante'></button>", True),
            ("<button>1</button><button>2</button><button>3</button>", True),
            ("<button disabled>Load more</button>", False),
            ("<button>Show more filters</button><button>2</button>", False),
            ("<a href='https://acme.jobs.example/'>Browse all jobs</a>", True),
            ("<a href='/offres'>Toutes nos offres</a>", True),
            ("<a href='/jobs/'>All jobs</a><a href='/'>View all open roles</a>", False),
            ("<a href='/stories'>More stories</a>", False),
            ("<button>Load more</button><a rel='next' href='?page=2'>Next</a>", False),
        ):
            with self.subTest(more=more):
                cards = "".join(_card(n, title) for n, title in enumerate(TITLES))
                self.assertEqual(_list_in(f"{cards}{more}").goes_on, goes_on)

    def test_a_list_without_a_job(self) -> None:
        """A page that shows nothing is not one for a browser when its data has an empty list."""
        for data, url, is_empty in (
            ('"jobPostings": []', f"{SITE}/jobs", True),
            ('"teams": []', f"{SITE}/jobs", False),
            ('"jobPostings": []', "https://acme.example/about", False),
        ):
            with self.subTest(data=data, url=url):
                body = f'<script>window.data = {{"about": "{PROSE * 3}", {data}}};</script>'
                page = _read(body, url, title="Acme")
                self.assertEqual(page.listed is not None, is_empty)
                self.assertEqual(page.needs_browser, not is_empty)

    def test_parts_that_the_page_names(self) -> None:
        """The button for more jobs says where they are, and how many times it can be used."""
        jobs = "".join(_card(n, title) for n, title in enumerate(TITLES))
        for attributes, parts in (
            ("data-more='/acme/groups' data-page='0' data-groups-pages='3'", ["1", "2"]),
            ("data-more='/acme/groups' data-page='2' data-groups-pages='3'", []),
            ("data-more='/acme/groups'", []),
            ("data-more='https://other.example/x' data-page='0' data-groups-pages='3'", []),
            ("data-more='/acme/groups' data-page='0' data-groups-pages='many'", []),
        ):
            with self.subTest(attributes=attributes):
                listed = _list_in(f"<div {attributes}>{jobs}</div>")
                expected = tuple(f"{SITE}/acme/groups?page={part}" for part in parts)
                self.assertEqual(listed.others, expected)

    def test_how_many_jobs_a_page_says_that_it_has(self) -> None:
        """In the forms of several languages; the numbers of a sentence are about something else."""
        for text, count in (
            ("234 offres d'emploi", 234), ("Showing 1-10 of 3,432 open jobs", 3_432),
            ("2 000+ postes", 2_000), ("1.234 vagas abertas", 1_234), ("12 results", 12),
            ("Founded in 2015", 0), ("Weekly hours: 40\n\nRole 7", 0), ("", 0),
            ("9" * 9_000 + " jobs", 0),
        ):  # fmt: skip
            with self.subTest(text=text[:40]):
                self.assertEqual(count_said(text), count)
        cards = "".join(_card(n, title) for n, title in enumerate(TITLES))
        sentence = f"<p>{PROSE}We filled 9,000 jobs last year.</p>"
        self.assertEqual(_list_in(f"{sentence}<h2>25 jobs</h2>{cards}").said, 25)
        self.assertEqual(_list_in(f"<h2>25 jobs</h2>{cards}", title="40 jobs at Acme").said, 40)


class TestWhereTheListIs(unittest.TestCase):
    """A page about working somewhere can lead to the list of its jobs."""

    WELCOME = f"{SITE}/welcome"
    ABOUT = f"<h1>Work with us</h1><p>{PROSE * 9}</p>"

    def _place(self, links: str, url: str = WELCOME, **parts: str) -> str:
        return _read(f"{self.ABOUT}{links}", url, **parts).elsewhere.jobs

    def test_what_the_link_says(self) -> None:
        """That all or the open jobs are there. "Jobs" alone can lead to another page like it."""
        for said in (
            "See all openings", "View all jobs", "All jobs", "Open positions", "See open roles",
            "Search jobs", "Explore our open roles", "Job openings", "Current vacancies",
            "Voir toutes nos offres", "Nos offres d’emploi", "Offene Stellen", "Vagas abertas",
        ):  # fmt: skip
            with self.subTest(said=said):
                self.assertEqual(self._place(f"<a href='/jobs#top'>{said}</a>"), LIST)
        self.assertEqual(self._place("<a href='/jobs' title='See all jobs'><b>→</b></a>"), LIST)
        for said in ("Jobs", "Careers", "Our teams", "Job alerts", "Post a job", "Saved jobs"):
            with self.subTest(said=said):
                self.assertEqual(self._place(f"<a href='/jobs'>{said}</a>"), "")

    def test_one_place_or_several(self) -> None:
        """What all links have in common is meant, and nothing when they lead to several lists."""
        for hrefs, place in (
            (("/jobs", "/jobs/", "/jobs#top"), LIST),
            (("/jobs?team=5&page=1", "/jobs?team=5"), f"{LIST}?team=5"),
            (("/jobs?team=5", "/jobs?team=6"), ""),
            (("/jobs", "/openings"), ""),
            (("https://jobs.careers.example/all",), "https://jobs.careers.example/all"),
            (("https://other.example/jobs",), ""),
            (("#jobs", "/welcome", "mailto:jobs@careers.example"), ""),
        ):
            with self.subTest(hrefs=hrefs):
                links = "".join(f"<a href='{href}'>See all jobs</a>" for href in hrefs)
                self.assertEqual(self._place(links), place)
        # A link to all of them counts more than one to the open ones.
        both = "<a href='/jobs'>All jobs</a><a href='/jobs/lyon'>View openings</a>"
        self.assertEqual(self._place(both), LIST)

    def test_sites_below_an_ending_of_two_parts(self) -> None:
        """Two of them are not the same site because both end with `.com.br`."""
        for host, there, is_same in (
            ("www.acme.com.br", "vagas.acme.com.br", True),
            ("www.acme.com.br", "www.other.com.br", False),
            ("acme.co.uk", "other.co.uk", False),
            ("www.acme.co", "jobs.acme.co", True),
            ("acme.io", "other.io", False),
        ):
            with self.subTest(host=host, there=there):
                link = f"<a href='https://{there}/all'>See all jobs</a>"
                place = self._place(link, f"https://{host}/welcome")
                self.assertEqual(place, f"https://{there}/all" if is_same else "")

    def test_a_page_about_some_of_the_jobs(self) -> None:
        """All of them are not what it is about, but a list for the same people is."""
        every = "<a href='/jobs'>See all jobs</a>"
        some = f"{every}<a href='/jobs?type=internship'>View open roles</a>"
        for url, title in ((f"{SITE}/students", "Careers"), (self.WELCOME, "Jobs for graduates")):
            with self.subTest(url=url, title=title):
                self.assertEqual(self._place(every, url, title=title), "")
                self.assertEqual(self._place(some, url, title=title), f"{LIST}?type=internship")
        self.assertEqual(self._place(every, f"{LIST}/sales"), "")
        self.assertEqual(self._place(every, f"{SITE}/international"), LIST)

    def test_pages_that_lead_to_no_list(self) -> None:
        """A posting, a job that is gone, a list, and a page that is not about jobs."""
        link = "<a href='/all/jobs'>See all jobs</a>"
        posting = f"<p>Contract type: Internship</p>{link}"
        self.assertEqual(self._place(posting), "")
        self.assertEqual(self._place(link, f"{SITE}/jobs/42-test-engineer"), "")
        cards = "".join(_card(n, title) for n, title in enumerate(TITLES))
        self.assertEqual(_read(f"{cards}{link}").elsewhere.jobs, "")
        rockets = read_html(_page(f"{self.ABOUT}{link}", "Rockets"), "https://acme.example/about")
        self.assertEqual(rockets.elsewhere.jobs, "")


class TestListText(unittest.TestCase):
    """A list for a model: every job, in as few characters as possible."""

    def test_what_jobs_have_in_common_is_said_once(self) -> None:
        """For all of them, for some of them, and for jobs that are there several times."""
        jobs = [
            ListedJob("Embedded Engineer", "a", ("Internship", "Lyon")),
            ListedJob("Data Engineer", "b", ("Internship", "Paris")),
            ListedJob("Test Engineer", "c", ("Internship", "Paris")),
            ListedJob("Test Engineer", "d", ("Internship", "Paris")),
            ListedJob("Buyer", "e", ("Internship",)),
        ]
        self.assertEqual(
            list_text(jobs),
            "Every job: Internship\n\n"
            "Paris:\n- Data Engineer\n- Test Engineer (2 times)\n\n"
            "- Embedded Engineer | Lyon\n- Buyer",
        )
        self.assertEqual(list_text(jobs[:1]), "- Embedded Engineer | Internship | Lyon")
        self.assertEqual(list_text(()), "")

    def test_a_long_list_ends_with_a_whole_job(self) -> None:
        """As many jobs as fit, never a part of one."""
        jobs = [ListedJob(f"Engineer number {n}", str(n)) for n in range(100)]
        some = that_fit(jobs, 1_000)
        self.assertLessEqual(len(list_text(some)), 1_000)
        self.assertGreater(len(list_text(jobs[: len(some) + 1])), 1_000)
        self.assertEqual(that_fit(jobs, 100_000), jobs)


class TestJobsInData(unittest.TestCase):
    """What a page holds for search engines and for its own programs."""

    def test_a_posting_that_only_its_data_has(self) -> None:
        """With its facts by name, and each of its parts."""
        facts = {
            "hiringOrganization": {"@type": "Organization", "name": "Acme"},
            "jobLocation": [
                {"address": {"addressLocality": "Lyon", "addressCountry": {"name": "France"}}},
                {"address": "Nantes"},
            ],
            "jobLocationType": "TELECOMMUTE",
            "employmentType": ["FULL_TIME", "INTERN"],
            "baseSalary": {
                "currency": "EUR",
                "value": {"minValue": 1000, "maxValue": 1200, "unitText": "MONTH"},
            },
            "datePosted": "2026-12-01T08:00:00Z",
            "validThrough": "2027-02-01",
            "qualifications": "You study physics.",
            "skills": ["Rust", "Python"],
            "jobBenefits": "Rust & C++",
        }
        script = _data({"@graph": [{"@type": "Organization"}, _posting(**facts)]})
        page = _read("<div id='root'></div>", title="", head=script)
        self.assertEqual(page.title, "Embedded Engineer | Acme")
        self.assertEqual(
            page.text.split("\n\n")[0].splitlines(),
            [
                "Embedded Engineer", "Company: Acme", "Place: Lyon, France; Nantes; Remote",
                "Contract: Full time, Intern", "Salary: EUR 1000 to 1200 per month",
                "Posted: 2026-12-01", "Open until: 2027-02-01",
            ],
        )  # fmt: skip
        self.assertIn("Rust & C++", page.text)
        self.assertEqual(
            page.text.split("\n\n")[-2:],
            ["Qualifications:\nYou study physics.", "Skills:\nRust\nPython"],
        )
        self.assertFalse(page.needs_browser)

    def test_a_posting_with_a_short_description(self) -> None:
        """The text of the page completes it, without the similar jobs next to it."""
        similar = "".join(_card(n, title) for n, title in enumerate(TITLES))
        body = f"<main><h1>Embedded Engineer</h1><p>{PROSE * 10}</p>{similar}</main>"
        first = "Build engines. " * 20
        for description in (first, f"&lt;p&gt;{first}&lt;/p&gt;", None):
            with self.subTest(description=description):
                page = _read(
                    body, f"{SITE}/jobs/42", head=_data(_posting(description=description))
                )
                self.assertIn(PROSE.strip(), page.text)
                self.assertEqual("Build engines." in page.text, bool(description))
                self.assertNotIn("Test Engineer", page.text)

    def test_salaries_and_places_in_other_forms(self) -> None:
        """What says nothing is left out, and nothing is made up."""
        for parts, line in (
            ({"baseSalary": {"value": 900, "currency": "EUR"}}, "Salary: EUR 900"),
            ({"baseSalary": {"currency": "EUR", "value": {}}}, None),
            ({"baseSalary": "By agreement"}, "Salary: By agreement"),
            ({"jobLocation": "Lyon"}, "Place: Lyon"),
            ({"jobLocation": [None, 3]}, None),
            ({"employmentType": 7, "datePosted": None}, None),
            ({"baseSalary": {"currency": "USD", "value": {"value": "0.00"}}}, None),
            ({"baseSalary": {"value": {"minValue": 0, "maxValue": 900}}}, "Salary: 900"),
            ({"hiringOrganization": "Acme &amp; Sons"}, "Company: Acme & Sons"),
            ({"datePosted": "Sun Dec 27 08:00 2026"}, "Posted: Sun Dec 27 08:00 2026"),
        ):
            with self.subTest(parts=parts):
                page = _read("", f"{SITE}/jobs/42", head=_data([_posting(**parts)]))
                head = page.text.split("\n\n")[0].splitlines()
                self.assertEqual(head, ["Embedded Engineer", *([line] if line else [])])

    def test_several_postings_are_a_list(self) -> None:
        """Each with its page; one that is there twice counts once."""
        postings = [
            _posting(title=title, url=f"/jobs/{n}", jobLocation="Lyon", employmentType="INTERN")
            for n, title in enumerate(TITLES)
        ]
        page = _read("", head=_data(postings) + _data(postings[0]) + _data({"@type": "JobPosting"}))
        self.assertEqual(
            _jobs(page)[0], ListedJob("Embedded Engineer", f"{SITE}/jobs/0", ("Lyon", "Intern"))
        )
        self.assertEqual(len(_jobs(page)), 3)

    def test_a_list_for_the_programs_of_the_page(self) -> None:
        """Told by what its parts are called, whatever the site calls the list."""
        jobs = [
            {
                "id": n,
                "title": title,
                "location": {"name": "Lyon"},
                "department": [{"name": "Engines"}],
                "employmentType": "FullTime",
                "absolute_url": f"{SITE}/jobs/{n}",
            }
            for n, title in enumerate(TITLES)
        ]
        teams = [{"name": name, "location": "Lyon"} for name in ("One", "Two", "Three", "Four")]
        source = f"window.state = {json.dumps({'teams': teams, 'jobBoard': {'open': jobs}})}; run()"
        broken = f"let a = [{'x' * 300}]; b = {{}};"
        page = _read(f"<script>{broken}{source}</script>")
        self.assertEqual(
            _jobs(page)[1],
            ListedJob("Data Engineer Intern", f"{SITE}/jobs/1", ("Lyon", "FullTime", "Engines")),
        )
        self.assertEqual(len(_jobs(page)), 3)
        for job in jobs:
            job["absolute_url"] = "https://[broken"
        page = _read(f"<script>x({json.dumps(jobs)})</script>")
        self.assertEqual([job.url for job in _jobs(page)], [""] * 3)
        self.assertEqual(_jobs(_read(f"<script>x({json.dumps(teams * 4)})</script>")), ())

    def test_data_that_a_page_shows_as_a_text(self) -> None:
        """It is nothing to read, and the jobs next to it are a list all the same."""
        cards = "".join(_card(n, title) for n, title in enumerate(TITLES))
        shown = json.dumps([{"id": n, "title": "Test Engineer", "x": "y" * 900} for n in range(3)])
        page = _read(f"{cards}<p>{shown} result, page 1 of 9</p><p>{PROSE}</p>")
        self.assertEqual(_titles(page), list(TITLES))
        self.assertEqual(page.text, PROSE.strip())

    def test_a_program_that_is_all_brackets(self) -> None:
        """Its starts are tried up to a limit, so that no page keeps the app busy."""
        self.assertEqual(_jobs(_read(f"<script>{'=[[' * 5_000}</script>")), ())


class TestOtherPages(unittest.TestCase):
    """What is no list is read as a text."""

    def test_a_job_with_similar_ones_below_it(self) -> None:
        """They are not about it. A card that holds the job itself stays."""
        similar = "".join(_card(n, title) for n, title in enumerate(TITLES))
        page = _read(f"<h1>Rocket Engineer</h1><p>{PROSE * 9}</p>{similar}", f"{SITE}/jobs/99")
        self.assertEqual(_jobs(page), ())
        self.assertEqual(page.text.split("\n\n"), ["Rocket Engineer", (PROSE * 9).strip()])

    def test_what_the_cards_of_jobs_say_about_a_page(self) -> None:
        """Nothing: a page that welcomes people and shows three jobs is not the posting of one."""
        fact = "Contract type: Internship"
        cards = "".join(_card(n, title, fact) for n, title in enumerate(TITLES))
        link = f"{SITE}/welcome"
        page = _read(f"<h1>Work with us</h1>{cards}<p>{PROSE * 30}</p>", link)
        self.assertEqual((_jobs(page), page.is_posting), ((), False))
        self.assertIn(TITLES[0], page.text)
        page = _read(f"<h1>Rocket Engineer</h1><p>{fact}</p>{cards}<p>{PROSE * 30}</p>", link)
        self.assertTrue(page.is_posting)

    def test_the_main_part_of_a_page(self) -> None:
        """What is around it does not count, unless the page says little there."""
        notice = "<div>We and our partners use cookies.</div>"
        main = f"<main><p>{PROSE * 9}</p></main>"
        self.assertEqual(_read(notice + main, f"{SITE}/a").text, (PROSE * 9).strip())
        self.assertIn("cookies", _read(f"{notice}<main>We hire.</main>", f"{SITE}/a").text)
        self.assertIn("cookies", _read(notice + main * 2, f"{SITE}/a").text)

    def test_a_page_that_only_a_browser_shows(self) -> None:
        """Its menus are no content. A short page without programs says all that it has to say."""
        menus = "".join(f"<div>Choose a field {n}</div>" for n in range(20))
        script = "<script src='/app.js'></script>"
        cases: Sequence[tuple[str, bool]] = (
            (f"{menus}{script}", True),
            (menus, False),
            (f"<p>{PROSE * 3}</p>{script}", False),
            (f"{menus * 4}{script}", False),
        )
        for body, needs_browser in cases:
            with self.subTest(body=body[:40], needs_browser=needs_browser):
                self.assertEqual(_read(body, f"{SITE}/a").needs_browser, needs_browser)


if __name__ == "__main__":
    unittest.main()
