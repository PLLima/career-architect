"""
FastAPI routes for GitHub profile synchronization: listing the user's public
repositories, turning one into a brief the Career Intake drafts from, and
publishing the profile README or a repository description.
"""

from __future__ import annotations

from dataclasses import asdict
from typing import Any, Literal

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

from src.db.entry_similarity import entry_label, normalize_link
from src.db.professional_crud import ProfessionalRepository, ProfileNotFoundError
from src.utils.github_profile import (
    MAX_DESCRIPTION_CHARS,
    GitHubError,
    GitHubProfileClient,
    GitHubRepository,
    github_username_from_link,
)


class GitHubStatusResponse(BaseModel):
    """Which GitHub account the sync uses and whether writes are possible."""

    username: str
    # "settings": GITHUB_USERNAME in .env; "profile": the profile's GitHub link.
    username_source: Literal["settings", "profile", ""]
    can_publish: bool


class GitHubRepositoryModel(BaseModel):
    """A public repository, linked to the project that already holds it (if any)."""

    name: str
    full_name: str
    description: str = ""
    html_url: str
    homepage: str = ""
    language: str = ""
    topics: list[str] = Field(default_factory=list)
    stars: int = 0
    fork: bool = False
    archived: bool = False
    created_at: str = ""
    pushed_at: str = ""
    project_id: str | None = None
    project_label: str = ""


class GitHubRepositoriesResponse(BaseModel):
    """The user's public repositories, most recently pushed first."""

    username: str
    repositories: list[GitHubRepositoryModel]


class GitHubRepositoryBriefResponse(BaseModel):
    """A repository as a Markdown file for the Career Intake."""

    filename: str
    markdown: str


class GitHubProfileReadmeResponse(BaseModel):
    """The profile README currently on GitHub (empty when there is none)."""

    username: str
    repository: str
    exists: bool
    content: str = ""


class PublishProfileReadmeRequest(BaseModel):
    """The Markdown to commit as the profile README."""

    content: str = Field(..., min_length=1, max_length=100_000)
    message: str = Field("Update profile README from Career Architect", max_length=200)


class PublishProfileReadmeResponse(BaseModel):
    """Where the published README lives and whether it was newly created."""

    html_url: str
    created: bool


class UpdateRepositoryDescriptionRequest(BaseModel):
    """A repository's new description."""

    description: str = Field(..., max_length=MAX_DESCRIPTION_CHARS)


def _repo_key(raw: Any) -> str:
    """Comparable repository link (no scheme, `www.`, slash or `.git` suffix)."""
    link = normalize_link(raw)
    return link.removesuffix(".git")


def link_projects(
    repositories: list[GitHubRepository], projects: list[dict[str, Any]]
) -> list[GitHubRepositoryModel]:
    """Attach the stored project whose link is a repository's GitHub or website URL."""
    by_link = {
        _repo_key(project.get("url")): project
        for project in projects
        if _repo_key(project.get("url"))
    }
    linked: list[GitHubRepositoryModel] = []
    for repository in repositories:
        project = by_link.get(_repo_key(repository.html_url)) or (
            by_link.get(_repo_key(repository.homepage)) if repository.homepage else None
        )
        linked.append(
            GitHubRepositoryModel(
                **asdict(repository),
                project_id=str(project["_id"]) if project else None,
                project_label=entry_label("projects", project) if project else "",
            )
        )
    return linked


def _http_error(exc: GitHubError) -> HTTPException:
    return HTTPException(status_code=exc.status_code, detail=str(exc))


def register_github_routes(
    api: FastAPI, studio: Any, client: GitHubProfileClient | None = None
) -> None:
    """Register `/api/github/*` endpoints on `api`."""
    github = client if client is not None else GitHubProfileClient()

    def load_profile() -> dict[str, Any]:
        repo = ProfessionalRepository(studio.create_db_client())
        try:
            profile, _ = repo.get_profile_snapshot()
        except ProfileNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        return profile

    def resolve_username(profile: dict[str, Any]) -> tuple[str, Literal["settings", "profile", ""]]:
        if github.configured_username:
            return github.configured_username, "settings"
        from_profile = github_username_from_link((profile.get("contact") or {}).get("github"))
        return (from_profile, "profile") if from_profile else ("", "")

    def require_username(profile: dict[str, Any]) -> str:
        username, _ = resolve_username(profile)
        if not username:
            raise HTTPException(
                status_code=409,
                detail=(
                    "No GitHub account is set. Add your GitHub link in Profile Core "
                    "(e.g. https://github.com/<username>) or set GITHUB_USERNAME in .env."
                ),
            )
        return username

    @api.get("/api/github/status", response_model=GitHubStatusResponse)
    def github_status() -> GitHubStatusResponse:
        username, source = resolve_username(load_profile())
        return GitHubStatusResponse(
            username=username, username_source=source, can_publish=github.can_publish()
        )

    @api.get("/api/github/repos", response_model=GitHubRepositoriesResponse)
    def list_github_repositories() -> GitHubRepositoriesResponse:
        profile = load_profile()
        username = require_username(profile)
        try:
            repositories = github.list_repositories(username)
        except GitHubError as exc:
            raise _http_error(exc) from exc
        return GitHubRepositoriesResponse(
            username=username,
            repositories=link_projects(repositories, list(profile.get("projects") or [])),
        )

    @api.get("/api/github/profile-readme", response_model=GitHubProfileReadmeResponse)
    def get_profile_readme() -> GitHubProfileReadmeResponse:
        username = require_username(load_profile())
        try:
            content, sha = github.get_profile_readme(username)
        except GitHubError as exc:
            raise _http_error(exc) from exc
        return GitHubProfileReadmeResponse(
            username=username,
            repository=f"{username}/{username}",
            exists=sha is not None,
            content=content,
        )

    @api.put("/api/github/profile-readme", response_model=PublishProfileReadmeResponse)
    def publish_profile_readme(req: PublishProfileReadmeRequest) -> PublishProfileReadmeResponse:
        username = require_username(load_profile())
        try:
            html_url, created = github.publish_profile_readme(
                username, req.content, req.message.strip() or "Update profile README"
            )
        except GitHubError as exc:
            raise _http_error(exc) from exc
        return PublishProfileReadmeResponse(html_url=html_url, created=created)

    @api.patch("/api/github/repos/{owner}/{repo}", response_model=GitHubRepositoryModel)
    def update_repository_description(
        owner: str, repo: str, req: UpdateRepositoryDescriptionRequest
    ) -> GitHubRepositoryModel:
        profile = load_profile()
        username = require_username(profile)
        if owner.casefold() != username.casefold():
            raise HTTPException(
                status_code=403,
                detail=f"Only repositories of '{username}' can be updated from here.",
            )
        try:
            repository = github.update_repository_description(username, repo, req.description)
        except GitHubError as exc:
            raise _http_error(exc) from exc
        return link_projects([repository], list(profile.get("projects") or []))[0]

    @api.get(
        "/api/github/repos/{owner}/{repo}/brief",
        response_model=GitHubRepositoryBriefResponse,
    )
    def github_repository_brief(owner: str, repo: str) -> GitHubRepositoryBriefResponse:
        try:
            repository, markdown = github.repository_brief(owner, repo)
        except GitHubError as exc:
            raise _http_error(exc) from exc
        return GitHubRepositoryBriefResponse(
            filename=f"github-{repository.name or repo}.md", markdown=markdown
        )
