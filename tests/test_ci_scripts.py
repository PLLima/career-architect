"""
Unit tests for CI badge generation (`scripts/generate_badges.py`),
Markdown Job Summary formatting (`scripts/ci_summary.py`), and the Vite
post-build circular chunk import guard (`frontend/scripts/verify-bundle.mjs`).
"""

import json
import subprocess
import tempfile
import unittest
from pathlib import Path

from scripts.ci_summary import build_markdown_summary
from scripts.generate_badges import (
    StackMetrics,
    build_badge_payloads,
    coverage_color,
    generate_badges,
)
from scripts.parse_rust_tests import parse_cargo_test_output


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


if __name__ == "__main__":
    unittest.main()
