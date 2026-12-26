"""
The application a saved document belongs to: created or joined once the document is safe.
"""

from __future__ import annotations

import logging
from typing import Any

from pydantic import ValidationError

from src.api.application_schemas import (
    AnsweredQuestion,
    ApplicationContext,
    ApplicationDetailsInput,
    PostingInput,
    RecordedApplication,
)
from src.api.http_errors import format_validation_error
from src.db.applications import ApplicationRepository
from src.db.client import DatabaseClient

logger = logging.getLogger(__name__)

# The documents that answer one position or event; a baseline CV answers none.
_APPLIES = frozenset({"targeted_resume", "networking_resume"})
_NO_COMPANY = frozenset({"", "none", "unknown-company"})


def record_application(  # pylint: disable=too-many-arguments
    db_client: DatabaseClient,
    *,
    professional_id: Any,
    document_type: str,
    strategy: str,
    record_id: str,
    company: str,
    role: str,
    country: str,
    context: ApplicationContext,
) -> tuple[RecordedApplication | None, str]:
    """
    Link a saved document to its application, or say why that did not work. The document is
    saved either way, and saving it again completes what is missing.
    """
    if strategy not in _APPLIES or company.strip().lower() in _NO_COMPANY or not professional_id:
        return None, ""
    is_event = strategy == "networking_resume"
    try:
        posting = PostingInput(
            company=company,
            title=role,
            country=country,
            description=context.description,
            status="none" if is_event else "open",
        )
        known = ApplicationDetailsInput(
            source="event" if is_event else None,
            event_name=context.event_name,
            company_research=context.company_research,
            answered_questions=[
                AnsweredQuestion(
                    question=item.get("question", ""),
                    answer=item.get("answer", ""),
                    origin="before_writing",
                )
                for item in context.answers
            ],
        )
        return (
            ApplicationRepository(db_client, str(professional_id)).record_document(
                document_type, record_id, posting, known, application_id=context.application_id
            ),
            "",
        )
    except ValidationError as exc:
        return None, format_validation_error(exc)
    except Exception as exc:  # noqa: BLE001  # pylint: disable=broad-exception-caught
        logger.warning("Document %s is saved, but not its application: %s", record_id, exc)
        return None, "The database could not store it."
