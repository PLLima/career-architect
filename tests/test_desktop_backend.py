"""The backend bundled into the desktop installers: its entry point, build and smoke test."""

import io
import json
import os
import re
import subprocess
import tempfile
import threading
import unittest
from pathlib import Path
from typing import Any
from unittest.mock import MagicMock, patch

import httpx
import uvicorn

from scripts import build_desktop_backend as build
from scripts import smoke_desktop_backend as smoke
from src import desktop_backend
from src.config import SETTINGS_FILE_ENV, Config

ROOT = Path(__file__).resolve().parent.parent
os_read = os.read
TAURI_DIR = ROOT / "src-tauri"


class EntryPointTest(unittest.TestCase):
    """What the frozen program runs."""

    def test_it_serves_the_app_on_this_computer_only(self) -> None:
        """The desktop window and the local-access guard expect 127.0.0.1:8000."""
        with patch.object(desktop_backend, "BackendServer") as server:
            desktop_backend.main([])
        config = server.call_args.args[0]
        self.assertEqual(config.app.title, "Career Architect API")
        self.assertEqual((config.host, config.port), ("127.0.0.1", 8000))
        server.return_value.run.assert_called_once_with()

    def test_a_checkout_restarts_when_its_sources_change(self) -> None:
        """The worker is the same safe server; the watcher ends with the app."""
        read_end, write_end = os.pipe()
        self.addCleanup(os.close, read_end)
        with (
            patch.object(desktop_backend, "ChangeReload") as reloader,
            patch.object(uvicorn.Config, "bind_socket"),
            patch.dict(os.environ, {desktop_backend.STOP_WITH_APP_ENV: "1"}),
            patch.object(
                desktop_backend.os, "read", side_effect=lambda _fd, size: os_read(read_end, size)
            ),
        ):
            gone = threading.Event()
            reloader.return_value.process.terminate.side_effect = gone.set
            desktop_backend.main(["--reload"])
            config = reloader.call_args.args[0]
            self.assertEqual(config.app, "src.api.app:app")
            self.assertTrue(config.should_reload)
            self.assertIsInstance(
                reloader.call_args.kwargs["target"].__self__, desktop_backend.BackendServer
            )
            reloader.return_value.run.assert_called_once_with()
            os.write(write_end, b"ignored")
            self.assertFalse(gone.is_set())
            os.close(write_end)
            self.assertTrue(gone.wait(30))
            reloader.return_value.should_exit.set.assert_called_once_with()

    def test_without_an_input_to_watch_the_service_stays(self) -> None:
        """Only an input that ends means the app has gone; a missing one means nothing."""
        tried = threading.Event()

        def no_input(_fd: int, _size: int) -> bytes:
            tried.set()
            raise OSError("bad file descriptor")

        with (
            patch.object(desktop_backend, "BackendServer") as server,
            patch.dict(os.environ, {desktop_backend.STOP_WITH_APP_ENV: "1"}),
            patch.object(desktop_backend.os, "read", side_effect=no_input),
        ):
            server.return_value.should_exit = False
            desktop_backend.serve(MagicMock())
            self.assertTrue(tried.wait(30))
            self.assertFalse(server.return_value.should_exit)

    def test_progress_lines_are_written_in_utf8(self) -> None:
        """A legacy Windows code page cannot encode the emoji in progress lines."""
        raw = io.BytesIO()
        stream = io.TextIOWrapper(raw, encoding="cp1252")
        desktop_backend.use_utf8_output(stream, None)
        stream.write("🔨 Compiling")
        stream.flush()
        self.assertEqual(raw.getvalue().decode("utf-8"), "🔨 Compiling")


