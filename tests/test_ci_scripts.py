"""
Unit tests for CI badge generation (`scripts/generate_badges.py`),
Markdown Job Summary formatting (`scripts/ci_summary.py`), and the Vite
post-build circular chunk import guard (`frontend/scripts/verify-bundle.mjs`),
and the package installer of the workflows (`.github/scripts/apt-install.sh`).
"""

import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from scripts.ci_summary import build_markdown_summary
from scripts.ci_summary import main as ci_summary_main
from scripts.generate_badges import (
    StackMetrics,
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

    def test_both_workflows_install_through_it_within_a_time_limit(self) -> None:
        """No workflow calls apt-get by itself."""
        for name in ("ci.yml", "release.yml"):
            with self.subTest(workflow=name):
                text = (ROOT / ".github" / "workflows" / name).read_text(encoding="utf-8")
                self.assertNotIn("apt-get", text)
                self.assertRegex(
                    text,
                    r"timeout-minutes: 15\n\s+run: \|\n\s+bash \.github/scripts/apt-install\.sh ",
                )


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

            tests_badge, cov_badge = generate_badges(
                python_tests=py_tests,
                python_coverage=py_cov,
                frontend_tests=fe_tests,
                frontend_coverage=fe_cov,
                rust_tests=rs_tests,
                output_dir=out_dir,
            )
            self.assertEqual(tests_badge["message"], "157 passed")
            self.assertEqual(cov_badge["message"], "85.0%")
            self.assertTrue((out_dir / "tests.json").exists())
            self.assertTrue((out_dir / "coverage.json").exists())

            summary = build_markdown_summary(
                python_tests=json.loads(py_tests.read_text(encoding="utf-8")),
                python_coverage=json.loads(py_cov.read_text(encoding="utf-8")),
                frontend_tests=json.loads(fe_tests.read_text(encoding="utf-8")),
                frontend_coverage=json.loads(fe_cov.read_text(encoding="utf-8")),
                rust_tests=json.loads(rs_tests.read_text(encoding="utf-8")),
            )
            self.assertIn("157 passed", summary)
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
            )
            self.assertIn("⚪ Skipped", empty_summary)
            self.assertIn("—", empty_summary)

            # generate_badges CLI
            out_badges = root / "out_badges"
            with (
                patch(
                    "sys.argv",
                    [
                        "generate_badges.py",
                        "--python-tests",
                        str(root / "missing.json"),
                        "--python-coverage",
                        str(root / "missing.json"),
                        "--frontend-tests",
                        str(root / "missing.json"),
                        "--frontend-coverage",
                        str(root / "missing.json"),
                        "--rust-tests",
                        str(root / "missing.json"),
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
                        "--python-tests",
                        str(root / "missing.json"),
                        "--python-coverage",
                        str(root / "missing.json"),
                        "--frontend-tests",
                        str(root / "missing.json"),
                        "--frontend-coverage",
                        str(root / "missing.json"),
                        "--rust-tests",
                        str(root / "missing.json"),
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
                "--python-tests",
                str(root / "missing.json"),
                "--python-coverage",
                str(py_cov),
                "--frontend-tests",
                str(root / "missing.json"),
                "--frontend-coverage",
                str(root / "missing.json"),
                "--rust-tests",
                str(root / "missing.json"),
                "--output-dir",
                str(out_dir),
            ]
            with (
                patch("sys.argv", [*base_args, "--min-coverage", "95"]),
                patch("sys.stdout", new=io.StringIO()),
            ):
                self.assertEqual(generate_badges_main(), 0)

            with (
                patch("sys.argv", [*base_args, "--min-coverage", "97"]),
                patch("sys.stdout", new=io.StringIO()),
            ):
                self.assertEqual(generate_badges_main(), 1)

            na_args = [*base_args]
            na_args[4] = str(root / "missing.json")
            with (
                patch("sys.argv", [*na_args, "--min-coverage", "95"]),
                patch("sys.stdout", new=io.StringIO()),
            ):
                self.assertEqual(generate_badges_main(), 1)


if __name__ == "__main__":
    unittest.main()
