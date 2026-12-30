"""
The app tests about installing, stopping, updating and removing the app, under the numbers
that they have in `docs/app-tests.md`.
"""

from __future__ import annotations

import os
import re
import shutil
import signal
import subprocess
import traceback
from collections.abc import Callable, Iterator
from contextlib import contextmanager, suppress
from dataclasses import dataclass
from functools import partial
from pathlib import Path
from typing import Any

import httpx
from pymongo import MongoClient
from pymongo.errors import PyMongoError

from scripts.installer_check.systems import APP, PACKAGE, CheckError, Entry, System
from scripts.installer_check.window import Window, Windows, wait_for
from src.desktop_backend import HOST, PORT

SERVICE = "career-architect-backend"
SERVICE_URL = f"http://{HOST}:{PORT}"
# The program was called something else up to version 2.3.0.
FORMER_PROGRAM = "ai-resume-studio"
# The service finishes what it saves before it leaves; here it has nothing to save.
_LEAVE_SECONDS = 20
# The first start after an installation can be slow, above all where a virus scanner reads along.
_START_SECONDS = 180
# The smallest window (`src-tauri/tauri.conf.json`), with what a frame may add.
_SMALLEST, _FRAME = 480, 24
_VIEWS = ("Main Menu", "Document Studio", "Career Database", "Career Intake", "Applications")

# Its words, and the version, are hidden in a header with little room. An element that is
# hidden itself still gives its text, but not one around it.
_VERSION = '[data-testid="app-version-badge"]'
_PROBLEM = '[data-testid="system-diagnostics-trigger"]'
_PROBLEM_TEXT = f"{_PROBLEM} span"
_DIALOG = '[role="dialog"]'
_MENU = '[data-testid="main-menu-home"]'
_OPEN_VIEW = """
document.body.dispatchEvent(new KeyboardEvent('keydown', {
  code: `Digit${arguments[0]}`, key: arguments[0], altKey: true, bubbles: true, cancelable: true,
}));
"""
_SIZE = "return [innerWidth, innerHeight, document.documentElement.scrollWidth]"

# Somebody who does not exist, with something in two sections.
_PERSON = {
    "name": "Ada Lovelace",
    "projects": [{"id": f"invented-{n}", "title": {"en": f"Invented {n}"}} for n in (1, 2)],
}


@dataclass(frozen=True)
class Result:
    """What came of one test: `problem` is empty when it passed."""

    number: str
    what: str
    problem: str = ""


@dataclass(frozen=True)
class Step:
    """One test, and whether the ones after it make no sense without it."""

    number: str
    what: str
    do: Callable[[], None]
    is_needed: bool = False


def try_all(steps: list[Step]) -> Iterator[Result]:
    """Do the tests in their order. Those that need one that failed are named, too."""
    failed = ""
    for step in steps:
        problem = f"Not tried, because {failed} failed." if failed else ""
        if not failed:
            try:
                step.do()
            except (CheckError, httpx.HTTPError, OSError, PyMongoError) as exc:
                problem = str(exc) or type(exc).__name__
            except subprocess.SubprocessError as exc:
                problem = f"A command did not end in time: {exc}"
            except Exception as exc:  # noqa: BLE001  # pylint: disable=broad-exception-caught
                # Nobody thought of it, so the log says where it happened. The others go on.
                traceback.print_exc()
                problem = f"{type(exc).__name__}: {exc}"
            failed = step.number if problem and step.is_needed else ""
        yield Result(step.number, step.what, problem)


class InstalledApp:
    """The app on a system, and what the tests do with it."""

    def __init__(self, system: System) -> None:
        self.system = system

    def refuse_if_used(self) -> None:
        """Nothing of somebody who uses the app is ever touched."""
        if self.system.menu() or self.system.settings.exists():
            raise CheckError(f"{APP} is used on this computer already: take a fresh one.")

    def entry(self) -> Entry:
        """The one entry of the menu."""
        entries = self.system.menu()
        if len(entries) != 1:
            raise CheckError(f"The menu has {len(entries)} entries for {APP} instead of one.")
        return entries[0]

    def _running(self, name: str) -> list[int]:
        found = self.system.running().items()
        return [number for number, program in found if program.stem == name]

    def install(self, installer: Path, version: str) -> None:
        """Install a version, which is then the only one, and the one that was asked for."""
        self.system.install(installer)
        self.entry()
        if (said := self.system.version()) != version:
            raise CheckError(f"The system says that version {said or 'none'} is installed.")

    def start(self) -> None:
        """Start the app from the menu, and wait until its service answers."""
        entry = self.entry()
        subprocess.Popen(  # pylint: disable=consider-using-with
            entry.start, stdin=subprocess.DEVNULL, start_new_session=True
        )
        self.answers()
        wait_for(lambda: self._running(entry.program.stem), "The app is not running", 10)

    def answers(self) -> None:
        """Wait until the service of the app answers."""

        def health() -> bool:
            try:
                return httpx.get(f"{SERVICE_URL}/api/health", timeout=5).is_success
            except httpx.TransportError:
                return False

        wait_for(health, "The background service does not answer", _START_SECONDS)

    def not_working(self) -> dict[str, str]:
        """What Cloud Mode needs and the service cannot reach or find, and what it says then."""

        def is_missing(part: dict[str, Any]) -> bool:
            if part["id"] == "gemini":
                return bool(part["status"] != "ok")
            # Only Local Mode needs Ollama, and the header does not name it in Cloud Mode.
            return bool(part["id"] != "ollama" and part["status"] == "error")

        said = httpx.get(f"{SERVICE_URL}/api/health?probe=true", timeout=60).json()
        return {part["name"]: part["detail"] for part in said["components"] if is_missing(part)}

    def _kill(self, name: str) -> None:
        for number in self._running(name):
            # It can end by itself meanwhile. Whether it did is asked afterwards.
            with suppress(OSError):
                os.kill(number, getattr(signal, "SIGKILL", signal.SIGTERM))

    def kill(self) -> None:
        """End the app as the task manager of the system does."""
        self._kill(self.entry().program.stem)

    def service_is_gone(self) -> None:
        """Wait until nothing is left of the service."""
        wait_for(
            lambda: not self._running(SERVICE), "The background service is left", _LEAVE_SECONDS
        )

    def end(self) -> None:
        """End the app and its service, whatever an older version does by itself."""
        self.kill()
        try:
            self.service_is_gone()
        except CheckError:
            self._kill(SERVICE)
            self.service_is_gone()


