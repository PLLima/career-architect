"""
The program that tries the installers on GitHub's computers (`scripts/check_installers.py`),
with systems, windows and services that exist only here.
"""

import io
import json
import os
import plistlib
import re
import subprocess
import sys
import tempfile
import textwrap
import unittest
from collections.abc import Callable, Iterable, Iterator, Sequence
from contextlib import contextmanager, redirect_stderr, redirect_stdout
from functools import partial
from pathlib import Path
from typing import Any
from unittest.mock import MagicMock, call, patch
from zipfile import ZipFile

import httpx

from scripts import check_installers
from scripts.installer_check import checks, systems
from scripts.installer_check import window as windows
from scripts.installer_check.checks import (
    NewInstallation,
    Plan,
    Release,
    Result,
    Step,
    Update,
    fill_database,
    fill_settings,
    try_all,
)
from scripts.installer_check.systems import (
    CheckError,
    Entry,
    Linux,
    MacOS,
    System,
    Windows,
    run_command,
    this_system,
)
from scripts.installer_check.window import (
    Window,
    gemini_stand_in,
    wait_for,
    windows_through,
)
from scripts.smoke_desktop_backend import TEMPLATE
from src.utils.health_probes import run_health_probes

ROOT = Path(__file__).resolve().parent.parent
VERSION = '[data-testid="app-version-badge"]'
PROBLEM = '[data-testid="system-diagnostics-trigger"]'
# In a narrow window, the header itself has no words to see.
TEXTS = {
    "header": " ",
    VERSION: "v3.0.0",
    '[role="dialog"]': "The database connection is not set up. Not set up (Cloud Mode needs it).",
    '[data-testid="main-menu-home"]': "Ada Lovelace\nProjects\n2\n",
}


class _Folder(unittest.TestCase):
    """Every test has a folder of its own."""

    def setUp(self) -> None:
        folder = tempfile.TemporaryDirectory()  # pylint: disable=consider-using-with
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)

    def write(self, name: str, text: str = "") -> Path:
        """A file in the folder."""
        file = self.folder / name
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text(text, encoding="utf-8")
        return file


class _Commands:
    """Remembers what a system was asked to run, and answers with what a test gives it."""

    def __init__(self, *answers: str) -> None:
        self.asked: list[list[str]] = []
        self.answers = list(answers)

    def __call__(self, command: Sequence[str]) -> str:
        self.asked.append(list(command))
        return self.answers.pop(0) if self.answers else ""


