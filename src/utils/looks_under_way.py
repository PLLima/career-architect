"""
The looks for new jobs that are under way in this service: one at a time for each person, also
with two windows. A look on another computer is noticed by the database (`src/db/job_digest.py`).
"""

from __future__ import annotations

import threading
import time
from typing import Any, Final
from weakref import WeakValueDictionary

from src.utils.digest_look import LookEnd

ALREADY_LOOKING = "The app is looking for new jobs already."
# A look that was stopped still waits for the answers that it asked for.
_ENDS_WITHIN: Final = 15.0


class LookUnderWayError(RuntimeError):
    """Raised when a look would begin while another one is under way."""

    def __init__(self) -> None:
        super().__init__(ALREADY_LOOKING)


class LooksUnderWay:
    """
    Knows the looks by what ends them, and only for as long as somebody else does: a look whose
    page went away before it began is forgotten with it.
    """

    def __init__(self, ends_within: float = _ENDS_WITHIN) -> None:
        self._ends_within = ends_within
        self._lock = threading.Lock()
        self._ends: WeakValueDictionary[Any, LookEnd] = WeakValueDictionary()

    def is_running(self, owner_id: Any) -> bool:
        """Whether a look of this person is under way, and not about to end."""
        end = self._ends.get(owner_id)
        return end is not None and not end.is_stopped

    def begin(self, owner_id: Any) -> LookEnd:
        """The end of a new look. One that was stopped has a moment to end before it begins."""
        limit = time.monotonic() + self._ends_within
        while True:
            with self._lock:
                if owner_id not in self._ends:
                    self._ends[owner_id] = end = LookEnd()
                    return end
            if self.is_running(owner_id) or time.monotonic() > limit:
                raise LookUnderWayError
            time.sleep(0.05)

    def ended(self, owner_id: Any, end: LookEnd) -> None:
        """Make room for the next look."""
        with self._lock:
            if self._ends.get(owner_id) is end:
                del self._ends[owner_id]


LOOKS: Final = LooksUnderWay()
