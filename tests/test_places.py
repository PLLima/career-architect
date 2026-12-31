"""Tests of the places of jobs: names as sites write them, regions, and the data behind them."""

from __future__ import annotations

import json
import shutil
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from scripts import build_places
from src.utils.country_names import COUNTRY_NAMES
from src.utils.job_places import countries_of, is_remote, where_is
from src.utils.job_terms import workplace_in
from src.utils.places import PLACES_FILE, largest_first, places_named, region_names

# A place as a site writes it, and "Country/Region" for each that it means.
_WRITTEN = {
    "75008 Paris": "France/Île-de-France",
    "Paris 15e Arrondissement": "France/Île-de-France",
    "Région parisienne": "France/Île-de-France",
    "Hauts-de-Seine (92)": "France/Île-de-France",
    "Lyon (69)": "France/Auvergne-Rhône-Alpes",
    "Station F, Paris": "France/Île-de-France",
    "Paris La Défense": "France/Île-de-France",
    "Paris, Lyon, France": "France/Île-de-France France/Auvergne-Rhône-Alpes",
    "Rennes, Bretagne": "France/Brittany",
    "Austin, TX | Remote": "United States/Texas",
    "United States - Texas - Austin": "United States/Texas",
    "US-CA-San Francisco": "United States/California",
    "San Francisco Bay Area": "United States/California",
    "Seattle WA": "United States/Washington",
    "Smalltown, TX": "United States/Texas",
    "Washington": "United States/District of Columbia",
    "Seattle, Washington": "United States/Washington",
    "Ontario, California": "United States/California",
    "London, ON": "Canada/Ontario",
    "St. John's, Newfoundland and Labrador": "Canada/Newfoundland and Labrador",
    "Cambridge": "United Kingdom/East of England",
    "Cambridge, Massachusetts": "United States/Massachusetts",
    "Kent, England": "United Kingdom/South East England",
    "Berlin, DE": "Germany/Berlin",
    "Dover, DE": "United States/Delaware",
    "Bangalore, IN": "India/Karnataka",
    "Indianapolis, IN": "United States/Indiana",
    "São Paulo - SP": "Brazil/São Paulo",
    "Campinas/SP": "Brazil/São Paulo",
    "Rio de Janeiro, Brazil or São Paulo": "Brazil/Rio de Janeiro Brazil/São Paulo",
    "Paris, London, New York, NY": "France/Île-de-France United Kingdom/London "
    "United States/New York",
    "Trinidad and Tobago": "Trinidad and Tobago/",
    "Milano (MI)": "Italy/Lombardy",
    "Kobenhavn": "Denmark/Eastern Denmark",
    "Region Sjælland": "Denmark/Eastern Denmark",
    "Gwangju, South Korea": "South Korea/Jeonnam-Gwangju",
    "Bacolod, Philippines": "Philippines/Negros Island Region",
    "Iloilo City, Philippines": "Philippines/Western Visayas",
    "Perth, WA": "Australia/Western Australia",
    "Portland, OR": "United States/Oregon",
    "São Luís, MA": "Brazil/Maranhão",
    "Bern, BE": "Switzerland/Bern",
    "Hoi An": "Vietnam/Da Nang",
    "Bình Dương": "Vietnam/Ho Chi Minh City",
    "Saigon": "Vietnam/Ho Chi Minh City",
    "Rhône-Alpes": "France/Auvergne-Rhône-Alpes",
    "Tbilisi, Georgia": "Georgia/Tbilisi",
    "Atlanta, Georgia": "United States/Georgia",
    "Cape Town, Western Cape, South Africa": "South Africa/Western Cape",
    "Melbourne VIC": "Australia/Victoria",
    "Remote - US": "United States/",
    "Anywhere in the United States": "United States/",
    "Amsterdam, Netherlands; Remote - Europe": "Netherlands/North Holland",
    "Singapore, Singapore": "Singapore/",
    "Luxembourg": "Luxembourg/",
    "Buenos Aires, Argentina": "Argentina/",
    # A small town, and the letters of a state that has one of this name.
    "Newport, CA": "United States/California",
    "Leadville, CO": "United States/Colorado",
    "Essex County, NJ": "United States/New Jersey",
    "Mt. Pleasant, MI": "United States/Michigan",
    "Bedford Park, Illinois": "United States/Illinois",
    "Toronto, CA": "Canada/Ontario",
    "Whitehorse, YT": "Canada/Yukon",
    "Salamanca, CO, Chile": "Chile/Coquimbo Region",
    "Kleinkleckersdorf, DE": "Germany/",
    "California - LA": "United States/California",
    # A town with the name of a country, or of a region elsewhere.
    "Cuba, MO": "United States/Missouri",
    "Turkey, TX": "United States/Texas",
    "Republic, Washington": "United States/Washington",
    "Remote (North East, US)": "United States/",
    "Tunis, North-East": "Tunisia/Tunis Governorate",
    # Words that are places elsewhere.
    "APAC - Australia - Sydney": "Australia/New South Wales",
    "Hub - New York, United States": "United States/New York",
    "Mobile, AL": "United States/Alabama",
    "Male, Maldives": "Maldives/Kaafu Atoll",
    "SF": "United States/California",
    "Vitória": "Brazil/Espírito Santo",
    "San Jose Office": "United States/California",
    "Remote US- NY": "United States/New York",
    # Countries in other languages, and by three letters.
    "Eindhoven, Nederland": "Netherlands/North Brabant",
    "Nederland": "Netherlands/",
    "Österreich": "Austria/",
    "Warszawa, Polska": "Poland/Mazovia",
    "deutschlandweit": "Germany/",
    "Paris, FRA": "France/Île-de-France",
    "Toronto, CAN, Canada": "Canada/Ontario",
    # Names in the script of the country.
    "東京都港区六本木6-10-1": "Japan/Tokyo",
    "大阪府大阪市北区": "Japan/Osaka",
    "上海市": "China/Shanghai",
    "浙江省·杭州市·西湖区": "China/Zhejiang",
    "서울특별시 강남구": "South Korea/Seoul",
    "Москва": "Russia/Moscow",
    "Київ, Україна": "Ukraine/Kyiv City",
    "Αθήνα": "Greece/Attica",
    "القاهرة": "Egypt/Cairo",
    "الرياض، المملكة العربية السعودية": "Saudi Arabia/Riyadh Region",
    "กรุงเทพมหานคร": "Thailand/Bangkok",
    "תל אביב-יפו": "Israel/Tel Aviv",
}
# Nothing that is known, or that can be in two countries: to guess would leave a job out.
_UNCLEAR = (
    "", "Georgia", "Orléans", "Saint-Denis", "Latin America", "North America", "Europe", "EMEA",
    "Remote", "Hybrid", "Multiple Locations", "Home Office", "Central", "West Coast", "Bastrop",
    "APAC", "EU", "Remote, EU", "IT", "HR", "Verwaltung & IT", "Police", "PERM", "Male", "N/A",
    "Eastern Region", "Wheatfield, IN", "Kleinkleckersdorf, IL", "場所は相談",
    "a place that nobody knows by the many words of its name",
)  # fmt: skip


