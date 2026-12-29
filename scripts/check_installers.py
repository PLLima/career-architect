"""
Tries the installers of a release on this computer, as far as a program can: it installs, starts,
kills, updates and removes the app. Only for a computer that is thrown away afterwards, such as
those of GitHub (`.github/workflows/installers.yml`); it refuses one where the app is used.

    python -m scripts.check_installers INSTALLER
    python -m scripts.check_installers INSTALLER --over OLDER_INSTALLER
"""

from __future__ import annotations

import argparse
import os
import re
import sys
from collections.abc import Iterator, Sequence
from contextlib import contextmanager
from pathlib import Path

from scripts.installer_check.checks import (
    NewInstallation,
    Plan,
    Release,
    Result,
    Update,
    try_all,
)
from scripts.installer_check.systems import CheckError, System, this_system
from scripts.installer_check.window import (
    GEMINI_ADDRESS_ENV,
    gemini_stand_in,
    windows_through,
)
from src.desktop_backend import use_utf8_output

# Where GitHub shows what a job has to say.
SUMMARY_ENV = "GITHUB_STEP_SUMMARY"


def release_in(installer: Path) -> Release:
    """The version that an installer has in its name, as Tauri writes it."""
    found = re.search(r"_(\d+\.\d+\.\d+(?:-[\w.]+)?)_", installer.name)
    if not found or not installer.is_file():
        raise CheckError(f"{installer.name} is not an installer of the app.")
    return Release(found[1], installer)


@contextmanager
def plan_for(args: argparse.Namespace, system: System) -> Iterator[Plan]:
    """The tests that the arguments ask for, with a driver of windows when there is one."""
    release = release_in(args.installer)
    if args.over:
        yield Update(system, release, release_in(args.over))
    elif args.driver:

        def command() -> list[str]:
            native = args.native_driver or system.native_driver()
            return [args.driver, *(["--native-driver", native] if native else [])]

        with (
            gemini_stand_in() as gemini,
            windows_through(command, {GEMINI_ADDRESS_ENV: gemini}) as windows,
        ):
            yield NewInstallation(system, release, windows, args.database)
    else:
        yield NewInstallation(system, release)


def report(title: str, results: Sequence[Result]) -> str:
    """The results as a table for the page of the job."""
    lines = [f"### {title}", "", "| Test | What | Result |", "| :--- | :--- | :--- |"]
    for result in results:
        problem = result.problem.replace("|", "\\|").replace("\n", " ")
        said = f"❌ {problem}" if problem else "✅"
        lines.append(f"| {result.number} | {result.what} | {said} |")
    return "\n".join([*lines, "", ""])


def main(argv: Sequence[str] | None = None, system: System | None = None) -> int:
    """Command-line entry; exits with 1 when a test failed."""
    # Windows writes to a log in a character set that has no ✅.
    use_utf8_output(sys.stdout, sys.stderr)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("installer", type=Path, help="The installer to try.")
    parser.add_argument("--over", type=Path, help="An older installer, to update from.")
    parser.add_argument("--database", default="", help="An empty database of this computer.")
    parser.add_argument("--driver", help="tauri-driver, to look at the window, too.")
    parser.add_argument("--native-driver", help="The driver that it uses, if not the usual one.")
    args = parser.parse_args(argv)
    system = system or this_system(sys.platform, Path.home())
    results = []
    try:
        with plan_for(args, system) as plan:
            for result in try_all(plan.steps()):
                results.append(result)
                said = f"❌ {result.problem}" if result.problem else "✅"
                print(f"{result.number}: {result.what} {said}", flush=True)
    except CheckError as err:
        print(f"The installer was not tried: {err}", file=sys.stderr)
        return 1
    if summary := os.environ.get(SUMMARY_ENV):
        former = f" over {args.over.name}" if args.over else ""
        with open(summary, "a", encoding="utf-8") as page:
            page.write(report(f"{args.installer.name}{former}", results))
    return int(any(result.problem for result in results))


if __name__ == "__main__":  # pragma: no cover
    raise SystemExit(main())
