"""
Entry point of the backend that the desktop installers bundle.

`scripts/build_desktop_backend.py` freezes this module with PyInstaller into
one program. The desktop shell starts it with the user's settings file named
in `CAREER_ARCHITECT_SETTINGS_FILE` and the user's data folder as the current
folder, so documents and cached images land there.
"""

from __future__ import annotations

import sys
from typing import TextIO

import uvicorn

HOST = "127.0.0.1"
PORT = 8000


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


def main() -> None:
    """Serve the API on this computer only, as the desktop window expects."""
    use_utf8_output(sys.stdout, sys.stderr)
    # Imported here so that the settings file is read after the streams are set.
    from src.api.app import app  # pylint: disable=import-outside-toplevel

    uvicorn.run(app, host=HOST, port=PORT, log_level="info")


if __name__ == "__main__":  # pragma: no cover - run by the frozen program
    main()
