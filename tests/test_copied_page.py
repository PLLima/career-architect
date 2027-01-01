"""Lists of jobs that somebody copied in their browser, in the form of the sites they are from."""

from __future__ import annotations

import unittest
from collections.abc import Callable
from typing import Any, Final
from unittest.mock import patch
from urllib.parse import urlsplit

from pymongo.errors import ConnectionFailure

from src.db.found_jobs import FoundJobStore
from src.utils.copied_page import (
    MAX_PAGE_BYTES,
    NAMELESS,
    NO_JOBS,
    ONLY_TEXT,
    TOO_LARGE,
    read_copied_list,
)
from src.utils.open_yourself import CLOSED_SITES
from tests.test_digest_routes import DigestApiTest

# Title, company and place of invented jobs.
type Card = tuple[str, str, str]
CARDS: Final[tuple[Card, ...]] = (
    ("Quantitative Research Intern", "Acme Capital", "Paris, Île-de-France, France (Hybrid)"),
    ("Stage - Développeur C++ H/F", "Globex", "Lyon, Auvergne-Rhône-Alpes, France"),
    ("Sales Intern", "Initech", "Nice, France"),
    ("Machine Learning Intern", "Umbrella Labs", "Greater Paris Metropolitan Region"),
    ("Summer Analyst", "Hooli", "London, England, United Kingdom"),
)


def linkedin(number: int, title: str, company: str, place: str) -> str:
    """A card as somebody with an account sees it."""
    job = f"https://www.linkedin.com/jobs/view/401234567{number}/?eBP=abc&trk=flagship3"
    return f"""<li><div><a href="{job}"><img src="https://media.example.com/{number}.png"></a>
      <a href="{job}" aria-label="{title} with verification">
        <span aria-hidden="true"><strong>{title}</strong></span>
        <span class="visually-hidden">{title} with verification</span></a>
      <div><span>{company}</span></div><ul><li>{place}</li></ul>
      <ul><li>Viewed</li><li>Promoted</li><li>Easy Apply</li></ul></div></li>"""


def linkedin_guest(number: int, title: str, company: str, place: str) -> str:
    """A card as everybody sees it."""
    job = (
        f"https://fr.linkedin.com/jobs/view/a-job-at-a-company-401234567{number}?position={number}"
    )
    return f"""<li><div><a href="{job}"><span class="sr-only">{title}</span></a>
      <h3>{title}</h3><h4><a href="https://fr.linkedin.com/company/{number}">{company}</a></h4>
      <div><span>{place}</span><time>1 week ago</time></div></div></li>"""


def indeed(number: int, title: str, company: str, place: str) -> str:
    """Every link leads to the same address, and names the job behind it."""
    said = f"jk=0123456789abcde{number}&amp;bb=x" if number % 2 else "mo=r&amp;ad=-6NYbf"
    path = "rc" if number % 2 else "pagead"
    return f"""<li><h2><a data-jk="0123456789abcde{number}"
      href="https://fr.indeed.com/{path}/clk?{said}"><span>{title}</span></a></h2>
      <div><span>{company}</span><div>{place}</div></div></li>"""


def welcome(number: int, title: str, company: str, place: str) -> str:
    """The address of a job has the name of its company in front."""
    slug = company.lower().replace(" ", "-")
    job = f"https://www.welcometothejungle.com/fr/companies/{slug}/jobs/an-invented-job_{number}"
    return f"""<li><a href="{job}"></a><span>{company}</span><a href="{job}"><h2>{title}</h2></a>
      <p>{place}</p><time>il y a 3 jours</time></li>"""


def workable(number: int, title: str, company: str, place: str) -> str:
    """The title, then the company."""
    job = f"https://jobs.workable.com/view/abcDEFghiJKLmnoPQRstu{number}/an-invented-job"
    return f"""<li><a href="{job}"><h2>{title}</h2></a><div>{company}</div><div>{place}</div>
      <div>Posted 3 days ago</div></li>"""


def page_of(card: Callable[..., str], cards: tuple[Card, ...] = CARDS, head: str = "") -> str:
    """What the browser puts on the clipboard for a whole page."""
    items = "".join(card(number, *said) for number, said in enumerate(cards))
    return (
        f"<html><head>{head}</head><body><!--StartFragment--><h1>Jobs</h1><div>120 results</div>"
        f"<ul>{items}</ul><!--EndFragment--></body></html>"
    )


