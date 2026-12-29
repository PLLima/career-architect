"""
What the service is doing, so that it can stop at any moment without breaking anything.

Two kinds of work meet here:
- a **save** changes something that lasts (the database, the cloud, GitHub, a file of the
  user). The service never leaves in the middle of one.
- a **run** asks a model for a text. It can end anywhere, and must not pay for another
  answer once nobody waits for it: the user pressed Stop, closed the page, or the service
  is leaving.
"""

from __future__ import annotations

import threading
from collections.abc import Iterator
from contextlib import contextmanager
from contextvars import ContextVar


class RunStoppedError(BaseException):
    """
    Nobody waits for this run any more. Like `KeyboardInterrupt`, it is not an
    `Exception`: code that tries again or falls back after a failure must not catch it.
    """


class ServiceLeavingError(Exception):
    """The service is about to stop and takes no new work."""


class RunningWork:
    """Counts the saves under way and tells the runs when to end."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._saves = 0
        self._leaving = False

    @property
    def saves(self) -> int:
        """How many saves are under way."""
        return self._saves

    @contextmanager
    def saving(self) -> Iterator[None]:
        """Hold the service open for one save, or refuse it when the service is leaving."""
        with self._lock:
            if self._leaving:
                raise ServiceLeavingError
            self._saves += 1
        try:
            yield
        finally:
            with self._lock:
                self._saves -= 1

    def leave(self) -> None:
        """Take no new save, and end every run before its next question to a model."""
        with self._lock:
            self._leaving = True

    @property
    def leaving(self) -> bool:
        """Whether the service is about to stop."""
        return self._leaving


WORK = RunningWork()
_run_stop: ContextVar[threading.Event | None] = ContextVar("run_stop", default=None)


@contextmanager
def stoppable_run(stop: threading.Event) -> Iterator[None]:
    """Everything this thread asks a model inside the block ends once `stop` is set."""
    token = _run_stop.set(stop)
    try:
        yield
    finally:
        _run_stop.reset(token)


def stop_of_this_run() -> threading.Event | None:
    """What ends the run of this thread, for the threads that it starts."""
    return _run_stop.get()


def raise_if_stopped() -> None:
    """Called before each question to a model: end a run nobody waits for."""
    stop = _run_stop.get()
    if WORK.leaving or (stop is not None and stop.is_set()):
        raise RunStoppedError