class TestSystems(_Folder):
    """How each system installs, finds and removes the app."""

    def test_commands_have_to_succeed(self) -> None:
        """Windows also ends with 3010 when it wants to start again some time."""
        self.assertEqual(run_command(["python3", "-c", "print('hello')"]).strip(), "hello")
        with self.assertRaisesRegex(CheckError, r"^python3 ended with 3: no such package$"):
            run_command(["python3", "-c", "print('no such'); print('package'); exit(3)"])

    def test_commands_can_write_in_any_character_set(self) -> None:
        """A letter that cannot be read costs that letter, and not the test."""
        said = "import sys; sys.stdout.buffer.write(b'caf\\x82, \\x81 and 3.0.0')"
        self.assertEqual(run_command(["python3", "-c", said]), "caf\ufffd, \ufffd and 3.0.0")

    def test_ubuntu(self) -> None:
        """The package manager installs a file by its whole path, and the menu has its name."""
        run = _Commands("", "", "3.0.0\n")
        system = Linux(self.folder / "home", run, self.folder)
        self.assertEqual(system.menu(), [])
        self.write("usr/share/applications/other.desktop", "[Desktop Entry]\nName=Other\n")
        named = "[Desktop Entry]\nExec=career-architect %U\nName=Career Architect\n"
        self.write("usr/share/applications/Career Architect.desktop", f"{named}[Other]\nName=X\n")
        program = self.folder / "usr/bin/career-architect"
        self.assertEqual(system.menu(), [Entry((str(program),), program)])
        system.install(Path("app.deb"))
        system.uninstall()
        self.assertEqual(system.version(), "3.0.0")
        self.assertEqual(run.asked[0][:3], ["sudo", "apt-get", "install"])
        self.assertEqual(run.asked[0][-1], str(Path("app.deb").resolve()))
        self.assertEqual(run.asked[1], ["sudo", "apt-get", "remove", "-y", "career-architect"])
        settings = ".config/com.pllima.career-architect/.env"
        self.assertEqual(system.settings, self.folder / "home" / settings)
        if sys.platform == "linux":
            here = Path("/proc/self/exe").readlink()
            self.assertEqual(system.running().get(os.getpid()), here)

    def test_macos(self) -> None:
        """The app is a folder that takes the place of the older one."""
        disk = self.write("disk/Career Architect.app/Contents/new").parent.parent
        apps = self.folder / "Applications"
        self.write("Applications/Career Architect.app/Contents/old")

        def run(command: Sequence[str]) -> str:
            asked.append(command[0])
            if command[:2] == ["hdiutil", "attach"]:
                Path(command[-2], disk.name).mkdir()
            if command[0] == "ditto":
                facts = {
                    "CFBundleName": "Career Architect",
                    "CFBundleExecutable": "career-architect",
                    "CFBundleShortVersionString": "3.0.0",
                }
                place = Path(command[2], "Contents")
                place.mkdir(parents=True)
                (place / "Info.plist").write_bytes(plistlib.dumps(facts))
            if command[:2] == ["hdiutil", "detach"]:
                Path(command[-1], disk.name).rmdir()
            return "  7 /Applications/Career Architect.app/Contents/MacOS/career-architect\n 8 \n"

        asked: list[str] = []
        system = MacOS(self.folder, run, apps)
        system.install(Path("app.dmg"))
        self.assertEqual(asked, ["hdiutil", "ditto", "hdiutil"])
        app = apps / "Career Architect.app"
        self.assertFalse((app / "Contents/old").exists())
        program = app / "Contents/MacOS/career-architect"
        self.assertEqual(system.menu(), [Entry(("open", "-a", str(app)), program)])
        self.assertEqual(system.version(), "3.0.0")
        self.assertEqual([path.name for path in system.running().values()], ["career-architect"])
        system.uninstall()
        self.assertEqual((system.menu(), app.exists()), ([], False))

    def test_windows(self) -> None:
        """Both installers, and what Windows says about them."""
        app = {"PSChildName": "Career Architect", "DisplayVersion": "3.0.0"}
        uninstall = {"UninstallString": '"C:\\App\\uninstall.exe"'}
        link = {"Link": "C:\\Menu\\Career Architect.lnk", "Program": "career-architect.exe"}
        run = _Commands(
            "",
            "",
            json.dumps([{**app, **uninstall}, {**app, "PSChildName": "{4-2}"}]),
            "",
            "",
            json.dumps([link]),
            json.dumps([app]),
            json.dumps([{"ProcessId": 7, "ExecutablePath": "career-architect.exe"}]),
        )
        places = {"APPDATA": str(self.folder), "LOCALAPPDATA": str(self.folder / "local")}
        system = Windows(places, run)
        system.install(Path("setup.exe"))
        system.install(Path("app.msi"))
        system.uninstall()
        start = ("cmd", "/c", "start", "", link["Link"])
        self.assertEqual(system.menu(), [Entry(start, Path(link["Program"]))])
        self.assertEqual(system.version(), "3.0.0")
        self.assertEqual(system.running(), {7: Path("career-architect.exe")})
        resize = MagicMock()
        system.make_smallest(resize)
        resize.assert_not_called()
        self.assertEqual(run.asked[0], [str(Path("setup.exe").resolve()), "/S"])
        self.assertEqual(run.asked[1][:2], ["msiexec", "/i"])
        self.assertEqual(run.asked[3], ["C:\\App\\uninstall.exe", "/S"])
        self.assertEqual(run.asked[4], ["msiexec", "/x", "{4-2}", "/qn", "/norestart"])
        self.assertIn("SetWindowPos", run.asked[-1][-1])

    def test_windows_with_short_names(self) -> None:
        """The app is found by its real name, also when the menu and the processes shorten it."""
        program = self.write("Career Architect/career-architect.exe")
        short = self.folder / "CAREER~1.EXE"
        short.symlink_to(program)
        link = json.dumps([{"Link": "Career Architect.lnk", "Program": str(short)}])
        (entry,) = self._windows(link).menu()
        self.assertEqual(entry.program, program.resolve())
        process = json.dumps([{"ProcessId": 7, "ExecutablePath": str(short)}])
        self.assertEqual(self._windows(process).running(), {7: program.resolve()})

    def test_windows_without_the_app(self) -> None:
        """Nothing is there before it is installed, and its uninstaller has an end."""
        self.assertEqual(self._windows("[]").menu(), [])
        self.assertEqual(self._windows("[null]").menu(), [])
        link = json.dumps([{"Link": "Career Architect.lnk", "Program": "career-architect.exe"}])
        listed = json.dumps([{"PSChildName": "Career Architect", "DisplayVersion": "3.0.0"}])
        self.assertFalse(self._windows(link).is_gone())
        self.assertFalse(self._windows("[]", listed).is_gone())
        self.assertTrue(self._windows("[]", "[]").is_gone())

    def _windows(self, *answers: str, **places: str) -> Windows:
        return Windows({"APPDATA": "a", "LOCALAPPDATA": "b", **places}, _Commands(*answers))

    def test_the_driver_of_edge(self) -> None:
        """Whatever letters GitHub writes the name of its folder in, or the one on the PATH."""
        driver = self.write("Edge Driver/msedgedriver.exe")
        for name in ("EdgeWebDriver", "EDGEWEBDRIVER"):
            with self.subTest(name=name):
                system = self._windows("[]", **{name: str(driver.parent)})
                self.assertEqual(system.native_driver(), str(driver))
        for on_path in ("C:\\Drivers\\msedgedriver.exe", None):
            with (
                self.subTest(on_path=on_path),
                patch.object(systems.shutil, "which", return_value=on_path),
            ):
                system = self._windows("[]", EdgeWebDriver=str(self.folder))
                self.assertEqual(system.native_driver(), on_path or "")
                self.assertEqual(self._windows("[]").native_driver(), on_path or "")
        self.assertEqual(Linux(self.folder).native_driver(), "")

    def test_the_driver_of_edge_fits_webview(self) -> None:
        """It opens only windows of its own main version, and Edge can have a newer one."""
        driver = self.write("msedgedriver.exe")
        webview = json.dumps([{"pv": "0.0.0.0"}, {"pv": "158.0.4370.45"}])
        for said, fetched in (
            ("Microsoft Edge WebDriver 158.0.4370.61 (933a6f1fcbad)", 0),
            ("Microsoft Edge WebDriver 159.0.4402.78 (933a6f1fcbad)", 1),
            ("It does not say.", 1),
        ):
            with (
                self.subTest(said=said),
                patch.object(systems, "fetch_edge_driver", return_value=Path("new")) as fetch,
            ):
                system = self._windows(webview, said, EdgeWebDriver=str(self.folder))
                self.assertEqual(system.native_driver(), "new" if fetched else str(driver))
                self.assertEqual(fetch.call_args_list, [call("158")] * fetched)

    def _fetch_driver(self, newest: str) -> tuple[Path, list[str]]:
        """Fetch a driver from a stand-in of Microsoft, and what it was asked for."""
        driver = io.BytesIO()
        with ZipFile(driver, "w") as archive:
            archive.writestr("Driver_Notes/LICENSE", "")
            archive.writestr("msedgedriver.exe", "the driver")
        asked: list[str] = []

        def answer(request: httpx.Request) -> httpx.Response:
            asked.append(str(request.url))
            said = newest.encode("utf-16") if "LATEST" in asked[-1] else driver.getvalue()
            return httpx.Response(200, content=said)

        client = partial(httpx.Client, transport=httpx.MockTransport(answer))
        with (
            patch.object(systems.httpx, "Client", client),
            patch.object(systems.tempfile, "mkdtemp", return_value=str(self.folder)),
        ):
            return systems.fetch_edge_driver("158"), asked

    def test_a_driver_of_edge_from_microsoft(self) -> None:
        """Its list of versions is written in UTF-16, and nothing but a version is asked for."""
        driver, asked = self._fetch_driver("158.0.4370.61\r\n")
        self.assertEqual(driver, self.folder / "msedgedriver.exe")
        self.assertEqual(driver.read_text(encoding="utf-8"), "the driver")
        address = "https://msedgedriver.microsoft.com"
        self.assertEqual(asked[0], f"{address}/LATEST_RELEASE_158_WINDOWS")
        self.assertEqual(asked[1:], [f"{address}/158.0.4370.61/edgedriver_win64.zip"])
        with self.assertRaisesRegex(CheckError, "names no driver of Edge for version 158"):
            self._fetch_driver("../../other")

    def test_the_driver_gets_into_the_window(self) -> None:
        """Windows needs a port for it, only for this program and only as long as it is used."""
        run = _Commands()
        system = Windows({"APPDATA": "a", "LOCALAPPDATA": "b"}, run)
        with self.assertRaises(KeyError), system.open_to_driver(Path("App/career-architect.exe")):
            self.assertEqual(len(run.asked), 1)
            raise KeyError
        self.assertEqual([command[1] for command in run.asked], ["add", "delete"])
        self.assertIn("--remote-debugging-port=0", run.asked[0])
        for command in run.asked:
            self.assertRegex(command[2], r"^HKLM\\SOFTWARE\\Policies\\Microsoft\\Edge\\WebView2\\")
            self.assertEqual(command[3:5], ["/v", "career-architect.exe"])
        run = _Commands()
        with Linux(self.folder, run).open_to_driver(Path("career-architect")):
            self.assertEqual(run.asked, [])

    def test_the_system_of_this_computer(self) -> None:
        """By the name that Python has for it."""
        with patch.dict(os.environ, {"APPDATA": "a", "LOCALAPPDATA": "b"}):
            for name, kind in (("win32", Windows), ("darwin", MacOS), ("linux", Linux)):
                self.assertIsInstance(this_system(name, self.folder), kind)


