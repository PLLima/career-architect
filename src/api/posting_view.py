"""The standard form of a posting that is sorted without a model, as the interface reads it."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel

from src.utils.job_tools import tools_in
from src.utils.posting_form import posting_form
from src.utils.posting_words import FormPart

# The tools stand after these, as in the form that a model writes.
_BEFORE_TOOLS = frozenset({"summary", "responsibilities", "requirements", "preferred"})


class SortedLine(BaseModel):
    """A line of the posting in its own words. A heading stands above the lines after it."""

    text: str
    is_heading: bool = False


class SortedPart(BaseModel):
    """One part of the form with what the posting says about it."""

    part: FormPart | Literal["tools"]
    lines: list[SortedLine]


def sorted_posting(text: str, title: str, company: str) -> list[SortedPart]:
    """
    A posting in the parts of the standard form; none when the text does not show them. Only
    this answer has it: it is worked out each time, and nothing of it is stored.
    """
    form = posting_form(text, title, company)
    parts = [
        SortedPart(
            part=part,
            lines=[SortedLine(text=line.text, is_heading=line.is_heading) for line in lines],
        )
        for part, lines in form.items()
    ]
    if form and (tools := tools_in(text)):
        its_place = sum(part in _BEFORE_TOOLS for part in form)
        named = [SortedLine(text=tool) for tool in tools]
        parts.insert(its_place, SortedPart(part="tools", lines=named))
    return parts
