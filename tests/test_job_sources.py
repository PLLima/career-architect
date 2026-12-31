"""Where the Job Digest looks: the catalog of employers, and the script that renews it."""

from __future__ import annotations

import io
import json
import re
import shutil
import tempfile
import unittest
from collections import Counter
from contextlib import redirect_stdout
from pathlib import Path
from typing import Any
from unittest.mock import patch
from urllib.parse import urlsplit

from scripts import check_job_sources
from src.utils.countries import COUNTRY_NAMES
from src.utils.job_fields import FIELDS
from src.utils.job_sources import (
    CATALOG,
    COLUMNS,
    EMPLOYERS,
    EVERYWHERE,
    FORMER,
    MANY,
    OWN,
    SECTORS,
    SOURCES,
    Source,
    read_catalog,
)
from src.utils.many_employers import JOB_SITES
from src.utils.narrowed_lists import ANYTHING, Sought, english_name
from src.utils.open_jobs import Harvest, OpenJob
from tests.invented_sites import reader_for

# Those that v3.2.0 read. What a person switched off, and where a job was found, is stored with
# these keys.
_KEYS_OF_V3_2_0 = """
akunacapital aqr aquaticcapitalmanagement bridgewater89 chicagotrading ctccampusboard
davinciderivatives drweng flowtraders genevatrading gsacapital headlandstechnologiesllc wehrtyou
imc janestreet jumptrading mangroup mavensecuritiesholdingltd optiverus pdtpartners point72
quberesearchandtechnologies radixuniversity schonfeld squarepointcapital towerresearchcapital
virtu worldquant xtxmarketstechnologies keyrock adyen algolia anthropic canonical cloudflare
databricks datadog dataiku elastic epicgames figureai graphcore mongodb nebius riotgames roblox
scaleai stripe waymo contentsquare palantir pigment theodo alan black-forest-labs cohere deepl
doctolib dust elevenlabs hcompany nabla notion perplexity photoroom poolside qonto wayve helsing
isaraerospace planetlabs rocketlab spacex harmattan-ai stage.fr
"""


class CatalogTest(unittest.TestCase):
    """What the file says, line by line."""

    def test_every_employer_has_a_key_and_a_name_of_its_own(self) -> None:
        """One list is there once, so that nobody is asked twice."""
        self.assertGreater(len(EMPLOYERS), 3_000)
        for what in ("key", "url"):
            counts = Counter(getattr(source, what) for source in SOURCES)
            self.assertEqual([one for one, count in counts.items() if count > 1], [], what)
        for source in EMPLOYERS:
            if not re.fullmatch(r"[\w.-]{1,120}", source.key) or source.key in FORMER:
                self.fail(f"The key {source.key!r} cannot be stored.")
            if source.name != " ".join(source.name.split()) or not 1 < len(source.name) <= 100:
                self.fail(f"{source.key} has an odd name: {source.name!r}")
            if not re.search("[A-Za-z]", source.name) or "http" in source.name:
                self.fail(f"Nobody can look for {source.name!r}.")

    def test_what_older_versions_stored_is_still_known(self) -> None:
        """Also the site that is not read any more, whose jobs stay."""
        known = {*FORMER, *(source.key for source in SOURCES)}
        self.assertEqual([key for key in _KEYS_OF_V3_2_0.split() if key not in known], [])

    def test_every_address_is_one_that_a_person_can_open(self) -> None:
        """Over a safe connection, and with nothing that the app does not fill in."""
        for source in EMPLOYERS:
            for address in (source.page, *source.lists_for(ANYTHING)):
                parts = urlsplit(address)
                if parts.scheme != "https" or not parts.hostname or parts.username:
                    self.fail(f"{source.key} has an odd address: {address}")
                if re.search(r"[\s{}<>\"]", address):
                    self.fail(f"{source.key} has something left to fill in: {address}")

    def test_only_what_the_app_knows(self) -> None:
        """Chapters, fields and countries, each of them once."""
        for source in EMPLOYERS:
            if not source.sectors or not set(source.sectors) <= set(SECTORS) - {OWN, MANY}:
                self.fail(f"{source.key} is in no chapter: {source.sectors}")
            if not set(source.fields) <= set(FIELDS):
                self.fail(f"{source.key} has unknown fields: {source.fields}")
            codes = [*(set(source.countries) - {EVERYWHERE}), *filter(None, [source.home])]
            if not set(codes) <= set(COUNTRY_NAMES):
                self.fail(f"{source.key} has unknown countries: {codes}")
            for several in (source.sectors, source.countries, source.fields):
                if len(set(several)) < len(several):
                    self.fail(f"{source.key} says something twice: {several}")

    def test_the_job_sites_are_read_like_the_employers(self) -> None:
        """They have a chapter of their own, and the companies are those of their jobs."""
        sites = {source.key: source for source in SOURCES if source not in EMPLOYERS}
        self.assertEqual(set(sites), {site.key for site in JOB_SITES})
        for source in sites.values():
            told = (source.sectors, source.employer, source.every_list())
            self.assertEqual(told, ((MANY,), "", None), source.key)
        self.assertEqual(sites["himalayas"].home, "")
        self.assertEqual(sites["himalayas"].countries, (EVERYWHERE,))
        self.assertIn("Himalayas", sites["himalayas"].credit)
        self.assertEqual(sites["jobindex"].home, "DK")

    def test_every_chapter_has_employers(self) -> None:
        """An empty one would only be in the way."""
        counts = Counter(source.sectors[0] for source in EMPLOYERS)
        self.assertEqual(set(counts), set(SECTORS) - {OWN, MANY})
        self.assertGreater(min(counts.values()), 40)

    def test_there_are_employers_for_everybody(self) -> None:
        """On every continent, and in every field of work."""
        there = Counter(code for source in EMPLOYERS for code in source.countries)
        for code in ("US", "BR", "MX", "FR", "DE", "PL", "NG", "ZA", "EG", "IN", "CN", "JP", "AU"):
            self.assertGreater(there[code], 40, code)
        fields = Counter(key for source in EMPLOYERS for key in source.fields)
        self.assertEqual({key for key in FIELDS if fields[key] < 40}, set())