class _Driver(httpx.BaseTransport):
    """The driver of a window that shows the pages of the app."""

    def __init__(self) -> None:
        # What the app does not have, among what Cloud Mode needs.
        self.missing: Callable[[], list[str]] = lambda: ["MongoDB"]
        self.opens_on = "Main Menu"
        self.view = ""
        self.size = [1440, 900, 1440]
        self.smallest = 480
        self.refuses = ""
        self.asked: list[str] = []

    def _problem(self) -> str:
        """What the header says, as `StudioHeader.tsx` does it."""
        needed = {"Main Menu": ["MongoDB"], "Document Studio": ["MongoDB", "pdflatex"]}
        issues = [name for name in self.missing() if name in needed.get(self.view, [])]
        if len(issues) > 1:
            return f"{len(issues)} system issues"
        return f"1 issue: {issues[0]}" if issues else ""

    def _said_by(self, script: str, values: list[str]) -> Any:
        if "KeyboardEvent" in script:
            self.view = checks._VIEWS[int(values[0]) - 1]  # pylint: disable=protected-access
            return None
        if "innerWidth" in script:
            return self.size
        if not values:
            return f"{self.view} · Career Architect"
        return self._problem() if values[0] == f"{PROBLEM} span" else TEXTS.get(values[0], "")

    def handle_request(self, request: httpx.Request) -> httpx.Response:
        path = request.url.path.removeprefix("/session/one")
        self.asked.append(f"{request.method} {path}")
        said = json.loads(request.read() or b"{}")
        if self.refuses and path == self.refuses:
            return httpx.Response(500, json={"value": {"error": "no such thing"}})
        value: Any = {"element-1": "e"}
        if path == "/session":
            value = {"sessionId": "one"}
            self.view = self.opens_on
        if path == "/execute/sync":
            value = self._said_by(said["script"], said["args"])
        if path == "/window/rect":
            self.size = [max(said["width"], self.smallest)] * 3
        return httpx.Response(200, json={"value": value})


