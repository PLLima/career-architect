"""Job sites and employers that a person opens, and the addresses that the app prepares there."""

from __future__ import annotations

import re
import unittest
from collections.abc import Sequence
from typing import Final
from unittest.mock import patch
from urllib.parse import parse_qs, quote_plus, urlsplit

from src.utils.country_names import COUNTRY_NAMES
from src.utils.job_fields import FIELDS
from src.utils.job_levels import CHOSEN_LEVELS
from src.utils.job_sources import EMPLOYERS
from src.utils.many_employers import JOB_SITES
from src.utils.narrowed_lists import ANYTHING, Sought
from src.utils.open_yourself import (
    CLOSED_SITES,
    FIELDS_BY_SECTOR,
    MOST_SEARCHES,
    REASONS,
    ClosedSite,
    PreparedSearch,
    SearchSite,
    fields_of,
    read_sites,
    search_sites,
)
from src.utils.search_address import leaves_open
from src.utils.search_words import LEVELS_WITH_WORDS, search_languages, search_words

NURSE: Final = FIELDS["health_care"].name
TEACHER: Final = FIELDS["education"].name
_COLUMNS: Final = (
    "key", "name", "kind", "sectors", "fields", "countries", "kinds", "languages", "url", "search",
    "levels", "words", "why", "is_tried", "note",
)  # fmt: skip

# Employers with a list of a part of their jobs that the app reads, such as those of one country.
READ_IN_PART: Final = {
    "Accenture", "Dentons", "eMAG", "Maxima", "The New York Times", "Transdev",
    "Warner Music Group", "WEG", "Wikimedia Foundation", "WPP",
}  # fmt: skip


def _site(**cells: str) -> ClosedSite:
    """An invented site for every job in the world, unless a test says more."""
    known = {
        "key": "example", "name": "Example Jobs", "kind": "job_site", "why": "closed",
        "url": "https://www.example.com/", "search": "https://www.example.com/jobs?q={words}",
        "is_tried": "yes",
    }  # fmt: skip
    held = {**known, **cells}
    lines = ("# A file for a test.", _COLUMNS, [held.get(name, "") for name in _COLUMNS])
    text = "\n".join(line if isinstance(line, str) else "\t".join(line) for line in lines)
    return next(read_sites(text))


def _hosts(site: ClosedSite) -> list[str]:
    """The addresses that a site has for its countries."""
    return [address for address in site.countries.values() if address]


def _prepared(site: ClosedSite, sought: Sought = ANYTHING) -> SearchSite:
    with patch("src.utils.open_yourself.CLOSED_SITES", (site,)):
        return search_sites(sought)[0]


def _searches(sought: Sought, **cells: str) -> Sequence[PreparedSearch]:
    return _prepared(_site(**cells), sought).searches


def _urls(sought: Sought, **cells: str) -> list[str]:
    return [search.url.partition(".com")[2] for search in _searches(sought, **cells)]


