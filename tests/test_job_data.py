"""
Tests for the jobs that a page keeps in its data, wherever the site hides it. Every page and
every job here is invented.
"""

import json
import re
import unittest
from html import escape
from typing import Any

from src.utils.job_data import DataJobs, jobs_in, posting_in
from src.utils.page_content import read_html
from src.utils.page_tree import read_tree
from src.utils.page_values import name_in, values_in

SITE = "https://careers.example"
TITLES = ("Embedded Engineer", "Data Engineer Intern", "Test Engineer", "Rocket Engineer")
PROSE = "We build engines for small rockets, and we look for people who like to measure things. "


def _entries(**parts: Any) -> list[dict[str, Any]]:
    return [
        {"id": 4200 + n, "jobTitle": title, "location": "Lyon", "jobType": "Full-time", **parts}
        for n, title in enumerate(TITLES)
    ]


def _flight(value: Any) -> str:
    """The data of a page made with Next.js, in pieces that end anywhere."""
    # The length of a long text is counted in bytes, and no line ends behind it.
    text = "Wir suchen Köche.\n5:[no data]"
    rows = f'1:"$Sreact"\n2:I[7,[],""]\n4:T{len(text.encode()):x},{text}3:{json.dumps(value)}\n'
    pieces = re.findall(r"(?s).{1,250}", rows)
    calls = (f"self.__next_f.push({json.dumps([1, piece])})" for piece in pieces)
    return "".join(f"<script>{call}</script>" for call in calls)


def _packed(value: Any, parts: list[Any]) -> int:
    """Put a value into a list of all its parts, as Nuxt does, and return its place there."""
    at = len(parts)
    parts.append(value)
    if isinstance(value, dict):
        parts[at] = {key: _packed(part, parts) for key, part in value.items()}
    elif isinstance(value, list):
        parts[at] = [_packed(part, parts) for part in value]
    return at


def _nuxt(value: Any) -> str:
    parts: list[Any] = [["ShallowReactive", 1]]
    _packed(value, parts)
    return f'<script type="application/json" id="__NUXT_DATA__">{json.dumps(parts)}</script>'


def _ways_to_hold(value: Any) -> dict[str, str]:
    """A page for each place where sites keep their data."""
    data = json.dumps(value)
    return {
        "a program": f"<script>window.state = {data};</script>",
        "a text in a program": f"<script>window.x = JSON.parse({json.dumps(data)});</script>",
        "a hidden element": f'<code id="data" style="display: none;">{escape(data)}</code>',
        "an attribute": f'<div id="app" data-page="{escape(data)}"></div>',
        "a text in other data": f"<script>go({json.dumps({'state': data})})</script>",
        "pieces": _flight(value),
        "a list of all parts": _nuxt(value),
    }


class TestPlacesOfData(unittest.TestCase):
    """Data is found wherever a page keeps it, and is no text of the page."""

    def test_a_list_in_every_place(self) -> None:
        """With how many jobs there are, and nothing of the data in the text."""
        for place, body in _ways_to_hold({"count": 45, "positions": _entries()}).items():
            with self.subTest(place=place):
                page = read_html(f"{body}<script></script>", f"{SITE}/careers")
                assert page.listed is not None
                self.assertEqual([job.title for job in page.listed.jobs], list(TITLES))
                self.assertEqual(page.listed.said, 45)
                self.assertNotIn("jobTitle", page.text)

    def test_what_is_no_data(self) -> None:
        """A text in brackets, data that ends too early, and one that goes too deep."""
        long = "x" * 300
        for source in (f"{{{long}}}", f'{{"a": "{long}"', "[" * 100_000):
            with self.subTest(source=source[:20]):
                root = read_tree(f"<code>{source}</code><script>JSON.parse(\"{source}</script>")
                self.assertEqual(list(values_in(root)), [])

    def test_parts_that_name_each_other(self) -> None:
        """Data in which a part is in itself, or in many others, ends like any other."""
        double = [[n + 1, n + 1] for n in range(35)]
        for parts in ([{"a": 1, "b": 0, "c": 99, "d": -1}, ["Set"]], [[1], [0]], [*double, "x"]):
            with self.subTest(parts=str(parts)[:40]):
                source = json.dumps(parts) + " " * 200
                page = f'<script id="__NUXT_DATA__">{source}</script>'
                self.assertEqual(len(list(values_in(read_tree(page)))), 1)

    def test_data_with_comments(self) -> None:
        """Some sites write them into the data for search engines, which does not allow it."""
        posting = {"@type": "JobPosting", "title": "Test Engineer", "description": PROSE * 13}
        data = json.dumps(posting, indent=1)
        for source in (
            f"//<![CDATA[\n{data}\n//]]>",
            f"<!-- {data} -->",
            data.replace('"description"', '/* all\nof it */ "description"'),
            data.replace('"title"', '// what it is\n "title"'),
        ):
            with self.subTest(source=source[:30]):
                script = f'<script type="application/ld+json">{source}</script>'
                self.assertEqual(read_html(script, SITE).title, "Test Engineer")

    def test_names_with_masked_characters(self) -> None:
        """They are shown the way people write them."""
        self.assertEqual(name_in({"name": "Acme &amp;  Sons"}), "Acme & Sons")


