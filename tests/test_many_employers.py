"""Job sites with many employers: what they are asked for, and how far they are read."""

from __future__ import annotations

import json
import re
import tomllib
import unittest
from typing import Any, Final, override
from unittest.mock import patch
from urllib.parse import quote_plus, unquote_plus

from src.utils.career_sites import career_site
from src.utils.country_names import COUNTRY_NAMES
from src.utils.job_fields import FIELDS
from src.utils.job_harvest import NOT_A_LIST
from src.utils.many_employers import (
    EURES,
    EVERYWHERE,
    JOB_SITES,
    SITES_FILE,
    job_site,
    read_sites,
)
from src.utils.narrowed_lists import ANYTHING, MOST_JOBS, Sought
from src.utils.open_jobs import Harvest
from src.utils.search_address import leaves_open
from src.utils.search_words import LEVELS_WITH_WORDS, search_languages, search_words
from src.utils.site_answers import UnreadablePageError
from src.utils.site_forms import JOB_PARTS, WAYS
from tests.invented_sites import reader_for

# Three sites with everything that the file can say.
_INVENTED: Final = """
[families.boards]
way = "data"
entries = "jobs"
total = "all"
job.title = "name"
job.url = "/jobs/{id}"
job.posted = "on"

[town-jobs]
like = "boards"
name = "Town Jobs"
url = "https://town.example"
countries = "FR"
language = "fr"
newest = "/new?page={page}"
search = "/find?q={words}&page={page}"
per = 2
credit = "Jobs by Town Jobs"
levels.internship = "kind=stage"
levels.graduate = "https://town.example/first-jobs"

[world-jobs]
like = "boards"
name = "World Jobs"
url = "https://world.example/"
countries = "*"
fields = "health_care education"
is_default = false
newest = "/api"
sends = '{"query": "{words}", "in": "{country}", "from": {offset}}'
codes = {FR = "fra", KE = "ken"}
search = "/api"
needs_all_words = true

[whole-jobs]
like = "boards"
name = "Whole Jobs"
url = "https://whole.example"
countries = "KE"
newest = "/all"
is_whole = true
"""
_SITES, _SPECS = read_sites(_INVENTED)


class Same(dict[str, Any]):
    """A site that answers every question with the same jobs."""

    def __init__(self, answer: Any) -> None:
        super().__init__()
        self.answer = answer

    @override
    def get(self, key: str, default: Any = None) -> Any:
        return default if key.endswith("robots.txt") else self.answer


def _jobs(*names: str, total: int = 0) -> dict[str, Any]:
    rows = [{"name": name, "id": name.lower().replace(" ", "-")} for name in names]
    return {"jobs": rows, "all": total}


def _read(key: str, site: dict[str, Any], sought: Sought = ANYTHING) -> tuple[Harvest, list[str]]:
    """What is read at one of the invented sites, and what it was asked."""
    asked: list[str] = []
    with patch.multiple("src.utils.many_employers", JOB_SITES=_SITES, _SPECS=_SPECS):
        harvest = reader_for(site, asked).read_list(f"https://{key}.example", key, sought)
    return harvest, [question for question in asked if not question.endswith("robots.txt")]


def _asked(key: str, sought: Sought) -> list[str]:
    """What a site is asked that always has the same job, without its start."""
    questions = _read(key, Same(_jobs("Cook")), sought)[1]
    return [unquote_plus(question.partition(".example")[2]) for question in questions]


def _titles(harvest: Harvest) -> list[str]:
    return [job.title for job in harvest.jobs]