class TestWindow(unittest.TestCase):
    """The window is asked through its driver."""

    def test_waiting_ends(self) -> None:
        """With what was not there, and for how long."""
        found = iter([False, True])
        wait_for(lambda: next(found), "Nothing", 5, 0)
        with self.assertRaisesRegex(CheckError, r"^No light \(waited for 0 seconds\)$"):
            wait_for(lambda: False, "No light", 0, 0)

    def test_waiting_goes_on_when_the_window_refuses(self) -> None:
        """It does so while its page loads. The last refusal is said when it never ends."""
        look = MagicMock(side_effect=[CheckError("It loads."), True])
        wait_for(look, "Nothing", 5, 0)
        self.assertEqual(look.call_count, 2)
        look = MagicMock(side_effect=CheckError("It is gone."))
        with self.assertRaisesRegex(CheckError, r"^No light: It is gone. \(waited for 0 sec"):
            wait_for(look, "No light", 0, 0)

    def test_a_window_that_does_not_open_or_refuses(self) -> None:
        """It is said in a sentence, and the session is closed."""
        driver = _Driver()
        client = httpx.Client(transport=driver, base_url="http://driver.example")
        opener = windows.Windows(client)
        with opener.open(Path("app")) as window:
            window.click(PROBLEM)
            driver.refuses = "/element"
            with self.assertRaisesRegex(CheckError, "^The window refused /element: no such thing$"):
                window.click(PROBLEM)
        self.assertEqual(driver.asked[-1], "DELETE ")
        driver.refuses = "/session"
        with self.assertRaisesRegex(CheckError, "^The window did not open"), opener.open(Path("x")):
            self.fail("There is no window.")

    def test_the_driver_runs_until_the_end(self) -> None:
        """It starts with the first window, and is asked to stop, so that it ends its own driver."""
        process = MagicMock()
        process.poll.return_value = None
        answers = [httpx.ConnectError("not yet"), httpx.Response(200)]
        session = httpx.Response(200, json={"value": {"error": "x", "message": "no window"}})
        command = MagicMock(return_value=["driver"])
        with (
            patch.object(windows.subprocess, "Popen", return_value=process) as popen,
            patch.object(windows.time, "sleep"),
            patch.object(httpx.Client, "get", side_effect=answers),
            patch.object(httpx.Client, "post", return_value=session),
        ):
            with windows_through(command, {"PLACE": "here"}) as opener:
                popen.assert_not_called()
                for _ in range(2):
                    with self.assertRaisesRegex(CheckError, "no window"), opener.open(Path("app")):
                        self.fail("There is no window.")
                process.terminate.assert_not_called()
            popen.assert_called_once()
            self.assertEqual(popen.call_args.args, (["driver"],))
            self.assertEqual(popen.call_args.kwargs["env"]["PLACE"], "here")
            process.terminate.assert_called_once_with()
            process.kill.assert_not_called()

    def test_a_driver_that_does_not_stop(self) -> None:
        """It is killed after a while, so that nothing waits for it for ever."""
        process = MagicMock()
        process.poll.return_value = None
        process.wait.side_effect = [subprocess.TimeoutExpired("driver", 10), 0]
        with (
            patch.object(windows.subprocess, "Popen", return_value=process),
            patch.object(httpx.Client, "get", return_value=httpx.Response(200)),
            patch.object(httpx.Client, "post", side_effect=httpx.ReadTimeout("slow")),
            self.assertRaises(httpx.ReadTimeout),
            windows_through(lambda: ["driver"], {}) as opener,
            opener.open(Path("app")),
        ):
            self.fail("There is no window.")
        process.kill.assert_called_once_with()

    def test_a_driver_that_does_not_start(self) -> None:
        """What is wrong is said at once when it ended, and after a while when it is silent."""

        def wait(look: Callable[[], object], missing: str, *_: float) -> None:
            wait_for(look, missing, 1, 0.05)

        for program, said in (
            ("raise SystemExit(3)", "^The driver of the window ended with 3.$"),
            ("import time; time.sleep(60)", "^The driver of the window did not start"),
        ):
            with (
                self.subTest(program=program),
                patch.object(windows, "wait_for", wait),
                patch.object(httpx.Client, "get", side_effect=httpx.ConnectError("nobody")),
                windows_through(partial(list, [sys.executable, "-c", program]), {}) as opener,
            ):
                for _ in range(2):
                    with self.assertRaisesRegex(CheckError, said), opener.open(Path("app")):
                        self.fail("There is no window.")

    def test_the_stand_in_of_gemini(self) -> None:
        """It knows every model, and only this computer reaches it."""
        with gemini_stand_in() as address:
            self.assertTrue(address.startswith("http://127.0.0.1:"))
            self.assertIn("name", httpx.get(f"{address}/v1/models/any").json())


class _FakeSystem(System):
    """A computer with one app at a time. What goes wrong on it is up to the test."""

    brings_tools = True

    def __init__(self, folder: Path) -> None:
        super().__init__(folder / "settings", folder / "data")
        self.folder = folder
        self.installed: list[str] = []
        self.processes: dict[int, Path] = {}
        self.wrong = ""

    def _program(self) -> Path:
        old = self.installed[-1] < "2.3.1" or self.wrong == "name"
        return self.folder / ("ai-resume-studio" if old else "career-architect")

    def install(self, installer: Path) -> None:
        if self.wrong == "install":
            raise CheckError("apt-get ended with 100: no room")
        if self.wrong == "settings" and self.installed:
            self.settings.write_text("", encoding="utf-8")
        self.installed = [installer.read_text(encoding="utf-8")]
        self._program().touch()
        if self.wrong != "left":
            (self.folder / "ai-resume-studio").unlink(missing_ok=self._program().stem[0] == "c")
            self._program().touch()

    def uninstall(self) -> None:
        self.installed = []
        if self.wrong == "uninstall":
            self.settings.unlink()

    def menu(self) -> list[Entry]:
        times = 2 if self.wrong == "menu" else 1
        return [Entry(("start",), self._program())] * times if self.installed else []

    def version(self) -> str:
        return "" if self.wrong == "version" else self.installed[-1]

    def running(self) -> dict[int, Path]:
        return dict(self.processes)

    def start(self, *_: Any, **__: Any) -> None:
        """What the entry of the menu does."""
        self.processes = {1: self._program(), 2: Path("career-architect-backend")}
        for file in (self.settings, self.data / "output"):
            file.parent.mkdir(parents=True, exist_ok=True)
        if not self.settings.exists():
            self.settings.write_text(TEMPLATE.read_text(encoding="utf-8"), encoding="utf-8")
            self.settings.chmod(0o644 if self.wrong == "mode" else 0o600)

    def kill(self, number: int, _signal: int) -> None:
        """The service goes with the app, unless something is wrong with it."""
        if self.wrong == "service" and number == 1:
            del self.processes[1]
        elif number == 1:
            self.processes = {}
        else:
            del self.processes[number]

    def answer(self, address: str, **_: Any) -> httpx.Response:
        """What the service says."""
        if self.wrong == "slow":
            self.wrong = ""
            raise httpx.ConnectError("not yet")
        parts = [
            {"id": "gemini", "name": "Gemini API", "status": "ok", "detail": "It works."},
            # Nobody installed it on the computers of GitHub.
            {"id": "ollama", "name": "Local Ollama", "status": "error", "detail": "Not reached."},
            {"id": "pdflatex", "name": "pdflatex", "status": "error", "detail": "Gone."},
        ]
        if self.wrong == "gemini":
            parts[0] |= {"status": "unconfigured", "detail": "Not set up."}
        version = "2.5.0" if self.wrong == "old service" else self.installed[-1]
        said = {"components": parts[: 2 if self.tex else 3], "info": {"version": version}}
        return httpx.Response(200, json=said, request=httpx.Request("GET", address))

    tex = True


