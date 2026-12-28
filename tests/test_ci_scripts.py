"""
Unit tests for CI badge generation (`scripts/generate_badges.py`),
Markdown Job Summary formatting (`scripts/ci_summary.py`), the Vite
post-build circular chunk import guard (`frontend/scripts/verify-bundle.mjs`),
the results of the checks in a real browser (`frontend/scripts/check-results.mjs`),
and the package installer of the workflows (`.github/scripts/apt-install.sh`).
"""

import argparse
import io
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from typing import Any
from unittest.mock import patch

from scripts.ci_summary import build_markdown_summary
from scripts.ci_summary import main as ci_summary_main
from scripts.generate_badges import (
    StackMetrics,
    add_report_path_arguments,
    build_badge_payloads,
    coverage_color,
    generate_badges,
    load_json_dict,
)
from scripts.generate_badges import main as generate_badges_main
from scripts.parse_rust_tests import main as parse_rust_main
from scripts.parse_rust_tests import parse_cargo_test_output
from scripts.run_python_tests import run_suite

ROOT = Path(__file__).resolve().parent.parent
APT_INSTALL = ROOT / ".github" / "scripts" / "apt-install.sh"


@unittest.skipUnless(sys.platform == "linux", "The script runs on Ubuntu runners only.")
class TestAptInstall(unittest.TestCase):
    """
    Installing the packages held the CI run of v2.1.0 for 18 minutes, until it was
    canceled by hand; the step takes about 80 seconds.
    """

    def _run(self, *packages: str, stalls: int = 0) -> tuple[int, list[str]]:
        """Run the script with a stand-in `apt-get` whose first downloads never end."""
        with tempfile.TemporaryDirectory() as folder:
            tools = Path(folder)
            calls = tools / "calls.log"
            commands = {
                "sudo": 'exec "$@"',
                # The real `timeout`, with a limit of a fraction of a second.
                "timeout": f'shift 2; exec {shutil.which("timeout")} 0.2 "$@"',
                "sleep": "exit 0",
                "apt-get": (
                    f'echo "$*" >> {calls}\n'
                    'case "$*" in *--download-only*) ;; *) exit 0 ;; esac\n'
                    f'[ "$(grep -c -e --download-only {calls})" -gt {stalls} ] || '
                    f'exec {shutil.which("sleep")} 30'
                ),
            }
            for name, body in commands.items():
                command = tools / name
                command.write_text(f"#!/bin/sh\n{body}\n", encoding="utf-8")
                command.chmod(0o755)
            result = subprocess.run(
                ["bash", str(APT_INSTALL), *packages],
                env={**os.environ, "PATH": f"{tools}:{os.environ['PATH']}"},
                capture_output=True,
                timeout=20,
                check=False,
            )
            lines = calls.read_text(encoding="utf-8").splitlines() if calls.exists() else []
            return result.returncode, lines

    def test_a_stalled_download_is_stopped_and_tried_again(self) -> None:
        """The index and the packages are asked for again, then installed once."""
        options = "install -y --no-install-recommends"
        download = ["update", f"{options} --download-only lmodern patchelf"]
        install = [f"{options} lmodern patchelf"]
        for stalls in (0, 2):
            with self.subTest(stalls=stalls):
                code, calls = self._run("lmodern", "patchelf", stalls=stalls)
                self.assertEqual(code, 0)
                self.assertEqual(calls, download * (stalls + 1) + install)

    def test_it_gives_up_after_three_attempts_without_installing(self) -> None:
        """A mirror that stays down fails the step in minutes."""
        code, calls = self._run("lmodern", stalls=3)
        self.assertEqual(code, 1)
        self.assertEqual(sum("--download-only" in call for call in calls), 3)
        self.assertIn("--download-only", calls[-1])

    def test_it_needs_a_package(self) -> None:
        """An empty list is a mistake in the workflow."""
        self.assertEqual(self._run(), (2, []))

    def test_every_workflow_installs_through_it_within_a_time_limit(self) -> None:
        """No workflow calls apt-get by itself."""
        for name in ("ci.yml", "installers.yml", "release.yml"):
            with self.subTest(workflow=name):
                text = (ROOT / ".github" / "workflows" / name).read_text(encoding="utf-8")
                self.assertNotIn("apt-get", text)
                self.assertRegex(
                    text,
                    r"timeout-minutes: 15\n\s+run: (?:\|\n\s+)?"
                    r"bash \.github/scripts/apt-install\.sh ",
                )