class WhereTest(unittest.TestCase):
    """What a place means."""

    def test_places_as_sites_write_them(self) -> None:
        """The country, and the region when it is clear."""
        for text, expected in _WRITTEN.items():
            with self.subTest(text):
                found = [f"{where.country}/{where.region}" for where in where_is([text])]
                self.assertEqual(" ".join(found), expected)

    def test_an_article_with_a_hyphen_too_many(self) -> None:
        """Some lists tie it to the name of the town."""
        for tied in ("Le-Plessis-Robinson", "La-Garde"):
            self.assertEqual(where_is([tied]), where_is([tied.replace("-", " ", 1)]))
            self.assertEqual(countries_of([tied]), ("France",))

    def test_a_name_however_its_apostrophe_and_spaces_are_written(self) -> None:
        """A keyboard has one apostrophe, a text has another, and an address of a page has none."""
        for ivory_coast in ("Côte d'Ivoire", "Côte d’Ivoire", "COTE D`IVOIRE", "cote-d-ivoire"):
            self.assertEqual(countries_of([ivory_coast]), ("Ivory Coast",))
        self.assertEqual(countries_of(["new-zealand"]), ("New Zealand",))
        self.assertEqual(countries_of(["Xi’an"]), countries_of(["Xi'an"]))

    def test_the_same_answer_each_time(self) -> None:
        """Places of the same size have a fixed order: the country first, and then its parts."""
        monaco = [place.kind for place in places_named("Monaco")]
        self.assertEqual(monaco[:2], ["country", "region"])
        found = places_named("Peterborough")
        self.assertEqual(largest_first(reversed(found)), found)
        self.assertEqual([place.kind for place in found[:2]], ["province", "town"])

    def test_what_is_not_clear_says_nothing(self) -> None:
        """No country, instead of a wrong one."""
        for text in _UNCLEAR:
            with self.subTest(text):
                self.assertEqual(where_is([text]), ())

    def test_each_country_once(self) -> None:
        """However many towns of it are named."""
        self.assertEqual(countries_of(["Paris", "Lyon; Berlin"]), ("France", "Germany"))

    def test_remote_work(self) -> None:
        """It is in the place or said apart."""
        self.assertTrue(is_remote(["Remote - US"]))
        self.assertTrue(is_remote(["Paris"], "Remote"))
        self.assertTrue(is_remote(["Télétravail total"]))
        self.assertFalse(is_remote(["Paris"], "Hybrid"))
        for remote in (
            "Anywhere in the World", "Worldwide", "Praca zdalna", "Etätyö", "Удалённая работа",
            "Віддалено", "Εξ αποστάσεως", "Uzaktan", "עבודה מהבית", "عن بعد", "フルリモート", "远程",
            "재택근무", "ทำงานจากที่บ้าน", "Làm việc từ xa", "Thuiswerk", "Kerja jarak jauh",
        ):  # fmt: skip
            with self.subTest(remote):
                self.assertTrue(is_remote([remote]))
                self.assertEqual(workplace_in(remote), "remote")
        for other in ("Worldwide Sales Manager", "Virtual Reality Developer"):
            self.assertFalse(is_remote([other]))


