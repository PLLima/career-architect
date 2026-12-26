"""
Generate Shields.io endpoint JSON badges (`tests.json` and `coverage.json`)
combining the CI results of Python, Frontend (Vitest + V8), Rust (cargo test), and
the two checks in a real browser: the manual tests a program does (`check:app`) and
the views at every window size (`check:layout`).
"""

from __future__ import annotations

import argparse
import json
from dataclasses import dataclass
from pathlib import Path
from typing import Any


@dataclass(frozen=True)
class StackMetrics:
    """Normalized test and coverage totals for one stack."""

    passed: int = 0
    failed: int = 0
    total: int = 0
    covered_lines: int = 0
    total_lines: int = 0

    @property
    def is_missing(self) -> bool:
        """No stack is without tests, so its report did not arrive or is empty."""
        return self.total == 0


def load_json_dict(path: Path | None) -> dict[str, Any] | None:
    """Safely load a JSON object from disk, returning None if missing or invalid."""
    if path is None or not path.exists():
        return None
    try:
        parsed = json.loads(path.read_text(encoding="utf-8"))
        return parsed if isinstance(parsed, dict) else None
    except (OSError, json.JSONDecodeError):
        return None


def add_report_path_arguments(parser: argparse.ArgumentParser) -> None:
    """Register standard multi-stack CI report path CLI flags."""
    parser.add_argument("--python-tests", default="test-results/python-tests.json")
    parser.add_argument(
        "--python-coverage", default="test-results/python-coverage.json"
    )
    parser.add_argument(
        "--frontend-tests", default="test-results/frontend-results.json"
    )
    parser.add_argument(
        "--frontend-coverage", default="frontend/coverage/coverage-summary.json"
    )
    parser.add_argument("--rust-tests", default="test-results/rust-tests.json")
    parser.add_argument("--app-tests", default="test-results/app-tests.json")
    parser.add_argument("--layout-tests", default="test-results/layout-tests.json")


def parse_python_metrics(
    tests_data: dict[str, Any] | None,
    coverage_data: dict[str, Any] | None,
) -> StackMetrics:
    """Extract Python test counts and `coverage json` line coverage totals."""
    passed = int((tests_data or {}).get("passed", 0))
    failed = int((tests_data or {}).get("failed", 0)) + int(
        (tests_data or {}).get("errors", 0)
    )
    total = int((tests_data or {}).get("total", passed + failed))
    totals = (coverage_data or {}).get("totals", {})
    covered = int(totals.get("covered_lines", 0))
    num_lines = int(totals.get("num_statements", 0))
    return StackMetrics(
        passed=passed,
        failed=failed,
        total=total,
        covered_lines=covered,
        total_lines=num_lines,
    )


def parse_frontend_metrics(
    vitest_data: dict[str, Any] | None,
    coverage_summary: dict[str, Any] | None,
) -> StackMetrics:
    """Extract Vitest JSON reporter counts and V8 `coverage-summary.json` line totals."""
    passed = int((vitest_data or {}).get("numPassedTests", 0))
    failed = int((vitest_data or {}).get("numFailedTests", 0))
    total = int((vitest_data or {}).get("numTotalTests", passed + failed))
    lines = ((coverage_summary or {}).get("total") or {}).get("lines") or {}
    covered = int(lines.get("covered", 0))
    total_lines = int(lines.get("total", 0))
    return StackMetrics(
        passed=passed,
        failed=failed,
        total=total,
        covered_lines=covered,
        total_lines=total_lines,
    )


def parse_counts(report: dict[str, Any] | None) -> StackMetrics:
    """Extract the counts of tests without coverage: Rust, `check:app` or `check:layout`."""
    passed = int((report or {}).get("passed", 0))
    failed = int((report or {}).get("failed", 0))
    total = int((report or {}).get("total", passed + failed))
    return StackMetrics(passed=passed, failed=failed, total=total)


def coverage_color(percent: float) -> str:
    """Map coverage percentage to a Shields.io semantic color."""
    if percent >= 85.0:
        return "brightgreen"
    if percent >= 75.0:
        return "green"
    if percent >= 60.0:
        return "yellow"
    return "red"


