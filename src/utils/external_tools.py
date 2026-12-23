"""
The programs the app runs (TeX, Poppler), each with a time limit, and a way to end those
still running when the background service leaves, so that none is left behind.
"""

from __future__ import annotations

import subprocess
from collections.abc import Sequence
from typing import Any

_running: set[subprocess.Popen[Any]] = set()


def run_tool(
    command: Sequence[str],
    *,
    timeout: float,
    content: bytes | None = None,
    **options: Any,
) -> subprocess.CompletedProcess[Any]:
    """
    Run a program to its end and return what it printed; `content` is given to it as input.

    Raises `subprocess.TimeoutExpired`, after ending it, when it takes longer than
    `timeout` seconds.
    """
    process: subprocess.Popen[Any]
    with subprocess.Popen(
        command,
        # Never the service's own input, which tells it when the app has gone.
        stdin=subprocess.DEVNULL if content is None else subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        **options,
    ) as process:
        _running.add(process)
        try:
            output, errors = process.communicate(content, timeout=timeout)
        except BaseException:
            process.kill()
            raise
        finally:
            _running.discard(process)
    return subprocess.CompletedProcess(command, process.returncode, output, errors)


def end_running_tools() -> None:
    """End every program that is still running."""
    for process in list(_running):
        process.kill()
