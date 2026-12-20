"""
FastAPI routes for GitHub profile synchronization: listing the user's public
repositories, turning one into a brief the Career Intake drafts from, and
publishing the profile README. `github_repository_routes` holds the routes that
change a repository's details.
"""

from __future__ import annotations

from typing import Any, Literal

from fastapi import FastAPI
from pydantic import BaseModel, Field

from src.api.github_common import (
    GitHubAccount,
    GitHubRepositoryModel,
    github_http_error,
    link_projects,
)
from src.api.github_repository_routes import register_repository_routes
from src.utils.github_profile import GitHubError, GitHubProfileClient


class GitHubStatusResponse(BaseModel):
    """Which GitHub account the sync uses and whether writes are possible."""

    username: str
    # "settings": GITHUB_USERNAME in .env; "profile": the profile's GitHub link.
    username_source: Literal["settings", "profile", ""]
    can_publish: bool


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


def register_github_routes(
    api: FastAPI, studio: Any, client: GitHubProfileClient | None = None
) -> None:
    """Register `/api/github/*` endpoints on `api`."""
    github = client if client is not None else GitHubProfileClient()
    account = GitHubAccount(studio, github)
    register_repository_routes(api, account)

    @api.get("/api/github/status", response_model=GitHubStatusResponse)
    def github_status() -> GitHubStatusResponse:
        username, source = account.resolve_username(account.load_profile())
        return GitHubStatusResponse(
            username=username, username_source=source, can_publish=github.can_publish()
        )

    @api.get("/api/github/repos", response_model=GitHubRepositoriesResponse)
    def list_github_repositories() -> GitHubRepositoriesResponse:
        profile = account.load_profile()
        username = account.require_username(profile)
        try:
            repositories = github.list_repositories(username)
        except GitHubError as exc:
            raise github_http_error(exc) from exc
        return GitHubRepositoriesResponse(
            username=username,
            repositories=link_projects(repositories, list(profile.get("projects") or [])),
        )

    @api.get("/api/github/profile-readme", response_model=GitHubProfileReadmeResponse)
    def get_profile_readme() -> GitHubProfileReadmeResponse:
        username = account.require_username(account.load_profile())
        try:
            content, sha = github.get_profile_readme(username)
        except GitHubError as exc:
            raise github_http_error(exc) from exc
        return GitHubProfileReadmeResponse(
            username=username,
            repository=f"{username}/{username}",
            exists=sha is not None,
            content=content,
        )

    @api.put("/api/github/profile-readme", response_model=PublishProfileReadmeResponse)
    def publish_profile_readme(req: PublishProfileReadmeRequest) -> PublishProfileReadmeResponse:
        username = account.require_username(account.load_profile())
        try:
            html_url, created = github.publish_profile_readme(
                username, req.content, req.message.strip() or "Update profile README"
            )
        except GitHubError as exc:
            raise github_http_error(exc) from exc
        return PublishProfileReadmeResponse(html_url=html_url, created=created)

    @api.get(
        "/api/github/repos/{owner}/{repo}/brief",
        response_model=GitHubRepositoryBriefResponse,
    )
    def github_repository_brief(owner: str, repo: str) -> GitHubRepositoryBriefResponse:
        try:
            repository, markdown = github.repository_brief(owner, repo)
        except GitHubError as exc:
            raise github_http_error(exc) from exc
        return GitHubRepositoryBriefResponse(
            filename=f"github-{repository.name or repo}.md", markdown=markdown
        )