def build_badge_payloads(
    stacks: list[StackMetrics],
) -> tuple[dict[str, Any], dict[str, Any]]:
    """Build Shields.io endpoint JSON payloads for `tests.json` and `coverage.json`."""
    total_passed = sum(item.passed for item in stacks)
    total_failed = sum(item.failed for item in stacks)
    covered_lines = sum(item.covered_lines for item in stacks)
    total_lines = sum(item.total_lines for item in stacks)

    if total_failed > 0:
        tests_badge: dict[str, Any] = {
            "schemaVersion": 1,
            "label": "tests",
            "message": f"{total_passed} passed, {total_failed} failed",
            "color": "red",
        }
    elif total_passed > 0 and any(item.is_missing for item in stacks):
        # Fewer tests than there are must not look like all of them.
        tests_badge = {
            "schemaVersion": 1,
            "label": "tests",
            "message": f"{total_passed} passed, incomplete",
            "color": "orange",
        }
    elif total_passed > 0:
        tests_badge = {
            "schemaVersion": 1,
            "label": "tests",
            "message": f"{total_passed} passed",
            "color": "brightgreen",
        }
    else:
        tests_badge = {
            "schemaVersion": 1,
            "label": "tests",
            "message": "no results",
            "color": "lightgrey",
        }

    if total_lines > 0:
        pct = round((covered_lines / total_lines) * 100.0, 1)
        coverage_badge: dict[str, Any] = {
            "schemaVersion": 1,
            "label": "coverage",
            "message": f"{pct:.1f}%",
            "color": coverage_color(pct),
        }
    else:
        coverage_badge = {
            "schemaVersion": 1,
            "label": "coverage",
            "message": "n/a",
            "color": "lightgrey",
        }

    return (tests_badge, coverage_badge)


def generate_badges(
    *,
    python_tests: Path | None,
    python_coverage: Path | None,
    frontend_tests: Path | None,
    frontend_coverage: Path | None,
    rust_tests: Path | None,
    app_tests: Path | None,
    layout_tests: Path | None,
    output_dir: Path,
) -> tuple[dict[str, Any], dict[str, Any]]:
    """Load available test/coverage JSON artifacts and write Shields.io badge files."""
    stacks = [
        parse_python_metrics(
            load_json_dict(python_tests), load_json_dict(python_coverage)
        ),
        parse_frontend_metrics(
            load_json_dict(frontend_tests), load_json_dict(frontend_coverage)
        ),
        *(parse_counts(load_json_dict(path)) for path in (rust_tests, app_tests, layout_tests)),
    ]
    tests_badge, coverage_badge = build_badge_payloads(stacks)

    output_dir.mkdir(parents=True, exist_ok=True)
    (output_dir / "tests.json").write_text(
        json.dumps(tests_badge, indent=2) + "\n", encoding="utf-8"
    )
    (output_dir / "coverage.json").write_text(
        json.dumps(coverage_badge, indent=2) + "\n", encoding="utf-8"
    )
    return (tests_badge, coverage_badge)


def main() -> int:
    """CLI entrypoint."""
    parser = argparse.ArgumentParser(
        description="Generate Shields.io tests.json and coverage.json endpoint badges."
    )
    add_report_path_arguments(parser)
    parser.add_argument("--output-dir", default="test-results/badges")
    parser.add_argument(
        "--min-coverage",
        type=float,
        default=None,
        help="Optional minimum combined coverage percentage required for exit code 0.",
    )
    args = parser.parse_args()

    tests_badge, cov_badge = generate_badges(
        python_tests=Path(args.python_tests),
        python_coverage=Path(args.python_coverage),
        frontend_tests=Path(args.frontend_tests),
        frontend_coverage=Path(args.frontend_coverage),
        rust_tests=Path(args.rust_tests),
        app_tests=Path(args.app_tests),
        layout_tests=Path(args.layout_tests),
        output_dir=Path(args.output_dir),
    )
    print(f"tests.json -> {tests_badge['message']} ({tests_badge['color']})")
    print(f"coverage.json -> {cov_badge['message']} ({cov_badge['color']})")

    if args.min_coverage is not None:
        raw_message = str(cov_badge.get("message", ""))
        if not raw_message.endswith("%"):
            print(
                f"Combined coverage unavailable; required >= {args.min_coverage:.1f}%."
            )
            return 1
        actual_pct = float(raw_message.rstrip("%"))
        if actual_pct < args.min_coverage:
            print(
                f"Combined coverage {actual_pct:.1f}% is below the "
                f"{args.min_coverage:.1f}% benchmark."
            )
            return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