class TestListsInData(unittest.TestCase):
    """The jobs of a list, by what their parts are called."""

    def test_a_number_that_is_no_total(self) -> None:
        """Only a number that can be that of all jobs is one."""
        for parts, total in (
            ({"total": 45}, 45),
            ({"total_found": 45, "count": 4}, 45),
            ({"count": 3}, 0),
            ({"count": True, "total": "45"}, 0),
            ({"teamSize": 45}, 0),
        ):
            with self.subTest(parts=parts):
                self.assertEqual(jobs_in([{**parts, "jobs": _entries()}], SITE).total, total)

    def test_a_link_that_asks_for_some_of_them(self) -> None:
        """The program of the page filters the list by what the address says, so the app does."""
        entries = _entries()
        entries[1]["departmentId"] = entries[2]["departmentId"] = "d-7"
        for entry in entries:
            entry.setdefault("departmentId", "d-1")
        for query, titles in (
            ("?departmentId=d-7", TITLES[1:3]),
            ("?departmentId=d-7&id=4201&utm_source=x", TITLES[1:2]),
            ("?departmentId=unknown", TITLES),
            ("?team=d-7", TITLES),
        ):
            with self.subTest(query=query):
                found = jobs_in([entries], f"{SITE}/acme{query}")
                self.assertEqual([job.title for job in found.jobs], list(titles))

    def test_the_form_of_the_addresses(self) -> None:
        """For data that names no page: with the parts of the entry, never half of an address."""
        entries = [{"Id": "4 2", "Title": "Test Engineer"}, {"Title": "Data Engineer"}]
        for entry in entries:
            entry["JobType"] = "Intern"
        found = jobs_in([entries], SITE, fewest=1, page=f"{SITE}/job/{{Id}}")
        self.assertEqual([job.url for job in found.jobs], [f"{SITE}/job/4%202", ""])
        self.assertEqual(jobs_in([entries], SITE, fewest=1), DataJobs())


