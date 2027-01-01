"""How each system installs, starts, finds and removes the app."""

from __future__ import annotations

import ctypes
import json
import os
import plistlib
import re
import shutil
import subprocess
import tempfile
from abc import ABC, abstractmethod
from collections.abc import Callable, Collection, Iterator, Mapping, Sequence
from contextlib import contextmanager
from ctypes import byref, c_int, c_uint, c_ulong, c_void_p, c_wchar_p
from dataclasses import dataclass
from io import BytesIO
from itertools import repeat
from pathlib import Path
from typing import Any
from zipfile import ZipFile

import httpx

APP = "Career Architect"
IDENTIFIER = "com.pllima.career-architect"
PACKAGE = "career-architect"

# An installer brings the programs that build the PDFs, which are large.
_COMMAND_SECONDS = 1_500
# An installation that is done, and one that wants the computer to start again some time.
_DONE = (0, 3010)


class CheckError(Exception):
    """Something is not as it should be, in one sentence."""


Run = Callable[[Sequence[str]], str]


def run_command(command: Sequence[str]) -> str:
    """What a command says that has to succeed."""
    done = subprocess.run(
        list(command),
        capture_output=True,
        # What is read from it is plain ASCII. The rest can be in any character set of Windows.
        encoding="utf-8",
        errors="replace",
        timeout=_COMMAND_SECONDS,
        check=False,
    )
    if done.returncode not in _DONE:
        said = " ".join((done.stderr or done.stdout).split())[-400:]
        raise CheckError(f"{Path(command[0]).name} ended with {done.returncode}: {said}")
    return done.stdout


@dataclass(frozen=True)
class Entry:
    """The app in the menu of the system."""

    # Starts it as the menu does.
    start: tuple[str, ...]
    program: Path


class System(ABC):
    """A system that the app can be installed on. `run` runs a command on it."""

    # Whether the settings file has to be readable by its owner only.
    has_modes = True
    # Whether the installer brings the programs that build the PDFs.
    brings_tools = False

    def __init__(self, settings: Path, data: Path, run: Run = run_command) -> None:
        # The folders that belong to the person, and stay when the app goes.
        self.settings = settings / IDENTIFIER / ".env"
        self.data = data / IDENTIFIER
        self.run = run

    @abstractmethod
    def install(self, installer: Path) -> None:
        """Install the app, or a newer version over the one that is there."""

    @abstractmethod
    def uninstall(self) -> None:
        """Remove the app in the way that the system offers."""

    @abstractmethod
    def menu(self) -> list[Entry]:
        """Every entry of the menu with the name of the app."""

    @abstractmethod
    def version(self) -> str:
        """The version that the system says is installed."""

    def is_gone(self) -> bool:
        """Whether the app was removed to the end."""
        return not self.menu()

    @abstractmethod
    def running(self) -> dict[int, Path]:
        """The programs that are running, by their numbers."""

    def native_driver(self) -> str:
        """The driver of the system's browser engine; empty when `tauri-driver` finds it."""
        return ""

    @contextmanager
    def open_to_driver(self, program: Path) -> Iterator[None]:
        """Let the driver into the window of a program, and close it again."""
        del program
        yield

    def make_smallest(self, resize: Callable[[int, int], None]) -> None:
        """Make the window of the app as small as it goes."""
        resize(1, 1)