def open_view(window: Window, number: int) -> None:
    """Open a view with its keys, and wait for it."""
    window.run(_OPEN_VIEW, str(number))
    name = _VIEWS[number - 1]
    wait_for(partial(window.is_called, f"{name} · {APP}"), f"{name} does not open", 20)


def fits_when_smallest(window: Window) -> None:
    """Whether every view is as wide as a window that was made as small as it goes."""

    def is_smallest() -> bool:
        width, height, *_ = window.run(_SIZE)
        if max(width, height) > _SMALLEST + _FRAME:
            raise CheckError(f"It has {width} × {height} pixels.")
        return True

    wait_for(is_smallest, f"The window does not become {_SMALLEST} pixels small", 10)
    for number, name in enumerate(_VIEWS, start=1):
        open_view(window, number)
        width, height, needed = window.run(_SIZE)
        if min(width, height) < _SMALLEST - _FRAME:
            raise CheckError(f"The window became {width} × {height} pixels small.")
        if needed > width:
            raise CheckError(f"{name} needs {needed} of {width} pixels, and scrolls sideways.")


def fill_database(address: str) -> None:
    """Give an empty database of this computer somebody who does not exist."""
    if not re.match(r"mongodb://(?:127\.0\.0\.1|localhost)[:/]", address):
        raise CheckError("Only a database of this computer is filled.")
    client: MongoClient[dict[str, Any]] = MongoClient(address, serverSelectionTimeoutMS=30_000)
    with client:
        people = client["portfolio"]["professionals"]
        if people.find_one():
            raise CheckError("The database is not empty.")
        people.insert_one(dict(_PERSON))


def fill_settings(settings: Path, address: str) -> None:
    """Fill in the settings file as a person does, right after each `=`."""
    text = settings.read_text(encoding="utf-8")
    for key, value in (("MONGODB_URI", address), ("GEMINI_API_KEY", "invented")):
        text, times = re.subn(rf"(?m)^{key}=.*$", f"{key}={value}", text)
        if times != 1:
            raise CheckError(f"The settings file has {times} lines for {key}.")
    settings.write_text(text, encoding="utf-8")


@dataclass(frozen=True)
class Release:
    """An installer, and the version that it holds."""

    version: str
    installer: Path


class Plan:
    """Tests that are done one after the other on one computer."""

    def __init__(self, system: System, release: Release) -> None:
        self.app = InstalledApp(system)
        self.system = system
        self.release = release

    def _stop(self) -> None:
        """SAF-6"""
        self.app.kill()
        try:
            self.app.service_is_gone()
        except CheckError:
            # It would answer in the place of the next one.
            self.app.end()
            raise

    def steps(self) -> list[Step]:
        """The tests in their order."""
        raise NotImplementedError