class QuestionsTest(unittest.TestCase):
    """What a site is asked for what somebody looks for."""

    def test_words_for_each_field(self) -> None:
        """In the language of the site, the best ones first."""
        nurses = search_words("health_care", "fr")[:3]
        asked = _asked("town-jobs", Sought(fields=("health_care",)))
        self.assertEqual(asked, [f"/find?q={word}&page=1" for word in nurses])
        both = _asked("town-jobs", Sought(fields=("health_care", "education")))
        self.assertEqual(len(both), 6)

    def test_too_many_fields(self) -> None:
        """Then the newest jobs of all are the better question."""
        every = tuple(FIELDS)
        self.assertGreater(len(every), 12)
        self.assertEqual(_asked("town-jobs", Sought(fields=every)), ["/new?page=1"])

    def test_a_site_for_the_same_fields(self) -> None:
        """All its jobs are wanted, and a field that it does not have finds nothing there."""
        for fields in (("health_care", "education"), ("software",), ()):
            with self.subTest(fields=fields):
                asked = _asked("world-jobs", Sought(fields=fields))
                self.assertEqual(asked, ['/api {"query": "", "in": "", "from": 0}'])

    def test_countries(self) -> None:
        """One question for each that the site knows, by the name that the site has for it."""
        asked = _asked("world-jobs", Sought(countries=("FR", "KE", "BR")))
        self.assertEqual([json.loads(one[5:])["in"] for one in asked], ["fra", "ken"])

    def test_kinds_of_jobs(self) -> None:
        """By the filter or the page of the site for a kind, or else by its name."""
        for levels, questions in {
            ("internship",): ["/new?page=1&kind=stage"],
            ("graduate",): ["/first-jobs"],
            ("volunteering",): [f"/find?q={search_words('volunteering', 'fr')[0]}&page=1"],
            ("regular",): ["/new?page=1"],
            ("regular", "internship"): ["/new?page=1", "/new?page=1&kind=stage"],
        }.items():
            with self.subTest(levels=levels):
                sought = Sought(levels=levels)  # type: ignore[arg-type]
                self.assertEqual(_asked("town-jobs", sought), questions)

    def test_kinds_of_jobs_in_a_field(self) -> None:
        """With both words where the site needs both, and with its filter where it has one."""
        nurse = search_words("health_care", "fr")[0]
        sought = Sought(fields=("health_care",), levels=("internship",))
        self.assertEqual(_asked("town-jobs", sought)[0], f"/find?q={nurse}&page=1&kind=stage")
        said = json.loads(_asked("world-jobs", sought)[0][5:])["query"]
        name, word = search_words("internship", "en")[0], search_words("health_care", "en")[0]
        self.assertEqual(said, f"{name} {word}")
        volunteer = Sought(fields=("health_care",), levels=("volunteering",))
        name = search_words("volunteering", "fr")[0]
        self.assertEqual(_asked("town-jobs", volunteer), [f"/find?q={name}&page=1"])

    def test_a_kind_that_a_site_cannot_be_asked_for(self) -> None:
        """Its newest jobs may have some."""
        self.assertEqual(_asked("whole-jobs", Sought(levels=("internship",))), ["/all"])

    def test_never_more_than_a_person_would_ask(self) -> None:
        """However much somebody looks for."""
        every = Sought(tuple(COUNTRY_NAMES)[:12], (), tuple(FIELDS)[:4], LEVELS_WITH_WORDS)
        for site in _SITES:
            with self.subTest(site=site.key):
                self.assertLessEqual(len(_asked(site.key, every)), 12)

    def test_values_cannot_change_the_question(self) -> None:
        """What is sent stays a text of JSON, whatever the words are."""
        with patch("src.utils.many_employers.search_words", return_value=('a", "x": "',)):
            asked = _asked("world-jobs", Sought(fields=("health_care",)))
        self.assertEqual(json.loads(asked[0][5:])["query"], 'a", "x": "')

    def test_another_system(self) -> None:
        """It is not asked in this way."""
        self.assertIsNone(job_site("workday", "https://town.example", ANYTHING))


class ReadingTest(unittest.TestCase):
    """How far a site is read, and what its answers mean."""

    TOWN = "https://town.example"

    def test_part_by_part(self) -> None:
        """As long as a part is full; what is older is not gone."""
        site = {
            f"{self.TOWN}/new?page=1": _jobs("Cook", "Nurse", total=3),
            f"{self.TOWN}/new?page=2": _jobs("Driver", total=3),
        }
        harvest, asked = _read("town-jobs", site)
        self.assertEqual(_titles(harvest), ["Cook", "Nurse", "Driver"])
        self.assertEqual(harvest.jobs[0].url, f"{self.TOWN}/jobs/cook")
        self.assertEqual(asked, list(site))
        self.assertEqual((harvest.total, harvest.is_newest, harvest.is_whole), (3, True, False))

    def test_a_site_that_repeats_its_last_part(self) -> None:
        """There is nothing more, whatever number of a part it is asked for."""
        harvest, asked = _read("town-jobs", Same(_jobs("Cook", "Nurse")))
        self.assertEqual((_titles(harvest), len(asked)), (["Cook", "Nurse"], 2))

    def test_not_more_parts_than_needed(self) -> None:
        """Of a long list."""

        class Long(Same):
            """A list without an end."""

            @override
            def get(self, key: str, default: Any = None) -> Any:
                number = key.rpartition("page=")[2]
                found = _jobs(f"Cook {number}", f"Nurse {number}", total=90_000)
                return default if key.endswith("robots.txt") else found

        harvest, asked = _read("town-jobs", Long(None))
        self.assertEqual((len(asked), len(harvest.jobs), harvest.total), (12, 24, 90_000))

    def test_each_job_once(self) -> None:
        """Although several words find it, and with the numbers of all searches."""
        first, second = search_words("health_care", "fr")[:2]
        site = {
            f"{self.TOWN}/find?q={quote_plus(first)}&page=1": _jobs("Nurse", total=10),
            f"{self.TOWN}/find?q={quote_plus(second)}&page=1": _jobs("Nurse", total=7),
        }
        with patch("src.utils.many_employers._MOST_WORDS", 2):
            harvest, _ = _read("town-jobs", site, Sought(fields=("health_care",)))
        self.assertEqual((_titles(harvest), harvest.total), (["Nurse"], 17))

    def test_no_word_finds_anything(self) -> None:
        """Then the newest jobs show whether the site still answers as it did."""

        class Changed(Same):
            """Its search finds nothing."""

            @override
            def get(self, key: str, default: Any = None) -> Any:
                found = super().get(key, default)
                return _jobs() if "/find" in key else found

        sought = Sought(fields=("health_care",))
        harvest, asked = _read("town-jobs", Changed(_jobs("Cook")), sought)
        self.assertEqual((_titles(harvest), asked[-1]), (["Cook"], f"{self.TOWN}/new?page=1"))
        with self.assertRaisesRegex(UnreadablePageError, NOT_A_LIST):
            _read("town-jobs", Changed(_jobs()), sought)

    def test_a_site_that_has_changed(self) -> None:
        """It says that there is no list, instead of that there are no jobs."""
        others: list[Any] = [_jobs(), {"other": []}, "<html><p>Welcome</p></html>"]
        for answer in others:
            with self.subTest(answer=answer), self.assertRaises(UnreadablePageError):
                _read("town-jobs", Same(answer))

    def test_a_whole_list(self) -> None:
        """A job that is missing in it is closed, unless the list is longer than one look."""
        harvest, _ = _read("whole-jobs", Same(_jobs("Cook", "Nurse")))
        self.assertEqual((harvest.is_whole, harvest.total), (True, 2))
        many = Same(_jobs(*(f"Cook {number}" for number in range(400)), "Nurse"))
        harvest, _ = _read("whole-jobs", many, Sought(fields=("health_care",)))
        self.assertEqual((len(harvest.jobs), harvest.total), (MOST_JOBS, 401))
        self.assertEqual((harvest.is_whole, harvest.is_newest), (False, True))
        self.assertEqual(harvest.jobs[0].title, "Nurse")


