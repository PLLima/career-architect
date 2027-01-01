"""
How the installer check installs, starts, finds and removes the app on each system, without any of
them.
"""

from __future__ import annotations

import ctypes
import io
import json
import os
import plistlib
import sys
import unittest
from collections.abc import Sequence
from functools import partial
from pathlib import Path
from typing import Any
from unittest.mock import MagicMock, call, patch
from zipfile import ZipFile

import httpx

from scripts.installer_check import systems
from scripts.installer_check.systems import (
    CheckError,
    Entry,
    Linux,
    MacOS,
    Windows,
    run_command,
    this_system,
)
from tests.installer_fixtures import Commands, FolderTest


class TestSystems(FolderTest):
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
        run = Commands("", "", "3.0.0\n")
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
        run = Commands(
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
        self.assertEqual(run.asked[0], [str(Path("setup.exe").resolve()), "/S"])
        self.assertEqual(run.asked[1][:2], ["msiexec", "/i"])
        self.assertEqual(run.asked[3], ["C:\\App\\uninstall.exe", "/S"])
        self.assertEqual(run.asked[4], ["msiexec", "/x", "{4-2}", "/qn", "/norestart"])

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
        return Windows({"APPDATA": "a", "LOCALAPPDATA": "b", **places}, Commands(*answers))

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
        run = Commands()
        system = Windows({"APPDATA": "a", "LOCALAPPDATA": "b"}, run)
        with self.assertRaises(KeyError), system.open_to_driver(Path("App/career-architect.exe")):
            self.assertEqual(len(run.asked), 1)
            raise KeyError
        self.assertEqual([command[1] for command in run.asked], ["add", "delete"])
        self.assertIn("--remote-debugging-port=0", run.asked[0])
        for command in run.asked:
            self.assertRegex(command[2], r"^HKLM\\SOFTWARE\\Policies\\Microsoft\\Edge\\WebView2\\")
            self.assertEqual(command[3:5], ["/v", "career-architect.exe"])
        run = Commands()
        with Linux(self.folder, run).open_to_driver(Path("career-architect")):
            self.assertEqual(run.asked, [])

    def test_the_smallest_window_of_windows(self) -> None:
        """Only the visible window of the app is shrunk; other programs and hidden ones are not."""
        windows = {11: (5, True), 12: (7, False), 13: (7, True), 14: (7, True)}

        def find(_parent: None, after: int | None, _kind: None, title: str) -> int | None:
            self.assertEqual(title, "Career Architect")
            return next((window for window in windows if window > (after or 0)), None)

        def owner(window: int, program: Any) -> None:
            program._obj.value = windows[window][0]  # pylint: disable=protected-access

        user32 = MagicMock()
        user32.FindWindowExW.side_effect = find
        user32.GetWindowThreadProcessId.side_effect = owner
        user32.IsWindowVisible.side_effect = lambda window: int(windows[window][1])
        user32.IsZoomed.return_value = 1
        user32.SetWindowPos.return_value = 1
        places = {"APPDATA": str(self.folder), "LOCALAPPDATA": str(self.folder)}
        programs = json.dumps(
            [
                {"ProcessId": 5, "ExecutablePath": "msedgewebview2.exe"},
                {"ProcessId": 7, "ExecutablePath": "CAREER-ARCHITECT.EXE"},
            ]
        )
        resize = MagicMock()
        win_ctypes = {
            "WinDLL": MagicMock(return_value=user32),
            "get_last_error": MagicMock(return_value=5),
        }
        with patch.dict(vars(ctypes), win_ctypes):
            Windows(places, Commands(programs)).make_smallest(resize)
            resize.assert_not_called()
            user32.ShowWindow.assert_called_once_with(13, 9)
            user32.SetWindowPos.assert_called_once()
            self.assertEqual(user32.SetWindowPos.call_args[0][:6], (13, None, 0, 0, 1, 1))
            with self.assertRaisesRegex(CheckError, "No visible window has the name of the app."):
                Windows(places, Commands("[]")).make_smallest(resize)
            user32.SetWindowPos.return_value = 0
            with self.assertRaisesRegex(
                CheckError, r"Windows refused to resize the window \(error 5\)\."
            ):
                Windows(places, Commands(programs)).make_smallest(resize)

    def test_the_system_of_this_computer(self) -> None:
        """By the name that Python has for it."""
        with patch.dict(os.environ, {"APPDATA": "a", "LOCALAPPDATA": "b"}):
            for name, kind in (("win32", Windows), ("darwin", MacOS), ("linux", Linux)):
                self.assertIsInstance(this_system(name, self.folder), kind)


if __name__ == "__main__":
    unittest.main()
