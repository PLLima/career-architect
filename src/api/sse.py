"""Server-Sent Events: how a run reports to the page while it works."""

from __future__ import annotations

import json
import queue
import threading
from collections.abc import Iterator
from typing import Any

from src.api.http_errors import describe_error


def format_sse_event(event: str, data: dict[str, Any]) -> str:
    """Serialize a named Server-Sent Event frame with JSON payload."""
    payload = json.dumps(data, ensure_ascii=False)
    return f"event: {event}\ndata: {payload}\n\n"


def stream_with_keepalive(
    source: Iterator[str],
    *,
    heartbeat_seconds: float = 12.0,
) -> Iterator[str]:
    """
    Pump an SSE string iterator in a background thread and emit standard SSE
    comment heartbeats (`: keepalive\\n\\n`) whenever generation stays silent
    longer than `heartbeat_seconds`, preventing WebKitGTK/libsoup idle timeouts.
    """
    sentinel = object()
    event_queue: queue.Queue[object] = queue.Queue()

    def _producer() -> None:
        try:
            for chunk in source:
                event_queue.put(chunk)
        except Exception as exc:  # noqa: BLE001  # pylint: disable=broad-exception-caught
            event_queue.put(
                format_sse_event(
                    "error", {"message": describe_error(exc)}
                )
            )
        finally:
            event_queue.put(sentinel)

    worker = threading.Thread(target=_producer, daemon=True)
    worker.start()

    while True:
        try:
            item = event_queue.get(timeout=heartbeat_seconds)
        except queue.Empty:
            yield ": keepalive\n\n"
            continue
        if item is sentinel:
            break
        yield str(item)