class NewInstallation(Plan):
    """A release on a computer that never had the app."""

    def __init__(
        self, system: System, release: Release, windows: Windows | None = None, database: str = ""
    ) -> None:
        super().__init__(system, release)
        self.windows = windows
        self.database = database

    def _install(self) -> None:
        """INS-1"""
        self.app.refuse_if_used()
        self.app.install(self.release.installer, self.release.version)
        if self.system.brings_tools and not shutil.which("pdflatex"):
            raise CheckError("TeX Live did not come with the app.")
        self.app.start()

    def _keep_private(self) -> None:
        """INS-6"""
        mode = self.system.settings.stat().st_mode & 0o777
        if mode != 0o600:
            raise CheckError(f"Others can open the settings file: its mode is {mode:o}.")

    @contextmanager
    def _window(self) -> Iterator[Window]:
        assert self.windows
        try:
            program = self.app.entry().program
            with self.system.open_to_driver(program), self.windows.open(program) as window:
                yield window
            # Whether a driver ends the app with its window is up to the driver.
            self.app.kill()
            self.app.service_is_gone()
        except Exception:
            # The next test starts with nothing left of this one, or says itself what is wrong.
            with suppress(Exception):
                self.app.end()
            raise

    def _say_what_is_missing(self) -> None:
        """INS-2"""
        with self._window() as window:
            window.sees(f"v{self.release.version}", _VERSION)
            if not window.is_called(f"Main Menu · {APP}"):
                raise CheckError("The window does not open on the Main Menu.")
            # While the service starts, the header says that instead.
            window.sees("MongoDB", _PROBLEM_TEXT)
            window.click(_PROBLEM)
            window.sees("The database connection is not set up.", _DIALOG)
            window.sees("Not set up (Cloud Mode needs it).", _DIALOG)

    def _fit_when_smallest(self) -> None:
        """NAV-5"""
        with self._window() as window:
            self.system.make_smallest(window.resize)
            fits_when_smallest(window)

    def _know_the_person(self) -> None:
        """INS-4"""
        fill_database(self.database)
        fill_settings(self.system.settings, self.database)
        with self._window() as window:
            window.sees(str(_PERSON["name"]), _MENU)
            wait_for(
                lambda: re.search(r"Projects\s+2\b", window.text(_MENU)),
                "The Main Menu does not count the entries",
            )
            has_tex = bool(shutil.which("pdflatex"))
            for name, detail in self.app.not_working().items():
                if has_tex or name != "pdflatex":
                    raise CheckError(f"{name} does not work: {detail}")
            # On the Main Menu, the header names only the database. The Document Studio needs
            # the rest, too.
            open_view(window, _VIEWS.index("Document Studio") + 1)
            said = "" if has_tex else "1 issue: pdflatex"
            wait_for(
                lambda: " ".join(window.text(_PROBLEM_TEXT).split()) == said,
                f"The header does not say {said or 'that all is well'!r}",
                30,
            )

    def _remove(self) -> None:
        """UPD-2"""
        self.system.uninstall()
        wait_for(self.system.is_gone, f"{APP} is still in the menu, or not removed to the end", 60)
        if not self.system.settings.exists():
            raise CheckError("The settings file went with the app.")

    def steps(self) -> list[Step]:
        steps = [
            Step("INS-1", "It installs, is in the menu once, and starts.", self._install, True),
            Step("INS-6", "Only its owner can read the settings file.", self._keep_private),
            Step("SAF-6", "Nothing is left after the app was killed.", self._stop),
            Step("INS-2", "Without settings, it says what is missing.", self._say_what_is_missing),
            Step("NAV-5", "The smallest window has room for all.", self._fit_when_smallest),
            Step("INS-4", "With its settings, it knows the person.", self._know_the_person),
            Step("UPD-2", "It is gone from the menu, and the settings stay.", self._remove),
        ]
        impossible = {
            "INS-6": not self.system.has_modes,
            "INS-2": not self.windows,
            "NAV-5": not self.windows,
            "INS-4": not (self.windows and self.database),
        }
        return [step for step in steps if not impossible.get(step.number)]


class Update(Plan):
    """A release over an older one."""

    def __init__(self, system: System, release: Release, former: Release) -> None:
        super().__init__(system, release)
        self.former = former
        self.kept = {
            system.settings: "\n# Written before the update.\n",
            system.data / "written-before-the-update.txt": "It stays.\n",
        }

    def _install_former(self) -> None:
        """INS-1 with the older version, and something of the person."""
        self.app.refuse_if_used()
        self.app.install(self.former.installer, self.former.version)
        self.app.start()
        for file, text in self.kept.items():
            with file.open("a", encoding="utf-8") as opened:
                opened.write(text)
        self.app.end()

    def _update(self) -> None:
        """UPD-1"""
        before = {file: file.read_bytes() for file in self.kept}
        self.app.install(self.release.installer, self.release.version)
        self.app.start()
        for file, content in before.items():
            if not file.exists() or file.read_bytes() != content:
                raise CheckError(f"The update changed {file.name}.")
        said = httpx.get(f"{SERVICE_URL}/openapi.json", timeout=30).json()
        if (version := said["info"]["version"]) != self.release.version:
            raise CheckError(f"The background service is still that of version {version}.")

    def _have_one_name(self) -> None:
        """UPD-3"""
        program = self.app.entry().program
        if program.stem != PACKAGE:
            raise CheckError(f"The menu starts a program that is called {program.name}.")
        if left := list(program.parent.glob(f"{FORMER_PROGRAM}*")):
            raise CheckError(f"The program of the older version is left: {left[0].name}.")

    def steps(self) -> list[Step]:
        former = f"Version {self.former.version} installs and starts."
        updated = "The new version takes its place, and settings and documents stay."
        return [
            Step("INS-1", former, self._install_former, True),
            Step("UPD-1", updated, self._update, True),
            Step("UPD-3", "One entry in the menu, one program, one name.", self._have_one_name),
            Step("SAF-6", "Nothing is left after the app was killed.", self._stop),
        ]
