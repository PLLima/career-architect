"""
The internet of `npm run check:app`: a few invented sites, and nothing behind them. The
connections of `httpx` and of `httpx2`, which Google's client uses, end at these sites, and
nothing else in the process gets past the door, whatever library it uses.
"""

from __future__ import annotations

import socket
import sys
import time
from collections.abc import Callable, Iterator, Mapping
from contextlib import contextmanager
from typing import Any, Final
from unittest.mock import patch

import httpx
import httpx2

Answer = Callable[[httpx.Request], httpx.Response]
_THIS_COMPUTER: Final = frozenset({"", "127.0.0.1", "::1", "localhost"})
# What was asked for outside of the invented sites. A step that leaves something here fails.
strays: list[str] = []


def close_the_door() -> None:
    """From now on, this process finds and reaches no other computer."""

    def stop(event: str, details: tuple[Any, ...]) -> None:
        if event == "socket.getaddrinfo":
            host = details[0]
        elif event == "socket.connect" and isinstance(details[1], tuple):
            host = details[1][0]
        else:
            return
        name = host.decode() if isinstance(host, bytes) else host or ""
        if name not in _THIS_COMPUTER:
            strays.append(name)
            raise socket.gaierror(-3, "Temporary failure in name resolution")

    sys.addaudithook(stop)


class Internet:
    """Hands each request to the invented site it is for, as long as there is a connection."""

    def __init__(self, sites: Mapping[str, Answer]) -> None:
        self.sites = sites
        self.is_offline = False
        self.seconds_per_answer = 0.0

    def need_connection(self) -> None:
        """Before anything that a person without the internet cannot reach."""
        if self.is_offline:
            raise httpx.ConnectError("[Errno -3] Temporary failure in name resolution")

    def answer(self, request: httpx.Request) -> httpx.Response:
        """What the site says. What takes work takes as long as the test wants it to."""
        request.read()
        self.need_connection()
        host = request.url.host
        if host not in self.sites:
            if host not in _THIS_COMPUTER:
                strays.append(str(request.url))
            raise httpx.ConnectError("[Errno 111] Connection refused")
        if request.method == "POST":
            time.sleep(self.seconds_per_answer)
        return self.sites[host](request)

    def answer_httpx2(self, request: httpx2.Request) -> httpx2.Response:
        """The same for the other library, with its own classes."""
        address, headers = str(request.url), list(request.headers.items())
        same = httpx.Request(request.method, address, headers=headers, content=request.read())
        try:
            answer = self.answer(same)
        except httpx.ConnectError as error:
            raise httpx2.ConnectError(str(error)) from None
        return httpx2.Response(
            answer.status_code, headers=list(answer.headers.items()), content=answer.content
        )

    @contextmanager
    def is_the_only_one(self) -> Iterator[None]:
        """Until this is left, every connection of both libraries ends here."""
        with (
            patch.object(
                httpx.HTTPTransport, "handle_request", lambda _, request: self.answer(request)
            ),
            patch.object(
                httpx2.HTTPTransport,
                "handle_request",
                lambda _, request: self.answer_httpx2(request),
            ),
        ):
            yield