class RegionsTest(unittest.TestCase):
    """What can be chosen inside a country."""

    def test_the_regions_of_a_country(self) -> None:
        """By the name of the country in any language, in the order of the alphabet."""
        self.assertEqual(len(region_names("France")), 13)
        self.assertEqual(region_names("Brazil"), region_names("Brésil"))
        self.assertEqual(region_names("Canada")[:2], ["Alberta", "British Columbia"])
        self.assertEqual(len(region_names("United Kingdom")), 12)
        self.assertEqual(region_names("Singapore"), [])
        self.assertEqual(region_names("Atlantis"), [])

    def test_each_region_is_found_by_its_name(self) -> None:
        """With its country, for every country. Each name is there once."""
        for names in COUNTRY_NAMES.values():
            regions = region_names(names[0])
            self.assertEqual(len(set(regions)), len(regions), names[0])
        for country, region in (("France", "Normandy"), ("India", "Karnataka"), ("Japan", "Tokyo")):
            self.assertEqual(where_is([f"{region}, {country}"])[0].region, region)

    def test_the_source_of_the_data_is_named(self) -> None:
        """Its license asks for it."""
        head = PLACES_FILE.read_text(encoding="utf-8")[:1000]
        self.assertIn("GeoNames (https://www.geonames.org), CC BY 4.0", head)
        self.assertIn("CLDR (https://cldr.unicode.org), Unicode License v3", head)

    def test_short_forms_only_count_in_capitals(self) -> None:
        """ "In" is a word and "IN" a country and a state."""
        self.assertLess({"IN", "US"}, {place.country for place in places_named("IN")})
        self.assertEqual(places_named("in"), ())
        self.assertEqual(places_named("uk")[0].country, "GB")


def _row(*cells: str) -> str:
    return "\t".join(cells) + "\n"


def _town(number: str, name: str, plain: str, *place: str, people: int) -> str:
    country, region, county = place
    before = (number, name, plain, "", "0", "0", "P", "PPL", country, "", region, county)
    return _row(*before, "", "", str(people), "", "0", "Europe/Paris", "2026-01-01")