class SearchesTest(unittest.TestCase):
    """The addresses for what somebody looks for."""

    def test_one_for_each_field(self) -> None:
        """With the best word for it, and with a name that people understand."""
        found = _searches(Sought(fields=("health_care", "education")))
        word = search_words("health_care", "en")[0]
        self.assertEqual(found[0].url, f"https://www.example.com/jobs?q={word}")
        self.assertEqual([(one.label, one.field) for one in found], [
            (NURSE, NURSE), (TEACHER, TEACHER),
        ])  # fmt: skip

    def test_one_for_each_country(self) -> None:
        """Where a site can be asked for one, in the language of the country."""
        sought = Sought(("FR", "DE"), (), ("health_care",))
        nurse, pflege = (search_words("health_care", one)[0] for one in ("fr", "de"))
        search = "https://www.example.com/jobs?q={words}&where={country}"
        found = _searches(sought, search=search)
        self.assertEqual([one.label for one in found], [f"{NURSE} · France", f"{NURSE} · Germany"])
        self.assertEqual(found[1].url, f"https://www.example.com/jobs?q={pflege}&where=Germany")
        self.assertEqual([one.country for one in found], ["France", "Germany"])
        # In one language, and without a word on the country, one search is enough.
        self.assertEqual(_urls(sought, languages="fr"), [f"/jobs?q={nurse}"])

    def test_a_site_with_an_address_for_each_country(self) -> None:
        """Only the countries that it has, or the first one for somebody who chose none."""
        cells = {
            "countries": "US=www.example.com CH=ch.example.com/de",
            "search": "https://{site}/find/{words-}",
            "languages": "en fr",
        }
        sought = Sought(("CH", "FR"), (), ("software",))
        (found,) = _searches(sought, **cells)
        self.assertEqual(found.url, "https://ch.example.com/de/find/software-engineer")
        self.assertEqual(found.label, f"{FIELDS['software'].name} · Switzerland")
        (found,) = _searches(Sought(fields=("software",)), **cells)
        self.assertEqual(found.url, "https://www.example.com/find/software-engineer")
        self.assertEqual(_searches(Sought(("FR",)), **cells), ())

    def test_somebody_who_chose_no_field(self) -> None:
        """All jobs, unless the site only has addresses with words."""
        sought = Sought(("FR",))
        search = "https://www.example.com/jobs?q={words}&where={country}&sort=new"
        (found,) = _searches(sought, search=search)
        self.assertEqual(found.url, "https://www.example.com/jobs?where=France&sort=new")
        self.assertEqual((found.label, found.field), ("All jobs · France", ""))
        self.assertEqual(_searches(sought, search="https://www.example.com/jobs-{words-}"), ())

    def test_a_site_without_an_address_for_a_search(self) -> None:
        """Its start page is there for it."""
        site = _prepared(_site(search=""), Sought(fields=("software",)))
        self.assertEqual((site.searches, site.url), ((), "https://www.example.com/"))

    def test_a_language_that_the_app_does_not_know(self) -> None:
        """No words are better than wrong ones, and its start page needs no second address."""
        cells = {"languages": "lt", "countries": "LT"}
        sought = Sought(("LT",), (), ("health_care",), ("internship",))
        (found,) = _searches(sought, **cells)
        self.assertEqual((found.label, found.url), ("All jobs", "https://www.example.com/jobs"))
        self.assertEqual(_searches(sought, **cells, url="https://www.example.com/jobs"), ())
        (found,) = _searches(sought, **cells, levels="internship=kind=1")
        self.assertEqual(found.label, "Internships")

    def test_kinds_of_jobs(self) -> None:
        """By a filter, an address of its own, or else by the name of the kind."""
        levels = "internship=type=stage apprenticeship=https://www.example.com/work-study?q={words}"
        nurse = search_words("health_care", "fr")[0]
        name = search_words("volunteering", "fr")[0]
        cells = {"levels": levels, "languages": "fr"}
        for kind, url in {
            "internship": f"/jobs?q={nurse}&type=stage",
            "apprenticeship": f"/work-study?q={nurse}",
            "volunteering": f"/jobs?q={quote_plus(f'{name} {nurse}')}",
        }.items():
            with self.subTest(kind=kind):
                sought = Sought(fields=("health_care",), levels=(kind,))  # type: ignore[arg-type]
                self.assertEqual(_urls(sought, **cells), [url])
        (found,) = _searches(Sought(levels=("internship",)), **cells)
        self.assertEqual(found.label, "Internships")

    def test_kinds_that_need_no_name(self) -> None:
        """A site for internships, a list of professions, and somebody who wants other jobs, too."""
        interns = Sought(fields=("software",), levels=("internship",))
        self.assertEqual(_urls(interns, kinds="internship"), ["/jobs?q=software+engineer"])
        self.assertEqual(_urls(interns, words="one"), ["/jobs?q=software+engineer"])
        both = Sought(fields=("software",), levels=("internship", "regular"))
        self.assertEqual(_urls(both), ["/jobs?q=software+engineer"])
        # Of two kinds that a site has, only the wanted one.
        cells = {"kinds": "internship graduate"}
        self.assertEqual(_urls(interns, **cells), ["/jobs?q=internship+software+engineer"])

    def test_a_site_that_finds_any_of_several_words(self) -> None:
        """In the language of the country and in English, with other names of a kind of job."""

        def asked(words: str, *levels: str) -> str:
            sought = Sought(("FR",), (), ("software",), levels)  # type: ignore[arg-type]
            (found,) = _searches(sought, words=words, countries="FR")
            return parse_qs(urlsplit(found.url).query)["q"][0]

        fields, _, kinds = asked("and", "internship").partition(" AND ")
        self.assertRegex(fields, r'^\(développeur OR .*"software engineer".*\)$')
        self.assertEqual(kinds, "(stage OR internship OR intern)")
        self.assertEqual(asked("or", "senior"), f"{fields} (senior)")
        self.assertEqual(asked("or", "senior", "regular"), fields)

    def test_not_more_than_anybody_reads(self) -> None:
        """And the site says how many there would be."""
        search = "https://www.example.com/jobs?q={words}&where={country}"
        sought = Sought(tuple(COUNTRY_NAMES)[:9], (), tuple(FIELDS)[:5])
        site = _prepared(_site(search=search, note="For students."), sought)
        self.assertEqual(len(site.searches), MOST_SEARCHES)
        self.assertEqual(site.note, "For students. These are the first 40 of 45 searches.")

    def test_words_cannot_change_an_address(self) -> None:
        """They are a value in it, whatever they are."""
        with patch("src.utils.open_yourself.search_words", return_value=("a&b=c#/../ d",)):
            (query,) = _urls(Sought(fields=("software",)))
            (path,) = _urls(Sought(fields=("software",)), search="https://www.example.com/{words}")
        self.assertEqual(query, "/jobs?q=a%26b%3Dc%23%2F..%2F+d")
        self.assertEqual(path, "/a%26b%3Dc%23%2F..%2F%20d")


