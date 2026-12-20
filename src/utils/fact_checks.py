"""Checks that text written by a model only states what its sources say."""

from __future__ import annotations

import re

# Standalone numbers only: "3D" or "C99" name a thing, not a quantity.
_NUMBER_RE = re.compile(r"(?<![\w.,])\d+(?:[.,]\d+)*(?!\w)")
_ANY_NUMBER_RE = re.compile(r"\d+(?:[.,]\d+)*")
# "10 000" is one number in French.
_SPACED_THOUSANDS_RE = re.compile(r"(?<=\d)[ \u00a0\u202f](?=\d{3}(?!\d))")


def _digits(number: str) -> str:
    """The digits alone, so "40.82" equals "40,82" and "10,000" equals "10 000"."""
    return re.sub(r"\D", "", number)


def unsourced_numbers(text: str, source: str) -> list[str]:
    """The distinct numbers of `text` that `source` never mentions, in any notation."""
    known = {
        _digits(number)
        for variant in (source, _SPACED_THOUSANDS_RE.sub("", source))
        for number in _ANY_NUMBER_RE.findall(variant)
    }
    found = _NUMBER_RE.findall(_SPACED_THOUSANDS_RE.sub("", text))
    return [number for number in dict.fromkeys(found) if _digits(number) not in known]