class BuildTest(unittest.TestCase):
    """`scripts/build_desktop_backend.py` puts the program folder where Tauri takes it."""

    def test_it_freezes_one_program_folder_and_replaces_the_bundled_one(self) -> None:
        """Folder mode, copied whole into `src-tauri/binaries/`, an old copy removed."""
        with tempfile.TemporaryDirectory() as tmp:
            work_dir, binaries_dir = Path(tmp) / "work", Path(tmp) / "binaries"
            stale = binaries_dir / build.BACKEND_NAME / "stale.txt"
            stale.parent.mkdir(parents=True)
            stale.write_text("old", encoding="utf-8")
            calls: list[list[str]] = []

            def run(command: list[str], **_: Any) -> None:
                calls.append(command)
                built = work_dir / "dist" / build.BACKEND_NAME
                (built / "_internal").mkdir(parents=True)
                (built / "career-architect-backend.exe").write_bytes(b"program")

            program = build.build(
                run=run,
                python="python",
                work_dir=work_dir,
                binaries_dir=binaries_dir,
                platform="win32",
            )
            folder = binaries_dir / build.BACKEND_NAME
            self.assertEqual(program, folder / "career-architect-backend.exe")
            self.assertEqual(program.read_bytes(), b"program")
            self.assertTrue((program.parent / "_internal").is_dir())
            self.assertFalse(stale.exists())
        self.assertEqual(len(calls), 1)
        command = calls[0]
        self.assertEqual(command[:3], ["python", "-m", "PyInstaller"])
        self.assertIn("--onedir", command)
        self.assertEqual(command[-1], str(build.ENTRY))
        self.assertEqual(build.program_name("darwin"), build.BACKEND_NAME)

    def test_the_command_line_reports_the_program(self) -> None:
        """The workflow log names what was built."""
        with (
            patch.object(build, "build", return_value=Path("out")),
            patch("sys.stdout", new_callable=io.StringIO) as out,
        ):
            self.assertEqual(build.main(), 0)
        self.assertIn("Built out", out.getvalue())


class SmokeTest(unittest.TestCase):
    """`scripts/smoke_desktop_backend.py` starts the program as the desktop app does."""

    @staticmethod
    def _process(codes: list[int | None]) -> MagicMock:
        process = MagicMock()
        process.poll.side_effect = codes
        return process

    def test_it_waits_until_the_backend_answers(self) -> None:
        """Connection errors while it starts are retried."""
        answer = MagicMock()
        answer.json.return_value = {"status": "ok"}
        get = MagicMock(side_effect=[httpx.ConnectError("not yet"), answer])
        sleep = MagicMock()
        health = smoke.wait_for_health(
            self._process([None, None]), timeout=10, get=get, sleep=sleep
        )
        self.assertEqual(health, {"status": "ok"})
        sleep.assert_called_once_with(0.5)

    def test_a_program_that_stops_or_never_answers_fails(self) -> None:
        """A crash or a silent program fails the release build."""
        with self.assertRaisesRegex(RuntimeError, "exit code 3"):
            smoke.wait_for_health(self._process([3]), timeout=10, get=MagicMock())
        ticks = iter([0.0, 0.0, 99.0])
        with self.assertRaises(TimeoutError):
            smoke.wait_for_health(
                self._process([None]),
                timeout=5,
                get=MagicMock(side_effect=httpx.ConnectError("down")),
                sleep=MagicMock(),
                clock=lambda: next(ticks),
            )

    def test_it_runs_with_a_fresh_settings_file_and_data_folder(self) -> None:
        """It starts from the template, like a first run, and needs an `ok` status."""
        seen: dict[str, Any] = {}

        def popen(
            command: list[str], *, cwd: Path, env: dict[str, str], stdin: int
        ) -> MagicMock:
            seen.update(command=command, cwd=cwd, settings=Path(env[SETTINGS_FILE_ENV]))
            seen["template"] = seen["settings"].read_text(encoding="utf-8")
            seen["held"] = (stdin, env[desktop_backend.STOP_WITH_APP_ENV])
            return self._stopping(0)

        health = smoke.smoke_test(
            Path("backend"), popen=popen, wait=MagicMock(return_value={"status": "ok"})
        )
        self.assertEqual(health, {"status": "ok"})
        self.assertEqual(seen["command"], [str(Path("backend").resolve())])
        self.assertEqual(seen["cwd"].parent, seen["settings"].parent)
        self.assertEqual(seen["template"], (ROOT / ".env.example").read_text(encoding="utf-8"))
        self.assertEqual(seen["held"], (subprocess.PIPE, "1"))
        with self.assertRaisesRegex(RuntimeError, "'degraded'"):
            smoke.smoke_test(
                Path("backend"),
                popen=MagicMock(return_value=self._stopping(0)),
                wait=MagicMock(return_value={"status": "degraded"}),
            )

    @staticmethod
    def _stopping(*results: Any) -> MagicMock:
        """A program whose `wait` gives `results`, then reports that it has ended."""
        process = MagicMock()
        process.wait.side_effect = [*results, 0]
        return process

    def test_a_program_that_outlives_the_app_fails_and_is_ended(self) -> None:
        """No process is left holding the port, and the release build stops."""
        cases: list[tuple[Any, str]] = [
            (subprocess.TimeoutExpired("backend", 30), "kept running"),
            (3, "exit code 3"),
        ]
        for result, message in cases:
            process = self._stopping(result)
            with self.subTest(message), self.assertRaisesRegex(RuntimeError, message):
                smoke.smoke_test(
                    Path("backend"),
                    popen=MagicMock(return_value=process),
                    wait=MagicMock(return_value={"status": "ok"}),
                )
            process.stdin.close.assert_called_once_with()
            process.kill.assert_called_once_with()

    def test_the_command_line_reports_the_outcome(self) -> None:
        """The exit code fails the workflow step."""
        with (
            patch.object(smoke, "smoke_test", return_value={"status": "ok"}),
            patch("sys.stdout", new_callable=io.StringIO),
        ):
            self.assertEqual(smoke.main(["backend"]), 0)
        with (
            patch.object(smoke, "smoke_test", side_effect=TimeoutError("late")),
            patch("sys.stderr", new_callable=io.StringIO) as err,
        ):
            self.assertEqual(smoke.main(["backend"]), 1)
        self.assertIn("late", err.getvalue())