class TestPostingInData(unittest.TestCase):
    """One job that only the data of its page describes."""

    def _entry(self, **parts: Any) -> dict[str, Any]:
        return {
            "jobNumber": "4200-7",
            "postingTitle": "Rocket Engineer",
            "company": {"name": "Acme"},
            "locations": [{"name": "Lyon"}, {"name": "Nantes"}],
            "employmentType": "Intern",
            "salaryRange": "€1,200",
            "jobDescription": f"<p>{PROSE * 3}</p>",
            "descriptionPlain": PROSE * 3,
            "minimumQualifications": "You study physics.\nYou speak French.",
            "skills": ["Rust", "Python"],
            "sections": [{"title": "Your team", "text": f"<p>{PROSE.upper()}</p>"}],
            "privacyNotice": f"We keep your data. {PROSE}",
            "teamSize": 5,
            **parts,
        }

    def test_the_job_of_the_address(self) -> None:
        """With its facts, and each of its texts once under its own heading."""
        others = _entries(description=PROSE * 9)
        for place, body in _ways_to_hold({"job": self._entry(), "similar": others}).items():
            with self.subTest(place=place):
                page = read_html(f"{body}<script></script>", f"{SITE}/en/4200-7/rocket-engineer")
                self.assertIsNone(page.listed)
                self.assertFalse(page.needs_browser)
                self.assertEqual(page.title, "Rocket Engineer | Acme")
                self.assertEqual(
                    page.text.replace("\nCompany", "\n\nCompany").split("\n\n"),
                    [
                        "Rocket Engineer",
                        "Company: Acme\nPlace: Lyon; Nantes\nContract: Intern\nSalary: €1,200",
                        (PROSE * 3).strip(),
                        "Minimum qualifications:\nYou study physics.\nYou speak French.",
                        "Skills:\n- Rust\n- Python",
                        f"Your team:\n{PROSE.upper().strip()}",
                    ],
                )

    def test_a_job_whose_page_names_its_parts(self) -> None:
        """What stands around them, such as a menu or a form, is no part of the posting."""
        place = (
            '<span itemprop="jobLocation" itemscope itemtype="http://schema.org/Place">'
            '<span itemprop="address" itemscope itemtype="http://schema.org/PostalAddress">'
            '<meta itemprop="addressLocality" content="{}"><i itemprop="name">Office</i>'
            "</span></span>"
        )
        body = f"""
            <div>Create an account to apply.</div>
            <div itemscope itemtype="https://schema.org/JobPosting">
              <h1 itemprop="title">Rocket Engineer</h1>
              <b itemprop="hiringOrganization" itemscope><i itemprop="name">Acme</i></b>
              {place.format("Lyon")}{place.format("Nantes")}
              <time itemprop="datePosted" datetime="2026-12-01">1 Dec</time>
              <div itemprop="description"><p>{PROSE * 13}</p><ul><li>Rust</li></ul></div>
            </div>"""
        page = read_html(body, f"{SITE}/jobs/42")
        self.assertEqual(
            page.text.splitlines(),
            [
                "Rocket Engineer", "Company: Acme", "Place: Lyon; Nantes", "Posted: 2026-12-01",
                "", (PROSE * 13).strip(), "", "Rust",
            ],
        )  # fmt: skip

    def test_the_ways_an_address_names_a_job(self) -> None:
        """By the whole number, and never by a part of it."""
        entry = {**self._entry(), "jobNumber": 42017}
        for path, is_it in (
            ("/jobs/42017", True),
            ("/jobs/42017-rocket-engineer", True),
            ("/jobs/rocket-engineer-42017", True),
            ("/jobs/Rocket-Engineer_42017", True),
            ("/careers?job=42017", True),
            ("/jobs/420171", False),
            ("/jobs", False),
        ):
            with self.subTest(path=path):
                self.assertEqual(posting_in([entry], SITE + path) is not None, is_it)

    def test_an_entry_that_says_little(self) -> None:
        """It is no posting, and neither is something that is no job."""
        url = f"{SITE}/jobs/4200-7"
        for entry in (
            {"jobNumber": "4200-7", "title": "Rocket Engineer", "description": "Soon."},
            {"id": "4200-7", "title": "Our history", "text": PROSE * 9},
            {"jobNumber": "4200-7", "description": PROSE * 9},
            ["4200-7", PROSE * 9],
        ):
            with self.subTest(entry=str(entry)[:40]):
                self.assertIsNone(posting_in([entry], url))
                self.assertIsNone(posting_in([entry], url, is_answer=True))

    def test_a_page_that_shows_the_job_itself(self) -> None:
        """What people see there counts, because it can say more than the data."""
        data = f"<script>x({json.dumps(self._entry())})</script>"
        body = f"<main><h1>Rocket Engineer</h1><p>{PROSE * 3}</p><p>{PROSE.upper()}</p>"
        page = read_html(f"{body}<p>Ask Ada.</p></main>{data}", f"{SITE}/jobs/4200-7")
        self.assertTrue(page.text.endswith("Ask Ada."))
        self.assertTrue(page.text.startswith("Rocket Engineer\n"))


class TestWords(unittest.TestCase):
    """What a list says about its jobs is there for people to read."""

    def test_codes_and_employers(self) -> None:
        """A code becomes its words, a text stays as it is, and each job has its employer."""
        for workplace, said in (
            ("on_site", "on site"), ("FULLY_REMOTE", "fully remote"), ("TELECOMMUTE", "Remote"),
            ("On_Site", "On_Site"), ("Hybrid", "Hybrid"), ("R&D_1", "R&D_1"),
        ):  # fmt: skip
            with self.subTest(workplace=workplace):
                jobs = [
                    {
                        "jobTitle": f"Buyer {number}",
                        "location": "Lyon",
                        "company": {"name": f"Acme {number}"},
                        "workplace": workplace,
                    }
                    for number in range(3)
                ]
                found = jobs_in([jobs], "https://jobs.example/")
                self.assertEqual(found.jobs[2].details, ("Lyon", "Acme 2", said))


if __name__ == "__main__":
    unittest.main()
