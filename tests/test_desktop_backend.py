"""The backend bundled into the desktop installers: its entry point, build and smoke test."""

import io
import json
import re
import subprocess
import tempfile
import unittest
from pathlib import Path
from typing import Any
from unittest.mock import MagicMock, patch

import httpx

from scripts import build_desktop_backend as build
from scripts import smoke_desktop_backend as smoke
from src import desktop_backend
from src.config import SETTINGS_FILE_ENV

ROOT = Path(__file__).resolve().parent.parent
TAURI_DIR = ROOT / "src-tauri"


class EntryPointTest(unittest.TestCase):
    """What the frozen program runs."""

    def test_it_serves_the_app_on_this_computer_only(self) -> None:
        """The desktop window and the local-access guard expect 127.0.0.1:8000."""
        with patch.object(desktop_backend.uvicorn, "run") as run:
            desktop_backend.main()
        (app,), options = run.call_args
        self.assertEqual(app.title, "Career Architect API")
        self.assertEqual(options["host"], "127.0.0.1")
        self.assertEqual(options["port"], 8000)

    def test_progress_lines_are_written_in_utf8(self) -> None:
        """A legacy Windows code page cannot encode the emoji in progress lines."""
        raw = io.BytesIO()
        stream = io.TextIOWrapper(raw, encoding="cp1252")
        desktop_backend.use_utf8_output(stream, None)
        stream.write("🔨 Compiling")
        stream.flush()
        self.assertEqual(raw.getvalue().decode("utf-8"), "🔨 Compiling")


class BuildTest(unittest.TestCase):
    """`scripts/build_desktop_backend.py` names the program as Tauri expects."""

    def test_the_target_triple_comes_from_rustc(self) -> None:
        """Tauri expects the host's triple in the program's name."""
        output = "rustc 1.90.0\nhost: x86_64-pc-windows-msvc\nrelease: 1.90.0\n"
        run = MagicMock(return_value=MagicMock(stdout=output))
        self.assertEqual(build.host_target_triple(run), "x86_64-pc-windows-msvc")
        run.return_value = MagicMock(stdout="rustc 1.90.0\n")
        with self.assertRaises(RuntimeError):
            build.host_target_triple(run)

    def test_it_freezes_one_program_and_copies_it_where_tauri_looks(self) -> None:
        """One file, named for the target, in `src-tauri/binaries/`."""
        with tempfile.TemporaryDirectory() as tmp:
            work_dir, binaries_dir = Path(tmp) / "work", Path(tmp) / "binaries"
            calls: list[list[str]] = []

            def run(command: list[str], **_: Any) -> None:
                calls.append(command)
                built = work_dir / "dist" / "career-architect-backend.exe"
                built.parent.mkdir(parents=True)
                built.write_bytes(b"program")

            target = build.build(
                "x86_64-pc-windows-msvc",
                run=run,
                python="python",
                work_dir=work_dir,
                binaries_dir=binaries_dir,
            )
            self.assertEqual(target.name, "career-architect-backend-x86_64-pc-windows-msvc.exe")
            self.assertEqual(target.read_bytes(), b"program")
        self.assertEqual(len(calls), 1)
        command = calls[0]
        self.assertEqual(command[:3], ["python", "-m", "PyInstaller"])
        self.assertIn("--onefile", command)
        self.assertEqual(command[-1], str(build.ENTRY))
        self.assertEqual(build.executable_suffix("aarch64-apple-darwin"), "")

    def test_the_command_line_builds_for_the_named_target(self) -> None:
        """`--target` overrides this computer's triple."""
        with (
            patch.object(build, "build", return_value=Path("out")) as run_build,
            patch("sys.stdout", new_callable=io.StringIO) as out,
        ):
            self.assertEqual(build.main(["--target", "aarch64-apple-darwin"]), 0)
        run_build.assert_called_once_with("aarch64-apple-darwin")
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

        def popen(command: list[str], *, cwd: Path, env: dict[str, str]) -> MagicMock:
            seen.update(command=command, cwd=cwd, settings=Path(env[SETTINGS_FILE_ENV]))
            seen["template"] = seen["settings"].read_text(encoding="utf-8")
            return MagicMock()

        health = smoke.smoke_test(
            Path("backend"), popen=popen, wait=MagicMock(return_value={"status": "ok"})
        )
        self.assertEqual(health, {"status": "ok"})
        self.assertEqual(seen["command"], [str(Path("backend").resolve())])
        self.assertEqual(seen["cwd"].parent, seen["settings"].parent)
        self.assertEqual(seen["template"], (ROOT / ".env.example").read_text(encoding="utf-8"))
        with self.assertRaisesRegex(RuntimeError, "'degraded'"):
            smoke.smoke_test(
                Path("backend"),
                popen=MagicMock(),
                wait=MagicMock(return_value={"status": "degraded"}),
            )

    def test_a_program_that_ignores_the_stop_request_is_ended(self) -> None:
        """No process is left holding the port."""
        process = MagicMock()
        process.wait.side_effect = [subprocess.TimeoutExpired("backend", 10), 0]
        smoke.stop(process)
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
        self.assertIn(f'BUNDLED_BACKEND_NAME: &str = "{build.SIDECAR_NAME}"', backend_rs)
        self.assertEqual(self.bundle["externalBin"], [f"binaries/{build.SIDECAR_NAME}"])
        self.assertEqual(build.BINARIES_DIR, TAURI_DIR / "binaries")
        self.assertIn(f'SETTINGS_FILE_ENV: &str = "{SETTINGS_FILE_ENV}"', backend_rs)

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
