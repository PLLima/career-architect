"""
Extract the release notes for one version tag from `CHANGELOG.md`.

    python3 scripts/release_notes.py <tag> [--ref <git-ref>] [--repo <owner/name>]

Prints the section for `<tag>` without its heading or date line, and turns
relative links to `docs/` into full GitHub addresses. Exits with code 1 when
the changelog has no section for `<tag>`, so the release workflow stops before
building installers. Uses only the Python standard library.
"""

from __future__ import annotations

import argparse
import os
import re
import sys
from collections.abc import Sequence
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_CHANGELOG = ROOT / "CHANGELOG.md"
DEFAULT_REPO = "PLLima/career-architect"
_DATE_RE = re.compile(r"^(?:[A-Z][a-z]+ \d{1,2}, \d{4}|\d{4}-\d{2}-\d{2})$")
_DOCS_LINK_RE = re.compile(r"\]\((?:\./)?(docs/[^)\s]+)\)")


def _section_lines(changelog: str, tag: str) -> list[str]:
    """The lines belonging to `## <tag>`, up to the next level-2 heading."""
    lines = changelog.splitlines()
    heading = f"## {tag}"
    try:
        start = next(index for index, line in enumerate(lines) if line.strip() == heading) + 1
    except StopIteration as exc:
        raise ValueError(f"No changelog section was found for {tag}.") from exc
    end = next(
        (index for index in range(start, len(lines)) if lines[index].startswith("## ")),
        len(lines),
    )
    return lines[start:end]


def _trim_blank_edges(lines: list[str]) -> list[str]:
    first = 0
    while first < len(lines) and not lines[first].strip():
        first += 1
    last = len(lines)
    while last > first and not lines[last - 1].strip():
        last -= 1
    return lines[first:last]


def release_notes(
    changelog: str,
    tag: str,
    *,
    repo: str = DEFAULT_REPO,
    ref: str = "",
) -> str:
    """Return the changelog body for `tag`, without its title or date and with full doc links."""
    body_lines = _trim_blank_edges(_section_lines(changelog, tag))
    if body_lines and _DATE_RE.match(body_lines[0].strip()):
        body_lines = _trim_blank_edges(body_lines[1:])
    if not body_lines:
        raise ValueError(f"The changelog section for {tag} is empty.")
    target_ref = ref or tag
    body = "\n".join(body_lines)
    return _DOCS_LINK_RE.sub(rf"](https://github.com/{repo}/blob/{target_ref}/\1)", body)


def main(arguments: Sequence[str] | None = None) -> int:
    """Print the release notes for the given tag, or an error to stderr."""
    parser = argparse.ArgumentParser(description="Extract release notes for a tag from CHANGELOG.")
    parser.add_argument("tag", help="Version tag whose section to extract, e.g. v3.3.0")
    parser.add_argument("--changelog", type=Path, default=DEFAULT_CHANGELOG)
    parser.add_argument("--repo", default=os.environ.get("GITHUB_REPOSITORY") or DEFAULT_REPO)
    parser.add_argument("--ref", default="", help="Git ref for docs/ links (defaults to tag)")
    parsed = parser.parse_args(arguments)
    try:
        text = parsed.changelog.read_text(encoding="utf-8")
        print(release_notes(text, parsed.tag, repo=parsed.repo, ref=parsed.ref))
    except (OSError, ValueError) as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
