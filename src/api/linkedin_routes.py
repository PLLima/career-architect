"""
FastAPI routes that write LinkedIn drafts. The user reviews and copies them:
the app never signs in to LinkedIn or posts for anyone.
"""

from __future__ import annotations

from collections.abc import Callable, Mapping
from dataclasses import asdict
from typing import Any

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

from src.api.http_errors import call_with_upstream_error_mapping
from src.api.profile_routes import profile_mutation_errors
from src.api.schemas import GeminiTierType, LLMProviderType
from src.db.professional_crud import ProfessionalRepository
from src.utils.linkedin_drafts import (
    LinkedInDraftSection,
    LinkedInLocale,
    LinkedInPostSection,
    ModelChoice,
    draft_linkedin_post,
    draft_linkedin_text,
    find_entry,
)


class _DraftRequest(BaseModel):
    """Which model writes (the default one when left out)."""

    provider: LLMProviderType | None = None
    gemini_tier: GeminiTierType | None = None

    def model_choice(self) -> ModelChoice:
        """The choice as the drafting functions take it."""
        return ModelChoice(provider=self.provider, gemini_tier=self.gemini_tier)


class LinkedInTextRequest(_DraftRequest):
    """The text to write: "profileCore" is the headline and about, and has no `item_id`."""

    section: LinkedInDraftSection
    item_id: str = ""


class TitledTextModel(BaseModel):
    """One project or position in the About section."""

    title: str
    text: str


class LinkedInTextModel(BaseModel):
    """The parts written in one language; those of other sections stay empty."""

    headline: str = ""
    intro: str = ""
    projects: list[TitledTextModel] = Field(default_factory=list)
    experience: list[TitledTextModel] = Field(default_factory=list)
    tech_stack: list[str] = Field(default_factory=list)
    availability: str = ""
    context: str = ""
    actions: str = ""
    results: str = ""
    description: str = ""


class LinkedInTextResponse(BaseModel):
    """The same text in every language."""

    languages: dict[LinkedInLocale, LinkedInTextModel]
    warnings: list[str] = Field(default_factory=list)
    model_used: str = ""


class LinkedInPostRequest(_DraftRequest):
    """The entry to announce, in which languages, and what else to say."""

    section: LinkedInPostSection
    item_id: str
    locales: list[LinkedInLocale] = Field(..., min_length=1, max_length=3)
    notes: str = Field("", max_length=4_000)


class PostHighlightModel(BaseModel):
    """One point of a post."""

    emoji: str
    text: str


class PostTextModel(BaseModel):
    """A post in one language."""

    hook: str = ""
    story: str = ""
    highlights: list[PostHighlightModel] = Field(default_factory=list)
    thanks: str = ""


class LinkedInPostResponse(BaseModel):
    """The post per language, and the hashtags they share."""

    languages: dict[LinkedInLocale, PostTextModel]
    hashtags: list[str] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)
    model_used: str = ""


def register_linkedin_routes(api: FastAPI, studio: Any) -> None:
    """Register `/api/linkedin/*` endpoints on `api`."""

    def load_profile() -> dict[str, Any]:
        with profile_mutation_errors():
            profile, _ = ProfessionalRepository(studio.create_db_client()).get_profile_snapshot()
        return profile

    def require_entry(profile: Mapping[str, Any], section: str, item_id: str) -> Mapping[str, Any]:
        entry = find_entry(profile, section, item_id)
        if entry is None:
            raise HTTPException(
                status_code=404, detail="This entry is no longer in your Career Database."
            )
        return entry

    def write[T](label: str, draft: Callable[[], T]) -> T:
        try:
            return call_with_upstream_error_mapping(label, draft)
        except ValueError as exc:
            raise HTTPException(status_code=502, detail=str(exc)) from exc

    @api.post("/api/linkedin/texts", response_model=LinkedInTextResponse)
    def draft_text(req: LinkedInTextRequest) -> LinkedInTextResponse:
        profile = load_profile()
        entry = (
            None
            if req.section == "profileCore"
            else require_entry(profile, req.section, req.item_id)
        )
        draft, model_used = write(
            "POST /api/linkedin/texts",
            lambda: draft_linkedin_text(profile, req.section, entry, req.model_choice()),
        )
        return LinkedInTextResponse(**asdict(draft), model_used=model_used)

    @api.post("/api/linkedin/posts", response_model=LinkedInPostResponse)
    def draft_post(req: LinkedInPostRequest) -> LinkedInPostResponse:
        profile = load_profile()
        entry = require_entry(profile, req.section, req.item_id)
        post, model_used = write(
            "POST /api/linkedin/posts",
            lambda: draft_linkedin_post(
                profile,
                req.section,
                entry,
                list(dict.fromkeys(req.locales)),
                notes=req.notes,
                model=req.model_choice(),
            ),
        )
        return LinkedInPostResponse(**asdict(post), model_used=model_used)