class FileTest(unittest.TestCase):
    """The sites that the app has."""

    HELD: Final = tomllib.loads(SITES_FILE.read_text(encoding="utf-8"))
    # What an address can leave open.
    OPEN: Final = {"words", "country", "code", "page", "offset"}

    def _sites(self) -> dict[str, dict[str, Any]]:
        """The entries of the file, each with what its family says."""
        families = self.HELD["families"]
        sites = {key: site for key, site in self.HELD.items() if key != "families"}
        return {key: {**families.get(site.get("like"), {}), **site} for key, site in sites.items()}

    def test_what_a_site_says_about_itself(self) -> None:
        """People read the names and choose by the countries and the fields."""
        self.assertGreater(len(JOB_SITES), 100)
        names = [site.name for site in JOB_SITES]
        self.assertEqual(len(set(names)), len(names))
        for site in JOB_SITES:
            with self.subTest(site=site.key):
                self.assertRegex(site.key, r"^[a-z0-9]+(-[a-z0-9]+)*$")
                self.assertTrue(site.url.startswith("https://"))
                self.assertTrue(site.countries)
                known = {EVERYWHERE} if EVERYWHERE in site.countries else set(COUNTRY_NAMES)
                self.assertLessEqual(set(site.countries), known)
                self.assertEqual(len(set(site.countries)), len(site.countries))
                self.assertLessEqual(set(site.fields), set(FIELDS))

    def test_how_a_site_is_asked(self) -> None:
        """Only encrypted, and with nothing in an address that nobody fills in."""
        for key, site in self._sites().items():
            if key == EURES:
                continue
            with self.subTest(site=key):
                self.assertIn(site["way"], WAYS)
                self.assertLessEqual(set(site.get("job", {})), set(JOB_PARTS))
                self.assertIn(site.get("language", "en"), search_languages())
                self.assertIn(site.get("days", "dmy"), {"dmy", "mdy", "ymd"})
                self.assertLessEqual(set(site.get("levels", {})), set(LEVELS_WITH_WORDS))
                self.assertTrue(site.get("newest") or site.get("search"))
                pages = [level for level in site.get("levels", {}).values() if "://" in level]
                for address in filter(None, (site.get("newest"), site.get("search"), *pages)):
                    self.assertRegex(address, r"^(/|https://)")
                    self.assertLessEqual(leaves_open(address), self.OPEN)
                if site.get("search"):
                    self.assertIn("words", leaves_open(site["search"] + site.get("sends", "")))

    def test_every_site_was_read_once(self) -> None:
        """`scripts/check_job_sites.py` writes what it found next to each site."""
        for key, site in self._sites().items():
            with self.subTest(site=key):
                found = re.fullmatch(r"\d{4}-\d\d-\d\d: (\d+) jobs, .*", site["checked"])
                self.assertGreater(int(found[1]) if found else 0, 0)

    def test_no_name_of_another_system(self) -> None:
        """A system that the app knows would be asked instead of the site."""
        for site in JOB_SITES:
            with self.subTest(site=site.key):
                self.assertIsNone(career_site(site.system, site.url, ANYTHING))
                self.assertIsNotNone(job_site(site.system, site.url, ANYTHING))


if __name__ == "__main__":
    unittest.main()
