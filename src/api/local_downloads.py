"""
Copies of stored files (saved documents, profile media) written into a folder
the user picked in the desktop app's native dialog.

The folder must already exist and be writable, every name is reduced to a
plain file name that Windows, macOS and Linux all accept, and an existing
file is never replaced: a copy gets " (2)", " (3)" and so on instead.
"""

from __future__ import annotations

import os
import re
from collections.abc import Iterator, Sequence
from contextlib import contextmanager
from pathlib import Path

from fastapi import HTTPException
from pydantic import BaseModel, Field

# Characters no common file system accepts in a name, plus control characters.
_UNSAFE_CHARACTERS = re.compile(r'[<>:"/\\|?*\x00-\x1f\x7f]')
_WINDOWS_RESERVED = {
    "CON",
    "PRN",
    "AUX",
    "NUL",
    *(f"COM{n}" for n in range(1, 10)),
    *(f"LPT{n}" for n in range(1, 10)),
}
_MAX_NAME_LENGTH = 180
_MAX_COPIES = 999


class LocalSaveResponse(BaseModel):
    """Where the files went and the names they were saved under."""

    destination_dir: str
    saved_files: list[str] = Field(default_factory=list)
    count: int


def validated_folder(destination_dir: str) -> Path:
    """The chosen folder as an absolute path; `ValueError` if it cannot take files."""
    cleaned = (destination_dir or "").strip()
    if not cleaned or any(ch in cleaned for ch in ("\0", "\r", "\n")):
        raise ValueError("The chosen folder is not valid.")
    folder = Path(cleaned).expanduser()
    if not folder.is_absolute():
        raise ValueError("The chosen folder is not valid.")
    folder = folder.resolve()
    if not folder.is_dir():
        raise ValueError("The chosen folder does not exist.")
    if not os.access(folder, os.W_OK):
        raise ValueError("The chosen folder cannot be written to.")
    return folder


def safe_filename(name: str, fallback: str = "file") -> str:
    """`name` as a plain file name, without folders or characters a system refuses."""
    base = re.split(r"[\\/]", name or "")[-1]
    cleaned = _UNSAFE_CHARACTERS.sub("_", base).strip().rstrip(". ")
    stem, ext = os.path.splitext(cleaned)
    if not stem or stem.upper() in _WINDOWS_RESERVED:
        stem = f"{fallback}_{stem}" if stem else fallback
    ext = ext[:16]
    return f"{stem[: _MAX_NAME_LENGTH - len(ext)]}{ext}"


def save_files_to_folder(
    files: Sequence[tuple[str, bytes]],
    destination_dir: str,
) -> tuple[str, list[str]]:
    """
    Write each `(name, content)` into the folder, never replacing a file.
    Returns the folder and the names used, in order.
    """
    folder = validated_folder(destination_dir)
    saved: list[str] = []
    for name, content in files:
        saved.append(_write_new_file(folder, safe_filename(name), content))
    return str(folder), saved


def _write_new_file(folder: Path, name: str, content: bytes) -> str:
    stem, ext = os.path.splitext(name)
    for attempt in range(1, _MAX_COPIES + 1):
        candidate = f"{stem}{ext}" if attempt == 1 else f"{stem} ({attempt}){ext}"
        try:
            # "x" creates the file only if nothing, not even a link, has the name.
            with open(folder / candidate, "xb") as handle:
                handle.write(content)
        except FileExistsError:
            continue
        return candidate
    raise ValueError(f"The chosen folder already has {_MAX_COPIES} copies of {name}.")


@contextmanager
def local_save_errors() -> Iterator[None]:
    """A folder that cannot take the files is a 400; a failed write a 500."""
    try:
        yield
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except OSError as exc:
        raise HTTPException(
            status_code=500, detail=f"Could not save the files: {exc.strerror or exc}"
        ) from exc