# One skipped test on purpose: it is no reason to call the totals incomplete.
_ALL_PASSED: dict[str, Any] = {
    "python_tests": {"total": 11, "passed": 10, "failed": 0, "errors": 0, "skipped": 1},
    "python_coverage": None,
    "frontend_tests": {"numTotalTests": 5, "numPassedTests": 5, "numFailedTests": 0},
    "frontend_coverage": None,
    "rust_tests": {"total": 3, "passed": 3, "failed": 0},
    "app_tests": {"total": 2, "passed": 2, "failed": 0, "tests": []},
    "layout_tests": {"total": 1, "passed": 1, "failed": 0, "tests": []},
}


def _missing_reports(folder: Path) -> list[str]:
    """Options that lead to no report at all, whatever an earlier check left in the project."""
    names = ("python-tests", "python-coverage", "frontend-tests", "frontend-coverage",
             "rust-tests", "app-tests", "layout-tests")
    return [part for name in names for part in (f"--{name}", str(folder / "missing.json"))]


class TestBrowserResults(unittest.TestCase):
    """
    The badge counted three stacks only: the 132 manual tests a program does and the check of
    every window size never ran in CI, and a stack without a report was left out in silence.
    """

    def _badge(self, reports: dict[str, Any]) -> tuple[str, str]:
        """The words and the color of the tests badge for these reports."""
        with tempfile.TemporaryDirectory() as folder:
            paths: dict[str, Any] = {}
            for name, report in reports.items():
                paths[name] = Path(folder) / f"{name}.json"
                if report is not None:
                    paths[name].write_text(json.dumps(report), encoding="utf-8")
            badge, _ = generate_badges(**paths, output_dir=Path(folder) / "badges")
        return badge["message"], badge["color"]

    def _written_by_a_check(self, tests: list[dict[str, Any]]) -> dict[str, Any]:
        """What `check:app` and `check:layout` write with `--output`."""
        script = ROOT / "frontend" / "scripts" / "check-results.mjs"
        with tempfile.TemporaryDirectory() as folder:
            file = Path(folder) / "new" / "results.json"
            program = (
                f"import {{ readArguments, writeResults }} from {json.dumps(script.as_uri())};"
                "const { words, output } = readArguments();"
                f"writeResults(output, {json.dumps(tests)});"
                "console.log(JSON.stringify(words));"
            )
            done = subprocess.run(
                [
                    *("node", "--input-type=module", "-e", program, "--"),
                    *("the check", "TRK-3,PUB", "--output", str(file)),
                ],
                capture_output=True,
                text=True,
                check=True,
            )
            self.assertEqual(json.loads(done.stdout), ["TRK-3,PUB"])
            results = load_json_dict(file)
        assert results is not None
        return results

    def test_a_failed_browser_test_turns_the_badge_red_and_is_named(self) -> None:
        """From the file the check writes to the badge and the summary."""
        report = self._written_by_a_check(
            [
                {"name": "TRK-3", "problems": ["The title: expected A, found B"]},
                {"name": "PUB-1", "problems": []},
                {"name": "PUB-5", "problems": []},
            ]
        )
        self.assertEqual((report["total"], report["passed"], report["failed"]), (3, 2, 1))
        for name in ("app_tests", "layout_tests"):
            with self.subTest(report=name):
                reports = {**_ALL_PASSED, name: report}
                message, color = self._badge(reports)
                self.assertRegex(message, r"^\d+ passed, 1 failed$")
                self.assertEqual(color, "red")
                summary = build_markdown_summary(**reports)
                self.assertIn("❌ **Failed in the browser:** `TRK-3`.", summary)
                self.assertRegex(summary, r"\*\*Total\*\* \| ❌ Failed")

    def test_a_missing_report_is_never_left_out_in_silence(self) -> None:
        """Fewer tests than there are do not look like all of them."""
        self.assertEqual(self._badge(_ALL_PASSED), ("21 passed", "brightgreen"))
        self.assertNotIn("incomplete", build_markdown_summary(**_ALL_PASSED))
        for name, stack in {
            "python_tests": "Python",
            "frontend_tests": "Frontend",
            "rust_tests": "Desktop Shell",
            "app_tests": "Manual Tests by a Program",
            "layout_tests": "Views at Every Window Size",
        }.items():
            for report in (None, {"total": 0, "passed": 0, "failed": 0}):
                with self.subTest(missing=name, report=report):
                    reports = {**_ALL_PASSED, name: report}
                    message, color = self._badge(reports)
                    self.assertRegex(message, r"^\d+ passed, incomplete$")
                    self.assertEqual(color, "orange")
                    summary = build_markdown_summary(**reports)
                    self.assertRegex(summary, rf"No results arrived from: {stack} ")
                    self.assertRegex(summary, rf"\| \*\*{stack} .*\| ⚠️ No results \| 0 \| 0 \|")
                    self.assertRegex(summary, r"\*\*Total\*\* \| ⚠️ Incomplete")

    def test_the_workflow_hands_over_every_report_that_is_counted(self) -> None:
        """A renamed file or job would make the badge incomplete."""
        workflow = (ROOT / ".github" / "workflows" / "ci.yml").read_text(encoding="utf-8")
        parser = argparse.ArgumentParser()
        add_report_path_arguments(parser)
        for name, path in vars(parser.parse_args([])).items():
            with self.subTest(report=name):
                self.assertIn(path.removesuffix("coverage-summary.json"), workflow)
        self.assertIn("needs: [quality, browser]", workflow)
        self.assertIn("needs: report", workflow)
        uploaded = set(re.findall(r"^          name: (\S+)$", workflow, re.MULTILINE))
        self.assertLessEqual(
            set(re.findall(r"^          pattern: (\S+)$", workflow, re.MULTILINE)), uploaded
        )
        checks = (ROOT / "frontend" / "scripts" / "check-app.mjs").read_text(encoding="utf-8")
        self.assertIn("join(tmpdir(), 'career-architect-check')", checks)
        self.assertIn("path: /tmp/career-architect-check/", workflow)


