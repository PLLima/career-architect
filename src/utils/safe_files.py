"""
Files written whole.

The app can be killed, or the computer lose power, at any moment. A file is therefore
written under a temporary name in the same folder, confirmed on the disk, and only then
given its own name: under that name there is always a complete file, or none.
"""

from __future__ import annotations

import os
import uuid
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path


@contextmanager
def _complete_copy(folder: Path, name: str, content: bytes) -> Iterator[Path]:
    """`content` in a temporary file next to its destination, removed if it is still there."""
    temporary = folder / f".{name}.{uuid.uuid4().hex}.part"
    try:
        with open(temporary, "xb") as handle:
            handle.write(content)
            handle.flush()
            os.fsync(handle.fileno())
        yield temporary
    finally:
        temporary.unlink(missing_ok=True)


def write_file(path: str | Path, content: bytes) -> None:
    """Write `path`, or replace it: a reader sees the old file or the new one, whole."""
    target = Path(path)
    with _complete_copy(target.parent, target.name, content) as temporary:
        os.replace(temporary, target)


def write_new_file(folder: Path, names: Iterator[str], content: bytes) -> str | None:
    """
    Write `content` under the first of `names` that nothing in `folder` has, not even a
    link, and return that name; None when all of them are taken.
    """
    first = next(names, None)
    if first is None:
        return None
    with _complete_copy(folder, first[:100], content) as temporary:
        for name in (first, *names):
            try:
                _give_free_name(temporary, folder / name)
            except FileExistsError:
                continue
            return name
    return None


def _give_free_name(temporary: Path, target: Path) -> None:
    """Give a complete file its name, or raise `FileExistsError` when the name is taken."""
    try:
        os.link(temporary, target)
    except FileExistsError:
        raise
    except OSError:
        # Some drives, such as USB sticks, have no hard links: take the name, then fill it.
        with open(target, "xb"):
            pass
        os.replace(temporary, target)