class BuildTest(unittest.TestCase):
    """How the file is made from the data of GeoNames."""

    def setUp(self) -> None:
        self.folder = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.folder)
        self._write("admin1CodesASCII.txt", [
            _row("DE.02", "Bavaria", "Bavaria", "1"), _row("GB.ENG", "England", "England", "2"),
            _row("XX.01", "Nowhere", "Nowhere", "3"),
            _row("DK.17", "Capital Region", "Capital Region", "11"),
            _row("DK.20", "Zealand", "Zealand", "12"), _row("PH.06", "Western", "Western", "13"),
        ])  # fmt: skip
        self._write("admin2Codes.txt", [
            _row("GB.ENG.G5", "Kent", "Kent", "4"), _row("DE.02.091", "Upper", "Upper", "5"),
        ])  # fmt: skip
        self._write("cities5000.txt", [
            _town("6", "München", "Munchen", "DE", "02", "091", people=1_505_000),
            _town("7", "Maidstone", "Maidstone", "GB", "ENG", "G5", people=107_600),
            _town("8", "Aying", "Aying", "DE", "02", "091", people=5_100),
            _town("9", "Monaco", "Monaco", "MC", "00", "", people=32_000),
            _town("10", "Lost", "Lost", "XX", "01", "", people=90_000),
            _town("14", "Sorø", "Soro", "DK", "20", "340", people=8_000),
            _town("15", "Bacolod", "Bacolod", "PH", "06", "H3", people=600_000),
            _town("16", "Iloilo", "Iloilo", "PH", "06", "30", people=457_000),
            _town("17", "Sapporo", "Sapporo", "JP", "12", "", people=1_883_000),
        ])  # fmt: skip
        self._write("alternateNamesV2.txt", [
            _row("1", "1", "abbr", "BY", "", "", "", ""), _row("2", "1", "de", "Bayern", "1"),
            _row("3", "6", "en", "Munich", "1", "", "", ""), _row("4", "6", "pl", "Monachium"),
            _row("5", "6", "en", "Beer Town", "", "", "1", ""),
            _row("6", "6", "en", "Мюнхен", "", "", "", ""),
            _row("7", "8", "en", "Eying", "", "", "", ""),
            _row("8", "99", "en", "Elsewhere", "", "", "", ""),
            _row("9", "12", "da", "Region Sjælland", "", "", "", ""),
            _row("10", "17", "ja", "札幌市", "", "", "", ""),
            _row("11", "17", "ru", "Саппоро", "", "", "", ""),
        ])  # fmt: skip
        names = {"DE": ["Allemagne", "Niemcy", "德国", "RFN"], "IS": ["Island", "Islande"]}
        self.folder.joinpath("countryNames.json").write_text(json.dumps(names), encoding="utf-8")

    def _write(self, name: str, rows: list[str]) -> None:
        padded = [row.rstrip("\n") + "\t" * 8 + "\n" for row in rows]
        self.folder.joinpath(name).write_text(
            "".join(padded if name.startswith("alternate") else rows), encoding="utf-8"
        )

    def test_the_file(self) -> None:
        """Regions with their towns, the largest first, and only names that people write."""
        target = self.folder / "places.tsv"
        with (
            patch.object(build_places, "PLACES_FILE", target),
            patch.object(build_places, "_MORE_TOWNS", (("DE", "02", "Campus", "the campus"),)),
        ):
            self.assertEqual(build_places.main([str(self.folder)]), 0)
        lines = target.read_text(encoding="utf-8").splitlines()
        self.assertTrue(lines[0].startswith("# Regions and towns of the world"))
        written = [line for line in lines if not line.startswith("#")]
        text = "\n".join(written)
        for part in (
            "DE.02\tBavaria\tBY\tbayern\n1505\tMünchen\tmunich\n50\tCampus\tthe campus\n5\tAying",
            "GB.SE\tSouth East England\t\t\n108\t=Kent\n108\tMaidstone",
            "MC.\t\t\t\n32\tMonaco",
            "of eastern denmark|capital region|zealand|region sjaelland\n8\tSorø",
            "PH.06\tWestern\t\t\n457\tIloilo\nPH.18\tNegros Island Region\t\t",
            "DE\t\tDEU\tallemagne|niemcy|德国|deutschlandweit|bundesweit\n",
            "IS\t\t\tislande\n",
            "1883\tSapporo\t札幌市\n",
        ):
            self.assertIn(part, text)
        self.assertNotIn("Lost", "".join(written))
        self.assertNotIn("DK.20", text)


if __name__ == "__main__":
    unittest.main()