class Linux(System):
    """Ubuntu, with the `.deb`. Packages are installed below `root`."""

    brings_tools = True

    def __init__(self, home: Path, run: Run = run_command, root: Path = Path("/")) -> None:
        super().__init__(home / ".config", home / ".local" / "share", run)
        self.root = root

    def install(self, installer: Path) -> None:
        options = ["-y", "--no-install-recommends", "-o", "Acquire::Retries=3"]
        self.run(["sudo", "apt-get", "install", *options, str(installer.resolve())])

    def uninstall(self) -> None:
        self.run(["sudo", "apt-get", "remove", "-y", PACKAGE])

    def menu(self) -> list[Entry]:
        entries = []
        for file in sorted((self.root / "usr/share/applications").glob("*.desktop")):
            lines = file.read_text(encoding="utf-8", errors="replace").splitlines()
            said = dict(line.split("=", 1) for line in reversed(lines) if "=" in line)
            if said.get("Name") == APP:
                program = self.root / "usr/bin" / said.get("Exec", "").split(" ")[0]
                entries.append(Entry((str(program),), program))
        return entries

    def version(self) -> str:
        return self.run(["dpkg-query", "-W", "-f", "${Version}", PACKAGE]).strip()

    def running(self) -> dict[int, Path]:
        found = {}
        for link in Path("/proc").glob("[0-9]*/exe"):
            try:
                found[int(link.parent.name)] = link.readlink()
            except OSError:
                continue  # It ended meanwhile, or belongs to somebody else.
        return found


class MacOS(System):
    """macOS, with the `.dmg`: the app is a folder that is copied to the others."""

    def __init__(
        self, home: Path, run: Run = run_command, apps: Path = Path("/Applications")
    ) -> None:
        support = home / "Library" / "Application Support"
        super().__init__(support, support, run)
        self.apps = apps

    def _installed(self) -> dict[Path, dict[str, Any]]:
        found = {}
        for facts in sorted(self.apps.glob("*.app/Contents/Info.plist")):
            said = plistlib.loads(facts.read_bytes())
            if said.get("CFBundleName") == APP:
                found[facts.parent.parent] = said
        return found

    def install(self, installer: Path) -> None:
        with tempfile.TemporaryDirectory() as disk:
            options = ["-nobrowse", "-readonly", "-mountpoint", disk]
            self.run(["hdiutil", "attach", *options, str(installer)])
            try:
                for app in Path(disk).glob("*.app"):
                    # What the Finder does after "Replace".
                    shutil.rmtree(self.apps / app.name, ignore_errors=True)
                    self.run(["ditto", str(app), str(self.apps / app.name)])
            finally:
                self.run(["hdiutil", "detach", "-force", disk])

    def uninstall(self) -> None:
        for app in self._installed():
            shutil.rmtree(app)

    def menu(self) -> list[Entry]:
        return [
            Entry(("open", "-a", str(app)), app / "Contents/MacOS" / said["CFBundleExecutable"])
            for app, said in self._installed().items()
        ]

    def version(self) -> str:
        return " and ".join(
            str(said["CFBundleShortVersionString"]) for said in self._installed().values()
        )

    def running(self) -> dict[int, Path]:
        lines = self.run(["ps", "-axo", "pid=,comm="]).splitlines()
        parts = (line.split(maxsplit=1) for line in lines)
        return {int(part[0]): Path(part[1]) for part in parts if len(part) == 2}


# What is installed, for one account or for all of them.
_INSTALLED = r"""
$places = 'HKCU:\Software', 'HKLM:\Software', 'HKLM:\Software\WOW6432Node'
$found = $places | ForEach-Object {
  Get-ItemProperty "$_\Microsoft\Windows\CurrentVersion\Uninstall\*" -ErrorAction SilentlyContinue
} | Where-Object DisplayName -eq 'Career Architect' |
  Select-Object PSChildName, DisplayVersion, UninstallString
"""
_MENU = r"""
$shell = New-Object -ComObject WScript.Shell
$folders = 'Programs', 'CommonPrograms' |
  ForEach-Object { [Environment]::GetFolderPath($_) } | Where-Object { $_ }
$found = Get-ChildItem $folders -Recurse -Filter 'Career Architect.lnk' | ForEach-Object {
  [pscustomobject]@{ Link = $_.FullName; Program = $shell.CreateShortcut($_.FullName).TargetPath }
}
"""
_RUNNING = """
$found = Get-CimInstance Win32_Process | Where-Object ExecutablePath |
  Select-Object ProcessId, ExecutablePath
"""
# The versions of WebView2, for all accounts or for this one.
_WEBVIEW = r"""
$webview = 'Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}'
$places = 'HKLM:\SOFTWARE\WOW6432Node', 'HKLM:\SOFTWARE', 'HKCU:\Software'
$found = $places | ForEach-Object {
  Get-ItemProperty "$_\$webview" -ErrorAction SilentlyContinue
} | Select-Object pv
"""
_EDGE_DRIVERS = "https://msedgedriver.microsoft.com"
# What WebView2 is started with for a program, by the name of its file.
_WEBVIEW_ARGUMENTS = (
    r"HKLM\SOFTWARE\Policies\Microsoft\Edge\WebView2\AdditionalBrowserArguments"
)
_AS_JSON = "\nConvertTo-Json -Compress -InputObject @($found)"
# Its place among the other windows stays, and it does not get the keyboard.
_ONLY_MOVE = 0x0004 | 0x0010
# `SW_RESTORE`: brings a maximized window back so Windows applies a new size.
_RESTORE = 9


