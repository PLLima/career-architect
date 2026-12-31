"""The sites that a person opens in the browser, and what other sites ask to be named with."""

from __future__ import annotations

import unittest
from typing import Any
from unittest.mock import patch

from src.api.digest_schemas import SITE_HINT
from src.utils.job_sources import MANY, SECTORS, Source
from tests.digest_fixtures import harvest, opening
from tests.test_digest_routes import ACME, DigestApiTest

BOARD = Source(
    "board", "An Invented Job Site", "https://board.example/jobs", sectors=(MANY,),
    countries=("FR",), is_employer=False, credit="Jobs by An Invented Job Site (board.example)",
)  # fmt: skip


class SearchesTest(DigestApiTest):
    """The searches to open in the browser."""

    def _searches(self) -> dict[str, Any]:
        answer = self.client.get("/api/digest/searches")
        self.assertEqual(answer.status_code, 200, answer.text)
        searches: dict[str, Any] = answer.json()
        return searches

    def test_the_sites_come_with_searches_for_what_is_looked_for(self) -> None:
        """They change with the settings, and nobody asks one of the sites for anything."""
        self._save(places=[{"country": "Japan", "regions": []}], fields=["health_care"])
        searches = self._searches()
        sites = {site["key"]: site for site in searches["sites"]}
        linkedin = sites["LinkedIn"]
        self.assertEqual((linkedin["is_wanted"], linkedin["why"]), (True, "closed"))
        (search,) = linkedin["searches"]
        self.assertEqual(search["label"], "Hospitals and Health Care · Japan")
        self.assertTrue(search["url"].startswith("https://www.linkedin.com/jobs/search/?"))
        self.assertFalse(sites["Welcome to the Jungle"]["is_wanted"])
        self.assertEqual((self.reader.asked, self.reader.opened), ([], []))
        chapters = [sector["key"] for sector in searches["sectors"]]
        self.assertEqual(chapters, [key for key in SECTORS if key in chapters])
        self.assertEqual(
            set(chapters), {key for site in searches["sites"] for key in site["sectors"]}
        )

    def test_a_copied_page_names_one_of_these_sites(self) -> None:
        """By its key, and people read its name."""
        address = "https://jobs.apple.com/en-us/details/{}"
        card = f'<li><a href="{address}">Software Engineer Intern {{}}</a></li>'
        html = f"<ul>{''.join(card.format(200_000 + n, 'ABCD'[n]) for n in range(4))}</ul>"
        for wrong in ("Nobody", 3, None):
            body = {"html": html, "source": wrong}
            self.assertIn(SITE_HINT, self._refused("POST", "/copied-page", body))
        answer = self.client.post("/api/digest/copied-page", json={"html": html, "source": "apple"})
        self.assertEqual(answer.status_code, 200, answer.text)
        jobs = answer.json()["digest"]["jobs"]
        self.assertEqual({(*job["sources"], job["company"]) for job in jobs}, {("Apple", "Apple")})


class CreditsTest(DigestApiTest):
    """What a site asks to be named with."""

    def test_it_stands_next_to_the_list_and_to_its_jobs(self) -> None:
        """Only for the jobs that are from there."""
        there = opening("Backend Software Intern", "board.example/j/1")
        self.reader.lists[BOARD.url] = harvest(there)
        with patch("src.api.digest_view.SOURCES", (BOARD, ACME)):
            sources = self._sources()
            self.assertEqual(sources["board"]["credit"], BOARD.credit)
            self.assertEqual(sources["acme"]["credit"], "")
            self._look()
            named = {
                job["title"]: self.client.get(f"/api/digest/jobs/{job['id']}").json()["credits"]
                for job in self._digest()["jobs"]
            }
        self.assertEqual(named.pop("Backend Software Intern"), [BOARD.credit])
        self.assertEqual([one for one in named.values() if one], [])


if __name__ == "__main__":
    unittest.main()
