"""Tests for the dates that people read, which follow the computer's time zone."""

import datetime
import os
import re
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch

from src.utils.local_time import local_now
from src.utils.pdf_compiler import PDFCompiler

SRC = Path(__file__).resolve().parent.parent / "src"


class TestLocalTime(unittest.TestCase):
    """
    A letter dated December 23, 2026 was saved in a file of December 22: it was
    written in Paris at 00:07, and file names used UTC.
    """

    @unittest.skipUnless(hasattr(time, "tzset"), "Windows sets its time zone elsewhere.")
    def test_it_follows_the_time_zone_of_the_computer(self) -> None:
        """Fourteen hours ahead of UTC on Kiritimati, whatever the season."""
        self.addCleanup(time.tzset)
        with patch.dict(os.environ, {"TZ": "Pacific/Kiritimati"}):
            time.tzset()
            self.assertEqual(local_now().utcoffset(), datetime.timedelta(hours=14))

    def test_a_document_is_named_after_the_local_date(self) -> None:
        """The file and the letter inside it show the same day."""
        after_midnight = datetime.datetime(
            2026, 12, 23, 0, 7, 44, tzinfo=datetime.timezone(datetime.timedelta(hours=1))
        )
        with (
            tempfile.TemporaryDirectory() as folder,
            patch("src.utils.pdf_compiler.local_now", return_value=after_midnight),
        ):
            PDFCompiler(output_dir=folder).compile(
                r"\documentclass{article}\begin{document}Hello\end{document}",
                document_type="cover_letter",
            )
            names = [path.name for path in Path(folder).rglob("*.tex")]
        self.assertEqual(len(names), 1)
        self.assertTrue(names[0].startswith("2026-12-23_00-07-44_"), names[0])

    def test_only_stored_records_use_utc(self) -> None:
        """Only `stored_now` and `generatedAt` are read by programs, the rest by people."""
        for path in set(SRC.rglob("*.py")) - {SRC / "utils" / "local_time.py"}:
            for line in path.read_text(encoding="utf-8").splitlines():
                if re.search(r"now\((?:datetime\.)?UTC\)", line):
                    self.assertIn('"generatedAt"', line, path.name)


if __name__ == "__main__":
    unittest.main()
