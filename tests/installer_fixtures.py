"""What the tests of the installer check share."""

from __future__ import annotations

import tempfile
import unittest
from collections.abc import Sequence
from pathlib import Path


class FolderTest(unittest.TestCase):
    """Every test has a folder of its own."""

    def setUp(self) -> None:
        folder = tempfile.TemporaryDirectory()  # pylint: disable=consider-using-with
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)

    def write(self, name: str, text: str = "") -> Path:
        """A file in the folder."""
        file = self.folder / name
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text(text, encoding="utf-8")
        return file


class Commands:
    """Remembers what a system was asked to run, and answers with what a test gives it."""

    def __init__(self, *answers: str) -> None:
        self.asked: list[list[str]] = []
        self.answers = list(answers)

    def __call__(self, command: Sequence[str]) -> str:
        self.asked.append(list(command))
        return self.answers.pop(0) if self.answers else ""
