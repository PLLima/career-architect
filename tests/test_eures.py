"""What EURES is asked for, and what the app makes of its answers."""

from __future__ import annotations

import datetime
import json
import re
import tomllib
import unittest
from typing import Any, override

from src.utils.eures import CODES_FILE, EURES_COUNTRIES
from src.utils.job_fields import FIELDS
from src.utils.local_time import local_now
from src.utils.many_employers import EURES, JOB_SITES
from src.utils.narrowed_lists import ANYTHING, MOST_JOBS, Sought
from src.utils.open_jobs import Harvest
from src.utils.places import region_name
from src.utils.search_words import search_words
from src.utils.site_answers import UnreadablePageError
from tests.invented_sites import reader_for

URL = "https://europa.eu/eures/portal/jv-se/home"
CODES = tomllib.loads(CODES_FILE.read_text(encoding="utf-8"))


def _moment(days_ago: int) -> int:
    """A moment as the site gives it, in thousandths of a second."""
    noon = datetime.datetime.combine(local_now().date(), datetime.time(12), datetime.UTC)
    return int((noon - datetime.timedelta(days=days_ago)).timestamp()) * 1_000


def _entry(number: int, **more: Any) -> dict[str, Any]:
    known = {
        "id": f"job-{number}",
        "title": f"Nurse {number}",
        "creationDate": _moment(1),
        "employer": {"name": "Sample Clinic"},
        "locationMap": {"DE": ["DE212"]},
        "description": "<p>You care for people.</p>",
    }
    return {**known, **more}


class Service(dict[str, Any]):
    """The site, with the same jobs for every question unless a test says more."""

    def __init__(self, *entries: dict[str, Any], total: int = 0) -> None:
        super().__init__()
        self.answer: Any = {"numberRecords": total or len(entries), "jvs": list(entries)}

    @override
    def get(self, key: str, default: Any = None) -> Any:
        return default if key.endswith("robots.txt") else self.answer


def _read(site: dict[str, Any], sought: Sought = ANYTHING) -> tuple[Harvest, list[dict[str, Any]]]:
    """What is read, and every question."""
    asked: list[str] = []
    harvest = reader_for(site, asked).read_list(URL, EURES, sought)
    questions = [one.partition(" ")[2] for one in asked if not one.endswith("robots.txt")]
    return harvest, [json.loads(question) for question in questions]


def _asked(sought: Sought) -> list[dict[str, Any]]:
    return _read(Service(_entry(1)), sought)[1]


class QuestionTest(unittest.TestCase):
    """The site knows countries, regions and professions by codes."""

    def test_everything(self) -> None:
        """Whoever looks for nothing special gets the newest jobs of all countries."""
        (asked,) = _asked(ANYTHING)
        self.assertEqual((asked["sortSearch"], asked["page"]), ("MOST_RECENT", 1))
        for part in ("keywords", "occupationUris", "positionOfferingCodes", "locationCodes"):
            self.assertEqual(asked[part], [], part)

    def test_countries_and_fields_apart(self) -> None:
        """Or the jobs of a large country would hide those of a small one."""
        asked = _asked(Sought(("PT", "GR"), (), ("health_care", "legal")))
        self.assertEqual([one["locationCodes"] for one in asked], [["pt"], ["pt"], ["el"], ["el"]])
        nurses, lawyers = asked[0]["occupationUris"], asked[1]["occupationUris"]
        self.assertIn("http://data.europa.eu/esco/isco/C222", nurses)
        self.assertTrue(set(nurses).isdisjoint(lawyers))

    def test_many_wishes_in_few_questions(self) -> None:
        """First the fields go together, then the countries as well."""
        several = Sought(("PT", "ES", "FR"), (), ("health_care", "legal", "hospitality"))
        asked = _asked(several)
        self.assertEqual([one["locationCodes"] for one in asked], [["pt"], ["es"], ["fr"]])
        self.assertIn("http://data.europa.eu/esco/isco/C222", asked[0]["occupationUris"])
        self.assertIn("http://data.europa.eu/esco/isco/C261", asked[0]["occupationUris"])
        everywhere = Sought(EURES_COUNTRIES, (), ("health_care", "legal"))
        (asked_once,) = _asked(everywhere)
        self.assertEqual(len(asked_once["locationCodes"]), len(EURES_COUNTRIES))

    def test_a_field_without_a_code(self) -> None:
        """It is searched by its name, in the language of the country."""
        named = next(key for key in FIELDS if key not in CODES["fields"])
        (asked,) = _asked(Sought(("FR",), (), (named,)))
        said = [text for one in asked["keywords"] for text in one["keyword"].split()]
        self.assertEqual(said, search_words(named, "fr")[0].split())
        self.assertEqual(asked["occupationUris"], [])

    def test_regions(self) -> None:
        """By the part of their codes that the site finds jobs with."""
        self.assertEqual(_asked(Sought(("DE",), (("DE", "02"),)))[0]["locationCodes"], ["de2"])
        # Of the regions of another country it says nothing.
        asked = _asked(Sought(("DE", "PT"), (("DE", "02"),)))
        self.assertEqual([one["locationCodes"] for one in asked], [["de2"], ["pt"]])

    def test_a_region_that_the_site_does_not_know(self) -> None:
        """Then the whole country is asked for, and the app chooses."""
        for country, region in (("DE", "XX"), ("PL", "78"), ("PT", "11")):
            with self.subTest(country=country):
                asked = _asked(Sought((country,), ((country, region),)))
                self.assertEqual(asked[0]["locationCodes"], [country.lower()])

    def test_kinds_of_jobs(self) -> None:
        """Apprenticeships have a code; the others are found by what their title says."""
        (asked,) = _asked(Sought(("DE",), levels=("apprenticeship",)))
        self.assertEqual(asked["positionOfferingCodes"], ["apprenticeship"])
        self.assertEqual(asked["keywords"], [])
        (asked,) = _asked(Sought(("DE",), levels=("internship",)))
        words = asked["keywords"][0]["keyword"].split()
        self.assertIn(search_words("internship", "de")[0], words)
        self.assertIn(search_words("internship", "en")[0], words)
        both = _asked(Sought(("DE",), levels=("internship", "senior")))
        self.assertEqual([bool(one["keywords"]) for one in both], [False, True])


