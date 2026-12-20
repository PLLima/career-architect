"""
FastAPI routes that suggest better public details for one of the user's GitHub
repositories and apply the ones the user picked.
"""

from __future__ import annotations

import logging
from dataclasses import asdict
from typing import Any

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field, field_validator

from src.api.github_common import (
    GitHubAccount,
    GitHubRepositoryModel,
    github_http_error,
    link_projects,
    repo_key,
)
from src.api.http_errors import call_with_upstream_error_mapping
from src.api.schemas import GeminiTierType, LLMProviderType
from src.config import Config
from src.db.professional_crud import ProfileItemNotFoundError
from src.utils.github_profile import (
    MAX_DESCRIPTION_CHARS,
    GitHubError,
    RepositoryChanges,
)
from src.utils.repository_suggestions import (
    MAX_NAME_CHARS,
    MAX_TOPIC_CHARS,
    MAX_TOPICS,
    TOPIC_RE,
    clean_name,
    suggest_repository_details,
)

logger = logging.getLogger(__name__)


class UpdateRepositoryRequest(BaseModel):
    """The details to change on a repository; those left out stay as they are."""

    name: str | None = Field(None, min_length=1, max_length=MAX_NAME_CHARS)
    description: str | None = Field(None, max_length=MAX_DESCRIPTION_CHARS)
    homepage: str | None = Field(None, max_length=500)
    topics: list[str] | None = Field(None, max_length=MAX_TOPICS)

    @field_validator("name")
    @classmethod
    def _valid_name(cls, value: str | None) -> str | None:
        if value is not None and clean_name(value) != value:
            raise ValueError("Use only letters, digits, '-', '_' and '.' in a repository name.")
        return value

    @field_validator("description")
    @classmethod
    def _one_line(cls, value: str | None) -> str | None:
        return " ".join(value.split()) if value is not None else None

    @field_validator("homepage")
    @classmethod
    def _valid_homepage(cls, value: str | None) -> str | None:
        link = (value or "").strip()
        if link and not link.lower().startswith(("https://", "http://")):
            raise ValueError("Start the website with https://.")
        return link if value is not None else None

    @field_validator("topics")
    @classmethod
    def _valid_topics(cls, value: list[str] | None) -> list[str] | None:
        for topic in value or []:
            if len(topic) > MAX_TOPIC_CHARS or not TOPIC_RE.match(topic):
                raise ValueError("Topics hold lowercase letters, digits and '-' only.")
        return value


class UpdateRepositoryResponse(BaseModel):
    """The repository after the update."""

    repository: GitHubRepositoryModel
    # True when the linked project's link was changed to the repository's new address.
    project_relinked: bool = False


class SuggestRepositoryRequest(BaseModel):
    """Which model writes the suggestions (the default one when left out)."""

    provider: LLMProviderType | None = None
    gemini_tier: GeminiTierType | None = None


class RepositorySuggestionResponse(BaseModel):
    """Proposed details of one repository; empty values need no change."""

    name: str = ""
    description: str = ""
    homepage: str = ""
    topics: list[str] = Field(default_factory=list)
    reasons: dict[str, str] = Field(default_factory=dict)
    warnings: list[str] = Field(default_factory=list)
    # Content for the optional sidebar sections, which GitHub only lets the user toggle there.
    has_releases: bool = False
    has_deployments: bool = False
    model_used: str = ""


def register_repository_routes(api: FastAPI, account: GitHubAccount) -> None:
    """Register the routes that suggest and update a repository's details."""

    def require_own_repository(owner: str, profile: dict[str, Any]) -> str:
        username = account.require_username(profile)
        if owner.casefold() != username.casefold():
            raise HTTPException(
                status_code=403,
                detail=f"Only repositories of '{username}' can be updated from here.",
            )
        return username

    def relink_project(old_url: str, new_url: str) -> bool:
        """Point the project linked to a renamed repository at its new address."""
        repo = account.repository()
        profile, _ = repo.get_profile_snapshot()
        relinked = False
        for project in list(profile.get("projects") or []):
            if repo_key(project.get("url")) != repo_key(old_url):
                continue
            payload = {key: value for key, value in project.items() if key != "_id"}
            try:
                repo.update_section_item(
                    "projects", str(project["_id"]), {**payload, "url": new_url}
                )
                relinked = True
            except (ValueError, ProfileItemNotFoundError) as exc:
                # GitHub redirects the old address, so the link still works.
                logger.warning("Renamed repository: project link not updated (%s).", exc)
        return relinked

    @api.patch("/api/github/repos/{owner}/{repo}", response_model=UpdateRepositoryResponse)
    def update_repository(
        owner: str, repo: str, req: UpdateRepositoryRequest
    ) -> UpdateRepositoryResponse:
        username = require_own_repository(owner, account.load_profile())
        renamed = req.name is not None and req.name != repo
        full_name = f"{username}/{repo}".casefold()
        if renamed and full_name in {
            f"{username}/{username}".casefold(),
            Config.GITHUB_PORTFOLIO_REPO.strip().casefold(),
        }:
            raise HTTPException(
                status_code=409,
                detail=(
                    f"'{repo}' cannot be renamed from here: your profile README or your website "
                    "updates depend on its name."
                ),
            )
        changes = RepositoryChanges(**req.model_dump())
        try:
            repository = account.client.update_repository(username, repo, changes)
        except GitHubError as exc:
            raise github_http_error(exc) from exc
        old_url = f"https://github.com/{username}/{repo}"
        relinked = renamed and relink_project(old_url, repository.html_url)
        projects = list(account.load_profile().get("projects") or [])
        return UpdateRepositoryResponse(
            repository=link_projects([repository], projects)[0], project_relinked=relinked
        )

    @api.post(
        "/api/github/repos/{owner}/{repo}/suggestions",
        response_model=RepositorySuggestionResponse,
    )
    def suggest_repository(
        owner: str, repo: str, req: SuggestRepositoryRequest
    ) -> RepositorySuggestionResponse:
        profile = account.load_profile()
        username = require_own_repository(owner, profile)
        projects = list(profile.get("projects") or [])
        try:
            repository, brief = account.client.repository_brief(username, repo)
            sections = account.client.repository_sections(username, repo)
        except GitHubError as exc:
            raise github_http_error(exc) from exc
        project_id = link_projects([repository], projects)[0].project_id
        project = next((p for p in projects if str(p.get("_id")) == project_id), None)
        try:
            suggestion, model_used = call_with_upstream_error_mapping(
                "POST /api/github/repos/suggestions",
                lambda: suggest_repository_details(
                    repository,
                    brief,
                    professional_data=profile,
                    project=project,
                    provider=req.provider,
                    gemini_tier=req.gemini_tier,
                ),
            )
        except ValueError as exc:
            raise HTTPException(status_code=502, detail=str(exc)) from exc
        return RepositorySuggestionResponse(
            **asdict(suggestion),
            has_releases=sections.releases,
            has_deployments=sections.deployments,
            model_used=model_used,
        )