class TestCiMonitoringScripts(unittest.TestCase):
    """Test cases for Shields.io badge payloads, Job Summary, and chunk cycle verifier."""

    def test_coverage_color_and_combined_badge_payloads(self) -> None:
        """Verify color thresholds and multi-stack test/coverage aggregation."""
        self.assertEqual(coverage_color(91.2), "brightgreen")
        self.assertEqual(coverage_color(78.0), "green")
        self.assertEqual(coverage_color(64.5), "yellow")
        self.assertEqual(coverage_color(42.0), "red")

        tests_ok, cov_ok = build_badge_payloads(
            [
                StackMetrics(passed=148, failed=0, total=148, covered_lines=850, total_lines=1000),
                StackMetrics(passed=56, failed=0, total=56, covered_lines=450, total_lines=500),
                StackMetrics(passed=7, failed=0, total=7),
            ]
        )
        self.assertEqual(tests_ok["message"], "211 passed")
        self.assertEqual(tests_ok["color"], "brightgreen")
        self.assertEqual(cov_ok["message"], "86.7%")
        self.assertEqual(cov_ok["color"], "brightgreen")

        tests_fail, _ = build_badge_payloads(
            [StackMetrics(passed=10, failed=2, total=12)]
        )
        self.assertEqual(tests_fail["message"], "10 passed, 2 failed")
        self.assertEqual(tests_fail["color"], "red")

    def test_generate_badges_and_markdown_summary_from_json_artifacts(self) -> None:
        """Verify JSON files produce valid Shields.io badges and Markdown Job Summary."""
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            py_tests = root / "python-tests.json"
            py_cov = root / "python-coverage.json"
            fe_tests = root / "frontend-results.json"
            fe_cov = root / "coverage-summary.json"
            rs_tests = root / "rust-tests.json"
            app_tests = root / "app-tests.json"
            layout_tests = root / "layout-tests.json"
            out_dir = root / "badges"

            py_tests.write_text(
                json.dumps(
                    {
                        "total": 100,
                        "passed": 100,
                        "failed": 0,
                        "errors": 0,
                        "suites": [
                            {
                                "suite": "test_api",
                                "passed": 100,
                                "failed": 0,
                                "errors": 0,
                                "duration_seconds": 1.25,
                            }
                        ],
                    }
                ),
                encoding="utf-8",
            )
            py_cov.write_text(
                json.dumps(
                    {
                        "totals": {"covered_lines": 80, "num_statements": 100},
                        "files": {
                            "src/config.py": {
                                "summary": {
                                    "covered_lines": 80,
                                    "num_statements": 100,
                                    "percent_covered": 80.0,
                                }
                            }
                        },
                    }
                ),
                encoding="utf-8",
            )
            fe_tests.write_text(
                json.dumps({"numTotalTests": 50, "numPassedTests": 50, "numFailedTests": 0}),
                encoding="utf-8",
            )
            fe_cov.write_text(
                json.dumps(
                    {
                        "total": {"lines": {"covered": 90, "total": 100, "pct": 90.0}},
                        "/repo/frontend/src/App.tsx": {
                            "lines": {"covered": 90, "total": 100, "pct": 90.0}
                        },
                    }
                ),
                encoding="utf-8",
            )
            rs_tests.write_text(
                json.dumps({"total": 7, "passed": 7, "failed": 0}),
                encoding="utf-8",
            )
            for path, name in ((app_tests, "TRK-3"), (layout_tests, "result")):
                path.write_text(
                    json.dumps(
                        {
                            "total": 1,
                            "passed": 1,
                            "failed": 0,
                            "tests": [{"name": name, "problems": []}],
                        }
                    ),
                    encoding="utf-8",
                )

            tests_badge, cov_badge = generate_badges(
                python_tests=py_tests,
                python_coverage=py_cov,
                frontend_tests=fe_tests,
                frontend_coverage=fe_cov,
                rust_tests=rs_tests,
                app_tests=app_tests,
                layout_tests=layout_tests,
                output_dir=out_dir,
            )
            self.assertEqual(tests_badge["message"], "159 passed")
            self.assertEqual(cov_badge["message"], "85.0%")
            self.assertTrue((out_dir / "tests.json").exists())
            self.assertTrue((out_dir / "coverage.json").exists())

            summary = build_markdown_summary(
                python_tests=json.loads(py_tests.read_text(encoding="utf-8")),
                python_coverage=json.loads(py_cov.read_text(encoding="utf-8")),
                frontend_tests=json.loads(fe_tests.read_text(encoding="utf-8")),
                frontend_coverage=json.loads(fe_cov.read_text(encoding="utf-8")),
                rust_tests=json.loads(rs_tests.read_text(encoding="utf-8")),
                app_tests=json.loads(app_tests.read_text(encoding="utf-8")),
                layout_tests=json.loads(layout_tests.read_text(encoding="utf-8")),
            )
            self.assertIn("159 passed", summary)
            self.assertIn(
                "| **Manual Tests by a Program (`check:app`)** | ✅ Passed | 1 | 0 | — |", summary
            )
            self.assertIn("| **Total** | ✅ Passed | **159** | **0** | **85.0%** |", summary)
            self.assertNotIn("incomplete", summary)
            self.assertIn("85.0%", summary)
            self.assertIn("`src/config.py`", summary)
            self.assertIn("`frontend/src/App.tsx`", summary)

    def test_verify_bundle_detects_circular_chunk_imports_and_passes_clean_graph(
        self,
    ) -> None:
        """Verify verify-bundle.mjs catches circular chunk imports cleanly."""
        script = Path(__file__).resolve().parents[1].joinpath(
            "frontend", "scripts", "verify-bundle.mjs"
        )
        with tempfile.TemporaryDirectory() as tmp:
            clean_dir = Path(tmp) / "clean"
            clean_dir.mkdir()
            (clean_dir / "vendor.js").write_text("export const x = 1;", encoding="utf-8")
            (clean_dir / "index.js").write_text(
                "import {x} from './vendor.js'; console.log(x);", encoding="utf-8"
            )

            cyclic_dir = Path(tmp) / "cyclic"
            cyclic_dir.mkdir()
            (cyclic_dir / "a.js").write_text(
                "import {b} from './b.js'; export const a = b;", encoding="utf-8"
            )
            (cyclic_dir / "b.js").write_text(
                "import {a} from './a.js'; export const b = a;", encoding="utf-8"
            )

            probe = (
                f"import {{ verifyDistAssets }} from {json.dumps(script.as_uri())};"
                f"const ok = verifyDistAssets({json.dumps(str(clean_dir))});"
                f"const bad = verifyDistAssets({json.dumps(str(cyclic_dir))});"
                "console.log(JSON.stringify("
                "{okCycles: ok.cycles.length, badCycles: bad.cycles.length}));"
            )
            proc = subprocess.run(
                ["node", "--input-type=module", "-e", probe],
                capture_output=True,
                text=True,
                check=True,
            )
            parsed = json.loads(proc.stdout.strip())
            self.assertEqual(parsed["okCycles"], 0)
            self.assertGreaterEqual(parsed["badCycles"], 1)

    def test_parse_cargo_test_output_sums_multiple_test_binaries(self) -> None:
        """Verify parse_rust_tests sums passed/failed/ignored counts across binaries."""
        sample = (
            "running 7 tests\n"
            "test result: ok. 7 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out\n"
            "running 2 tests\n"
            "test result: FAILED. 1 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out\n"
        )
        parsed = parse_cargo_test_output(sample)
        self.assertEqual(parsed["passed"], 8)
        self.assertEqual(parsed["failed"], 1)
        self.assertEqual(parsed["total"], 9)
        self.assertFalse(parsed["success"])

    def test_ci_script_clis_and_edge_branches(self) -> None:
        """Verify CLI entrypoints and empty/malformed artifact handling across CI scripts."""
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            bad_json = root / "bad.json"
            bad_json.write_text("{not valid json", encoding="utf-8")
            list_json = root / "list.json"
            list_json.write_text("[1, 2]", encoding="utf-8")

            self.assertIsNone(load_json_dict(None))
            self.assertIsNone(load_json_dict(root / "missing.json"))
            self.assertIsNone(load_json_dict(bad_json))
            self.assertIsNone(load_json_dict(list_json))

            empty_tests, empty_cov = build_badge_payloads([])
            self.assertEqual(empty_tests["message"], "no results")
            self.assertEqual(empty_cov["message"], "n/a")

            empty_summary = build_markdown_summary(
                python_tests=None,
                python_coverage=None,
                frontend_tests=None,
                frontend_coverage={"total": {}, "bad_entry": "not-a-dict"},
                rust_tests=None,
                app_tests=None,
                layout_tests=None,
            )
            self.assertIn("| **Total** | ⚠️ No results |", empty_summary)
            self.assertIn("—", empty_summary)

            # generate_badges CLI
            out_badges = root / "out_badges"
            with (
                patch(
                    "sys.argv",
                    [
                        "generate_badges.py",
                        *_missing_reports(root),
                        "--output-dir",
                        str(out_badges),
                    ],
                ),
                patch("sys.stdout", new=io.StringIO()),
            ):
                self.assertEqual(generate_badges_main(), 0)
            self.assertTrue((out_badges / "tests.json").exists())

            # ci_summary CLI
            stdout_buf = io.StringIO()
            with (
                patch(
                    "sys.argv",
                    [
                        "ci_summary.py",
                        *_missing_reports(root),
                    ],
                ),
                patch("sys.stdout", new=stdout_buf),
            ):
                self.assertEqual(ci_summary_main(), 0)
            self.assertIn("CI Quality & Test Report", stdout_buf.getvalue())

            # parse_rust_tests CLI (from --input file and stdin)
            rust_log = root / "cargo.log"
            rust_log.write_text(
                "test result: ok. 5 passed; 0 failed; 1 ignored;\n", encoding="utf-8"
            )
            rust_out = root / "rust.json"
            with patch(
                "sys.argv",
                ["parse_rust_tests.py", "--input", str(rust_log), "--output", str(rust_out)],
            ):
                self.assertEqual(parse_rust_main(), 0)
            self.assertEqual(json.loads(rust_out.read_text(encoding="utf-8"))["passed"], 5)

            with (
                patch("sys.argv", ["parse_rust_tests.py", "--output", str(rust_out)]),
                patch(
                    "sys.stdin",
                    new=io.StringIO("test result: ok. 3 passed; 0 failed; 0 ignored;\n"),
                ),
            ):
                self.assertEqual(parse_rust_main(), 0)
            self.assertEqual(json.loads(rust_out.read_text(encoding="utf-8"))["passed"], 3)

            # run_python_tests runner covering pass, fail, error, and skip tracking
            mini_tests = root / "mini_tests"
            mini_tests.mkdir()
            (mini_tests / "test_mini.py").write_text(
                "import unittest\n"
                "class T(unittest.TestCase):\n"
                "    def test_ok(self): self.assertTrue(True)\n"
                "    def test_fail(self): self.assertTrue(False)\n"
                "    def test_err(self): raise RuntimeError('boom')\n"
                "    @unittest.skip('skip me')\n"
                "    def test_skip(self): pass\n",
                encoding="utf-8",
            )
            py_report = root / "py-report.json"
            with patch("sys.stderr", new=io.StringIO()):
                rc = run_suite(str(mini_tests), py_report)
            self.assertEqual(rc, 1)
            parsed_py = json.loads(py_report.read_text(encoding="utf-8"))
            self.assertEqual(parsed_py["passed"], 1)
            self.assertEqual(parsed_py["failed"], 1)
            self.assertEqual(parsed_py["errors"], 1)
            self.assertEqual(parsed_py["skipped"], 1)

    def test_generate_badges_min_coverage_gate(self) -> None:
        """Verify --min-coverage enforces the combined coverage benchmark."""
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            py_cov = root / "py-cov.json"
            py_cov.write_text(
                json.dumps({"totals": {"covered_lines": 96, "num_statements": 100}}),
                encoding="utf-8",
            )
            out_dir = root / "badges"
            base_args = [
                "generate_badges.py",
                *_missing_reports(root),
                "--output-dir",
                str(out_dir),
            ]
            with_coverage = [*base_args, "--python-coverage", str(py_cov)]
            with (
                patch("sys.argv", [*with_coverage, "--min-coverage", "95"]),
                patch("sys.stdout", new=io.StringIO()),
            ):
                self.assertEqual(generate_badges_main(), 0)

            with (
                patch("sys.argv", [*with_coverage, "--min-coverage", "97"]),
                patch("sys.stdout", new=io.StringIO()),
            ):
                self.assertEqual(generate_badges_main(), 1)

            with (
                patch("sys.argv", [*base_args, "--min-coverage", "95"]),
                patch("sys.stdout", new=io.StringIO()),
            ):
                self.assertEqual(generate_badges_main(), 1)


if __name__ == "__main__":
    unittest.main()
