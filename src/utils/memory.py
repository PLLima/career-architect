"""
Memory that a long run no longer needs.

A look of the Job Digest reads some hundred lists and pages, a few of them with thousands of jobs.
On Linux the C library keeps what it freed for later, so the service would stay at 800 MB for the
rest of the day, although the look is over. The other systems give it back by themselves.
"""

from __future__ import annotations

import ctypes
import gc
import sys


def give_back_memory() -> None:
    """Free what nobody uses any more, and return it to the system."""
    # The parts of a page know each other, so counting who uses them is not enough.
    gc.collect()
    if sys.platform == "linux":
        # Only the usual C library has it.
        trim = getattr(ctypes.CDLL(None), "malloc_trim", None)
        if trim is not None:
            trim(0)
