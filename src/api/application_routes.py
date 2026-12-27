"""
FastAPI endpoints of the Applications view. Saving a document creates its application
(`src/api/application_record.py`); one is created here when a test or an interview comes first.
"""

from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager

from fastapi import FastAPI, HTTPException, Request
from pydantic import BaseModel

from src.api.application_schemas import (
    ApplicationDetailsInput,
    ApplicationSchema,
    ApplicationsResponse,
    DeleteApplicationResponse,
    EnglishDraft,
    EnglishInput,
    NewApplicationInput,
    PostingInput,
    StageOrderInput,
    StatusInput,
)
from src.api.http_errors import call_with_upstream_error_mapping
from src.api.profile_routes import profile_mutation_errors
from src.api.safe_to_stop import run_for_page
from src.api.schemas import GeminiTierType, LLMProviderType
from src.api.service import DocumentStudioService
from src.db.applications import (
    ApplicationRepository,
    OpenApplicationError,
    PostingChangedError,
)
from src.utils.running_work import RunStoppedError, raise_if_stopped

MATCH_STOPPED = "The check was stopped, so nothing was saved."
ENGLISH_STOPPED = "The writing was stopped, so nothing was saved."


class ModelChoice(BaseModel):
    """Which model works (the default one when left out)."""

    provider: LLMProviderType | None = None
    gemini_tier: GeminiTierType | None = None


class EnglishRequest(ModelChoice):
    """What a model writes in English."""

    # Only the standard form of the posting, once more, instead of what is not in English yet.
    renews_form: bool = False


@contextmanager
def _application_errors() -> Iterator[None]:
    """
    Like the errors of the profile. A change that does not fit is a 422, and one that does not
    fit what is stored by now, such as a position that is followed already, a 409.
    """
    with profile_mutation_errors():
        try:
            yield
        except (OpenApplicationError, PostingChangedError) as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from exc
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

    @api.post("/api/applications", response_model=ApplicationSchema)
    def track_application(
        entered: NewApplicationInput, professional_id: str | None = None
    ) -> ApplicationSchema:
        """Follow a position before any document is written for it."""
        with _application_errors():
            return _repo(professional_id).track(entered)

    @api.put("/api/applications/{application_id}", response_model=ApplicationSchema)
    def update_application(
        application_id: str,
        details: ApplicationDetailsInput,
        professional_id: str | None = None,
    ) -> ApplicationSchema:
        """Replace the documents, history, answers and notes of an application."""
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

    @api.put("/api/applications/{application_id}/stages", response_model=ApplicationSchema)
    def set_stage_order(
        application_id: str, order: StageOrderInput, professional_id: str | None = None
    ) -> ApplicationSchema:
        """Say in which order the stages come at this employer."""
        with _application_errors():
            return _repo(professional_id).set_stage_order(application_id, order)

    @api.post("/api/applications/{application_id}/suggestions", response_model=EnglishDraft)
    def draft_english(
        application_id: str,
        req: EnglishRequest,
        request: Request,
        professional_id: str | None = None,
    ) -> EnglishDraft:
        """Write the job posting in its standard form and the other texts in English."""
        with _application_errors():
            repo = _repo(professional_id)
            try:
                with run_for_page(request):
                    return call_with_upstream_error_mapping(
                        "POST /api/applications/suggestions",
                        lambda: repo.draft_english(
                            application_id,
                            renews_form=req.renews_form,
                            provider=req.provider,
                            gemini_tier=req.gemini_tier,
                        ),
                    )
            except ValueError as exc:
                raise HTTPException(status_code=502, detail=str(exc)) from exc
            except RunStoppedError as exc:
                raise HTTPException(status_code=503, detail=ENGLISH_STOPPED) from exc

    @api.put("/api/applications/{application_id}/english", response_model=ApplicationSchema)
    def put_in_english(
        application_id: str, english: EnglishInput, professional_id: str | None = None
    ) -> ApplicationSchema:
        """Store the English texts next to the original ones."""
        with _application_errors():
            return _repo(professional_id).put_in_english(application_id, english)

    @api.post("/api/applications/{application_id}/match", response_model=ApplicationSchema)
    def check_match(
        application_id: str,
        req: ModelChoice,
        request: Request,
        professional_id: str | None = None,
    ) -> ApplicationSchema:
        """
        Compare the job posting with the Career Database and store the result in one write.
        Nothing is held or written while the model works, so it can end at any moment.
        """
        with _application_errors():
            repo = _repo(professional_id)
            comparison = repo.comparison_of(application_id)
            try:
                with run_for_page(request):
                    match = call_with_upstream_error_mapping(
                        "POST /api/applications/match",
                        lambda: repo.check_match(
                            comparison, provider=req.provider, gemini_tier=req.gemini_tier
                        ),
                    )
                    raise_if_stopped()
            except ValueError as exc:
                raise HTTPException(status_code=502, detail=str(exc)) from exc
            except RunStoppedError as exc:
                raise HTTPException(status_code=503, detail=MATCH_STOPPED) from exc
            repo.store_match(application_id, match)
            # Read again, so that a change that was saved meanwhile shows.
            return _repo(professional_id).read(application_id)

    @api.delete("/api/applications/{application_id}", response_model=DeleteApplicationResponse)
    def delete_application(
        application_id: str, professional_id: str | None = None
    ) -> DeleteApplicationResponse:
        """Delete an application and its posting; the documents stay."""
        with _application_errors():
            _repo(professional_id).delete(application_id)
        return DeleteApplicationResponse(id=application_id)
