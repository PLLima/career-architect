"""Guards that the linters read all Python code, because one of them skips folders quietly."""

import subprocess
import unittest
from pathlib import Path, PurePosixPath

ROOT = Path(__file__).resolve().parent.parent
# The folders that every linter and type checker is started with.
CHECKED = ("src", "tests", "scripts")


class PythonPackagesTest(unittest.TestCase):
    """Pylint once left out four of the five folders of `src`, and gave the code full marks."""

    def test_every_folder_with_python_code_is_a_package(self) -> None:
        """Pylint does not go into a folder without `__init__.py`, and does not say so."""
        folders = {
            parent
            for name in CHECKED
            for path in (ROOT / name).rglob("*.py")
            for parent in path.relative_to(ROOT).parents
            if parent.parts
        }
        self.assertIn(Path("src/utils"), folders)
        missing = [str(path) for path in folders if not (ROOT / path / "__init__.py").is_file()]
        self.assertEqual(sorted(missing), [], "Add an `__init__.py` to these folders.")

    @unittest.skipUnless((ROOT / ".git").exists(), "needs the Git repository")
    def test_no_python_code_is_outside_the_checked_folders(self) -> None:
        """A new folder next to them is added to the commands of every check first."""
        files = subprocess.run(
            ["git", "ls-files", "*.py"],
            cwd=ROOT, capture_output=True, text=True, encoding="utf-8", check=True,
        ).stdout.splitlines()  # fmt: skip
        self.assertIn("src/config.py", files)
        outside = [name for name in files if PurePosixPath(name).parts[0] not in CHECKED]
        self.assertEqual(outside, [])

    def test_the_checks_name_these_folders(self) -> None:
        """In CI and in the commands for developers."""
        for name in (".github/workflows/ci.yml", "docs/development.md"):
            text = (ROOT / name).read_text(encoding="utf-8")
            for tool in ("ruff check", "flake8", "pylint", "mypy"):
                with self.subTest(name=name, tool=tool):
                    self.assertIn(f"{tool} {' '.join(CHECKED)}", text)


if __name__ == "__main__":
    unittest.main()
