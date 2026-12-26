"""
The company a document is written for, looked up once: what was found before is used again
while it is recent and about similar work, by every model.

Keeping it is a help for the next run, never a condition of this one: a database that fails
means that the company is looked up, and that this is not remembered.
"""

from __future__ import annotations

import logging
import re
from collections.abc import Callable
from dataclasses import dataclass, replace
from datetime import date

from src.api.run_progress import StepText
from src.api.schemas import GenerateRequest, ResolveStrategyRequest
from src.db.client import DatabaseClient
from src.db.companies import read_company, store_company
from src.utils.company_research import (
    BASELINE_STRATEGIES,
    CompanyResearchClient,
    StrategyResolution,
    resolve_application_tier,
)
from src.utils.english_texts import is_english
from src.utils.latex_scaffold import format_localized_full_date
from src.utils.role_words import is_similar_role

logger = logging.getLogger(__name__)

_WORD_RE = re.compile(r"\w+")
# So many words in a row are a quotation, and not only the same names.
_QUOTED_WORDS = 8


@dataclass(frozen=True)
class Position:
    """What is asked about: a company, and the position to look at it for."""

    company: str
    role: str
    country: str
    job_description: str
    requested_strategy: str
    # "auto", or the language the person chose.
    language: str

    @classmethod
    def of(cls, req: GenerateRequest | ResolveStrategyRequest, job_description: str) -> Position:
        """The position of a request, with what its links and attachments say about it."""
        return cls(
            company=req.company,
            role=req.role or "",
            country=req.country,
            job_description=job_description,
            requested_strategy=req.strategy,
            language=req.language,
        )


def _quotes(text: str, posting: str) -> bool:
    """Whether a text repeats a passage of the posting."""
    words = _WORD_RE.findall(text.lower())
    source = f" {' '.join(_WORD_RE.findall(posting.lower()))} "
    return any(
        f" {' '.join(words[start:start + _QUOTED_WORDS])} " in source
        for start in range(len(words) - _QUOTED_WORDS + 1)
    )


def recall_company(db_client: DatabaseClient, position: Position) -> StrategyResolution | None:
    """
    The strategy for this position from what was found about its company before, or `None`
    when that is nothing, too old, or about other work.
    """
    if resolve_application_tier(position.requested_strategy, position.role) in BASELINE_STRATEGIES:
        return None
    try:
        known = read_company(db_client.db, position.company)
    except Exception as exc:  # noqa: BLE001  # pylint: disable=broad-exception-caught
        logger.warning("What is known about the company could not be read: %s", exc)
        return None
    if known is None or not is_similar_role(known.focus_role, position.role):
        return None
    resolution = CompanyResearchClient.resolve_with_profile(
        known.profile,
        company=position.company,
        role=position.role,
        country=position.country,
        job_description=position.job_description,
        requested_strategy=position.requested_strategy,
        language=position.language,
    )
    day = known.researched_at.astimezone().date()
    return replace(resolution, researched_on=day.isoformat())


def _remember_company(
    db_client: DatabaseClient, position: Position, found: StrategyResolution
) -> StrategyResolution:
    """
    Keep what a search found for the next run. What only an encyclopedia said is not kept: it
    can be about another company, and costs nothing to ask again. Neither is a text that is
    not in English or that quotes the posting, which can be a private message.
    """
    profile = found.company_profile
    told = f"{profile.summary} {profile.engineering_focus}"
    if any(
        (
            not profile.is_searched,
            not profile.summary,
            not profile.sources,
            not is_english(told),
            _quotes(told, position.job_description),
        )
    ):
        return found
    try:
        now = store_company(db_client.db, position.company, position.role, profile)
    except Exception as exc:  # noqa: BLE001  # pylint: disable=broad-exception-caught
        logger.warning("What was found about the company is not kept: %s", exc)
        return found
    return replace(found, researched_on=now.astimezone().date().isoformat())


def look_up_company(
    db_client: DatabaseClient, position: Position, research: Callable[..., StrategyResolution]
) -> StrategyResolution:
    """Ask `research` about the company, and keep the answer."""
    return _remember_company(db_client, position, research(**vars(position)))


def using_known_company(company: str, known: StrategyResolution) -> StepText:
    """What a run says while it uses what was found before, instead of researching."""
    day = format_localized_full_date("en", date.fromisoformat(known.researched_on))
    return StepText(
        "strategy",
        f"Using what was found about {company.strip()} on {day}...",
        "The company was looked up for an earlier document, so this is not done again.",
    )
