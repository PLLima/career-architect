"""
FastAPI routes for the Multimodal Chat-Based Career Intake assistant.
"""

from __future__ import annotations

from typing import Any

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field, ValidationError

from src.api.http_errors import call_with_upstream_error_mapping
from src.api.profile_schemas import ProfileSectionCounts, ProfileSectionName
from src.api.schemas import GeminiTierType, LLMProviderType
from src.db.professional_crud import ProfessionalRepository, ProfileNotFoundError
from src.utils.career_intake import commit_intake_draft, draft_career_intake


class IntakeUploadedFile(BaseModel):
    """Base64-encoded `.pdf`, `.txt`, or `.md` document attached to an intake turn."""

    filename: str = Field(..., min_length=1, max_length=260)
    content_base64: str = Field(..., min_length=1)


class IntakeDraftRequest(BaseModel):
    """Payload for drafting a structured trilingual Career Database record."""

    notes: str = ""
    target_section: ProfileSectionName | None = None
    images: list[str] = Field(default_factory=list)
    files: list[IntakeUploadedFile] = Field(default_factory=list)
    provider: LLMProviderType | None = None
    gemini_tier: GeminiTierType | None = None
    professional_id: str | None = None


class IntakeDraftResponse(BaseModel):
    """Schema-validated Career Database draft awaiting user confirmation."""

    section: ProfileSectionName
    item: dict[str, Any]
    matched_skill_ids: list[str] = Field(default_factory=list)
    suggested_new_skills: list[dict[str, Any]] = Field(default_factory=list)
    rationale: str = ""
    provider_used: str = ""
    model_used: str = ""
    extracted_attachments_count: int = 0


class IntakeCommitRequest(BaseModel):
    """Payload for committing a reviewed Career Intake draft into MongoDB."""

    section: ProfileSectionName
    item: dict[str, Any]
    new_skills: list[dict[str, Any]] = Field(default_factory=list)
    professional_id: str | None = None


class IntakeCommitResponse(BaseModel):
    """Confirmation payload after committing a Career Intake draft."""

    section: ProfileSectionName
    item_id: str
    item: dict[str, Any]
    created_skill_ids: list[str] = Field(default_factory=list)
    profile: dict[str, Any]
    counts: ProfileSectionCounts


def _format_validation_error(exc: ValidationError) -> str:
    parts: list[str] = []
    for err in exc.errors():
        loc = ".".join(str(part) for part in err.get("loc", ()))
        msg = str(err.get("msg", "Validation error"))
        parts.append(f"{loc}: {msg}" if loc else msg)
    return " | ".join(parts) or str(exc)


def register_intake_routes(api: FastAPI, studio: Any) -> None:
    """Register `/api/intake/*` endpoints on `api`."""

    @api.post("/api/intake/draft", response_model=IntakeDraftResponse)
    def draft_intake_entry(req: IntakeDraftRequest) -> IntakeDraftResponse:
        repo = ProfessionalRepository(studio.create_db_client())
        try:
            profile, _ = repo.get_profile_snapshot(req.professional_id)
        except ProfileNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

        uploaded_pairs = [(f.filename, f.content_base64) for f in req.files]
        try:
            draft = call_with_upstream_error_mapping(
                "POST /api/intake/draft",
                lambda: draft_career_intake(
                    notes=req.notes,
                    professional_data=profile,
                    target_section=req.target_section,
                    encoded_images=req.images,
                    uploaded_files=uploaded_pairs,
                    provider=req.provider,
                    gemini_tier=req.gemini_tier,
                ),
            )
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

        return IntakeDraftResponse(
            section=draft.section,
            item=draft.item,
            matched_skill_ids=draft.matched_skill_ids,
            suggested_new_skills=draft.suggested_new_skills,
            rationale=draft.rationale,
            provider_used=draft.provider_used,
            model_used=draft.model_used,
            extracted_attachments_count=draft.extracted_attachments_count,
        )

    @api.post("/api/intake/commit", response_model=IntakeCommitResponse)
    def commit_intake_entry(req: IntakeCommitRequest) -> IntakeCommitResponse:
        repo = ProfessionalRepository(studio.create_db_client())
        try:
            result = commit_intake_draft(
                repo,
                section=req.section,
                item=req.item,
                new_skills=req.new_skills,
                professional_id=req.professional_id,
            )
        except ProfileNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except ValidationError as exc:
            raise HTTPException(
                status_code=422, detail=_format_validation_error(exc)
            ) from exc
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

        return IntakeCommitResponse(
            section=result.section,
            item_id=result.item_id,
            item=result.item,
            created_skill_ids=result.created_skill_ids,
            profile=result.profile,
            counts=result.counts,
        )
