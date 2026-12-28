"""
The window of the installed app, used from outside. The system's own driver for its browser
engine does it, through `tauri-driver`; macOS has none.
"""

from __future__ import annotations

import os
import subprocess
import threading
import time
from collections.abc import Callable, Iterator, Mapping, Sequence
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from typing import Any

import httpx

from scripts.installer_check.systems import CheckError

DRIVER_URL = "http://127.0.0.1:4444"
# Leads the service of the app to the stand-in of Gemini below.
GEMINI_ADDRESS_ENV = "GOOGLE_GEMINI_BASE_URL"
_WAIT_SECONDS = 90.0


def wait_for(
    look: Callable[[], object], missing: str, seconds: float = _WAIT_SECONDS, pause: float = 0.5
) -> None:
    """Wait until `look` finds something; `missing` says what was not there in time."""
    ends_at = time.monotonic() + seconds
    while not look():
        if time.monotonic() > ends_at:
            raise CheckError(f"{missing} (waited for {seconds:.0f} seconds)")
        time.sleep(pause)


class Window:
    """An open window of the app."""

    def __init__(self, client: httpx.Client, session: str) -> None:
        self._client = client
        self._session = f"/session/{session}"

    def _ask(self, what: str, **said: Any) -> Any:
        answer = self._client.post(f"{self._session}{what}", json=said).json()["value"]
        if isinstance(answer, dict) and "error" in answer:
            reason = f"{answer['error']} {answer.get('message') or ''}".strip()
            raise CheckError(f"The window refused {what}: {reason}")
        return answer

    def run(self, script: str, *values: Any) -> Any:
        """What a script says that runs in the window."""
        return self._ask("/execute/sync", script=script, args=list(values))

    def text(self, selector: str = "body") -> str:
        """The visible text of a part of the window; empty when it is not there."""
        script = "return document.querySelector(arguments[0])?.innerText ?? ''"
        return str(self.run(script, selector))

    def sees(self, text: str, selector: str = "body") -> None:
        """Wait until a part of the window says something."""
        wait_for(lambda: text in self.text(selector), f"The window does not say {text!r}")

    def is_called(self, title: str) -> bool:
        """Whether the window has this title, which names the view that it shows."""
        return bool(self.run("return document.title") == title)

    def click(self, selector: str) -> None:
        """Click as a person does, which fails when something covers the place."""
        found = self._ask("/element", using="css selector", value=selector)
        self._ask(f"/element/{next(iter(found.values()))}/click")

    def resize(self, width: int, height: int) -> None:
        """Give the window another size, as far as it allows that."""
        self._ask("/window/rect", width=width, height=height)


class Windows:
    """Opens windows of the app, one at a time."""

    def __init__(self, client: httpx.Client) -> None:
        self._client = client

    @contextmanager
    def open(self, program: Path) -> Iterator[Window]:
        """The window of the app, once it shows a page. It is closed at the end."""
        options = {"tauri:options": {"application": str(program)}}
        said = {"capabilities": {"alwaysMatch": options}}
        answer = self._client.post("/session", json=said).json()["value"]
        if "sessionId" not in answer:
            raise CheckError(f"The window did not open: {answer.get('message')}")
        window = Window(self._client, answer["sessionId"])
        try:
            wait_for(lambda: window.text("header"), "The window stays empty")
            yield window
        finally:
            self._client.delete(f"/session/{answer['sessionId']}")


class _Gemini(BaseHTTPRequestHandler):
    """Knows every model that it is asked about, and does nothing else."""

    def do_GET(self) -> None:  # pylint: disable=invalid-name
        """The facts about a model."""
        body = b'{"name": "models/invented"}'
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, format: str, *args: Any) -> None:  # pylint: disable=redefined-builtin
        """Nothing to log."""


@contextmanager
def gemini_stand_in() -> Iterator[str]:
    """The address of a Gemini that accepts every key, so that none is needed."""
    server = HTTPServer(("127.0.0.1", 0), _Gemini)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        yield f"http://127.0.0.1:{server.server_port}"
    finally:
        server.shutdown()
        server.server_close()


@contextmanager
def windows_through(command: Sequence[str], places: Mapping[str, str]) -> Iterator[Windows]:
    """The windows of the app, through a driver that runs until the end."""
    with (
        subprocess.Popen(list(command), env={**os.environ, **places}) as driver,
        httpx.Client(base_url=DRIVER_URL, timeout=_WAIT_SECONDS) as client,
    ):

        def is_ready() -> bool:
            try:
                return client.get("/status").status_code < 500
            except httpx.TransportError:
                return False

        try:
            wait_for(is_ready, "The driver of the window did not start")
            yield Windows(client)
        finally:
            # Not killed: it ends the driver of the system, too, which would keep its port.
            driver.terminate()
