"""
Who may talk to the local API: the app itself, and nothing else the browser
has open.

The server listens on this computer only, but any web page can make a browser
send requests to it. Two checks close that door:
- the `Host` header must name this computer, so that a site whose domain is
  pointed at 127.0.0.1 (DNS rebinding) cannot read the profile;
- an `Origin`, which browsers add to every cross-site request, must be the
  app's own, so that a site cannot trigger an action.
"""

from __future__ import annotations

import logging

from starlette.datastructures import Headers
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Receive, Scope, Send

logger = logging.getLogger(__name__)

LOCAL_HOSTS: frozenset[str] = frozenset({"127.0.0.1", "localhost", "[::1]"})

# The Vite development server and the desktop window on each platform.
LOCAL_ALLOWED_ORIGINS: list[str] = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:1420",
    "http://127.0.0.1:1420",
    "tauri://localhost",
    "http://tauri.localhost",
    "https://tauri.localhost",
]


def _hostname(host_header: str) -> str:
    """The `Host` header without its port ("[::1]:8000" -> "[::1]")."""
    host = host_header.strip().casefold()
    return f"{host.partition(']')[0]}]" if host.startswith("[") else host.partition(":")[0]


class LocalAccessMiddleware:  # pylint: disable=too-few-public-methods
    """Refuses requests that do not come from the app on this computer."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] == "http":
            headers = Headers(scope=scope)
            origin = headers.get("origin")
            if _hostname(headers.get("host", "")) not in LOCAL_HOSTS or (
                origin is not None and origin not in LOCAL_ALLOWED_ORIGINS
            ):
                logger.warning("Refused a request from outside the app to %s", scope["path"])
                refusal = JSONResponse(
                    {"detail": "Only the Career Architect app can use this service."},
                    status_code=403,
                )
                await refusal(scope, receive, send)
                return
        await self.app(scope, receive, send)
