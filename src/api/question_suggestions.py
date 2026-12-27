"""What the questions before writing suggest from the answers of earlier applications."""

from __future__ import annotations

import logging
from collections.abc import Mapping
from typing import Any

from src.api.schemas import ClarificationCheckRequest
from src.api.service import DocumentStudioService
from src.db.earlier_answers import read_earlier_answers
from src.utils.clarification_detector import ClarificationQuestion
from src.utils.earlier_answers import AskedPosition, suggest_answers
from src.utils.local_time import local_now

logger = logging.getLogger(__name__)


def suggest_earlier_answers(
    studio: DocumentStudioService,
    req: ClarificationCheckRequest,
    questions: list[ClarificationQuestion],
    profile: Mapping[str, Any] | None,
) -> list[ClarificationQuestion]:
    """
    The questions with what this person answered last time, where that can still be true. It
    is a help only: when the answers cannot be read, the questions stay as they are.
    """
    if not questions or not profile:
        return questions
    try:
        earlier = read_earlier_answers(studio.create_db_client().db, profile.get("_id"))
    except Exception as exc:  # noqa: BLE001  # pylint: disable=broad-exception-caught
        logger.warning("Earlier answers could not be read: %s", exc)
        return questions
    position = AskedPosition.of(req.company, req.role or "", req.country, req.job_description)
    return suggest_answers(questions, position, earlier, local_now().date())