class TestPlans(_Folder):
    """What is tried on a computer, and what is said when something is wrong."""

    def setUp(self) -> None:
        super().setUp()
        self.system = _FakeSystem(self.folder)
        self.driver = _Driver()
        self.release = Release("3.0.0", self.write("new", "3.0.0"))
        self.people: list[Any] = []
        self.driver.missing = lambda: [
            *([] if self.people else ["MongoDB"]),
            *([] if self.system.tex else ["pdflatex"]),
        ]
        client = httpx.Client(transport=self.driver, base_url="http://driver.example")
        self.windows = windows.Windows(client)

    @contextmanager
    def _here(self) -> Iterator[None]:
        """The invented computer in the place of this one, where nothing takes time."""

        def wait(look: Callable[[], object], missing: str, *_: float) -> None:
            if not (look() or look()):
                raise CheckError(missing)

        people = MagicMock()
        people.find_one.side_effect = lambda: self.people
        people.insert_one.side_effect = self.people.append
        mongo = MagicMock()
        mongo.return_value.__getitem__.return_value.__getitem__.return_value = people
        with (
            patch.object(checks, "wait_for", wait),
            patch.object(windows, "wait_for", wait),
            patch.object(checks, "MongoClient", mongo),
            patch.object(checks.subprocess, "Popen", self.system.start),
            patch.object(checks.os, "kill", self.system.kill),
            patch.object(checks.httpx, "get", self.system.answer),
            patch.object(checks.shutil, "which", lambda _: "tex" if self.system.tex else None),
        ):
            yield

    def _problems(self, plan: Plan) -> dict[str, str]:
        """The tests that were tried, with what went wrong in each."""
        with self._here():
            return {result.number: result.problem for result in try_all(plan.steps())}

    def _new(self, database: str = "mongodb://127.0.0.1:27017") -> NewInstallation:
        return NewInstallation(self.system, self.release, self.windows, database)

    def _over(self, version: str = "2.3.0") -> Update:
        return Update(self.system, self.release, Release(version, self.write("old", version)))

    def test_a_new_installation(self) -> None:
        """Every test passes, under the number that it has in `docs/app-tests.md`."""
        self.system.wrong = "slow"
        problems = self._problems(self._new())
        numbers = ["INS-1", "INS-6", "SAF-6", "INS-2", "NAV-5", "INS-4", "UPD-2"]
        self.assertEqual(problems, dict.fromkeys(numbers, ""))
        settings = self.system.settings.read_text(encoding="utf-8")
        self.assertIn("\nMONGODB_URI=mongodb://127.0.0.1:27017\n", settings)
        guide = (ROOT / "docs" / "app-tests.md").read_text(encoding="utf-8")
        for number in (*numbers, "UPD-1", "UPD-3"):
            self.assertRegex(guide, rf"(?m)^\| ☐ \| {number} ")

    def test_a_computer_without_tex(self) -> None:
        """The Document Studio says that it is missing, and nothing else is."""
        self.system.tex = False
        self.system.brings_tools = False
        self.assertEqual(set(self._problems(self._new()).values()), {""})
        self.setUp()
        self.system.tex = False
        self.system.brings_tools = False
        self.driver.missing = list
        problems = self._problems(self._new())
        self.assertEqual(problems["INS-2"], "The window does not say 'MongoDB'")
        self.assertEqual(problems["INS-4"], "The header does not say '1 issue: pdflatex'")

    def test_the_app_calls_its_parts_like_this(self) -> None:
        """What is left out, or may be missing, is found by the names that the service gives."""
        parts = run_health_probes(cloudinary_client=MagicMock(), github_deploy=MagicMock())
        self.assertLessEqual({"gemini", "ollama"}, {part.component_id for part in parts})
        self.assertLessEqual({"MongoDB", "pdflatex"}, {part.name for part in parts})
        shown = (ROOT / "frontend/src/components/StudioHeader.tsx").read_text(encoding="utf-8")
        for part in (VERSION, PROBLEM):
            self.assertIn(part.strip("[]"), shown)

    def test_an_error_that_nobody_thought_of(self) -> None:
        """It fails its test, the log says where it happened, and the next one goes on."""
        read = MagicMock(side_effect=KeyError("Link"))
        steps = [Step("A", "Reads", read), Step("B", "Goes on", lambda: None)]
        log = io.StringIO()
        with redirect_stderr(log):
            first, second = list(try_all(steps))
        self.assertEqual((first.problem, second.problem), ("KeyError: 'Link'", ""))
        self.assertIn("Traceback", log.getvalue())

    def test_without_the_driver_of_the_window(self) -> None:
        """What needs no window is tried in any case."""
        with patch.object(self.windows, "open", side_effect=CheckError("The driver is gone.")):
            problems = self._problems(self._new())
        gone = "The driver is gone."
        self.assertEqual(
            problems,
            {"INS-1": "", "INS-6": "", "SAF-6": "", "INS-2": gone, "NAV-5": gone, "INS-4": gone,
             "UPD-2": ""},
        )  # fmt: skip

    def test_a_window_that_stays_open(self) -> None:
        """The app is ended, so that it does not answer in the next test, also after a failure."""
        real = self.driver.handle_request
        left: list[dict[int, Path]] = []

        def answer(request: httpx.Request) -> httpx.Response:
            if request.url.path == "/session":
                left.append(self.system.processes)
                self.system.start()
            if request.method == "DELETE" and len(left) == 2:
                raise httpx.ReadTimeout("The driver hangs.")
            return real(request)

        with patch.object(self.driver, "handle_request", answer):
            problems = self._problems(self._new())
        self.assertEqual(problems.pop("NAV-5"), "The driver hangs.")
        self.assertEqual(set(problems.values()), {""})
        self.assertEqual([*left, self.system.processes], [{}] * 4)

    def test_a_program_that_ends_before_it_is_killed(self) -> None:
        """Nothing is wrong with that, as long as it is gone."""

        def kill(number: int, _signal: int) -> None:
            self.system.kill(number, _signal)
            raise ProcessLookupError

        with self._here(), patch.object(checks.os, "kill", kill):
            results = list(try_all(self._over().steps()))
        self.assertEqual({result.problem for result in results}, {""})

    def test_without_a_window_or_modes(self) -> None:
        """What a system cannot do is not tried."""
        self.system.has_modes = False
        plan = NewInstallation(self.system, self.release)
        self.assertEqual(list(self._problems(plan)), ["INS-1", "SAF-6", "UPD-2"])

    def test_what_is_wrong_with_a_new_installation(self) -> None:
        """One sentence names it, and the tests that need the failed one are not tried."""
        for wrong, number, said in (
            ("install", "INS-1", "apt-get ended with 100: no room"),
            ("menu", "INS-1", "The menu has 2 entries"),
            ("version", "INS-1", "The system says that version none is installed."),
            ("mode", "INS-6", "Others can open the settings file: its mode is 644."),
            ("service", "SAF-6", "The background service is left"),
            ("gemini", "INS-4", "Gemini API does not work: Not set up."),
            ("uninstall", "UPD-2", "The settings file went with the app."),
        ):
            with self.subTest(wrong=wrong):
                self.setUp()
                self.system.wrong = wrong
                self.assertIn(said, self._problems(self._new())[number])
        self.setUp()
        self.system.wrong = "install"
        self.assertEqual(self._problems(self._new())["UPD-2"], "Not tried, because INS-1 failed.")
        self.setUp()
        self.system.wrong = "service"
        failed = [number for number, said in self._problems(self._new()).items() if said]
        self.assertEqual((failed, self.system.processes), (["SAF-6"], {}))

    def test_what_is_wrong_with_the_window(self) -> None:
        """It opens elsewhere, stays large, is too small, or scrolls sideways."""
        for change, number, said in (
            ({"opens_on": "Applications"}, "INS-2", "does not open on the Main Menu"),
            ({"smallest": 900}, "NAV-5", "does not become 480 pixels small"),
            ({"smallest": 300}, "NAV-5", "The window became 300 × 300 pixels small."),
        ):
            with self.subTest(said=said):
                self.setUp()
                vars(self.driver).update(change)
                self.assertIn(said, self._problems(self._new())[number])
        self.setUp()
        window = MagicMock(spec=Window)
        window.run.side_effect = lambda script, *_: [480, 480, 512] if "inner" in script else None
        with self._here(), self.assertRaisesRegex(CheckError, "Main Menu needs 512 of 480 pixels"):
            checks.fits_when_smallest(window)

    def test_an_update(self) -> None:
        """From a version whose program had another name, and whose service can stay."""
        for version in ("2.3.0", "2.5.0"):
            with self.subTest(version=version):
                self.setUp()
                numbers = ["INS-1", "UPD-1", "UPD-3", "SAF-6"]
                self.assertEqual(self._problems(self._over(version)), dict.fromkeys(numbers, ""))
                settings = self.system.settings.read_text(encoding="utf-8")
                self.assertTrue(settings.endswith("# Written before the update.\n"))

    def test_what_is_wrong_with_an_update(self) -> None:
        """Lost settings, an older service, an older name, and an older program."""
        for wrong, number, said in (
            ("settings", "UPD-1", "The update changed .env."),
            ("old service", "UPD-1", "The background service is still that of version 2.5.0."),
            ("name", "UPD-3", "The menu starts a program that is called ai-resume-studio."),
            ("left", "UPD-3", "The program of the older version is left: ai-resume-studio."),
            ("service", "SAF-6", "The background service is left"),
        ):
            with self.subTest(wrong=wrong):
                self.setUp()
                self.system.wrong = wrong
                self.assertIn(said, self._problems(self._over())[number])

    def test_a_computer_where_the_app_is_used(self) -> None:
        """Nothing is installed over the app or the settings of somebody."""
        self.system.settings.parent.mkdir(parents=True)
        self.system.settings.write_text("MINE=1", encoding="utf-8")
        for plan in (self._new(), self._over()):
            self.assertIn("is used on this computer already", self._problems(plan)["INS-1"])
        self.assertEqual(self.system.installed, [])
        self.assertEqual(self.system.settings.read_text(encoding="utf-8"), "MINE=1")

    def test_only_an_empty_database_of_this_computer_is_filled(self) -> None:
        """Never one of somebody, and never one elsewhere."""
        with self._here():
            for address in ("mongodb+srv://a.example", "mongodb://127.0.0.1.example/", ""):
                with self.assertRaisesRegex(CheckError, "Only a database of this computer"):
                    fill_database(address)
            fill_database("mongodb://localhost:27017")
            with self.assertRaisesRegex(CheckError, "The database is not empty."):
                fill_database("mongodb://localhost:27017")
        settings = self.write(".env", "GEMINI_API_KEY=\n")
        with self.assertRaisesRegex(CheckError, "0 lines for MONGODB_URI"):
            fill_settings(settings, "mongodb://localhost:27017")

    def test_a_command_that_never_ends(self) -> None:
        """It fails its test, and the next one goes on."""
        wait = MagicMock(side_effect=subprocess.TimeoutExpired("apt-get", 1))
        steps = [Step("A", "Waits", wait), Step("B", "Goes on", lambda: None)]
        first, second = list(try_all(steps))
        self.assertIn("did not end in time", first.problem)
        self.assertEqual(second.problem, "")
        with self.assertRaises(NotImplementedError):
            Plan(self.system, self.release).steps()


