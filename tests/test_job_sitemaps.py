"""Lists of jobs that employers write for search engines, with nothing but addresses."""

from __future__ import annotations

import datetime
import unittest

from src.utils.found_jobs import found_job, seen_again, with_page
from src.utils.job_harvest import NOT_A_LIST
from src.utils.open_jobs import OpenJob
from src.utils.site_answers import UnreadablePageError
from tests.invented_sites import reader_for

AT = "https://jobs.acme.example"
MAP = f"{AT}/sitemap.xml"
NOW = datetime.datetime(2026, 12, 31, tzinfo=datetime.UTC)

# An address, and the title and the town that it says; no title for one that is no job.
_ADDRESSES = {
    f"{AT}/en/job/lyon/senior-nurse/1469/47484049472": ("Senior nurse", "Lyon"),
    f"{AT}/job/Lyon-Data-Engineer-69003/1370918955/": ("Lyon Data Engineer", ""),
    f"{AT}/fr/annonce/4746751-stagiaire-ing%C3%A9nieur-hf": ("Stagiaire ingénieur hf", ""),
    f"{AT}/description-emploi/ergotherapeute-saint-ouen_1448767": (
        "Ergotherapeute saint ouen", "",
    ),
    f"{AT}/offres-d-emploi/stage-comptable-26000MPA-fr": ("Stage comptable", ""),
    f"{AT}/jobs/stage-ingenieur-mars-32438-fr-fr.html": ("Stage ingenieur mars", ""),
    f"{AT}/jobs/cook/8110e77d-2fa2-4cf1-81bc-e53b36ac740e": ("Cook", ""),
    f"{AT}/opportunites/tech-lead-f-h/?id=10228-50": ("Tech lead f h", ""),
    f"{AT}/en/sales-trainee-ref34519t": ("Sales trainee", ""),
    # Only a number, an article, a category, and too little to be a title.
    f"{AT}/jobs/896318": ("", ""),
    f"{AT}/en/about-us": ("", ""),
    f"{AT}/jobs/engineering": ("", ""),
    f"{AT}/jobs/NZ-WGWA01460": ("", ""),
}  # fmt: skip


def _sitemap(*addresses: str, kind: str = "url") -> str:
    entries = "".join(f"<{kind}><loc> {address} </loc></{kind}>" for address in addresses)
    name = "urlset" if kind == "url" else "sitemapindex"
    return f'<?xml version="1.0"?><{name} xmlns="http://www.sitemaps.org/x">{entries}</{name}>'


class SitemapTest(unittest.TestCase):
    """What is read from the addresses."""

    def test_titles_and_towns_from_addresses(self) -> None:
        """In the forms that career sites use, and nothing from other pages."""
        for address, (title, town) in _ADDRESSES.items():
            with self.subTest(address):
                # The other one keeps the list from being empty.
                other = f"{AT}/jobs/baker-1234"
                reader = reader_for({MAP: _sitemap(address, other)})
                jobs = [j for j in reader.read_list(MAP, "sitemap").jobs if j.url != other]
                found = [(job.title, "".join(job.places)) for job in jobs]
                self.assertEqual(found, [(title, town)] if title else [])
                self.assertTrue(all(job.is_title_guessed for job in jobs))

    def test_the_files_of_a_large_site(self) -> None:
        """Those with jobs, also when their addresses are not whole."""
        site = {
            MAP: _sitemap("sitemap-jobs.xml", f"{AT}/sitemap-news.xml", kind="sitemap"),
            f"{AT}/sitemap-jobs.xml": _sitemap(f"{AT}/jobs/baker-1234"),
        }
        asked: list[str] = []
        harvest = reader_for(site, asked).read_list(MAP, "sitemap")
        self.assertEqual([job.title for job in harvest.jobs], ["Baker"])
        self.assertTrue(harvest.is_whole)
        self.assertNotIn(f"{AT}/sitemap-news.xml", asked)

    def test_the_files_of_several_languages(self) -> None:
        """They name the same jobs, so that one of them is enough."""
        files = [f"{AT}/sitemap-{name}.xml" for name in ("content", "a1-de", "a1-en", "b2-fr")]
        titled = [f"{AT}/night-nurse/job/R0137726", f"{AT}/chef-de-rang/job/01ECA5C46EB269"]
        site = {files[2]: _sitemap(titled[0]), files[3]: _sitemap(titled[1])}
        site |= {MAP: _sitemap(*files, kind="sitemap"), files[0]: _sitemap(f"{AT}/about")}
        asked: list[str] = []
        harvest = reader_for(site, asked).read_list(MAP, "sitemap")
        self.assertEqual([job.title for job in harvest.jobs], ["Night nurse", "Chef de rang"])
        self.assertNotIn(files[1], asked)

    def test_many_files_are_not_read_to_the_end(self) -> None:
        """So a job that is missing may be in one that was not read."""
        files = [f"{AT}/jobs-{number}.xml" for number in range(9)]
        site = {one: _sitemap(f"{AT}/jobs/baker-{n}234") for n, one in enumerate(files, 1)}
        harvest = reader_for({MAP: _sitemap(*files, kind="sitemap"), **site}).read_list(
            MAP, "sitemap"
        )
        self.assertEqual((len(harvest.jobs), harvest.is_whole), (6, False))

    def test_a_file_without_jobs(self) -> None:
        """It is no list, instead of one that is empty."""
        for text in (
            "<html></html>",
            _sitemap(f"{AT}/jobs/896318"),
            _sitemap(kind="sitemap"),
        ):
            with self.subTest(text), self.assertRaisesRegex(UnreadablePageError, NOT_A_LIST):
                reader_for({MAP: text}).read_list(MAP, "sitemap")


class TitleTest(unittest.TestCase):
    """The title of the page is better than the one that was guessed."""

    URL = f"{AT}/job/Lyon-Technicienne-Technicien-CVC/1370918955/"
    GUESSED = OpenJob("Lyon Technicienne Technicien CVC", URL, is_title_guessed=True)

    def _read(self, title: str) -> OpenJob:
        text = "<p>You repair the heating of schools and hospitals in the whole region.</p>" * 9
        page = f"<html><head><title>{title}</title></head><body><main>{text}</main></body></html>"
        return reader_for({self.URL: page}).read_job(self.GUESSED)

    def test_the_title_of_the_page(self) -> None:
        """Without the name of the site, and only when it is about the same job."""
        read = self._read("Technicienne / Technicien CVC F/H | Acme")
        self.assertEqual(read.title, "Technicienne / Technicien CVC F/H")
        self.assertFalse(read.is_title_guessed)
        labeled = self._read("Technicien CVC Lyon Job Details | Acme")
        self.assertEqual(labeled.title, "Technicien CVC Lyon")
        for other in ("Careers at Acme", ""):
            self.assertEqual(self._read(other).title, self.GUESSED.title)

    def test_the_next_look_does_not_bring_the_guess_back(self) -> None:
        """The list says the same as before, and the job keeps its title."""
        listed = found_job(self.GUESSED, source="acme", now=NOW)
        assert listed is not None
        self.assertIs(listed.stored()["isTitleGuessed"], True)
        read = with_page(listed, self._read("Technicien CVC F/H"))
        self.assertEqual((read.title, read.is_title_guessed), ("Technicien CVC F/H", None))
        self.assertNotIn("isTitleGuessed", read.stored())
        again = seen_again(read, listed)
        self.assertEqual((again.title, again.is_title_guessed), ("Technicien CVC F/H", None))
        self.assertEqual(seen_again(listed, listed).is_title_guessed, True)


if __name__ == "__main__":
    unittest.main()