SITES: Final = {
    "LinkedIn": (linkedin, "https://www.linkedin.com/jobs/view/4012345670/"),
    "Indeed": (indeed, "https://fr.indeed.com/viewjob?jk=0123456789abcde0"),
    "Welcome to the Jungle": (
        welcome,
        "https://www.welcometothejungle.com/fr/companies/acme-capital/jobs/an-invented-job_0",
    ),
    "Workable": (
        workable,
        "https://jobs.workable.com/view/abcDEFghiJKLmnoPQRstu0/an-invented-job",
    ),
}


class CopiedListTest(unittest.TestCase):
    """What is read in the page of each site that a prepared search opens."""

    def test_every_site_with_a_prepared_search(self) -> None:
        """Title, company, place and an address that opens the job."""
        for site, (card, first) in SITES.items():
            for named in (site, ""):
                with self.subTest(site=site, named=named):
                    copied = read_copied_list(page_of(card), named)
                    self.assertEqual(copied.site, site)
                    said = [(job.title, job.company, job.places) for job in copied.jobs]
                    self.assertEqual(said, [(t, c, (p,)) for t, c, p in CARDS])
                    self.assertEqual(copied.jobs[0].url, first)
        guest = read_copied_list(page_of(linkedin_guest))
        self.assertEqual(guest.site, "LinkedIn")
        self.assertEqual(guest.jobs[3].company, "Umbrella Labs")
        self.assertEqual(guest.jobs[2].places, ("Nice, France",))

    def _elsewhere(self, host: str) -> Callable[..., str]:
        def card(number: int, title: str, _company: str, place: str) -> str:
            there = host.format(number)
            return f'<li><a href="{there}/jobs/{1_000 + number}"><h2>{title}</h2></a>{place}</li>'

        return card

    def test_another_site_is_called_by_its_address(self) -> None:
        """As the page says it, or as most of its links do."""
        card = self._elsewhere("https://www.jobs.example.com")
        self.assertEqual(read_copied_list(page_of(card)).site, "jobs.example.com")
        for head in (
            '<base href="https://www.school.example.org/careers/">',
            '<link href="https://school.example.org/jobs" rel="canonical">',
            "<!-- saved from url=(0033)https://school.example.org/jobs -->",
        ):
            with self.subTest(head=head):
                copied = read_copied_list(page_of(card, head=head))
                self.assertEqual(copied.site, "school.example.org")
        many = '<a href="https://{}.example.net/about">Company</a>'
        links = "".join(many.format(f"c{n}") for n in range(9))
        self.assertEqual(read_copied_list(page_of(card) + links).site, NAMELESS)

    def test_at_the_site_of_an_employer_nobody_names_it(self) -> None:
        """The person chose it, or the page says where it is."""
        apple = self._elsewhere("https://jobs.apple.com")
        for named in ("apple", ""):
            with self.subTest(named=named):
                copied = read_copied_list(page_of(apple), named)
                self.assertEqual(copied.site, "apple")
                self.assertEqual({job.company for job in copied.jobs}, {"Apple"})

    def test_several_employers_at_one_job_system(self) -> None:
        """Each has a host of its own there, and another one is nobody that the app knows."""
        hosts = {
            urlsplit(site.url).hostname or "": site
            for site in CLOSED_SITES
            if "myworkdayjobs.com" in site.url
        }
        self.assertGreater(len(hosts), 1)
        host, site = next(iter(hosts.items()))
        for there, key in ((host, site.key), ("acme.wd3.myworkdayjobs.com",) * 2):
            with self.subTest(host=there):
                card = self._elsewhere(f"https://{there}")
                self.assertEqual(read_copied_list(page_of(card)).site, key)

    def test_a_named_site_completes_short_links(self) -> None:
        """Some browsers copy a link as it stands in the page."""
        short = self._elsewhere("")
        copied = read_copied_list(page_of(short), "Workable")
        self.assertEqual(copied.jobs[0].url, "https://jobs.workable.com/jobs/1000")
        with self.assertRaisesRegex(ValueError, "finds no list of jobs"):
            read_copied_list(page_of(short))

    def test_split_pane_portal_keeps_all_cards_and_clean_selected_job(self) -> None:
        """One open job beside a list must neither hide the list nor corrupt its selected card."""
        prose = (
            "Our engineering team builds low-latency infrastructure and reliable distributed "
            "services for European customers. "
        ) * 25
        right_pane = (
            '<div id="jobsearch-ViewjobPaneWrapper">'
            "<h1>Quantitative Research Intern</h1>"
            '<a href="https://fr.indeed.com/rc/clk?jk=0123456789abcde0">'
            "Continuer pour postuler</a>"
            "<div>60 Avenue Marcel Dassault, 37200 Tours</div>"
            f"<h2>Détails du poste</h2><h2>Description du poste</h2><p>{prose}</p></div>"
        )
        items = "".join(indeed(number, *said) for number, said in enumerate(CARDS))
        without_jsonld = f"<html><body><main><ul>{items}</ul>{right_pane}</main></body></html>"
        copied = read_copied_list(without_jsonld, "Indeed")
        self.assertEqual(len(copied.jobs), len(CARDS))
        self.assertEqual(
            (copied.jobs[0].title, copied.jobs[0].company),
            ("Quantitative Research Intern", "Acme Capital"),
        )
        self.assertEqual(copied.jobs[0].places, ("Paris, Île-de-France, France (Hybrid)",))
        self.assertNotIn("Continuer pour postuler", copied.jobs[0].company)

        # With JSON-LD for the single open job: list still extracted, text attached only to job 0.
        jsonld = (
            '<script type="application/ld+json">'
            '{"@context":"https://schema.org","@type":"JobPosting",'
            '"title":"Quantitative Research Intern",'
            '"hiringOrganization":{"name":"Acme Capital"},'
            f'"description":"{prose}",'
            '"url":"https://fr.indeed.com/viewjob?jk=0123456789abcde0"}'
            "</script>"
        )
        with_jsonld = (
            f"<html><head>{jsonld}</head><body><main><ul>{items}</ul>{right_pane}</main>"
            "</body></html>"
        )
        copied_json = read_copied_list(with_jsonld, "Indeed")
        self.assertEqual(len(copied_json.jobs), len(CARDS))
        self.assertIn("low-latency infrastructure", copied_json.jobs[0].text)
        self.assertTrue(all(not job.text for job in copied_json.jobs[1:]))

        # Non-hardcoded split-pane portal with fewer than 10 cards and > 1,500 chars in right pane.
        other_cards = "".join(
            f'<li class="card"><a href="https://jobs.example.org/emplois/9900{n}.html">'
            f"<h2>{title}</h2></a><div>{company}</div><div>{place}</div></li>"
            for n, (title, company, place) in enumerate(CARDS)
        )
        other_right = (
            '<section class="job-details">'
            "<h1>Quantitative Research Intern</h1>"
            '<a href="https://jobs.example.org/emplois/99000.html">Voir l offre</a>'
            f"<p>{prose}</p></section>"
        )
        other_html = f"<html><body><main><ul>{other_cards}</ul>{other_right}</main></body></html>"
        other_copied = read_copied_list(other_html)
        self.assertEqual(len(other_copied.jobs), len(CARDS))
        self.assertEqual(other_copied.jobs[0].places, ("Paris, Île-de-France, France (Hybrid)",))

    def test_what_has_no_list_says_what_to_do(self) -> None:
        """Only text, another page, half a link, or far too much."""
        for html, sentence in (
            ("", ONLY_TEXT),
            (" \n", ONLY_TEXT),
            ("<p>Quantitative Research Intern, Paris</p>", NO_JOBS),
            ('<a href="https://[acme">Job</a>', NO_JOBS),
            ('<a href="https://www.linkedin.com/feed/">Home</a>', NO_JOBS),
            ("é" * (MAX_PAGE_BYTES // 2 + 1), TOO_LARGE),
        ):
            with self.subTest(html=html[:30]), self.assertRaises(ValueError) as refused:
                read_copied_list(html, "LinkedIn")
            self.assertEqual(str(refused.exception), sentence)


class CopiedPageApiTest(DigestApiTest):
    """What is kept of a copied page."""

    def _paste(self, html: str, source: str = "LinkedIn") -> dict[str, Any]:
        answer = self.client.post(
            "/api/digest/copied-page", json={"html": html, "text": "Jobs", "source": source}
        )
        self.assertEqual(answer.status_code, 200, answer.text)
        result: dict[str, Any] = answer.json()
        return result

    def test_the_jobs_that_fit_are_kept(self) -> None:
        """One that its title says too little about, too, because no page is opened."""
        result = self._paste(page_of(linkedin))
        counts = {name: result[name] for name in ("read", "added", "known", "left_out")}
        self.assertEqual(counts, {"read": 5, "added": 3, "known": 0, "left_out": 2})
        jobs = {job["title"]: job for job in result["digest"]["jobs"]}
        self.assertEqual(
            set(jobs), {"Quantitative Research Intern", "Stage - Développeur C++ H/F",
                        "Summer Analyst"},
        )  # fmt: skip
        quant = jobs["Quantitative Research Intern"]
        self.assertEqual((quant["company"], quant["sources"]), ("Acme Capital", ["LinkedIn"]))
        self.assertEqual((quant["has_text"], quant["is_closed"]), (False, False))
        self.assertEqual(result["digest"]["look"]["state"], "never")
        self.assertEqual((self.reader.asked, self.reader.opened), ([], []))
        # Nothing of the page itself is stored.
        self.assertNotIn("120 results", str(self.db.foundJobs.docs))
        self.assertEqual(self.db.jobDigests.docs, [])

    def test_the_same_page_again_adds_nothing(self) -> None:
        """Also when the site shows it to a visitor without an account."""
        self._paste(page_of(linkedin))
        for card in (linkedin, linkedin_guest):
            result = self._paste(page_of(card), "")
            self.assertEqual((result["added"], result["known"]), (0, 3))
        self.assertEqual(len(self.db.foundJobs.docs), 3)

    def test_jobs_that_only_miss_a_detail_are_kept(self) -> None:
        """They are told with those that do not fit, and shown once the wish changes."""
        settings = self.client.get("/api/digest").json()["settings"]
        elsewhere = {"places": [{"country": "France", "regions": ["Brittany"]}]}
        self.client.put("/api/digest/settings", json={**settings, **elsewhere})
        result = self._paste(page_of(linkedin))
        self.assertEqual((result["added"], result["digest"]["jobs"]), (0, []))
        self.assertEqual(result["digest"]["hidden"][0]["why"], "region")
        self.assertEqual(result["left_out"], result["read"])
        shown = self.client.put("/api/digest/settings", json=settings).json()["jobs"]
        self.assertEqual(len(shown), len(self.db.foundJobs.docs))

    def test_stopped_between_the_new_jobs_and_the_others(self) -> None:
        """The new ones are there, and pasting the page again does the rest."""
        first, *others = CARDS
        self._paste(page_of(linkedin, ((first[0], first[1], ""), *others[1:3])))
        page = {"html": page_of(linkedin), "source": "LinkedIn"}
        with (
            patch.object(FoundJobStore, "change", side_effect=ConnectionFailure("gone")),
            self.assertLogs("src.api", "ERROR"),
            self.assertRaises(ConnectionFailure),
        ):
            self.client.post("/api/digest/copied-page", json=page)
        self.assertEqual(len(self.db.foundJobs.docs), 3)
        self.assertEqual(self.db.foundJobs.docs[0]["countries"], [])
        result = self._paste(page_of(linkedin))
        self.assertEqual((result["added"], result["known"]), (0, 3))
        self.assertEqual(self.db.foundJobs.docs[0]["countries"], ["France"])
        self.assertEqual(len(self.db.foundJobs.docs), len(others) - 1)

    def test_a_page_that_cannot_be_read_stores_nothing(self) -> None:
        """One sentence says what to do."""
        for body, sentence in (
            ({"html": "", "text": "Quantitative Research Intern", "source": ""}, ONLY_TEXT),
            ({}, ONLY_TEXT),
            ({"html": "<p>Hello</p>", "source": "LinkedIn"}, NO_JOBS),
            ({"html": page_of(linkedin), "source": "Monster"}, "Choose the site from the list."),
            ({"html": page_of(linkedin), "source": 5}, "Choose the site from the list."),
            ({"html": ["<p>"]}, "html"),
            ({"html": "x" * (MAX_PAGE_BYTES + 1)}, TOO_LARGE),
        ):
            with self.subTest(sentence=sentence):
                self.assertIn(sentence, self._refused("POST", "/copied-page", body))


if __name__ == "__main__":
    unittest.main()
