"""
Freeze the backend into the program folder that the desktop installers bundle.

PyInstaller's folder mode puts the program and its libraries in
`src-tauri/binaries/career-architect-backend/`, which Tauri ships as a
resource, so people who install a release need neither Python nor the source
code. Unlike a single-file program, nothing is unpacked to a temporary folder
at each start, so it starts faster and leaves nothing behind when stopped.
`npm --prefix frontend run tauri:build` runs this first.
"""

from __future__ import annotations

import shutil
import subprocess
import sys
from collections.abc import Callable
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
BACKEND_NAME = "career-architect-backend"
ENTRY = ROOT / "src" / "desktop_backend.py"
BINARIES_DIR = ROOT / "src-tauri" / "binaries"
WORK_DIR = ROOT / "build" / "desktop-backend"

Runner = Callable[..., Any]


def program_name(platform: str = sys.platform) -> str:
    """The program's file name: Windows programs end in `.exe`."""
    return f"{BACKEND_NAME}.exe" if platform == "win32" else BACKEND_NAME


def pyinstaller_command(python: str, work_dir: Path) -> list[str]:
    """One program folder, with the modules uvicorn and the app import by name."""
    return [
        python,
        "-m",
        "PyInstaller",
        "--noconfirm",
        "--clean",
        "--onedir",
        "--name",
        BACKEND_NAME,
        "--paths",
        str(ROOT),
        "--distpath",
        str(work_dir / "dist"),
        "--workpath",
        str(work_dir / "work"),
        "--specpath",
        str(work_dir),
        "--collect-submodules",
        "uvicorn",
        "--collect-submodules",
        "src",
        "--add-data",
        f"{ROOT / 'src' / 'data'}:src/data",
        str(ENTRY),
    ]


def build(
    *,
    run: Runner = subprocess.run,
    python: str = sys.executable,
    work_dir: Path = WORK_DIR,
    binaries_dir: Path = BINARIES_DIR,
    platform: str = sys.platform,
) -> Path:
    """Freeze the backend, replace the bundled folder, and return the program's path."""
    run(pyinstaller_command(python, work_dir), check=True, cwd=ROOT)
    target = binaries_dir / BACKEND_NAME
    shutil.rmtree(target, ignore_errors=True)
    shutil.copytree(work_dir / "dist" / BACKEND_NAME, target, symlinks=True)
    return target / program_name(platform)


def main() -> int:
    """Command-line entry: `python -m scripts.build_desktop_backend`."""
    print(f"Built {build()}")
    return 0


if __name__ == "__main__":  # pragma: no cover
    raise SystemExit(main())
