"""
Start the frozen backend once, as the desktop app does, and check that it answers.

The release workflow runs this on every system before it builds the
installers, because a module PyInstaller missed only shows when the program
starts: `python -m scripts.smoke_desktop_backend src-tauri/binaries/<program>`.
"""

from __future__ import annotations

import argparse
import os
import shutil
import subprocess
import sys
import tempfile
import time
from collections.abc import Callable, Sequence
from pathlib import Path
from typing import Any

import httpx

from src.config import SETTINGS_FILE_ENV
from src.desktop_backend import HOST, PORT

ROOT = Path(__file__).resolve().parent.parent
TEMPLATE = ROOT / ".env.example"
HEALTH_URL = f"http://{HOST}:{PORT}/api/health"


def wait_for_health(
    process: subprocess.Popen[bytes],
    *,
    timeout: float,
    get: Callable[..., Any] = httpx.get,
    sleep: Callable[[float], None] = time.sleep,
    clock: Callable[[], float] = time.monotonic,
) -> dict[str, Any]:
    """Poll the health route until it answers, the program stops, or time runs out."""
    deadline = clock() + timeout
    while clock() < deadline:
        code = process.poll()
        if code is not None:
            raise RuntimeError(f"The backend stopped with exit code {code}.")
        try:
            response = get(HEALTH_URL, timeout=2.0)
        except httpx.TransportError:
            sleep(0.5)
            continue
        response.raise_for_status()
        return dict(response.json())
    raise TimeoutError(f"The backend did not answer within {timeout:.0f} seconds.")


def stop(process: subprocess.Popen[bytes]) -> None:
    """Ask the program to stop, and end it if it does not."""
    process.terminate()
    try:
        process.wait(timeout=10)
    except subprocess.TimeoutExpired:
        process.kill()
        process.wait()


def smoke_test(
    program: Path,
    *,
    timeout: float = 120.0,
    popen: Callable[..., subprocess.Popen[bytes]] = subprocess.Popen,
    wait: Callable[..., dict[str, Any]] = wait_for_health,
) -> dict[str, Any]:
    """Run `program` with a fresh settings file and data folder; return its health."""
    with tempfile.TemporaryDirectory() as tmp:
        settings = Path(tmp) / ".env"
        shutil.copyfile(TEMPLATE, settings)
        data = Path(tmp) / "data"
        data.mkdir()
        env = {**os.environ, SETTINGS_FILE_ENV: str(settings)}
        process = popen([str(program.resolve())], cwd=data, env=env)
        try:
            health = wait(process, timeout=timeout)
        finally:
            stop(process)
    if health.get("status") != "ok":
        raise RuntimeError(f"The backend reported {health.get('status')!r}.")
    return health


def main(argv: Sequence[str] | None = None) -> int:
    """Command-line entry; exits with 1 when the backend does not answer."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("program", type=Path, help="The frozen backend program.")
    parser.add_argument("--timeout", type=float, default=120.0)
    args = parser.parse_args(argv)
    try:
        smoke_test(args.program, timeout=args.timeout)
    except (RuntimeError, TimeoutError, httpx.HTTPError) as err:
        print(f"Smoke test failed: {err}", file=sys.stderr)
        return 1
    print("The bundled backend started and answered.")
    return 0


if __name__ == "__main__":  # pragma: no cover
    raise SystemExit(main())
