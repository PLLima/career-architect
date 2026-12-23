"""
Entry point of the backend: the program that the desktop installers bundle, and the
server of a checkout (`python -m src.desktop_backend --reload`).

`scripts/build_desktop_backend.py` freezes this module with PyInstaller into
one program. The desktop shell starts it with the user's settings file named
in `CAREER_ARCHITECT_SETTINGS_FILE` and the user's data folder as the current
folder, so documents and cached images land there.

However it is asked to stop, it first finishes what is being saved and leaves everything
else. The shell also holds the other end of its standard input: when the app is gone,
even killed, the input ends, and so does the service.
"""

from __future__ import annotations

import argparse
import asyncio
import logging
import os
import sys
import threading
from collections.abc import Callable, Sequence
from socket import socket
from typing import Any, TextIO

import uvicorn
from uvicorn.supervisors import ChangeReload

from src.utils.count_of import count_of
from src.utils.external_tools import end_running_tools
from src.utils.running_work import WORK

HOST = "127.0.0.1"
PORT = 8000
# Set by the desktop shell: the service lives as long as its standard input is open.
STOP_WITH_APP_ENV = "CAREER_ARCHITECT_STOP_WITH_APP"
# Longer than any single step of a save (`Config`: database and cloud, a minute each).
# `LEAVE_LIMIT` in `src-tauri/src/backend.rs` waits a little longer than this.
SAVE_LIMIT_SECONDS = 70.0

logger = logging.getLogger("uvicorn.error")


def use_utf8_output(*streams: TextIO | None) -> None:
    """
    Write progress lines in UTF-8 whatever the system's code page.

    A Windows console defaults to a legacy code page that cannot encode the
    emoji in progress lines, and a frozen program without a console has no
    streams at all.
    """
    for stream in streams:
        reconfigure = getattr(stream, "reconfigure", None)
        if callable(reconfigure):
            reconfigure(encoding="utf-8", errors="replace")


def _end_process() -> None:
    """End now: a thread that still waits for a model must not hold the process open."""
    for stream in (sys.stdout, sys.stderr):
        if stream is not None:
            stream.flush()
    os._exit(0)


class BackendServer(uvicorn.Server):
    """A server that finishes what is being saved, and nothing else, before it leaves."""

    async def shutdown(self, sockets: list[socket] | None = None) -> None:
        """Free the port at once, wait for the saves, end the rest."""
        WORK.leave()
        for server in self.servers:
            server.close()
        for sock in sockets or []:
            sock.close()
        if WORK.saves:
            logger.info("Finishing %s before stopping", count_of(WORK.saves, "save"))
        clock = asyncio.get_running_loop().time
        deadline = clock() + SAVE_LIMIT_SECONDS
        while WORK.saves and clock() < deadline and not self.force_exit:
            await asyncio.sleep(0.05)
        # The answer to the last save still has to reach the page.
        await asyncio.sleep(0.1)
        end_running_tools()
        logger.info("Stopped")
        _end_process()


def _call_when_app_is_gone(leave: Callable[[], None]) -> None:
    """Wait for the end of the standard input, whose other end the app holds."""
    if os.environ.get(STOP_WITH_APP_ENV) != "1":
        return

    def _wait() -> None:
        try:
            while os.read(0, 1024):
                pass
        except OSError:
            # There is no input to watch; only the shell's own request ends the service.
            return
        leave()

    threading.Thread(target=_wait, daemon=True).start()


def serve(app: Any, *, port: int = PORT, reload: bool = False) -> None:
    """Serve `app` on this computer only; `reload` restarts it when the sources change."""
    config = uvicorn.Config(
        app,
        host=HOST,
        port=port,
        log_level="info",
        reload=reload,
        reload_dirs=["src"] if reload else None,
    )
    server = BackendServer(config)
    if not reload:

        def _leave() -> None:
            server.should_exit = True

        _call_when_app_is_gone(_leave)
        server.run()
        return

    reloader = ChangeReload(config, target=server.run, sockets=[config.bind_socket()])

    def _leave_with_worker() -> None:
        reloader.should_exit.set()
        reloader.process.terminate()

    _call_when_app_is_gone(_leave_with_worker)
    reloader.run()


def main(argv: Sequence[str] | None = None) -> None:
    """Serve the API on this computer only, as the desktop window expects."""
    parser = argparse.ArgumentParser(description="The background service of Career Architect.")
    parser.add_argument(
        "--reload", action="store_true", help="Restart when the source code changes."
    )
    args = parser.parse_args(argv)
    use_utf8_output(sys.stdout, sys.stderr)
    if args.reload:
        serve("src.api.app:app", reload=True)
        return
    # Imported here so that the settings file is read after the streams are set.
    from src.api.app import app  # pylint: disable=import-outside-toplevel

    serve(app)


if __name__ == "__main__":  # pragma: no cover - run by the frozen program
    main()
