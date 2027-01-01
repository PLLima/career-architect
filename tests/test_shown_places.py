"""Tests for uniform, script-appropriate display formatting of job locations."""

from __future__ import annotations

import unittest

from src.utils.shown_places import format_place_line, shown_places


class ShownPlacesTest(unittest.TestCase):
    """Raw site location strings formatted cleanly for display."""

    def test_latin_city_country_normalization(self) -> None:
        """All caps, missing spaces, ISO codes, department numbers, and duplicates are tidied."""
        cases: dict[tuple[str, ...], str] = {
            ("CHÂTILLON,FRANCE",): "Châtillon, France",
            ("ISSY-LES-MOULINEAUX,FRANCE",): "Issy-les-Moulineaux, France",
            ("AUSSONNE, FR",): "Aussonne, France",
            ("MONTREUIL",): "Montreuil, France",
            ("PANTIN, Île-de-France, France",): "Pantin, France",
            ("Paris, Ile-de-France, FRA",): "Paris, France",
            ("Nanterre, Ile-de-France, France, France",): "Nanterre, France",
            ("Paris, Paris, France",): "Paris, France",
            ("Paris, France, France", "France"): "Paris, France",
            ("Toulouse (31), France",): "Toulouse, France",
            ("Marseille 01 (13), France",): "Marseille, France",
            ("la Ciotat (13), France",): "La Ciotat, France",
            ("Le-Plessis-Robinson",): "Le Plessis-Robinson, France",
            ("Toulouse - la Barigoude (31), France",): "Toulouse, France",
            ("France - Castres - Péraudel, France",): "Castres, France",
            ("US-CA-San Francisco",): "San Francisco, United States",
            ("NLD Rijswijk",): "Rijswijk, Netherlands",
            ("CAN: Vancouver (333 Seymour St), Canada",): "Vancouver, Canada",
            ("Austin, TX",): "Austin, United States",
            ("New York, New York",): "New York, United States",
            ("Singapore, Singapore",): "Singapore",
            ("Luxembourg, Luxembourg",): "Luxembourg",
            ("Ontario, CAN",): "Ontario, Canada",
            ("Remote (CAN)",): "Remote, Canada",
            ("Anywhere in France",): "Remote, France",
            ("Remote - Europe",): "Remote, Europe",
            ("France",): "France",
            ("Orléans",): "Orléans",
        }
        for raw, expected in cases.items():
            with self.subTest(raw=raw):
                self.assertEqual(format_place_line(raw), expected)

    def test_multi_location_separators_and_deduplication(self) -> None:
        """Semicolons, slashes, 'or', commas, and repeated entries join with ' · '."""
        self.assertEqual(
            format_place_line(("London; Paris",)),
            "London, United Kingdom · Paris, France",
        )
        self.assertEqual(
            format_place_line(("Locations:Paris, France / Grenoble, France",)),
            "Paris, France · Grenoble, France",
        )
        self.assertEqual(
            format_place_line(("London OR Brussels",)),
            "London, United Kingdom · Brussels, Belgium",
        )
        self.assertEqual(
            format_place_line(("Paris, Lyon, France",)),
            "Paris, France · Lyon, France",
        )
        self.assertEqual(
            format_place_line((
                "London, United Kingdom, United Kingdom",
                "Vancouver, Canada",
                "Sunnyvale, California USA",
            )),
            "London, United Kingdom · Vancouver, Canada · Sunnyvale, United States",
        )
        self.assertEqual(
            format_place_line((
                "London, UK; Ontario, CAN; Remote-Friendly, United States; San Francisco, CA",
            )),
            "London, United Kingdom · Ontario, Canada · Remote, United States"
            " · San Francisco, United States",
        )
        self.assertEqual(
            format_place_line(("Town/city : Bordeaux", "BORDEAUX,FRANCE")),
            "Bordeaux, France",
        )
        self.assertEqual(
            format_place_line((
                "Town/city : Poste ouvert au centre de : Grenoble, Nancy, Paris",
            )),
            "Grenoble, France · Nancy, France · Paris, France",
        )

    def test_arabic_chinese_japanese_and_korean_scripts(self) -> None:
        """Non-Latin locations keep natural script order and punctuation."""
        cases: dict[tuple[str, ...], str] = {
            ("الرياض، المملكة العربية السعودية",): "الرياض، المملكة العربية السعودية",
            ("مسقط, Oman",): "مسقط، عُمان",
            ("دبي, UAE",): "دبي، الإمارات العربية المتحدة",
            ("القاهرة؛ الإسكندرية",): "القاهرة، مصر · الإسكندرية، مصر",
            ("陕西省·西安市, China",): "中国，陕西省西安市",
            ("浙江省·杭州市, China",): "中国，浙江省杭州市",
            ("大连, 中国",): "中国，大连",
            ("北京、上海",): "中国，北京 · 中国，上海",
            ("香港",): "香港",
            ("東京都, Tokyo Prefecture, Japan",): "Tokyo, Japan",
            ("福岡県福岡市",): "日本、福岡県福岡市",
            ("東京・大阪",): "日本、東京 · 日本、大阪",
            ("서울특별시 강남구",): "대한민국 서울특별시 강남구",
        }
        for raw, expected in cases.items():
            with self.subTest(raw=raw):
                self.assertEqual(format_place_line(raw), expected)

    def test_junk_labels_and_empty_inputs(self) -> None:
        """Pagination lines, empty values, and scraped paragraphs are cleaned or dropped."""
        self.assertEqual(shown_places(("", "  ", "page 7 sur 7", "N/A", "TBD")), ())
        scraped = (
            "Intitulé du poste : Lieu : Tours (37) Salaire : 18.14€/H Horaires : journée "
            "Type de contrat : Intérim Une description plus longue que cent caractères..."
        )
        self.assertEqual(shown_places((scraped,)), ("Tours, France",))
        self.assertEqual(shown_places(("Villenave-D-Ornon",)), ("Villenave-d-Ornon",))
        self.assertEqual(shown_places(("Remote",)), ("Remote",))


if __name__ == "__main__":
    unittest.main()
