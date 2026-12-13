"""
Run Python unittest discovery with structured JSON summary output for CI
badges and GitHub Actions Job Summaries.
"""

from __future__ import annotations

import argparse
import json
import sys
import time
import unittest
from pathlib import Path
from typing import Any


class _SuiteTrackingResult(unittest.TextTestResult):
    """Collect per-module pass/fail/error/skip counts and timings during unittest runs."""

    def __init__(self, *args: Any, **kwargs: Any) -> None:
        super().__init__(*args, **kwargs)
        self._test_started: dict[str, float] = {}
        self.suites: dict[str, dict[str, Any]] = {}

    def _suite_bucket(self, test: unittest.TestCase) -> dict[str, Any]:
        module = test.__class__.__module__
        if module not in self.suites:
            self.suites[module] = {
                "suite": module,
                "passed": 0,
                "failed": 0,
                "errors": 0,
                "skipped": 0,
                "duration_seconds": 0.0,
            }
        return self.suites[module]

    def startTest(self, test: unittest.TestCase) -> None:
        self._test_started[test.id()] = time.perf_counter()
        super().startTest(test)

    def _record_elapsed(self, test: unittest.TestCase) -> None:
        started = self._test_started.pop(test.id(), None)
        if started is not None:
            self._suite_bucket(test)["duration_seconds"] += (
                time.perf_counter() - started
            )

    def addSuccess(self, test: unittest.TestCase) -> None:
        self._record_elapsed(test)
        self._suite_bucket(test)["passed"] += 1
        super().addSuccess(test)

    def addFailure(self, test: unittest.TestCase, err: Any) -> None:
        self._record_elapsed(test)
        self._suite_bucket(test)["failed"] += 1
        super().addFailure(test, err)

    def addError(self, test: unittest.TestCase, err: Any) -> None:
        self._record_elapsed(test)
        self._suite_bucket(test)["errors"] += 1
        super().addError(test, err)

    def addSkip(self, test: unittest.TestCase, reason: str) -> None:
        self._record_elapsed(test)
        self._suite_bucket(test)["skipped"] += 1
        super().addSkip(test, reason)


def run_suite(start_dir: str, output_path: Path) -> int:
    """Discover and execute tests in `start_dir`, writing a JSON report to `output_path`."""
    loader = unittest.TestLoader()
    suite = loader.discover(start_dir=start_dir)
    started = time.perf_counter()
    runner = unittest.TextTestRunner(
        verbosity=1,
        resultclass=_SuiteTrackingResult,
    )
    result = runner.run(suite)
    duration = round(time.perf_counter() - started, 3)

    failed = len(result.failures)
    errors = len(result.errors)
    skipped = len(result.skipped)
    passed = max(0, result.testsRun - failed - errors - skipped)

    suite_rows: list[dict[str, Any]] = []
    if isinstance(result, _SuiteTrackingResult):
        for name in sorted(result.suites):
            row = dict(result.suites[name])
            row["duration_seconds"] = round(float(row["duration_seconds"]), 3)
            suite_rows.append(row)

    report = {
        "total": result.testsRun,
        "passed": passed,
        "failed": failed,
        "errors": errors,
        "skipped": skipped,
        "success": result.wasSuccessful(),
        "duration_seconds": duration,
        "suites": suite_rows,
    }
    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    return 0 if result.wasSuccessful() else 1


def main() -> int:
    """CLI entrypoint."""
    parser = argparse.ArgumentParser(
        description="Run unittest discovery and emit structured JSON metrics."
    )
    parser.add_argument("--start-dir", default="tests")
    parser.add_argument("--output", default="test-results/python-tests.json")
    args = parser.parse_args()
    return run_suite(args.start_dir, Path(args.output))


if __name__ == "__main__":
    sys.exit(main())