class SourceTest(unittest.TestCase):
    """One of them."""

    def test_which_lists_are_asked(self) -> None:
        """One, or one for each country when the site has too many jobs for one list."""
        acme = Source("acme", "Acme", "https://acme.example/jobs", countries=("FR", "US"))
        self.assertEqual(acme.lists_for(ANYTHING), (acme.url,))
        self.assertEqual(acme.every_list(), (acme.url,))
        large = Source(
            "large", "Large", "https://large.example/?in={country}&n=1", sectors=("software",),
            countries=(EVERYWHERE, "US"),
        )  # fmt: skip
        sought = Sought(countries=("FR", "DE", "IT", "ES"))
        self.assertEqual(len(large.lists_for(sought)), 3)
        self.assertIn("in=France", large.lists_for(sought)[0])
        self.assertEqual(large.lists_for(ANYTHING), ("https://large.example/?n=1",))
        self.assertIsNone(large.every_list())
        self.assertEqual(large.page, "https://large.example/?n=1")

    def test_what_a_person_opens(self) -> None:
        """Nobody can read the file in which a site lists its pages."""
        site = Source("a", "A", "https://jobs.example/files/sitemap.xml", "sitemap")
        self.assertEqual(site.page, "https://jobs.example/")

    def test_whether_it_can_have_a_job(self) -> None:
        """What nobody knows about a list never leaves it out."""
        about = {"countries": ("FR",), "fields": ("legal",)}
        known = Source("a", "A", "https://a.example", **about)  # type: ignore[arg-type]
        unknown = Source("b", "B", "https://b.example")
        anywhere = Source("c", "C", "https://c.example", countries=(EVERYWHERE, "US"))
        for countries, can_be in ((("FR", "DE"), True), (("DE",), False), ((), True)):
            self.assertIs(known.has_jobs_in(countries), can_be)
            self.assertTrue(unknown.has_jobs_in(countries) and anywhere.has_jobs_in(countries))
        self.assertTrue(known.has_jobs_about(["legal", "arts"]))
        self.assertTrue(known.has_jobs_about([]))
        self.assertFalse(known.has_jobs_about(["arts"]))
        self.assertTrue(unknown.has_jobs_about(["arts"]))

    def test_the_company_of_its_jobs(self) -> None:
        """Without its name in another alphabet, and only when the list is that of a company."""
        self.assertEqual(Source("t", "Toshiba · 東芝", "https://t.example").employer, "Toshiba")
        board = Source("s", "Some Jobs", "https://s.example", is_employer=False)
        self.assertEqual(board.employer, "")


