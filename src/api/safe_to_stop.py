"""
Which requests the service must finish before it stops.

Every request that can change something counts as a save, unless it is listed here as
work that can end at any moment, so a new endpoint is protected without anyone having to
think of it. `tests/test_safe_to_stop.py` names every endpoint and its kind.
"""

from __future__ import annotations

import re
import threading
from collections.abc import Iterator
from contextlib import contextmanager

from anyio import from_thread
from fastapi import HTTPException
from starlette.requests import Request
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Receive, Scope, Send

from src.utils.running_work import (
    WORK,
    RunningWork,
    RunStoppedError,
    ServiceLeavingError,
    stoppable_run,
)

_READS = frozenset({"GET", "HEAD", "OPTIONS"})
# These only ask a model, read a page or build a PDF to look at: nothing lasts until it is
# saved. A match, a list of the Job Digest and the text of a job are stored by the last step,
# which is one write. A look stores each source with a last write that says that it was read,
# and goes on with the others.
_CAN_END_ANYWHERE = re.compile(
    r"/api/(strategy|pipeline|latex|jd|linkedin)/.+"
    r"|/api/intake/draft"
    r"|/api/links/read"
    r"|/api/.+/(similar|suggestions)"
    r"|/api/applications/[^/]+/match"
    r"|/api/digest/(look|sources(/check|/[^/]+/check)?|jobs/[^/]+/text)"
)


def is_save(method: str, path: str) -> bool:
    """Whether stopping in the middle of this request could leave something half done."""
    # A `PUT` or a `DELETE` at the same address changes what is stored.
    can_end = method == "POST" and _CAN_END_ANYWHERE.fullmatch(path)
    return method not in _READS and not can_end


class _ClosedPage(threading.Event):
    """Set as soon as the page of a request has closed the connection, as Stop does."""

    def __init__(self, request: Request) -> None:
        super().__init__()
        self._request = request

    def is_set(self) -> bool:
        """Asked again each time, because nothing tells the request about it."""
        return from_thread.run(self._request.is_disconnected)


@contextmanager
def run_for_page(request: Request, stopped: str) -> Iterator[None]:
    """
    A run that is answered at once, without a stream. It ends before its next question to a
    model once nobody waits for it, and `raise_if_stopped` inside ends it before a write. The
    answer is then `stopped`, which a page still hears when the service is what ends.
    """
    try:
        with stoppable_run(_ClosedPage(request)):
            yield
    except RunStoppedError as exc:
        raise HTTPException(status_code=503, detail=stopped) from exc


class SafeToStopMiddleware:  # pylint: disable=too-few-public-methods
    """Counts the saves under way, and refuses new ones once the service is leaving."""

    def __init__(self, app: ASGIApp, work: RunningWork = WORK) -> None:
        self.app = app
        self.work = work

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or not is_save(scope["method"], scope["path"]):
            await self.app(scope, receive, send)
            return
        try:
            with self.work.saving():
                await self.app(scope, receive, send)
        except ServiceLeavingError:
            refusal = JSONResponse(
                {"detail": "Career Architect is closing, so this was not saved."},
                status_code=503,
            )
            await refusal(scope, receive, send)
