"""
Parse `cargo test` standard output into normalized JSON counts
(`test-results/rust-tests.json`) for CI badges and Job Summaries.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

_RESULT_RE = re.compile(
    r"test result:\s+\w+\.\s+(\d+)\s+passed;\s+(\d+)\s+failed;\s+(\d+)\s+ignored;"
)


def parse_cargo_test_output(stdout_text: str) -> dict[str, int | bool]:
    """Sum passed, failed, and ignored counts across all cargo test binaries."""
    passed = 0
    failed = 0
    ignored = 0
    for match in _RESULT_RE.finditer(stdout_text):
        passed += int(match.group(1))
        failed += int(match.group(2))
        ignored += int(match.group(3))
    return {
        "total": passed + failed,
        "passed": passed,
        "failed": failed,
        "ignored": ignored,
        "success": failed == 0,
    }


def main() -> int:
    """CLI entrypoint reading cargo test output from stdin or a file."""
    parser = argparse.ArgumentParser(
        description="Parse cargo test output into JSON metrics."
    )
    parser.add_argument("--input", default=None, help="Optional path to cargo test log")
    parser.add_argument("--output", default="test-results/rust-tests.json")
    args = parser.parse_args()

    raw = (
        Path(args.input).read_text(encoding="utf-8")
        if args.input
        else sys.stdin.read()
    )
    metrics = parse_cargo_test_output(raw)
    out_path = Path(args.output)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(metrics, indent=2) + "\n", encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