class TestCommand(_Folder):
    """The command that the workflow runs."""

    def _run(self, *arguments: str, results: Iterable[Result] = ()) -> tuple[int, str]:
        said = io.StringIO()
        github = {
            check_installers.SUMMARY_ENV: str(self.folder / "page.md"),
            check_installers.GITHUB_ENV: "true",
        }
        with (
            redirect_stdout(said),
            redirect_stderr(said),
            patch.object(check_installers, "try_all", lambda _: iter(results)),
            patch.dict(os.environ, github),
        ):
            code = check_installers.main(arguments, _FakeSystem(self.folder))
        return code, said.getvalue()

    def test_the_results_are_shown(self) -> None:
        """In the log, in a table on the page of the job, and a failure also for everybody."""
        new = self.write("Career.Architect_3.1.0_x64-setup.exe")
        old = self.write("Career.Architect_3.0.0-rc.1_x64-setup.exe")
        problem = "100% of <it> | is\nleft: 1, 2"
        results = [Result("INS-1", "It starts."), Result("SAF-6", "Nothing, or: all.", problem)]
        code, said = self._run(str(new), "--over", str(old), results=results)
        self.assertEqual(code, 1)
        self.assertEqual(
            said,
            f"INS-1: It starts. ✅\nSAF-6: Nothing, or: all. ❌ {problem}\n"
            "::error title=SAF-6%3A Nothing%2C or%3A all.::100%25 of <it> | is%0Aleft: 1, 2\n",
        )
        page = (self.folder / "page.md").read_text(encoding="utf-8")
        self.assertIn(f"### {new.name} over {old.name}\n", page)
        row = "| SAF-6 | Nothing, or: all. | ❌ 100% of &lt;it&gt; \\| is left: 1, 2 |\n"
        self.assertTrue(page.endswith(f"| :--- |\n| INS-1 | It starts. | ✅ |\n{row}"), page)
        self.assertEqual(self._run(str(new), results=results[:1])[0], 0)

    def test_the_table_is_written_whatever_ends_the_program(self) -> None:
        """An error that nobody thought of, and somebody who stops the job."""
        new = str(self.write("Career.Architect_3.1.0_amd64.deb"))

        def results(end: BaseException) -> Iterator[Result]:
            yield Result("INS-1", "It starts.")
            raise end

        code, said = self._run(new, results=results(ValueError("no such\nvalue")))
        self.assertEqual(code, 1)
        self.assertIn("Traceback", said)
        self.assertRegex(said, r"(?m)^::error title=.*::ValueError: no such%0Avalue$")
        page = self.folder / "page.md"
        said = page.read_text(encoding="utf-8")
        self.assertRegex(said, r"✅ \|\n\| – .*ValueError: no such value")
        page.unlink()
        with self.assertRaises(KeyboardInterrupt):
            self._run(new, results=results(KeyboardInterrupt()))
        self.assertTrue(page.read_text(encoding="utf-8").endswith("| INS-1 | It starts. | ✅ |\n"))

    def test_nothing_is_said_to_github_elsewhere(self) -> None:
        """There is no page of a job on the computer of somebody."""
        said = io.StringIO()
        elsewhere = {check_installers.SUMMARY_ENV: "", check_installers.GITHUB_ENV: ""}
        with redirect_stdout(said), patch.dict(os.environ, elsewhere):
            check_installers.Report("x").add(Result("INS-1", "It starts.", "It does not."))
        self.assertEqual(said.getvalue(), "INS-1: It starts. ❌ It does not.\n")

    def test_the_results_are_shown_in_every_character_set(self) -> None:
        """A log of Windows is written in cp1252, which knows neither ✅ nor ❌."""
        in_cp1252 = {
            **os.environ,
            "PYTHONIOENCODING": "cp1252",
            "PYTHONUTF8": "0",
            # Nothing of it belongs on the page of a job that runs this test.
            check_installers.SUMMARY_ENV: "",
        }

        def run(*program: str, log: Any = subprocess.PIPE) -> subprocess.CompletedProcess[bytes]:
            return subprocess.run(
                [sys.executable, "-c", *program],
                cwd=ROOT, env=in_cp1252, stdout=log, stderr=subprocess.STDOUT, check=False,
            )  # fmt: skip

        self.assertIn(b"UnicodeEncodeError", run("print('✅')").stdout)
        program = """
import sys
from scripts import check_installers
from scripts.installer_check.checks import Result
results = [Result("INS-1", "It starts."), Result("SAF-6", "It ends.", "Il est resté là")]
check_installers.try_all = lambda _: iter(results)
sys.exit(check_installers.main(sys.argv[1:]))
"""
        new = str(self.write("Career.Architect_3.1.0_x64-setup.exe"))
        file = self.folder / "log.txt"
        with file.open("wb") as log:
            self.assertEqual(run(program, new, log=log).returncode, 1)
        for said in (run(program, new).stdout, file.read_bytes()):
            self.assertIn("INS-1: It starts. ✅", said.decode("utf-8"))
            self.assertIn("SAF-6: It ends. ❌ Il est resté là", said.decode("utf-8"))

    def test_the_driver_is_started_when_it_is_named(self) -> None:
        """With the stand-in of Gemini in the place of the real one, and what the system has."""
        new = self.write("Career.Architect_3.1.0_amd64.deb")
        for options, there, native in (
            (["--native-driver", "b"], "c", ["--native-driver", "b"]),
            ([], "c", ["--native-driver", "c"]),
            ([], "", []),
        ):
            with (
                self.subTest(options=options, there=there),
                patch.object(check_installers, "windows_through") as through,
                patch.object(_FakeSystem, "native_driver", return_value=there),
            ):
                self.assertEqual(self._run(str(new), "--driver", "a", *options)[0], 0)
                command, places = through.call_args.args
                self.assertEqual(command(), ["a", *native])
                address = places["GOOGLE_GEMINI_BASE_URL"]
                self.assertTrue(address.startswith("http://127.0.0.1:"))

    def test_what_is_no_installer(self) -> None:
        """A file with another name, and one that is not there."""
        for name in (str(self.write("notes.txt")), "Career.Architect_3.1.0_amd64.deb"):
            code, said = self._run(name)
            self.assertEqual(code, 1)
            self.assertIn("is not an installer of the app.", said)
            self.assertNotIn("Traceback", said)
        page = (self.folder / "page.md").read_text(encoding="utf-8")
        self.assertEqual(page.count("is not an installer of the app. |\n"), 2)