class WantedTest(unittest.TestCase):
    """Which sites fit what somebody looks for."""

    def test_a_job_site(self) -> None:
        """By its countries, its fields and its kinds of jobs; nothing said is everything."""
        cells = {"countries": "FR BE", "fields": "health_care", "kinds": "internship"}
        site = _site(**cells)
        for sought, fits in {
            ANYTHING: True,
            Sought(("FR", "US"), (), ("health_care",), ("internship",)): True,
            Sought(("US",)): False,
            Sought(fields=("software",)): False,
            Sought(levels=("regular",)): False,
        }.items():
            with self.subTest(sought=sought):
                self.assertEqual(_prepared(site, sought).is_wanted, fits)
        everywhere = Sought(("US",), (), ("software",), ("regular",))
        self.assertTrue(_prepared(_site(), everywhere).is_wanted)

    def test_an_employer(self) -> None:
        """By what its sector mostly looks for; an agency has jobs of every kind."""
        nurse = Sought(fields=("health_care",))
        for sectors, fits in {"health": True, "trading": False, "staffing": True}.items():
            with self.subTest(sectors=sectors):
                site = _prepared(_site(kind="employer", sectors=sectors), nurse)
                self.assertEqual((site.is_wanted, site.fields), (fits, ()))

    def test_what_people_read(self) -> None:
        """Names instead of keys, and what the file says about a site."""
        site = _prepared(_site(countries="FR", fields="health_care", is_tried="no", note="A note."))
        self.assertEqual((site.countries, site.fields), (("France",), (NURSE,)))
        self.assertEqual((site.is_tried, site.note, site.why), (False, "A note.", "closed"))


