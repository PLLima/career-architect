"""How the interface gets a fit that was worked out without a model, and why it is what it is."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel

from src.utils.job_fit import Fit
from src.utils.match_score import MatchLevel


class JobFit(BaseModel):
    """How well a job fits."""

    score: int
    level: MatchLevel


class JobFitPart(BaseModel):
    """One part of the number, as it can be worked out again."""

    name: Literal["field", "skills"]
    percent: int | None
    share: int
    met: list[str]
    missing: list[str]
    reason: str


class FirstFit(JobFit):
    """The fit of an application that no model has compared yet, with its reasons."""

    parts: list[JobFitPart]
    # What a number cannot weigh, such as a PhD that is asked for.
    notes: list[str]


def fit_parts(fit: Fit) -> list[JobFitPart]:
    """The reasons for a number."""
    return [
        JobFitPart(
            name=part.name,
            percent=part.percent,
            share=part.share,
            met=list(part.met),
            missing=list(part.missing),
            reason=part.reason,
        )
        for part in fit.parts
    ]
