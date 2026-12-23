"""
FastAPI routes for the Multimodal Chat-Based Career Intake assistant.
"""

from __future__ import annotations

from typing import Any, Literal

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

from src.api.http_errors import call_with_upstream_error_mapping
from src.api.profile_routes import profile_mutation_errors
from src.api.profile_schemas import ProfileSectionCounts, ProfileSectionName
from src.api.schemas import GeminiTierType, LLMProviderType
from src.db.professional_crud import ProfessionalRepository, ProfileNotFoundError
from src.utils.career_intake import commit_intake_draft, draft_career_intake
from src.utils.intake_prompt import IntakeTargetName


class IntakeUploadedFile(BaseModel):
    """Base64-encoded PDF, Markdown/text, or source-code file attached to an intake turn."""

    filename: str = Field(..., min_length=1, max_length=260)
    content_base64: str = Field(..., min_length=1)


class IntakeDraftRequest(BaseModel):
    """Payload for drafting structured trilingual Career Database records."""

    notes: str = ""
    # Draft one entry for each of these sections ("profileCore": the tagline and
    # about); empty lets the assistant choose.
    target_sections: list[IntakeTargetName] = Field(default_factory=list, max_length=9)
    images: list[str] = Field(default_factory=list)
    files: list[IntakeUploadedFile] = Field(default_factory=list)
    provider: LLMProviderType | None = None
    gemini_tier: GeminiTierType | None = None
    professional_id: str | None = None


class IntakeEntryDraftModel(BaseModel):
    """One schema-validated Career Database entry awaiting user confirmation."""

    # "profileCore" is the profile's tagline and about (`item` holds both).
    section: IntakeTargetName
    item: dict[str, Any]
    matched_skill_ids: list[str] = Field(default_factory=list)
    suggested_new_skills: list[dict[str, Any]] = Field(default_factory=list)
    rationale: str = ""
    # STAR follow-up questions (e.g. a missing measurable result) the user can
    # answer in their notes before drafting again.
    star_gaps: list[str] = Field(default_factory=list)
    # "update"/"delete" change the stored entry `item_id` (labelled `item_label`);
    # an update's `item` is that entry with the requested changes.
    action: Literal["create", "update", "delete"] = "create"
    item_id: str | None = None
    item_label: str = ""
    # Suggested by the assistant on its own: an award the notes imply, or a
    # stronger tagline/about.
    implied: bool = False
    # A link the assistant wrote that is in neither the notes and files nor the
    # profile. It is not in `item`; the user can check it and put it there.
    left_out_link: str = ""


class IntakeDraftResponse(BaseModel):
    """The entries drafted from one intake request, each reviewed and committed on its own."""

    drafts: list[IntakeEntryDraftModel]
    # The assistant's reply; with no drafts it says why nothing needs changing.
    message: str = ""
    provider_used: str = ""
    model_used: str = ""
    extracted_attachments_count: int = 0


class IntakeCommitRequest(BaseModel):
    """Payload for committing a reviewed Career Intake draft into MongoDB."""

    section: ProfileSectionName
    item: dict[str, Any]
    new_skills: list[dict[str, Any]] = Field(default_factory=list)
    professional_id: str | None = None
    # Shown projects to hide when this one would exceed the website's cap.
    hide_on_website: list[str] = Field(default_factory=list)
    # Update this existing entry instead of adding a new one.
    item_id: str | None = None


class IntakeCommitResponse(BaseModel):
    """Confirmation payload after committing a Career Intake draft."""

    section: ProfileSectionName
    item_id: str
    item: dict[str, Any]
    created_skill_ids: list[str] = Field(default_factory=list)
    profile: dict[str, Any]
    counts: ProfileSectionCounts
    # True when an existing entry was updated instead of added.
    updated: bool = False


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
                    target_sections=list(dict.fromkeys(req.target_sections)),
                    encoded_images=req.images,
                    uploaded_files=uploaded_pairs,
                    provider=req.provider,
                    gemini_tier=req.gemini_tier,
                ),
            )
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

        return IntakeDraftResponse(
            drafts=[
                IntakeEntryDraftModel(
                    section=entry.section,
                    item=entry.item,
                    matched_skill_ids=entry.matched_skill_ids,
                    suggested_new_skills=entry.suggested_new_skills,
                    rationale=entry.rationale,
                    star_gaps=entry.star_gaps,
                    action=entry.action,
                    item_id=entry.item_id,
                    item_label=entry.item_label,
                    implied=entry.implied,
                    left_out_link=entry.left_out_link,
                )
                for entry in draft.entries
            ],
            message=draft.message,
            provider_used=draft.provider_used,
            model_used=draft.model_used,
            extracted_attachments_count=draft.extracted_attachments_count,
        )

    @api.post("/api/intake/commit", response_model=IntakeCommitResponse)
    def commit_intake_entry(req: IntakeCommitRequest) -> IntakeCommitResponse:
        repo = ProfessionalRepository(studio.create_db_client())
        try:
            # Missing profile, full website and invalid entries map to
            # 404/409/422; any other ValueError is a bad request.
            with profile_mutation_errors():
                result = commit_intake_draft(
                    repo,
                    section=req.section,
                    item=req.item,
                    new_skills=req.new_skills,
                    professional_id=req.professional_id,
                    hide_on_website=req.hide_on_website,
                    item_id=req.item_id,
                )
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

        return IntakeCommitResponse(
            section=result.section,
            item_id=result.item_id,
            item=result.item,
            created_skill_ids=result.created_skill_ids,
            profile=result.profile,
            counts=result.counts,
            updated=result.updated,
        )
