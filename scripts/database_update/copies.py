"""
A copy of the database: a folder with one file for each collection, in the format that MongoDB's
own tools read (`mongoimport --jsonArray`).

A copy is good enough to write over what it holds when it has every record of the collections
that change, and each record that changes exactly as it is now. Its age says less: an old copy of
what never changed is as good as a new one, and a copy of this morning is not when something was
saved since.
"""

from __future__ import annotations

import os
import shutil
from collections.abc import Iterable, Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Any

from bson import json_util
from bson.errors import BSONError

from scripts.database_update.judgments import Judgment
from scripts.database_update.problems import UpdateError
from scripts.database_update.snapshot import Records, read_everything
from scripts.database_update.structure import STRUCTURE
from src.utils.count_of import count_of
from src.utils.safe_files import write_file, write_new_file

_HOW = "Make a new one with --make-copy."
# The database returns moments without a time zone, so a copy does, too.
_READING = json_util.JSONOptions(tz_aware=False)


def _same_text(record: dict[str, Any]) -> str:
    """
    A record as a text that only another record differs from. How many bits a whole number takes
    is no difference: not every program that makes a copy writes it down.
    """
    return json_util.dumps(record, sort_keys=True, json_options=json_util.RELAXED_JSON_OPTIONS)


@contextmanager
def _only_for_the_owner() -> Iterator[None]:
    """What is created meanwhile can be opened by this user alone."""
    before = os.umask(0o077)
    try:
        yield
    finally:
        os.umask(before)


def refuse_repository(path: Path) -> Path:
    """The whole path of a private file or folder, which no repository may hold."""
    target = path.expanduser().absolute()
    inside = next((one for one in target.resolve().parents if (one / ".git").exists()), None)
    if inside is not None:
        raise UpdateError(
            f"{target} is inside the repository {inside}. It would hold private data: choose a "
            "place outside of it."
        )
    return target


def free_place(path: Path) -> Path:
    """The whole path of a new private file or folder, where nothing is yet."""
    target = refuse_repository(path)
    if target.exists():
        raise UpdateError(f"There is already something at {target}. Choose another name.")
    if not target.parent.is_dir():
        raise UpdateError(f"There is no folder {target.parent}.")
    return target


def write_private_file(path: Path, content: bytes) -> None:
    """Writes a new file that this user alone can open."""
    target = free_place(path)
    with _only_for_the_owner():
        if write_new_file(target.parent, iter([target.name]), content) is None:
            raise UpdateError(f"There is already something at {target}. Choose another name.")


def make_copy(database: Any, folder: Path) -> int:
    """
    Copies the whole database into a new folder, and says how many records it holds. The folder
    gets its name when it is complete, so that a copy that was stopped is none.
    """
    target = free_place(folder)
    records = read_everything(database)
    unfinished = target.with_name(f".{target.name}.part")
    shutil.rmtree(unfinished, ignore_errors=True)
    try:
        with _only_for_the_owner():
            unfinished.mkdir()
            for name, found in records.items():
                text = json_util.dumps(found, json_options=json_util.CANONICAL_JSON_OPTIONS)
                write_file(unfinished / f"{name}.json", text.encode("utf-8"))
        copied = read_copy(unfinished)
        if any(
            list(map(_same_text, found)) != list(map(_same_text, copied[name]))
            for name, found in records.items()
        ):
            raise UpdateError("The copy differs from the database, so it was not kept. Try again.")
        unfinished.rename(target)
    finally:
        shutil.rmtree(unfinished, ignore_errors=True)
    return sum(map(len, records.values()))


def _read_file(path: Path) -> list[dict[str, Any]]:
    try:
        found = json_util.loads(path.read_text(encoding="utf-8"), json_options=_READING)
    except OSError as exc:
        raise UpdateError(f"The copy cannot be read: {path}: {exc.strerror}.") from exc
    except (ValueError, TypeError, BSONError) as exc:
        raise UpdateError(f"The copy is damaged: {path} cannot be read to its end.") from exc
    if not isinstance(found, list) or not all(isinstance(one, dict) for one in found):
        raise UpdateError(f"The copy is damaged: {path} holds no list of records.")
    return found


def read_copy(folder: Path) -> Records:
    """Every record of a copy. A collection without a file has none."""
    path = folder.expanduser()
    if not path.is_dir():
        raise UpdateError(f"There is no copy of the database at {path}. {_HOW}")
    files = {file.stem: file for file in sorted(path.glob("*.json"))}
    if not files.keys() & STRUCTURE.keys():
        raise UpdateError(f"The folder {path} holds no copy of the database. {_HOW}")
    return {
        name: _read_file(files[name]) if name in files else [] for name in {**STRUCTURE, **files}
    }


def check_copy(folder: Path, records: Records, to_write: Iterable[Judgment]) -> None:
    """Raises an `UpdateError` unless a copy can undo what is about to be written."""
    copied = read_copy(folder)
    changing: dict[str, set[str]] = {}
    for judgment in to_write:
        changing.setdefault(judgment.collection, set()).add(judgment.record_id)
    for name, ids in changing.items():
        in_copy = {str(record.get("_id")): _same_text(record) for record in copied[name]}
        stored = {str(record.get("_id")): _same_text(record) for record in records[name]}
        if missing := stored.keys() - in_copy.keys():
            raise UpdateError(
                f"The copy at {folder} is not complete: it lacks {len(missing)} of "
                f"{count_of(len(stored), 'record')} in {name}. {_HOW}"
            )
        if changed := [one for one in ids if in_copy[one] != stored[one]]:
            raise UpdateError(
                f"The copy at {folder} is too old: {count_of(len(changed), 'record')} in {name} "
                f"that would be written changed since. {_HOW}"
            )


def find_older(records: Records, copied: Records) -> list[tuple[str, dict[str, Any]]]:
    """
    Each record of a copy that the database has in another form or no longer. A posting comes
    before its application, so that being stopped leaves no gap here, either.
    """
    found: list[tuple[str, dict[str, Any]]] = []
    for name in reversed(copied):
        stored = {str(record.get("_id")): _same_text(record) for record in records.get(name, [])}
        found += [
            (name, record)
            for record in copied[name]
            if stored.get(str(record.get("_id"))) != _same_text(record)
        ]
    return found


def put_back(database: Any, older: Iterable[tuple[str, dict[str, Any]]]) -> None:
    """Gives records the form that they have in a copy, one write for each."""
    for name, record in older:
        collection = database.get_collection(name)
        collection.replace_one({"_id": record["_id"]}, record, upsert=True)
