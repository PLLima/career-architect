"""
Tries the installers of a release on this computer, as far as a program can: it installs, starts,
kills, updates and removes the app. Only for a computer that is thrown away afterwards, such as
those of GitHub (`.github/workflows/installers.yml`); it refuses one where the app is used.

    python -m scripts.check_installers INSTALLER
    python -m scripts.check_installers INSTALLER --over OLDER_INSTALLER
"""

from __future__ import annotations

import argparse
import html
import os
import re
import sys
import traceback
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

# Where GitHub shows what a job has to say, and what says that it is GitHub.
SUMMARY_ENV = "GITHUB_STEP_SUMMARY"
GITHUB_ENV = "GITHUB_ACTIONS"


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


class Report:
    """
    The results, one by one: in the log, in a table on the page of the job, and each failure
    also as an annotation, which can be read without a login. What is there already stays,
    whatever ends the program.
    """

    def __init__(self, title: str) -> None:
        self.failed = False
        self._to_page(f"### {title}\n\n| Test | What | Result |\n| :--- | :--- | :--- |\n")

    @staticmethod
    def _to_page(text: str) -> None:
        if page := os.environ.get(SUMMARY_ENV):
            with open(page, "a", encoding="utf-8", newline="\n") as opened:
                opened.write(text)

    def add(self, result: Result) -> None:
        """Show what came of one test."""
        said = f"❌ {result.problem}" if result.problem else "✅"
        print(f"{result.number}: {result.what} {said}", flush=True)
        cell = html.escape(" ".join(said.split()), quote=False).replace("|", "\\|")
        self._to_page(f"| {result.number} | {result.what} | {cell} |\n")
        if result.problem:
            self.failed = True
            if os.environ.get(GITHUB_ENV) == "true":
                print(annotation(result), flush=True)


def annotation(result: Result) -> str:
    """A failure as GitHub wants it, with the characters escaped that end a value there."""

    def escaped(text: str, others: str = "") -> str:
        # The first one stands in front of the others once they are escaped.
        for sign in f"%\r\n{others}":
            text = text.replace(sign, f"%{ord(sign):02X}")
        return text

    title = escaped(f"{result.number}: {result.what}", ":,")
    return f"::error title={title}::{escaped(result.problem)}"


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
    report = Report(f"{args.installer.name}{f' over {args.over.name}' if args.over else ''}")
    try:
        with plan_for(args, system or this_system(sys.platform, Path.home())) as plan:
            for result in try_all(plan.steps()):
                report.add(result)
    except CheckError as err:
        report.add(Result("–", "The installer can be tried.", str(err)))
    except Exception as exc:  # noqa: BLE001  # pylint: disable=broad-exception-caught
        traceback.print_exc()
        problem = f"{type(exc).__name__}: {exc}"
        report.add(Result("–", "The program that tries it runs to its end.", problem))
    return int(report.failed)


if __name__ == "__main__":  # pragma: no cover
    raise SystemExit(main())
