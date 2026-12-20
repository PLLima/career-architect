"""
What every `/api/github/*` route shares: the GitHub account in use, the stored
profile, and repositories linked to the projects that hold them.
"""

from __future__ import annotations

from dataclasses import asdict
from typing import Any, Literal

from fastapi import HTTPException
from pydantic import BaseModel, Field

from src.db.entry_similarity import entry_label, normalize_link
from src.db.professional_crud import ProfessionalRepository, ProfileNotFoundError
from src.utils.github_profile import (
    GitHubError,
    GitHubProfileClient,
    GitHubRepository,
    github_username_from_link,
)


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


def repo_key(raw: Any) -> str:
    """Comparable repository link (no scheme, `www.`, slash or `.git` suffix)."""
    link = normalize_link(raw)
    return link.removesuffix(".git")


def link_projects(
    repositories: list[GitHubRepository], projects: list[dict[str, Any]]
) -> list[GitHubRepositoryModel]:
    """Attach the stored project whose link is a repository's GitHub or website URL."""
    by_link = {
        repo_key(project.get("url")): project
        for project in projects
        if repo_key(project.get("url"))
    }
    linked: list[GitHubRepositoryModel] = []
    for repository in repositories:
        project = by_link.get(repo_key(repository.html_url)) or (
            by_link.get(repo_key(repository.homepage)) if repository.homepage else None
        )
        linked.append(
            GitHubRepositoryModel(
                **asdict(repository),
                project_id=str(project["_id"]) if project else None,
                project_label=entry_label("projects", project) if project else "",
            )
        )
    return linked


def github_http_error(exc: GitHubError) -> HTTPException:
    """The HTTP error that reports a failed GitHub request."""
    return HTTPException(status_code=exc.status_code, detail=str(exc))


class GitHubAccount:
    """The account the sync works on: the configured username or the profile's GitHub link."""

    def __init__(self, studio: Any, client: GitHubProfileClient) -> None:
        self._studio = studio
        self.client = client

    def repository(self) -> ProfessionalRepository:
        """A Career Database repository on a fresh connection."""
        return ProfessionalRepository(self._studio.create_db_client())

    def load_profile(self) -> dict[str, Any]:
        """The stored profile, or a 404 when there is none."""
        try:
            profile, _ = self.repository().get_profile_snapshot()
        except ProfileNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        return profile

    def resolve_username(
        self, profile: dict[str, Any]
    ) -> tuple[str, Literal["settings", "profile", ""]]:
        """The username and where it comes from; both empty when none is set."""
        if self.client.configured_username:
            return self.client.configured_username, "settings"
        from_profile = github_username_from_link((profile.get("contact") or {}).get("github"))
        return (from_profile, "profile") if from_profile else ("", "")

    def require_username(self, profile: dict[str, Any]) -> str:
        """The username, or a 409 that says how to set one."""
        username, _ = self.resolve_username(profile)
        if not username:
            raise HTTPException(
                status_code=409,
                detail=(
                    "No GitHub account is set. Add your GitHub link in Profile Core "
                    "(e.g. https://github.com/<username>)."
                ),
            )
        return username
