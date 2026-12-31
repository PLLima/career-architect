"""The script that reads every job site once and writes down what it found."""

from __future__ import annotations

import contextlib
import io
import tempfile
import tomllib
import unittest
from pathlib import Path
from typing import Any, Final
from unittest.mock import patch

from scripts.check_job_sites import described, main, with_numbers
from src.utils.local_time import local_now
from src.utils.many_employers import read_sites
from src.utils.open_jobs import OpenJob
from tests.invented_sites import reader_for

_WRITTEN: Final = """# About the file.

[town-jobs]
name = "Town Jobs"
url = "https://town.example"
countries = "FR"
checked = "2020-01-01: 3 jobs"
way = "data"
newest = "/api"
job.title = "name"
job.url = "/jobs/{id}"

[gone-jobs]
name = "Gone Jobs"
url = "https://gone.example"
countries = "FR"
way = "data"
newest = "/api"
job.title = "name"
job.url = "/jobs/{id}"
"""


class CheckTest(unittest.TestCase):
    """What the script says and writes."""

    def _run(self, *arguments: str) -> tuple[int, str, dict[str, Any]]:
        """The result of the script for the invented sites, what it says, and the file."""
        sites, specs = read_sites(_WRITTEN)
        answers = {"https://town.example/api": [{"name": "Cook", "id": 1}]}
        with tempfile.TemporaryDirectory() as folder, contextlib.ExitStack() as stack:
            file = Path(folder) / "sites.toml"
            file.write_text(_WRITTEN, encoding="utf-8")
            script = patch.multiple("scripts.check_job_sites", JOB_SITES=sites, SITES_FILE=file)
            stack.enter_context(script)
            reading = patch.multiple("src.utils.many_employers", JOB_SITES=sites, _SPECS=specs)
            stack.enter_context(reading)
            said = stack.enter_context(contextlib.redirect_stdout(io.StringIO()))
            result = main(arguments, reader_for(answers))
            return result, said.getvalue(), tomllib.loads(file.read_text(encoding="utf-8"))

    def test_every_site(self) -> None:
        """One that cannot be read is a problem, and nothing is written without being asked."""
        result, said, held = self._run()
        self.assertEqual(result, 1)
        self.assertIn("Town Jobs: 1 jobs, 1 places, 0 days, 0 texts", said)
        self.assertIn("Gone Jobs: !", said)
        self.assertEqual(held, tomllib.loads(_WRITTEN))

    def test_writing_the_numbers(self) -> None:
        """Only of the sites that are named, and only what was found."""
        result, said, held = self._run("--write", "town-jobs")
        self.assertEqual((result, said.count("\n")), (0, 1))
        numbers = f"{local_now().date()}: 1 jobs, 1 places, 0 days, 0 texts"
        self.assertEqual(held["town-jobs"]["checked"], numbers)
        self.assertNotIn("checked", held["gone-jobs"])
        self.assertNotIn("checked", self._run("--write")[2]["gone-jobs"])

    def test_what_is_beside_the_numbers_stays(self) -> None:
        """Also in the last entry of the file."""
        written = with_numbers(_WRITTEN, {"gone-jobs": "5 jobs", "town-jobs": "4 jobs"})
        day = local_now().date()
        expected = _WRITTEN.replace("2020-01-01: 3 jobs", f"{day}: 4 jobs")
        start, _, end = expected.rpartition('countries = "FR"\n')
        self.assertEqual(written, f'{start}countries = "FR"\nchecked = "{day}: 5 jobs"\n{end}')

    def test_what_the_jobs_say(self) -> None:
        """In numbers, or that there are none."""
        jobs = [OpenJob("Cook", "https://a.example", closes_at="2026-01-01", text="You cook.")]
        self.assertEqual(described(jobs), "1 jobs, 0 places, 1 days, 1 texts")
        self.assertEqual(described([]), "0 jobs")


if __name__ == "__main__":
    unittest.main()
