"""Server-Sent Events: how a run reports to the page while it works."""

from __future__ import annotations

import json
import logging
import queue
import threading
from collections.abc import Generator, Iterator
from typing import Any

from starlette.responses import StreamingResponse
from starlette.types import Receive, Scope, Send

from src.api.http_errors import describe_error
from src.utils.running_work import RunStoppedError, raise_if_stopped, stoppable_run

logger = logging.getLogger(__name__)


class EventStreamResponse(StreamingResponse):
    """A run's events, closed as soon as the page has gone, which ends the run."""

    def __init__(self, events: Iterator[str]) -> None:
        super().__init__(
            events,
            media_type="text/event-stream",
            headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
        )
        self._events = events

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        try:
            await super().__call__(scope, receive, send)
        finally:
            if isinstance(self._events, Generator):
                self._events.close()


def format_sse_event(event: str, data: dict[str, Any]) -> str:
    """Serialize a named Server-Sent Event frame with JSON payload."""
    payload = json.dumps(data, ensure_ascii=False)
    return f"event: {event}\ndata: {payload}\n\n"


def stream_with_keepalive(
    source: Iterator[str],
    *,
    heartbeat_seconds: float = 2.0,
) -> Generator[str]:
    """
    Pump an SSE string iterator in a background thread and emit standard SSE
    comment heartbeats (`: keepalive\\n\\n`) whenever generation stays silent
    longer than `heartbeat_seconds`. They keep WebKitGTK/libsoup from closing an
    idle connection, and they are when the server learns that the page has gone
    (Stop, a closed window): the run then ends before its next step.
    """
    sentinel = object()
    event_queue: queue.Queue[object] = queue.Queue()
    stop = threading.Event()

    def _producer() -> None:
        try:
            with stoppable_run(stop):
                for chunk in source:
                    event_queue.put(chunk)
                    raise_if_stopped()
        except RunStoppedError:
            logger.info("A run ended early because nobody waits for it any more.")
        except Exception as exc:  # noqa: BLE001  # pylint: disable=broad-exception-caught
            event_queue.put(
                format_sse_event(
                    "error", {"message": describe_error(exc)}
                )
            )
        finally:
            try:
                # What the run holds is free before anybody hears that it ended.
                if isinstance(source, Generator):
                    source.close()
            finally:
                event_queue.put(sentinel)

    worker = threading.Thread(target=_producer, daemon=True)
    worker.start()

    try:
        while True:
            try:
                item = event_queue.get(timeout=heartbeat_seconds)
            except queue.Empty:
                yield ": keepalive\n\n"
                continue
            if item is sentinel:
                break
            yield str(item)
    finally:
        stop.set()
