"""The app stopped halfway: no file half-written, no program left running."""

from __future__ import annotations

import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest.mock import patch

from src.utils import external_tools
from src.utils.external_tools import end_running_tools, run_tool
from src.utils.safe_files import write_file, write_new_file


class SafeFilesTest(unittest.TestCase):
    """A name always stands for a complete file."""

    def setUp(self) -> None:
        self.folder = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.folder)

    def _names(self) -> list[str]:
        return sorted(entry.name for entry in self.folder.iterdir())

    def test_a_replaced_file_is_the_old_one_until_the_new_one_is_complete(self) -> None:
        """An interruption while writing leaves the old content and no leftovers."""
        target = self.folder / "photo.jpg"
        write_file(target, b"old")
        with (
            patch("src.utils.safe_files.os.fsync", side_effect=OSError("disk full")),
            self.assertRaises(OSError),
        ):
            write_file(target, b"new")
        self.assertEqual(target.read_bytes(), b"old")
        write_file(str(target), b"new")
        self.assertEqual(target.read_bytes(), b"new")
        self.assertEqual(self._names(), ["photo.jpg"])

    def test_a_new_file_takes_the_first_free_name(self) -> None:
        """Names already in use are kept, and a full list of names writes nothing."""
        (self.folder / "cv.pdf").write_bytes(b"mine")
        saved = write_new_file(self.folder, iter(["cv.pdf", "cv (2).pdf"]), b"%PDF")
        self.assertEqual(saved, "cv (2).pdf")
        self.assertIsNone(write_new_file(self.folder, iter(["cv.pdf"]), b"%PDF"))
        self.assertIsNone(write_new_file(self.folder, iter([]), b"%PDF"))
        self.assertEqual((self.folder / "cv.pdf").read_bytes(), b"mine")
        self.assertEqual(self._names(), ["cv (2).pdf", "cv.pdf"])

    def test_a_drive_without_hard_links_works_too(self) -> None:
        """A USB stick: the free name is taken first, then filled whole."""
        (self.folder / "cv.pdf").write_bytes(b"mine")
        with patch("src.utils.safe_files.os.link", side_effect=PermissionError("no links")):
            saved = write_new_file(self.folder, iter(["cv.pdf", "cv (2).pdf"]), b"%PDF")
        self.assertEqual(saved, "cv (2).pdf")
        self.assertEqual((self.folder / "cv (2).pdf").read_bytes(), b"%PDF")
        self.assertEqual(self._names(), ["cv (2).pdf", "cv.pdf"])

    @unittest.skipIf(os.name == "nt", "Windows has no SIGKILL")
    def test_a_killed_process_leaves_the_old_file(self) -> None:
        """Killed before the new content is confirmed on the disk, for real."""
        target = self.folder / "cv.pdf"
        target.write_bytes(b"old")
        script = (
            "import os, signal\n"
            "from src.utils import safe_files\n"
            "safe_files.os.fsync = lambda _fd: os.kill(os.getpid(), signal.SIGKILL)\n"
            f"safe_files.write_file({str(target)!r}, b'new')\n"
        )
        killed = subprocess.run([sys.executable, "-c", script], check=False)
        self.assertLess(killed.returncode, 0)
        self.assertEqual(target.read_bytes(), b"old")


class ExternalToolsTest(unittest.TestCase):
    """TeX and Poppler never outlive the service that started them."""

    SLEEP = (sys.executable, "-c", "import time; time.sleep(60)")

    def test_a_program_gets_its_input_and_returns_what_it_printed(self) -> None:
        """Without `content`, a program finds no input at all."""
        echo = [sys.executable, "-c", "import sys; print(sys.stdin.read() or 'nothing')"]
        self.assertEqual(run_tool(echo, content=b"hi", timeout=30).stdout.strip(), b"hi")
        silent = run_tool(echo, timeout=30, encoding="utf-8")
        self.assertEqual((silent.returncode, silent.stdout.strip()), (0, "nothing"))

    def test_a_program_that_takes_too_long_is_ended(self) -> None:
        """The time limit ends the program, not only the wait for it."""
        started = time.monotonic()
        with self.assertRaises(subprocess.TimeoutExpired):
            run_tool(self.SLEEP, timeout=0.2)
        self.assertLess(time.monotonic() - started, 30)

    def test_running_programs_end_with_the_service(self) -> None:
        """What is still running when the service leaves is ended."""
        codes: list[int] = []
        worker = threading.Thread(
            target=lambda: codes.append(run_tool(self.SLEEP, timeout=60).returncode)
        )
        worker.start()
        while not external_tools._running:  # pylint: disable=protected-access
            time.sleep(0.01)
        end_running_tools()
        worker.join(timeout=30)
        self.assertNotEqual(codes, [0])
        self.assertEqual(len(codes), 1)


if __name__ == "__main__":
    unittest.main()
