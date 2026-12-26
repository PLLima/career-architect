"""
Format a multi-stack CI Quality & Test Report in GitHub-Flavored Markdown for
`$GITHUB_STEP_SUMMARY`, combining Python, Frontend (Vitest + V8), Rust, and
real-browser test outcomes and collapsible per-file coverage tables.
"""

from __future__ import annotations

import argparse
from pathlib import Path
from typing import Any

from scripts.generate_badges import (
    StackMetrics,
    add_report_path_arguments,
    build_badge_payloads,
    load_json_dict,
    parse_counts,
    parse_frontend_metrics,
    parse_python_metrics,
)


def _status_icon(stack: StackMetrics) -> str:
    if stack.is_missing:
        return "⚠️ No results"
    return "✅ Passed" if stack.failed == 0 else "❌ Failed"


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


def _failed_names(report: dict[str, Any] | None) -> list[str]:
    """The numbers of the manual tests, or the names of the views, that failed."""
    return [f"`{test['name']}`" for test in (report or {}).get("tests", []) if test["problems"]]


def build_markdown_summary(
    *,
    python_tests: dict[str, Any] | None,
    python_coverage: dict[str, Any] | None,
    frontend_tests: dict[str, Any] | None,
    frontend_coverage: dict[str, Any] | None,
    rust_tests: dict[str, Any] | None,
    app_tests: dict[str, Any] | None,
    layout_tests: dict[str, Any] | None,
) -> str:
    """Render the complete Markdown CI Quality & Test Report."""
    stacks = {
        "Python (`src/` + FastAPI)": parse_python_metrics(python_tests, python_coverage),
        "Frontend (React + Vitest)": parse_frontend_metrics(frontend_tests, frontend_coverage),
        "Desktop Shell (Rust / Tauri 2)": parse_counts(rust_tests),
        "Manual Tests by a Program (`check:app`)": parse_counts(app_tests),
        "Views at Every Window Size (`check:layout`)": parse_counts(layout_tests),
    }
    tests_badge, cov_badge = build_badge_payloads(list(stacks.values()))

    total = StackMetrics(
        passed=sum(stack.passed for stack in stacks.values()),
        failed=sum(stack.failed for stack in stacks.values()),
        total=sum(stack.total for stack in stacks.values()),
    )
    missing = [name for name, stack in stacks.items() if stack.is_missing]
    is_incomplete = bool(missing) and total.total > 0 and total.failed == 0
    failed_in_browser = _failed_names(app_tests) + _failed_names(layout_tests)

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
        *(
            f"| **{name}** | {_status_icon(stack)} | "
            f"{stack.passed} | {stack.failed} | "
            f"{_format_pct(stack.covered_lines, stack.total_lines)} |"
            for name, stack in stacks.items()
        ),
        (
            f"| **Total** | {'⚠️ Incomplete' if is_incomplete else _status_icon(total)} | "
            f"**{total.passed}** | **{total.failed}** | "
            f"**{cov_badge['message']}** |"
        ),
        "",
    ]
    if missing:
        lines.extend(
            [
                (
                    f"⚠️ **The totals are incomplete.** No results arrived from: "
                    f"{', '.join(missing)}. The step that writes them failed or did not run."
                ),
                "",
            ]
        )
    if failed_in_browser:
        lines.extend([f"❌ **Failed in the browser:** {', '.join(failed_in_browser)}.", ""])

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
            app_tests=load_json_dict(Path(args.app_tests)),
            layout_tests=load_json_dict(Path(args.layout_tests)),
        )
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
