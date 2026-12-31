"""
The data that a page hands to its own programs, which is there without a browser, also when the
page shows nothing without one.
"""

from __future__ import annotations

import html
import json
import re
from collections.abc import Iterator, Mapping, Sequence
from typing import Any

from src.utils.page_tree import Element, read_tree, text_of

# Where a value can start in a program: at its beginning, or behind what it is given to. One
# that is written as a text, as in `JSON.parse("{...}")`, starts with the quotation mark.
_START_RE = re.compile(r"(?:\A|[=(])\s*(?=[\[{])|\bJSON\.parse\(\s*(?=\")")
# Next.js hands its data over as a text of many rows, in pieces of any length.
_PIECE_RE = re.compile(r"\b__next_f\.push\(\s*(?=\[1,)")
# What is shorter is a setting, and one page has thousands of such rows.
_MIN_DATA_CHARS = 200
_ROW_RE = re.compile(rf"^[0-9a-f]+:(?=[\[{{].{{{_MIN_DATA_CHARS - 1}}})", re.MULTILINE)
# A row that is a long text says how many bytes it has, and the next one follows without a line
# break.
_TEXT_ROW_RE = re.compile(rb"^[0-9a-f]+:T([0-9a-f]+),", re.MULTILINE)
# What some sites write around and between their data, against the rules.
_COMMENT_RE = re.compile(
    r"/\*.*?\*/|^\s*//.*?$|<!\[CDATA\[|\]\]>|<!--|-->", re.DOTALL | re.MULTILINE
)
# Most starts turn out to be a part of the program. More of them than this are not tried.
_MAX_STARTS = 2_000
# Data that names its parts by their numbers can name one again and again.
_MAX_PARTS = 200_000
_MAX_DEPTH = 40
# Texts of several lines are often written as they are, against the rules.
_JSON = json.JSONDecoder(strict=False)


def _values_of(
    source: str, starts: re.Pattern[str], fewest: int = _MIN_DATA_CHARS
) -> Iterator[Any]:
    """The values of `fewest` characters or more in a program that begin where `starts` says."""
    at = 0
    for _ in range(_MAX_STARTS):
        start = starts.search(source, at) if len(source) - at >= fewest else None
        if start is None:
            return
        at = start.end()
        try:
            value, end = _JSON.raw_decode(source, at)
        except (ValueError, RecursionError):
            continue
        if end - at >= fewest:
            yield value
        at = end


def _as_data(text: str) -> Any:
    """What a text says that is data itself; None when it is a text."""
    if len(text) < _MIN_DATA_CHARS or not text.lstrip().startswith(("{", "[")):
        return None
    try:
        return _JSON.decode(text)
    except (ValueError, RecursionError):
        return None


def _unpacked(packed: Sequence[Any]) -> Any:
    """
    The data of a page made with Nuxt: one list of all its parts, in which each part names the
    ones in it by their places in the list.
    """
    left = iter(range(_MAX_PARTS))

    def part_at(at: Any, around: tuple[int, ...]) -> Any:
        is_place = isinstance(at, int) and 0 <= at < len(packed) and at not in around
        if not is_place or len(around) > _MAX_DEPTH or next(left, None) is None:
            return None
        inside = (*around, at)
        match packed[at]:
            case [str(), *parts]:
                # `["Reactive", 1]`: what the program does with the part, and the part.
                return part_at(parts[0] if parts else None, inside)
            case list() as parts:
                return [part_at(part, inside) for part in parts]
            case dict() as parts:
                return {key: part_at(part, inside) for key, part in parts.items()}
            case value:
                return value

    return part_at(0, ())


def _values_of_script(script: Element) -> Iterator[Any]:
    """The data in one program of a page."""
    source = script.source
    if script.attributes.get("id") == "__NUXT_DATA__":
        packed = _as_data(source)
        yield _unpacked(packed) if isinstance(packed, list) else None
        return
    if "ld+json" in script.attributes.get("type", "") and _as_data(source) is None:
        source = _COMMENT_RE.sub("", source)
    yield from _values_of(source, _START_RE)


def _without_texts(rows: str) -> str:
    """The rows of a page without its long texts, so that each one left begins a line."""
    left, kept = memoryview(rows.encode()), []
    while found := _TEXT_ROW_RE.search(left):
        kept.append(left[:found.start()])
        left = left[found.end() + int(found[1], 16):]
    return b"\n".join([*kept, left]).decode(errors="replace")


def values_in(root: Element) -> Iterator[Any]:
    """The data of a page: in its programs, in parts that it does not show, and in elements."""
    pieces: list[str] = []
    for element in root.every():
        if element.tag == "script":
            found = [value[1:] for value in _values_of(element.source, _PIECE_RE, 1)]
            pieces += (piece for piece, *_ in found if isinstance(piece, str))
            if not found:
                yield from _values_of_script(element)
            continue
        hidden = [element.source] if element.tag == "code" else []
        for text in (*hidden, *element.attributes.values()):
            value = _as_data(text)
            if value is not None:
                yield value
    yield from _values_of(_without_texts("".join(pieces)), _ROW_RE)


def parts_of(value: Any) -> Iterator[Any]:
    """A value and everything in it, also in a text that is data itself."""
    waiting = [value]
    while waiting:
        part = waiting.pop()
        data = _as_data(part) if isinstance(part, str) else None
        if data is not None:
            waiting.append(data)
            continue
        yield part
        if isinstance(part, Mapping):
            waiting.extend(reversed(list(part.values())))
        elif isinstance(part, list):
            waiting.extend(reversed(part))


def plain(key: Any) -> str:
    """The name of a part, without what sites write in different ways (`job_title`, `jobTitle`)."""
    return re.sub(r"[^a-z]", "", str(key).lower())


def name_in(value: Any, depth: int = 4) -> str:
    """What a part says in a few words, up to `depth` parts deep in it."""
    if isinstance(value, str):
        return " ".join(html.unescape(value).split())
    if isinstance(value, Mapping) and depth:
        named = (value.get(key) for key in ("name", "title", "label", "text", "city", "value"))
        return next(filter(None, (name_in(part, depth - 1) for part in named)), "")
    if isinstance(value, list) and depth:
        return "; ".join(filter(None, (name_in(part, depth - 1) for part in value[:3])))
    return ""


_MARKS_RE = re.compile(r"<[a-z/][^>]{0,500}>|&[a-z]+;|&#", re.IGNORECASE)


def has_marks(text: str) -> bool:
    """Whether a text is written as a page of its own."""
    return _MARKS_RE.search(text) is not None


def prose_of(value: Any) -> str:
    """The text of a part that is written as a page of its own, often with its marks masked."""
    if isinstance(value, list):
        return "\n".join(prose_of(part) for part in value if not isinstance(part, list)).strip()
    text = value
    if isinstance(text, Mapping):
        return name_in(text)
    if not isinstance(text, str):
        return ""
    for _ in range(2):
        if not has_marks(text):
            break
        # Lines without marks between them are lines.
        text = text_of(read_tree(text if "<" in text else text.replace("\n", "<br>")), points=True)
    return text.strip()