def shrink_window(user32: Any, programs: Collection[int]) -> None:
    """
    Ask the visible window of a program for one pixel, so that it becomes as small as it allows.
    A program can have other windows that nobody sees: this one is visible and has the app's name.
    """
    user32.FindWindowExW.argtypes = (c_void_p, c_void_p, c_wchar_p, c_wchar_p)
    user32.FindWindowExW.restype = c_void_p
    user32.GetWindowThreadProcessId.argtypes = (c_void_p, c_void_p)
    user32.IsWindowVisible.argtypes = (c_void_p,)
    user32.IsWindowVisible.restype = c_int
    user32.IsZoomed.argtypes = (c_void_p,)
    user32.IsZoomed.restype = c_int
    user32.ShowWindow.argtypes = (c_void_p, c_int)
    user32.ShowWindow.restype = c_int
    user32.SetWindowPos.argtypes = (c_void_p, c_void_p, *repeat(c_int, 4), c_uint)
    user32.SetWindowPos.restype = c_int
    window = None
    while window := user32.FindWindowExW(None, window, None, APP):
        program = c_ulong()
        user32.GetWindowThreadProcessId(window, byref(program))
        if program.value in programs and user32.IsWindowVisible(window):
            if user32.IsZoomed(window):
                user32.ShowWindow(window, _RESTORE)
            if not user32.SetWindowPos(window, None, 0, 0, 1, 1, _ONLY_MOVE):
                error = vars(ctypes)["get_last_error"]()
                raise CheckError(f"Windows refused to resize the window (error {error}).")
            return
    raise CheckError("No visible window has the name of the app.")


def _long(path: str) -> Path:
    """
    A path with the names that people see. The `.msi` writes the short ones of old into its
    shortcuts, such as CAREER~1.EXE for career-architect.exe.
    """
    return Path(path).resolve() if "~" in path else Path(path)


def _main_version(said: str) -> str:
    """The first number of the version in a text; 0 when there is none."""
    found = re.search(r"\d+(?=(?:\.\d+){3})", said)
    return found[0] if found else "0"


def fetch_edge_driver(main_version: str) -> Path:
    """The newest driver of Edge for a version, from Microsoft, as GitHub gets its own."""
    with httpx.Client(base_url=_EDGE_DRIVERS, timeout=120) as client:
        newest = client.get(f"/LATEST_RELEASE_{main_version}_WINDOWS").raise_for_status()
        version = newest.content.decode("utf-16").strip()
        if not re.fullmatch(r"\d+(?:\.\d+){3}", version):
            raise CheckError(f"Microsoft names no driver of Edge for version {main_version}.")
        archive = client.get(f"/{version}/edgedriver_win64.zip").raise_for_status().content
    # The folder stays: Windows does not remove the file of a program that may still run.
    with ZipFile(BytesIO(archive)) as opened:
        return Path(opened.extract("msedgedriver.exe", tempfile.mkdtemp()))