class PackagingTest(unittest.TestCase):
    """The installers, the build script and the desktop shell agree."""

    def setUp(self) -> None:
        self.bundle = json.loads(
            (TAURI_DIR / "tauri.bundle.conf.json").read_text(encoding="utf-8")
        )["bundle"]

    def test_every_part_names_the_program_the_same_way(self) -> None:
        """The script, the Tauri file and the shell agree on names."""
        backend_rs = (TAURI_DIR / "src" / "backend.rs").read_text(encoding="utf-8")
        name = build.BACKEND_NAME
        self.assertIn(f'BUNDLED_BACKEND_NAME: &str = "{name}"', backend_rs)
        self.assertEqual(self.bundle["resources"], {f"binaries/{name}/": f"{name}/"})
        self.assertEqual(build.BINARIES_DIR, TAURI_DIR / "binaries")
        self.assertIn(f'SETTINGS_FILE_ENV: &str = "{SETTINGS_FILE_ENV}"', backend_rs)
        stop_env = desktop_backend.STOP_WITH_APP_ENV
        self.assertIn(f'STOP_WITH_APP_ENV: &str = "{stop_env}"', backend_rs)

    def test_the_shell_waits_longer_than_the_longest_save(self) -> None:
        """Otherwise closing the window would still cut a slow upload."""
        backend_rs = (TAURI_DIR / "src" / "backend.rs").read_text(encoding="utf-8")
        limit = re.search(r"LEAVE_LIMIT: Duration = Duration::from_secs\((\d+)\)", backend_rs)
        assert limit is not None
        self.assertGreater(float(limit[1]), desktop_backend.SAVE_LIMIT_SECONDS)
        for step in (Config.CLOUDINARY_TIMEOUT, Config.MONGODB_TIMEOUT_MS / 1000):
            self.assertGreaterEqual(desktop_backend.SAVE_LIMIT_SECONDS, step)

    def test_the_debian_package_requires_what_ci_compiles_pdfs_with(self) -> None:
        """App Center then installs TeX Live and Poppler along with the app."""
        ci = (ROOT / ".github" / "workflows" / "ci.yml").read_text(encoding="utf-8")
        apt = set(re.findall(r"^\s+(texlive-[a-z-]+|lmodern|poppler-utils)", ci, re.MULTILINE))
        self.assertEqual(set(self.bundle["linux"]["deb"]["depends"]), apt)

    def test_installers_are_always_built_with_the_backend(self) -> None:
        """Locally and in the release workflow."""
        scripts = json.loads((ROOT / "frontend" / "package.json").read_text(encoding="utf-8"))[
            "scripts"
        ]
        self.assertIn("build-backend.mjs", scripts["tauri:build"])
        self.assertIn("--config src-tauri/tauri.bundle.conf.json", scripts["tauri:build"])
        release = (ROOT / ".github" / "workflows" / "release.yml").read_text(encoding="utf-8")
        self.assertIn("python -m scripts.build_desktop_backend", release)
        self.assertIn("python -m scripts.smoke_desktop_backend", release)
        self.assertIn("--config src-tauri/tauri.bundle.conf.json", release)

    def test_the_build_tool_is_pinned(self) -> None:
        """Release builds stay reproducible."""
        pins = (ROOT / "requirements-build.txt").read_text(encoding="utf-8")
        self.assertRegex(pins, r"(?m)^pyinstaller==\d+\.\d+\.\d+$")


if __name__ == "__main__":
    unittest.main()