class TestWorkflow(_Folder):
    """The workflow cannot change a release, or stop one."""

    def _text(self, name: str) -> str:
        return (ROOT / ".github" / "workflows" / name).read_text(encoding="utf-8")

    def test_it_only_reads_and_is_only_started_by_hand(self) -> None:
        """No other workflow knows it."""
        text = self._text("installers.yml")
        starts = re.search(r"(?m)^on:\n((?:  .*\n)+)", text)
        by = re.findall(r"(?m)^  (\w+):", starts[1] if starts else "")
        self.assertEqual(by, ["workflow_dispatch"])
        self.assertIn("\npermissions:\n  contents: read\n\n", text)
        self.assertEqual((text.count("permissions:"), text.count("secrets.")), (1, 0))
        for other in ("ci.yml", "release.yml"):
            self.assertNotRegex(self._text(other), "installers.yml|Try the Installers|workflow_run")

    def _run_step(self, name: str, **places: str) -> subprocess.CompletedProcess[str]:
        """Run a step as GitHub does, in a shell that knows nothing but these places."""
        step = re.search(
            rf"(?m)^      - name: {re.escape(name)}\n(?:        .*\n)*?"
            r"        run: \|\n((?:          .*\n|\n)+)",
            self._text("installers.yml"),
        )
        assert step, f"There is no step {name}."
        script = self.write("step.sh", textwrap.dedent(step[1]))
        return subprocess.run(
            ["bash", "--noprofile", "--norc", "-eo", "pipefail", str(script)],
            cwd=self.folder, capture_output=True, text=True, check=False,
            env={"PATH": f"{self.folder / 'bin'}:/usr/bin:/bin", **places},
        )  # fmt: skip

    def test_the_step_that_tries_an_installer(self) -> None:
        """It starts on every system, also where the shell does not know the driver of Edge."""
        self.write("bin/python", "#!/bin/sh\nprintf '%s\\n' \"$@\"\n").chmod(0o755)
        self.write("bin/openbox", "#!/bin/sh\n").chmod(0o755)
        self.write("bin/xvfb-run", '#!/bin/sh\nshift 2\nexec "$@"\n').chmod(0o755)
        new = self.write("installers/new/Career Architect_3.1.0_x64.any").relative_to(self.folder)
        program = ["-m", "scripts.check_installers", str(new)]
        window = ["--driver", "tauri-driver", "--database", "mongodb://127.0.0.1:27017"]
        for name, in_window in (("Linux", "yes"), ("Windows", "yes"), ("macOS", "")):
            with self.subTest(system=name):
                done = self._run_step(
                    "Install, kill, update and remove the app",
                    RUNNER_OS=name, IN_WINDOW=in_window,
                )  # fmt: skip
                self.assertEqual((done.returncode, done.stderr), (0, ""))
                self.assertEqual(done.stdout.splitlines(), program + window * bool(in_window))
        old = self.write("installers/old/Career Architect_3.0.0_x64.any").relative_to(self.folder)
        done = self._run_step(
            "Install, kill, update and remove the app", RUNNER_OS="Windows", IN_WINDOW=""
        )
        self.assertEqual(done.stdout.splitlines(), [*program, "--over", str(old)], done.stderr)

    def test_which_releases_are_tried(self) -> None:
        """The latest one by its number, over the one before it and over v2.3.0."""
        tags = "v3.0.0\\nv2.10.0\\nv2.5.0\\nv2.3.0\\nv2.2.0\\n"
        self.write("gh", f"#!/bin/sh\nprintf '{tags}'\n").chmod(0o755)
        script = ROOT / ".github" / "scripts" / "find-releases.sh"
        for arguments, version, over in (
            ([], "v3.0.0", ["", "v2.10.0", "v2.3.0"]),
            (["", ""], "v3.0.0", ["", "v2.10.0", "v2.3.0"]),
            (["v2.5.0"], "v2.5.0", ["", "v2.3.0"]),
            (["v3.0.0", "v2.5.0"], "v3.0.0", ["", "v2.3.0", "v2.5.0"]),
            (["v9.9.9"], "", []),
            (["v2.2.0"], "", []),
            (["v3.0.0", "$(id)"], "", []),
        ):
            with self.subTest(arguments=arguments):
                done = subprocess.run(
                    ["bash", str(script), *arguments],
                    capture_output=True, text=True, check=False,
                    env={**os.environ, "PATH": f"{self.folder}:{os.environ['PATH']}",
                         "GITHUB_REPOSITORY": "somebody/app"},
                )  # fmt: skip
                self.assertEqual(done.returncode, 0 if version else 1)
                if version:
                    said = dict(line.split("=", 1) for line in done.stdout.splitlines())
                    self.assertEqual((said["version"], json.loads(said["over"])), (version, over))
                else:
                    self.assertIn("There is no published release", done.stderr)


if __name__ == "__main__":
    unittest.main()
