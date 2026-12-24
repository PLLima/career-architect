"""One way to write each country, however a person or a model writes it."""

from __future__ import annotations

import re
import unicodedata
from collections.abc import Mapping

from src.utils.country_names import COUNTRY_ALIASES, COUNTRY_NAMES

COUNTRY_HINT = "Choose a country from the list."
# What a document without a job has in place of a country.
NO_COUNTRY = frozenset({"", "none", "unknown-country"})


def _fold(name: str) -> str:
    """`name` without accents, case and punctuation."""
    plain = unicodedata.normalize("NFKD", name.casefold().replace(".", ""))
    letters = "".join(char for char in plain if not unicodedata.combining(char))
    return " ".join(re.findall(r"\w+", letters))


_CODES: dict[str, str] = {
    _fold(name): code
    for code, names in COUNTRY_NAMES.items()
    for name in (code, *names, *COUNTRY_ALIASES.get(code, ()))
}


def find_country(text: str) -> str | None:
    """The code of the country `text` names, also after a city ("Paris, France")."""
    parts = (text, text.rpartition(",")[2], text.partition("(")[0])
    return next((_CODES[key] for key in map(_fold, parts) if key in _CODES), None)


def country_name(text: str) -> str:
    """The country's English name, or `text` when it is not in the list."""
    code = find_country(text)
    return COUNTRY_NAMES[code][0] if code else text.strip()


def check_job_country(raw: str) -> str:
    """The country of a position or an event, by its English name."""
    if raw.strip().lower() not in NO_COUNTRY and find_country(raw) is None:
        raise ValueError(COUNTRY_HINT)
    return country_name(raw)


def check_country_names(names: Mapping[str, str]) -> dict[str, str]:
    """A country in every language, from its name in any of them; `{}` for none."""
    texts = [text for text in names.values() if text.strip()]
    if not texts:
        return {}
    code = next(filter(None, map(find_country, texts)), None)
    if code is None:
        raise ValueError(COUNTRY_HINT)
    return dict(zip(("en", "fr", "pt-br"), COUNTRY_NAMES[code], strict=True))
