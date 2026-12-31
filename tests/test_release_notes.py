"""Tests for extracting GitHub release notes from CHANGELOG.md."""

from __future__ import annotations

import contextlib
import io
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from scripts.release_notes import DEFAULT_CHANGELOG, main, release_notes

ROOT = Path(__file__).resolve().parent.parent


class ReleaseNotesTest(unittest.TestCase):
    """Extracting a version's section from CHANGELOG.md for GitHub Releases."""

    def test_extracts_top_middle_and_last_sections_without_title_or_day(self) -> None:
        """Each real changelog entry prints cleanly without its heading or date line."""
        changelog = DEFAULT_CHANGELOG.read_text(encoding="utf-8")

        latest = release_notes(changelog, "v3.2.0")
        self.assertTrue(latest.startswith("### Added"))
        self.assertNotIn("## v3.2.0", latest)
        self.assertNotIn("December 30, 2026", latest)
        self.assertNotIn("## v3.1.0", latest)
        self.assertIn("### Known limits", latest)

        major = release_notes(changelog, "v3.0.0")
        self.assertTrue(major.startswith("**Before you update:**"))
        self.assertNotIn("December 28, 2026", major)
        self.assertIn(
            "[The details](https://github.com/PLLima/career-architect/blob/v3.0.0/"
            "docs/install.md#before-you-update-to-v300)",
            major,
        )
        self.assertNotIn("(docs/", major)

        first = release_notes(changelog, "v1.0.0")
        self.assertTrue(first.startswith("The first release:"))
        self.assertIn("Export to a folder", first)

    def test_rewrites_docs_links_with_custom_repo_and_ref_and_keeps_external_links(self) -> None:
        """Relative docs/ and ./docs/ links become full GitHub URLs; external links stay intact."""
        sample = (
            "## v9.0.0\n\n"
            "2027-01-15\n\n"
            "Read [install](docs/install.md#step) and [guide](./docs/guide/job-digest.md).\n"
            "See also [SemVer](https://semver.org).\n"
        )
        notes = release_notes(sample, "v9.0.0", repo="org/app", ref="abc123")
        self.assertEqual(
            notes,
            "Read [install](https://github.com/org/app/blob/abc123/docs/install.md#step) "
            "and [guide](https://github.com/org/app/blob/abc123/docs/guide/job-digest.md).\n"
            "See also [SemVer](https://semver.org).",
        )

    def test_refuses_missing_partial_or_empty_sections(self) -> None:
        """Missing, prefix-only, or empty sections raise ValueError."""
        changelog = DEFAULT_CHANGELOG.read_text(encoding="utf-8")
        for missing in ("v9.9.9", "v3.2", "v3.2.0-rc1"):
            with self.subTest(tag=missing), self.assertRaisesRegex(ValueError, "No changelog"):
                release_notes(changelog, missing)

        empty = "## v4.0.0\n\nJanuary 1, 2027\n\n## v3.2.0\n\nDecember 30, 2026\n\n- Something.\n"
        with self.assertRaisesRegex(ValueError, "empty"):
            release_notes(empty, "v4.0.0")

    def test_cli_outputs_notes_and_fails_cleanly_when_missing(self) -> None:
        """Both in-process main() and direct python3 invocation work without dependencies."""
        out, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            code = main(["v3.0.0", "--ref", "deadbeef"])
        self.assertEqual(code, 0)
        self.assertEqual(err.getvalue(), "")
        self.assertIn("blob/deadbeef/docs/install.md#before-you-update-to-v300", out.getvalue())

        out, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            code = main(["v9.9.9"])
        self.assertEqual(code, 1)
        self.assertIn("v9.9.9", err.getvalue())

        with tempfile.TemporaryDirectory() as folder:
            out, err = io.StringIO(), io.StringIO()
            with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
                code = main(["v3.0.0", "--changelog", str(Path(folder) / "missing.md")])
            self.assertEqual(code, 1)
            self.assertIn("error:", err.getvalue())

        proc = subprocess.run(
            [sys.executable, str(ROOT / "scripts" / "release_notes.py"), "v3.1.0"],
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertTrue(proc.stdout.startswith("### Added"))

    def test_release_workflow_uses_script_before_building(self) -> None:
        """The release workflow extracts changelog notes before creating the draft or building."""
        workflow = (ROOT / ".github" / "workflows" / "release.yml").read_text(encoding="utf-8")
        script_pos = workflow.index('python3 scripts/release_notes.py "$TAG"')
        create_pos = workflow.index('--method POST')
        self.assertLess(script_pos, create_pos)
        self.assertIn("CHANGELOG.md", workflow)
        self.assertIn("docs/install.md", workflow)
        self.assertIn("needs: create-release", workflow)


if __name__ == "__main__":
    unittest.main()
