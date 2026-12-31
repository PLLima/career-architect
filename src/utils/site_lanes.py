"""
Who is asked by whom, when many sites are read at the same time.

The questions to one site wait for each other (`Pace` in `job_harvest.py`), so a thread that
waits for a busy site helps nobody. That is why each site has a lane of its own, in which one
thread asks one question after the other. Only a job system with the lists of many employers gets
a few threads, because its answers take longer than the pause between two questions.
"""

from __future__ import annotations

import threading
import time
from collections import deque
from collections.abc import Callable, Iterable
from typing import Final
from urllib.parse import urlsplit

from src.utils.job_harvest import Pace
from src.utils.running_work import raise_if_stopped

# Systems that count the questions to all their employers together, and soon ask for a pause.
# Their lists are read one after the other, with a rest of so many seconds in between.
SLOW_SYSTEMS: Final = {"workday": 20.0, "eightfold": 8.0}
_MANY: Final = 30
_THREADS_FOR_MANY: Final = 3
_NAP: Final = 0.2


class Lane[T]:
    """What is read at one site, by one thread or a few."""

    def __init__(self, site: str, rest: float = 0.0) -> None:
        self.site = site
        self._rest = rest
        self._left: deque[T] = deque()
        self._lock = threading.Lock()

    def __len__(self) -> int:
        return len(self._left)

    @property
    def is_slow(self) -> bool:
        """Whether its system wants a rest between two lists."""
        return self._rest > 0

    def add(self, item: T) -> None:
        """Put something at the end of the lane."""
        self._left.append(item)

    def _take(self) -> T | None:
        with self._lock:
            return self._left.popleft() if self._left else None

    def run(self, read: Callable[[T], None], wait: Callable[[float], object] = time.sleep) -> None:
        """Read what is left, one after the other, until nothing is or the run is stopped."""
        while (item := self._take()) is not None:
            raise_if_stopped()
            read(item)
            if self._rest and self._left:
                self._have_rest(wait)

    def _have_rest(self, wait: Callable[[float], object]) -> None:
        """Wait in short steps, so that a stop never waits for the end of a rest."""
        for _ in range(round(self._rest / _NAP)):
            wait(_NAP)
            raise_if_stopped()


def lanes_of[T](items: Iterable[T], where: Callable[[T], tuple[str, str]]) -> list[Lane[T]]:
    """
    The lanes for some items, whose address and system `where` says. The one with the most to do
    comes first, because it ends last, and once for each thread that works in it.
    """
    lanes: dict[str, Lane[T]] = {}
    for item in items:
        url, system = where(item)
        rest = SLOW_SYSTEMS.get(system, 0.0)
        site = system if rest else Pace.site_of(urlsplit(url).hostname or "")[0]
        lanes.setdefault(site, Lane(site, rest)).add(item)
    longest = sorted(lanes.values(), key=len, reverse=True)
    return [
        lane
        for lane in longest
        for _ in range(_THREADS_FOR_MANY if len(lane) >= _MANY and not lane.is_slow else 1)
    ]
