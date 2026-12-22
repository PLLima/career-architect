"""
Freeze the backend into one program that the desktop installers bundle.

Tauri ships it as a sidecar named `career-architect-backend-<target triple>`
in `src-tauri/binaries/`, so people who install a release need neither Python
nor the source code. `npm --prefix frontend run tauri:build` runs this first.
"""

from __future__ import annotations

import argparse
import shutil
import subprocess
import sys
from collections.abc import Callable, Sequence
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
SIDECAR_NAME = "career-architect-backend"
ENTRY = ROOT / "src" / "desktop_backend.py"
BINARIES_DIR = ROOT / "src-tauri" / "binaries"
WORK_DIR = ROOT / "build" / "desktop-backend"

Runner = Callable[..., Any]


def host_target_triple(run: Runner = subprocess.run) -> str:
    """The Rust target triple of this computer, which Tauri expects in the name."""
    output = run(["rustc", "-vV"], capture_output=True, text=True, check=True).stdout
    for line in str(output).splitlines():
        if line.startswith("host:"):
            return line.split(":", 1)[1].strip()
    raise RuntimeError("rustc did not name the host target.")


def executable_suffix(triple: str) -> str:
    """Windows programs end in `.exe`."""
    return ".exe" if "windows" in triple else ""


def pyinstaller_command(python: str, work_dir: Path) -> list[str]:
    """One self-contained program, with the modules uvicorn and the app import by name."""
    return [
        python,
        "-m",
        "PyInstaller",
        "--noconfirm",
        "--clean",
        "--onefile",
        "--name",
        SIDECAR_NAME,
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
        str(ENTRY),
    ]


def build(
    triple: str | None = None,
    *,
    run: Runner = subprocess.run,
    python: str = sys.executable,
    work_dir: Path = WORK_DIR,
    binaries_dir: Path = BINARIES_DIR,
) -> Path:
    """Freeze the backend and copy it where Tauri looks for the sidecar."""
    target_triple = triple or host_target_triple(run)
    suffix = executable_suffix(target_triple)
    run(pyinstaller_command(python, work_dir), check=True, cwd=ROOT)
    built = work_dir / "dist" / f"{SIDECAR_NAME}{suffix}"
    binaries_dir.mkdir(parents=True, exist_ok=True)
    target = binaries_dir / f"{SIDECAR_NAME}-{target_triple}{suffix}"
    shutil.copy2(built, target)
    return target


def main(argv: Sequence[str] | None = None) -> int:
    """Command-line entry: `python -m scripts.build_desktop_backend [--target TRIPLE]`."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--target",
        help="Rust target triple to name the program after (defaults to this computer's).",
    )
    args = parser.parse_args(argv)
    print(f"Built {build(args.target)}")
    return 0


if __name__ == "__main__":  # pragma: no cover
    raise SystemExit(main())
