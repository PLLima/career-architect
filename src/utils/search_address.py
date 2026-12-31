"""
The address of a search at a site, from a form with what is looked for left open:
`https://www.example.com/jobs?q={words}&where={place}`.

What somebody looks for is only ever a value in it: it is encoded, so that it cannot lead to
another site or ask for something else.
"""

from __future__ import annotations

import re
from collections.abc import Mapping
from typing import Final
from urllib.parse import quote, quote_plus

from src.utils.latex_formatting import nfkd_key

_OPEN: Final = re.compile(r"\{(\w+)([-+]?)\}")


def joined_by_hyphens(text: str) -> str:
    """Words as many sites write them in an address: "Chef de projet" is `chef-de-projet`."""
    return re.sub(r"[\W_]+", "-", nfkd_key(text)).strip("-")


def _value(found: re.Match[str], values: Mapping[str, str], *, is_query: bool) -> str:
    text = values.get(found[1], "")
    if found[2] == "-":
        return quote(joined_by_hyphens(text), safe="")
    return quote_plus(text) if is_query or found[2] == "+" else quote(text, safe="")


def _filled(part: str, values: Mapping[str, str], *, is_query: bool) -> str:
    return _OPEN.sub(lambda found: _value(found, values, is_query=is_query), part)


def _is_said(part: str, values: Mapping[str, str]) -> bool:
    """Whether there is a value for everything that a part of an address leaves open."""
    return all(values.get(name) for name in leaves_open(part))


def filled(form: str, values: Mapping[str, str]) -> str:
    """
    The address that `form` stands for with these values. `{words}` is encoded, `{words-}` is
    joined with hyphens, and `{words+}` with plus signs. A part of the query without a value is
    left out.
    """
    form, _, anchor = form.partition("#")
    path, _, query = form.partition("?")
    asked = "&".join(
        _filled(part, values, is_query=True)
        for part in query.split("&")
        if part and _is_said(part, values)
    )
    end = _filled(anchor, values, is_query=False) if _is_said(anchor, values) else ""
    address = _filled(path, values, is_query=False)
    return f"{address}{f'?{asked}' if asked else ''}{f'#{end}' if end else ''}"


def leaves_open(form: str) -> frozenset[str]:
    """What a form of an address leaves open: `words`, `place`."""
    return frozenset(name for name, _ in _OPEN.findall(form))