class AnswerTest(unittest.TestCase):
    """What a job of the site says."""

    def test_a_job(self) -> None:
        """With its region as people call it."""
        entry = _entry(
            1, positionOfferingCode="temporary", positionScheduleCodes=["parttime", "other"]
        )
        harvest, _ = _read(Service(entry, total=90_000))
        job = harvest.jobs[0]
        self.assertEqual((job.title, job.company), ("Nurse 1", "Sample Clinic"))
        self.assertEqual(job.url, "https://europa.eu/eures/portal/jv-se/jv-details/job-1?lang=en")
        self.assertEqual(job.places, (f"{region_name('DE', '02')}, Germany",))
        self.assertEqual(job.contract, "Temporary | Part time")
        self.assertEqual(job.text, "You care for people.")
        self.assertEqual(job.posted_at, (local_now().date() - datetime.timedelta(1)).isoformat())
        self.assertEqual((harvest.total, harvest.is_whole), (90_000, False))
        self.assertTrue(harvest.is_newest)

    def test_places(self) -> None:
        """A country without a region, one by its Greek name, and none that nobody knows."""
        for where, places in {
            "": (),
            "EL": ("Greece",),
            "PT": ("Portugal",),
            "XX": (),
        }.items():
            with self.subTest(where=where):
                entry = _entry(1, locationMap={where: []} if where else None)
                self.assertEqual(_read(Service(entry))[0].jobs[0].places, places)

    def test_old_jobs(self) -> None:
        """Some services never take one away."""
        old, unknown = _entry(1, creationDate=_moment(200)), _entry(2, creationDate=None)
        harvest, _ = _read(Service(old, unknown, _entry(3)))
        self.assertEqual([job.title for job in harvest.jobs], ["Nurse 2", "Nurse 3"])

    def test_part_by_part(self) -> None:
        """As many as one look keeps, and shared between the questions."""

        class Long(Service):
            """A list without an end."""

            @override
            def get(self, key: str, default: Any = None) -> Any:
                if key.endswith("robots.txt"):
                    return default
                question = json.loads(key.partition(" ")[2])
                start = question["page"] * 1_000 + len(question["locationCodes"][0]) * 10_000
                return {"numberRecords": 5_000, "jvs": [_entry(start + n) for n in range(50)]}

        harvest, asked = _read(Long(), Sought(("DE",)))
        self.assertEqual((len(harvest.jobs), len(asked)), (MOST_JOBS, 6))
        self.assertEqual([one["page"] for one in asked], [1, 2, 3, 4, 5, 6])
        harvest, asked = _read(Long(), Sought(("DE", "PT", "FR")))
        self.assertEqual([one["page"] for one in asked], [1, 2, 1, 2, 1, 2])
        self.assertEqual(harvest.total, 15_000)

    def test_another_answer(self) -> None:
        """It says that there is no list."""
        service = Service()
        service.answer = {"error": "maintenance"}
        with self.assertRaises(UnreadablePageError):
            _read(service)


class CodesTest(unittest.TestCase):
    """The codes that the app knows."""

    def test_fields(self) -> None:
        """Groups of professions, of which the longer ones are parts of the shorter ones."""
        self.assertLessEqual(set(CODES["fields"]), set(FIELDS))
        for key, codes in CODES["fields"].items():
            with self.subTest(field=key):
                for code in codes.split():
                    self.assertRegex(code, r"^[1-9]\d{0,3}$")
                self.assertEqual(len(set(codes.split())), len(codes.split()))

    def test_regions(self) -> None:
        """Each belongs to its country, has a name, and shares its codes with no other."""
        self.assertLessEqual(set(CODES["regions"]), set(EURES_COUNTRIES))
        for country, regions in CODES["regions"].items():
            start = "el" if country == "GR" else country.lower()
            held = [code for codes in regions.values() for code in codes.split()]
            with self.subTest(country=country):
                self.assertEqual(len(set(held)), len(held))
                self.assertTrue(all(re.fullmatch(rf"{start}\w{{1,3}}", code) for code in held))
                self.assertTrue(all(region_name(country, region) for region in regions))

    def test_countries(self) -> None:
        """The site is offered in all of them."""
        site = next(site for site in JOB_SITES if site.key == EURES)
        self.assertEqual(set(site.countries), set(EURES_COUNTRIES))
        self.assertIn("European Labour Authority", site.credit)


if __name__ == "__main__":
    unittest.main()