class FileTest(unittest.TestCase):
    """The sites that the app has."""

    WISHES: Final = (
        ANYTHING,
        Sought(("FR", "JP", "NG"), (), ("health_care", "software"), ("internship",)),
        Sought(tuple(COUNTRY_NAMES), (), ("hospitality",)),
        Sought((), (), tuple(FIELDS), ("regular",)),
    )

    def test_the_names_of_the_sites(self) -> None:
        """Each once, under a key that never changes for those that people have used."""
        keys, names = [x.key for x in CLOSED_SITES], [x.name.lower() for x in CLOSED_SITES]
        self.assertGreater(len(keys), 900)
        self.assertEqual((len(set(keys)), len(set(names))), (len(keys), len(names)))
        used = {"LinkedIn", "Indeed", "Welcome to the Jungle", "Workable", "stage.fr"}
        self.assertLessEqual(used, set(keys))
        self.assertTrue(set(keys).isdisjoint(site.key for site in JOB_SITES))

    def test_no_site_that_the_app_reads(self) -> None:
        """An employer is not in both lists, unless the app reads only a smaller list of theirs."""
        read_at = {urlsplit(one.url).netloc.removeprefix("www.") for one in EMPLOYERS}
        read = {one.name.casefold() for one in EMPLOYERS}
        for site in CLOSED_SITES:
            with self.subTest(site=site.key):
                addresses = (urlsplit(address).netloc for address in (site.url, site.search))
                hosts = {address.removeprefix("www.") for address in addresses if address}
                self.assertEqual(hosts & read_at, set())
                if site.kind == "employer" and site.name not in READ_IN_PART:
                    self.assertNotIn(site.name.casefold(), read)

    def test_what_is_said_about_each(self) -> None:
        """Only with names that the app knows."""
        for site in CLOSED_SITES:
            with self.subTest(site=site.key):
                self.assertIn(site.kind, ("job_site", "employer"))
                self.assertIn(site.why, REASONS)
                self.assertIn(site.words, ("", "or", "and", "one"))
                self.assertLessEqual(set(site.sectors), set(FIELDS_BY_SECTOR))
                self.assertLessEqual(set(site.fields), set(FIELDS))
                self.assertLessEqual(set(site.countries), set(COUNTRY_NAMES))
                self.assertLessEqual(set(site.kinds), set(CHOSEN_LEVELS))
                self.assertLessEqual(set(site.levels), set(LEVELS_WITH_WORDS))
                self.assertRegex(site.note, r"^$|^[A-Z].*\.$")
                self.assertLessEqual(fields_of(site), set(FIELDS))
                self.assertTrue(site.kind == "job_site" or site.sectors)

    def test_the_forms_of_the_addresses(self) -> None:
        """Encrypted, and with nothing in them that nobody fills in."""
        for site in CLOSED_SITES:
            with self.subTest(site=site.key):
                self.assertRegex(site.url, r"^https://[^{}\s]+$")
                self.assertIn(len(_hosts(site)), (0, len(site.countries)))
                self.assertEqual("{site}" in site.search, bool(_hosts(site)))
                for form in filter(None, (site.search, *site.levels.values())):
                    self.assertLessEqual(leaves_open(form), {"words", "country", "site"})
                    self.assertTrue(form is not site.search or form.startswith("https://"))

    def test_every_address_stays_at_its_site(self) -> None:
        """Whatever somebody looks for, it is https, and on a host that the file names."""
        hosts = {
            site.key: {
                urlsplit(address).hostname
                for address in (site.url, site.search, *(f"https://{x}" for x in _hosts(site)))
                if "{site}" not in address
            }
            for site in CLOSED_SITES
        }
        for sought in self.WISHES:
            for site in search_sites(sought):
                self.assertLessEqual(len(site.searches), MOST_SEARCHES)
                for search in site.searches:
                    parts = urlsplit(search.url)
                    self.assertEqual(parts.scheme, "https", site.key)
                    self.assertIn(parts.hostname, hosts[site.key])
                    self.assertIsNone(re.search(r"[{}\s]", search.url), site.key)
                    self.assertTrue(search.label)

    def test_most_sites_are_searched_in_a_language_that_the_app_knows(self) -> None:
        """The others open without words."""
        unknown = [x.key for x in CLOSED_SITES if set(x.languages) - search_languages()]
        self.assertLess(len(unknown), 15)


if __name__ == "__main__":
    unittest.main()
