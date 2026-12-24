"""
FastAPI endpoints of the Applications view. Applications are created by saving a document
(`src/api/application_record.py`), so there is no endpoint that creates one.
"""

from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager

from fastapi import FastAPI, HTTPException

from src.api.application_schemas import (
    ApplicationDetailsInput,
    ApplicationSchema,
    ApplicationsResponse,
    DeleteApplicationResponse,
    PostingInput,
    StatusInput,
)
from src.api.profile_routes import profile_mutation_errors
from src.api.service import DocumentStudioService
from src.db.applications import ApplicationRepository


@contextmanager
def _application_errors() -> Iterator[None]:
    """Like the errors of the profile, and a change that does not fit is a 422."""
    with profile_mutation_errors():
        try:
            yield
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc


def register_application_routes(api: FastAPI, studio: DocumentStudioService) -> None:
    """Register the endpoints that list, change and delete applications."""

    def _repo(professional_id: str | None) -> ApplicationRepository:
        return ApplicationRepository(studio.create_db_client(), professional_id)

    @api.get("/api/applications", response_model=ApplicationsResponse)
    def list_applications(professional_id: str | None = None) -> ApplicationsResponse:
        with _application_errors():
            return ApplicationsResponse(applications=_repo(professional_id).list_applications())

    @api.put("/api/applications/{application_id}", response_model=ApplicationSchema)
    def update_application(
        application_id: str,
        details: ApplicationDetailsInput,
        professional_id: str | None = None,
    ) -> ApplicationSchema:
        """Replace the documents, dates, answers and notes of an application."""
        with _application_errors():
            return _repo(professional_id).update_details(application_id, details)

    @api.put("/api/applications/{application_id}/posting", response_model=ApplicationSchema)
    def update_posting(
        application_id: str, posting: PostingInput, professional_id: str | None = None
    ) -> ApplicationSchema:
        """Correct the job posting of an application."""
        with _application_errors():
            return _repo(professional_id).update_posting(application_id, posting)

    @api.post("/api/applications/{application_id}/status", response_model=ApplicationSchema)
    def add_status(
        application_id: str, step: StatusInput, professional_id: str | None = None
    ) -> ApplicationSchema:
        """Take the next step of an application."""
        with _application_errors():
            return _repo(professional_id).add_status(application_id, step)

    @api.delete("/api/applications/{application_id}/status", response_model=ApplicationSchema)
    def undo_status(application_id: str, professional_id: str | None = None) -> ApplicationSchema:
        """Take back the last step."""
        with _application_errors():
            return _repo(professional_id).undo_status(application_id)

    @api.delete("/api/applications/{application_id}", response_model=DeleteApplicationResponse)
    def delete_application(
        application_id: str, professional_id: str | None = None
    ) -> DeleteApplicationResponse:
        """Delete an application and its posting; the documents stay."""
        with _application_errors():
            _repo(professional_id).delete(application_id)
        return DeleteApplicationResponse(id=application_id)