class Windows(System):
    """Windows, with the `.exe` for one account or the `.msi` for all of them."""

    has_modes = False

    def __init__(self, places: Mapping[str, str], run: Run = run_command) -> None:
        # Windows does not tell capital letters from small ones in these names.
        self.places = {name.upper(): value for name, value in places.items()}
        settings, data = self.places["APPDATA"], self.places["LOCALAPPDATA"]
        super().__init__(Path(settings), Path(data), run)

    def _powershell(self, script: str) -> str:
        return self.run(["powershell", "-NoProfile", "-NonInteractive", "-Command", script])

    def _found(self, script: str) -> list[dict[str, Any]]:
        # PowerShell says [null] when a command found nothing because it failed.
        return [found for found in json.loads(self._powershell(script + _AS_JSON)) if found]

    def install(self, installer: Path) -> None:
        if installer.suffix == ".msi":
            self.run(["msiexec", "/i", str(installer.resolve()), "/qn", "/norestart"])
        else:
            self.run([str(installer.resolve()), "/S"])

    def uninstall(self) -> None:
        for app in self._found(_INSTALLED):
            if app["PSChildName"].startswith("{"):
                self.run(["msiexec", "/x", app["PSChildName"], "/qn", "/norestart"])
            else:
                self.run([app["UninstallString"].strip('"'), "/S"])

    def menu(self) -> list[Entry]:
        return [
            Entry(("cmd", "/c", "start", "", entry["Link"]), _long(entry["Program"]))
            for entry in self._found(_MENU)
        ]

    def version(self) -> str:
        return " and ".join(str(app["DisplayVersion"]) for app in self._found(_INSTALLED))

    def is_gone(self) -> bool:
        # The uninstaller goes on after its command ended, and leaves the list of programs last.
        return super().is_gone() and not self.version()

    def running(self) -> dict[int, Path]:
        found = self._found(_RUNNING)
        return {program["ProcessId"]: _long(program["ExecutablePath"]) for program in found}

    def native_driver(self) -> str:
        # GitHub calls it EdgeWebDriver there, and EDGEWEBDRIVER in its documentation.
        driver = Path(self.places.get("EDGEWEBDRIVER", "")) / "msedgedriver.exe"
        there = str(driver) if driver.is_file() else shutil.which("msedgedriver")
        # It opens only windows of its own version. GitHub installs the one of the Edge browser,
        # and WebView2, which is updated apart from it, can be another one.
        versions = (_main_version(str(webview["pv"])) for webview in self._found(_WEBVIEW))
        needed = next((version for version in versions if version != "0"), "")
        if there and needed in ("", _main_version(self.run([there, "--version"]))):
            return there
        return str(fetch_edge_driver(needed)) if needed else ""

    @contextmanager
    def open_to_driver(self, program: Path) -> Iterator[None]:
        # The driver asks for a port with a variable, which WebView2 ignores since version 150
        # when a program has the rights of an administrator. On GitHub's computers all have
        # them. Only a policy of the computer counts then ("For an elevated host app" in
        # https://learn.microsoft.com/microsoft-edge/webview2/concepts/security).
        policy = [_WEBVIEW_ARGUMENTS, "/v", program.name]
        port = "--remote-debugging-port=0"
        self.run(["reg", "add", *policy, "/t", "REG_SZ", "/d", port, "/f"])
        try:
            yield
        finally:
            self.run(["reg", "delete", *policy, "/f"])

    def make_smallest(self, resize: Callable[[int, int], None]) -> None:
        # The driver of Edge cannot change the window of another program.
        programs = [
            number
            for number, program in self.running().items()
            if program.stem.lower() == PACKAGE
        ]
        shrink_window(self.user32(), programs)

    @staticmethod
    def user32() -> Any:
        """The part of Windows that knows its windows."""
        return vars(ctypes)["WinDLL"]("user32", use_last_error=True)


def this_system(name: str, home: Path) -> System:
    """The system that this computer has, by the name that Python gives it."""
    if name == "win32":
        return Windows(os.environ)
    return MacOS(home) if name == "darwin" else Linux(home)