class ScriptTest(unittest.TestCase):
    """The check of the lists, and the renewal of the catalog."""

    def setUp(self) -> None:
        folder = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, folder)
        self.folder = Path(folder)
        self.catalog = self.folder / "job_sources.tsv"

    def _run(self, *arguments: str, sites: dict[str, Any], asked: list[str]) -> tuple[int, str]:
        said = io.StringIO()
        with redirect_stdout(said):
            code = check_job_sources.main(arguments, reader_for(sites, asked))
        return code, said.getvalue()

    def test_one_line_on_each_list(self) -> None:
        """With a mark for one that has a problem, or that belongs to somebody else."""
        source = Source("acme", "Acme Capital", "https://boards.greenhouse.io/acme")
        job = OpenJob("Engineer", "https://x.example/1", company="Acme")
        describe = check_job_sources.describe
        self.assertEqual(
            describe(source, Harvest((job,), 1, True)), "  Acme Capital: 1 of 1 (Acme)"
        )
        other = OpenJob("Welder", "https://x.example/1", company="Zenith")
        self.assertTrue(describe(source, Harvest((other,), 1, True)).startswith("? "))
        self.assertTrue(describe(source, Harvest((), 0, True)).startswith("? "))

    def test_the_check_of_some_lists(self) -> None:
        """It ends with an error when one of them has a problem."""
        address = "https://boards-api.greenhouse.io/v1/boards/imc/jobs"
        found = {"jobs": [{"title": "Trader", "absolute_url": "https://imc.example/1"}]}
        code, said = self._run("IMC Trading", sites={address: found}, asked=[])
        self.assertEqual(code, 0, said)
        self.assertIn("  IMC Trading: 1 of 1", said)
        code, said = self._run("IMC Trading", sites={address: 404}, asked=[])
        self.assertEqual(code, 1)
        self.assertIn("! IMC Trading: This page no longer exists", said)

    def _write_catalog(self, *rows: tuple[str, ...]) -> None:
        lines = ["\t".join(COLUMNS), *("\t".join(row) for row in rows)]
        self.catalog.write_text("\n".join(lines) + "\n", encoding="utf-8")

    def _renew(self, sites: dict[str, Any]) -> list[str]:
        """Read the lists again for a catalog of these tests. Returns what was asked."""
        asked: list[str] = []
        write, catalog = check_job_sources.write_catalog, self.catalog
        with (
            patch.object(check_job_sources, "EMPLOYERS", tuple(read_catalog(catalog))),
            patch.object(check_job_sources, "write_catalog", lambda kept: write(kept, catalog)),
        ):
            self._run("--write", str(self.folder / "kept"), sites=sites, asked=asked)
        return asked

    def test_the_catalog_learns_countries_and_fields(self) -> None:
        """An employer that cannot be read stays as it is, and a stopped run goes on."""
        greenhouse = "https://boards-api.greenhouse.io/v1/boards"
        jobs = [
            {"title": title, "absolute_url": f"https://acme.example/{n}", "location": {"name": at}}
            for n, (title, at) in enumerate(
                (("Nurse", "Lyon, France"), ("Nurse", "Paris, France"), ("Lawyer", ""))
            )
        ]
        self._write_catalog(
            ("acme", "", "https://boards.greenhouse.io/acme", "Acme", "health", "", "", "BE"),
            ("gone", "", "https://boards.greenhouse.io/gone", "Gone", "legal", "US", "legal", ""),
        )
        sites = {f"{greenhouse}/acme/jobs": {"jobs": jobs}, f"{greenhouse}/gone/jobs": 404}
        self.assertTrue(self._renew(sites))
        acme, gone = tuple(read_catalog(self.catalog))
        self.assertEqual((acme.countries, acme.fields), (("FR", "BE"), ("health_care", "legal")))
        self.assertEqual((gone.countries, gone.fields), (("US",), ("legal",)))
        # What was read is not asked for again, and a line that a stop cut off is no problem.
        kept = self.folder / "kept" / "read.jsonl"
        lines = kept.read_text(encoding="utf-8").splitlines()
        self.assertEqual({json.loads(line)["key"] for line in lines}, {"acme", "gone"})
        kept.write_text("\n".join([*lines, '{"key": "ac']), encoding="utf-8")
        self.assertEqual(self._renew(sites), [])

    def test_an_employer_that_can_have_jobs_anywhere(self) -> None:
        """One in many countries, or in some when only its newest jobs are known."""
        names = [english_name(code) for code in COUNTRY_NAMES]
        source = Source("acme", "Acme", "https://acme.example")
        for count, is_whole, is_open in ((5, True, False), (5, False, True), (60, True, True)):
            jobs = [["Nurse", "", name] for name in names[:count]]
            found = check_job_sources.described(source, jobs, is_whole=is_whole)
            with self.subTest(count=count, is_whole=is_whole):
                self.assertEqual(EVERYWHERE in found.countries, is_open)
                self.assertEqual(found.fields, ("health_care",))

    def test_an_error_that_nobody_expected_is_told(self) -> None:
        """Once the other lists were read."""
        self._write_catalog(
            ("acme", "", "https://boards.greenhouse.io/acme", "Acme", "health", "", "", "")
        )
        with (
            patch.object(check_job_sources, "_kept", side_effect=KeyError("odd")),
            self.assertRaises(KeyError),
        ):
            self._renew({"https://boards-api.greenhouse.io/v1/boards/acme/jobs": {"jobs": []}})

    def test_the_file_is_the_one_of_the_app(self) -> None:
        """Its columns are where the reader expects them."""
        first = CATALOG.read_text(encoding="utf-8").split("\n", 1)[0]
        self.assertEqual(first.split("\t"), list(COLUMNS))


if __name__ == "__main__":
    unittest.main()
