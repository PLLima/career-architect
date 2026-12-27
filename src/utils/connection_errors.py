"""
What a lost connection raises. Google's client speaks through `httpx2`, whose errors have the
names of those of `httpx` but are not the same classes, so each kind is a pair.
"""

from __future__ import annotations

from typing import Final

import httpx
import httpx2

TRANSPORT_ERRORS: Final = (httpx.TransportError, httpx2.TransportError)
CONNECT_ERRORS: Final = (httpx.ConnectError, httpx2.ConnectError)
CONNECT_TIMEOUTS: Final = (httpx.ConnectTimeout, httpx2.ConnectTimeout)
TIMEOUTS: Final = (httpx.TimeoutException, httpx2.TimeoutException)
