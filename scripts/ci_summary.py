"""
Format a multi-stack CI Quality & Test Report in GitHub-Flavored Markdown for
`$GITHUB_STEP_SUMMARY`, combining Python, Frontend (Vitest + V8), and Rust
test outcomes and collapsible per-file coverage tables.
"""

from __future__ import annotations

import argparse
from pathlib import Path
from typing import Any

from scripts.generate_badges import (
    add_report_path_arguments,
    build_badge_payloads,
    load_json_dict,
    parse_frontend_metrics,
    parse_python_metrics,
    parse_rust_metrics,
)


def _status_icon(failed: int, total: int) -> str:
    if total == 0:
        return "⚪ Skipped"
    return "✅ Passed" if failed == 0 else "❌ Failed"


def _format_pct(covered: int, total: int) -> str:
    if total <= 0:
        return "—"
    return f"{(covered / total) * 100.0:.1f}% ({covered}/{total})"


def _build_python_file_rows(coverage_data: dict[str, Any] | None) -> list[str]:
    files = (coverage_data or {}).get("files")
    if not isinstance(files, dict):
        return []
    rows: list[str] = []
    for filename in sorted(files):
        summary = files[filename].get("summary", {})
        covered = int(summary.get("covered_lines", 0))
        num_stmts = int(summary.get("num_statements", 0))
        pct = float(summary.get("percent_covered", 0.0))
        rows.append(f"| `{filename}` | {pct:.1f}% | {covered}/{num_stmts} |")
    return rows


def _build_frontend_file_rows(coverage_summary: dict[str, Any] | None) -> list[str]:
    if not isinstance(coverage_summary, dict):
        return []
    rows: list[str] = []
    for raw_path in sorted(coverage_summary):
        if raw_path == "total":
            continue
        entry = coverage_summary[raw_path]
        if not isinstance(entry, dict):
            continue
        lines_info = entry.get("lines") or {}
        covered = int(lines_info.get("covered", 0))
        total = int(lines_info.get("total", 0))
        pct = float(lines_info.get("pct", 0.0))
        display_path = (
            raw_path.split("frontend/", 1)[-1]
            if "frontend/" in raw_path
            else raw_path
        )
        rows.append(f"| `frontend/{display_path}` | {pct:.1f}% | {covered}/{total} |")
    return rows


def build_markdown_summary(
    *,
    python_tests: dict[str, Any] | None,
    python_coverage: dict[str, Any] | None,
    frontend_tests: dict[str, Any] | None,
    frontend_coverage: dict[str, Any] | None,
    rust_tests: dict[str, Any] | None,
) -> str:
    """Render the complete Markdown CI Quality & Test Report."""
    py_metrics = parse_python_metrics(python_tests, python_coverage)
    fe_metrics = parse_frontend_metrics(frontend_tests, frontend_coverage)
    rs_metrics = parse_rust_metrics(rust_tests)
    tests_badge, cov_badge = build_badge_payloads([py_metrics, fe_metrics, rs_metrics])

    total_passed = py_metrics.passed + fe_metrics.passed + rs_metrics.passed
    total_failed = py_metrics.failed + fe_metrics.failed + rs_metrics.failed
    total_tests = py_metrics.total + fe_metrics.total + rs_metrics.total

    lines: list[str] = [
        "# Career Architect — CI Quality & Test Report",
        "",
        (
            f"**Combined Tests:** `{tests_badge['message']}` &nbsp;•&nbsp; "
            f"**Combined Line Coverage:** `{cov_badge['message']}`"
        ),
        "",
        "## Stack Summary",
        "",
        "| Stack | Status | Passed | Failed | Line Coverage |",
        "| :--- | :--- | :---: | :---: | :---: |",
        (
            f"| **Python (`src/` + FastAPI)** | "
            f"{_status_icon(py_metrics.failed, py_metrics.total)} | "
            f"{py_metrics.passed} | {py_metrics.failed} | "
            f"{_format_pct(py_metrics.covered_lines, py_metrics.total_lines)} |"
        ),
        (
            f"| **Frontend (React + Vitest)** | "
            f"{_status_icon(fe_metrics.failed, fe_metrics.total)} | "
            f"{fe_metrics.passed} | {fe_metrics.failed} | "
            f"{_format_pct(fe_metrics.covered_lines, fe_metrics.total_lines)} |"
        ),
        (
            f"| **Desktop Shell (Rust / Tauri 2)** | "
            f"{_status_icon(rs_metrics.failed, rs_metrics.total)} | "
            f"{rs_metrics.passed} | {rs_metrics.failed} | — |"
        ),
        (
            f"| **Total** | {_status_icon(total_failed, total_tests)} | "
            f"**{total_passed}** | **{total_failed}** | "
            f"**{cov_badge['message']}** |"
        ),
        "",
    ]

    py_suites = (python_tests or {}).get("suites") or []
    if py_suites:
        lines.extend(
            [
                "<details>",
                (
                    f"<summary><strong>Python Test Suites "
                    f"({len(py_suites)} modules)</strong></summary>"
                ),
                "",
                "| Module | Passed | Failed / Errors | Duration |",
                "| :--- | :---: | :---: | :---: |",
            ]
        )
        for row in py_suites:
            errs = int(row.get("failed", 0)) + int(row.get("errors", 0))
            lines.append(
                f"| `{row.get('suite', '')}` | {row.get('passed', 0)} | {errs} "
                f"| {float(row.get('duration_seconds', 0.0)):.2f}s |"
            )
        lines.extend(["", "</details>", ""])

    py_file_rows = _build_python_file_rows(python_coverage)
    fe_file_rows = _build_frontend_file_rows(frontend_coverage)
    all_cov_rows = py_file_rows + fe_file_rows
    if all_cov_rows:
        lines.extend(
            [
                "<details>",
                (
                    f"<summary><strong>Per-File Line Coverage "
                    f"({len(all_cov_rows)} files)</strong></summary>"
                ),
                "",
                "| File | Line % | Covered / Total |",
                "| :--- | :---: | :---: |",
                *all_cov_rows,
                "",
                "</details>",
                "",
            ]
        )

    return "\n".join(lines)


def main() -> int:
    """CLI entrypoint writing the formatted Markdown report to stdout."""
    parser = argparse.ArgumentParser(
        description="Render Markdown CI Quality & Test Summary."
    )
    add_report_path_arguments(parser)
    args = parser.parse_args()

    print(
        build_markdown_summary(
            python_tests=load_json_dict(Path(args.python_tests)),
            python_coverage=load_json_dict(Path(args.python_coverage)),
            frontend_tests=load_json_dict(Path(args.frontend_tests)),
            frontend_coverage=load_json_dict(Path(args.frontend_coverage)),
            rust_tests=load_json_dict(Path(args.rust_tests)),
        )
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
