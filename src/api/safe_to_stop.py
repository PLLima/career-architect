"""
Which requests the service must finish before it stops.

Every request that can change something counts as a save, unless it is listed here as
work that can end at any moment, so a new endpoint is protected without anyone having to
think of it. `tests/test_safe_to_stop.py` names every endpoint and its kind.
"""

from __future__ import annotations

import re

from anyio import from_thread
from starlette.requests import Request
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Receive, Scope, Send

from src.utils.running_work import (
    WORK,
    RunningWork,
    RunStoppedError,
    ServiceLeavingError,
    raise_if_stopped,
)

_READS = frozenset({"GET", "HEAD", "OPTIONS"})
# These only ask a model or build a PDF to look at: nothing lasts until it is saved. A match is
# stored by the last step, which is one write.
_CAN_END_ANYWHERE = re.compile(
    r"/api/(strategy|pipeline|latex|jd|linkedin)/.+"
    r"|/api/intake/draft"
    r"|/api/.+/(similar|suggestions)"
    r"|/api/applications/[^/]+/match"
)


def is_save(method: str, path: str) -> bool:
    """Whether stopping in the middle of this request could leave something half done."""
    return method not in _READS and _CAN_END_ANYWHERE.fullmatch(path) is None


def raise_if_nobody_waits(request: Request) -> None:
    """
    Called by an endpoint that stores what a model answered, right before it does: end it when
    the service is leaving or the page has closed the connection, as Stop does.
    """
    raise_if_stopped()
    if from_thread.run(request.is_disconnected):
        raise RunStoppedError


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
