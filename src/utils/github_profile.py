"""
GitHub REST client for profile synchronization: lists the user's public
repositories, turns one into a Markdown brief the Career Intake drafts a
project from, and publishes the profile README or a repository's details
(writes need GITHUB_PROFILE_TOKEN and are only sent after the user confirms).
"""

from __future__ import annotations

import base64
import re
from dataclasses import dataclass
from typing import Any

import httpx

from src.config import Config

GITHUB_API = "https://api.github.com"
_API_VERSION = "2022-11-28"
_JSON = "application/vnd.github+json"
_RAW = "application/vnd.github.raw+json"

MAX_REPOSITORIES = 100
# Five repository briefs must fit the intake's 18,000-character context.
MAX_README_CHARS = 3_000
MAX_LANGUAGES = 6
# GitHub's limit for a repository description.
MAX_DESCRIPTION_CHARS = 350
PROFILE_README_PATH = "README.md"
_TOKEN_HINT = "The setup steps in the README explain how to connect your account."

_USERNAME_RE = re.compile(r"^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$")
_REPO_RE = re.compile(r"^[A-Za-z0-9._-]{1,100}$")
_PROFILE_URL_RE = re.compile(
    r"^(?:https?://)?(?:www\.)?github\.com/([A-Za-z0-9-]+)/?(?:[?#].*)?$", re.IGNORECASE
)


class GitHubError(RuntimeError):
    """A GitHub request failed; `status_code` is the HTTP status to report."""

    def __init__(self, message: str, status_code: int = 502) -> None:
        super().__init__(message)
        self.status_code = status_code


@dataclass(frozen=True)
class GitHubRepository:  # pylint: disable=too-many-instance-attributes
    """The repository fields the import picker and the sync panel show."""

    name: str
    full_name: str
    description: str
    html_url: str
    homepage: str
    language: str
    topics: list[str]
    stars: int
    fork: bool
    archived: bool
    created_at: str
    pushed_at: str

    @classmethod
    def from_api(cls, raw: dict[str, Any]) -> GitHubRepository:
        """Build a repository from a GitHub REST `repository` object."""
        return cls(
            name=str(raw.get("name") or ""),
            full_name=str(raw.get("full_name") or ""),
            description=str(raw.get("description") or ""),
            html_url=str(raw.get("html_url") or ""),
            homepage=str(raw.get("homepage") or ""),
            language=str(raw.get("language") or ""),
            topics=[str(topic) for topic in raw.get("topics") or []],
            stars=int(raw.get("stargazers_count") or 0),
            fork=bool(raw.get("fork")),
            archived=bool(raw.get("archived")),
            created_at=str(raw.get("created_at") or ""),
            pushed_at=str(raw.get("pushed_at") or ""),
        )


@dataclass(frozen=True)
class RepositoryChanges:
    """New values for a repository's public details; None leaves one as it is."""

    name: str | None = None
    description: str | None = None
    homepage: str | None = None
    topics: list[str] | None = None

    def settings(self) -> dict[str, str]:
        """The changes GitHub takes in one request (all but the topics)."""
        fields = {
            "name": self.name,
            "description": self.description,
            "homepage": self.homepage,
        }
        return {key: value for key, value in fields.items() if value is not None}


@dataclass(frozen=True)
class RepositorySections:
    """Whether a repository has releases and deployments to show in its sidebar."""

    releases: bool
    deployments: bool


def github_api_headers(token: str, accept: str = _JSON) -> dict[str, str]:
    """Headers for a GitHub REST call (versioned; authenticated when `token` is set)."""
    headers = {"Accept": accept, "X-GitHub-Api-Version": _API_VERSION}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    return headers


def github_username_from_link(raw: str | None) -> str:
    """The username in a GitHub profile link (`github.com/<user>`) or a bare username."""
    value = (raw or "").strip()
    match = _PROFILE_URL_RE.match(value)
    candidate = match.group(1) if match else value
    return candidate if _USERNAME_RE.match(candidate) else ""


def validate_repository_path(owner: str, repo: str) -> None:
    """Reject owner/repository names GitHub would not accept (and path tricks)."""
    if not _USERNAME_RE.match(owner) or not _REPO_RE.match(repo) or repo in {".", ".."}:
        raise GitHubError(f"'{owner}/{repo}' is not a valid GitHub repository.", 400)


def github_error(response: httpx.Response, subject: str) -> GitHubError:
    """A user-readable error for a failed GitHub response."""
    status = response.status_code
    if status == 404:
        return GitHubError(f"GitHub could not find {subject}.", 404)
    if status == 422:
        return GitHubError(
            f"GitHub did not accept the new values for {subject}. If you chose a new name, "
            "another of your repositories may already use it.",
            422,
        )
    if status == 403 and response.headers.get("x-ratelimit-remaining") == "0":
        return GitHubError(
            "GitHub's rate limit was reached. Try again later, or connect your GitHub "
            "account (see the setup steps in the README) for a higher limit.",
            429,
        )
    if status in (401, 403):
        return GitHubError(
            f"GitHub refused the request for {subject} (HTTP {status}). "
            "Check that your GitHub access token is valid and has the permissions listed in "
            "the README.",
            403,
        )
    return GitHubError(f"GitHub returned HTTP {status} for {subject}.", 502)


class GitHubProfileClient:
    """Minimal GitHub REST client scoped to one user's public profile."""

    def __init__(
        self,
        *,
        token: str | None = None,
        username: str | None = None,
        timeout: float = Config.GITHUB_API_TIMEOUT,
        http_client: httpx.Client | None = None,
    ) -> None:
        self.token = (token if token is not None else Config.GITHUB_PROFILE_TOKEN).strip()
        self.configured_username = github_username_from_link(
            username if username is not None else Config.GITHUB_USERNAME
        )
        self.timeout = timeout
        self._http_client = http_client

    def can_publish(self) -> bool:
        """True when a token is set, so writes (README, repository details) can be attempted."""
        return bool(self.token)

    def _send(
        self,
        method: str,
        path: str,
        *,
        accept: str = _JSON,
        params: dict[str, Any] | None = None,
        json: dict[str, Any] | None = None,
    ) -> httpx.Response:
        """Send one API request; network failures become a 502 `GitHubError`."""
        headers = github_api_headers(self.token, accept)
        url = f"{GITHUB_API}{path}"
        try:
            if self._http_client is not None:
                return self._http_client.request(
                    method, url, headers=headers, params=params, json=json
                )
            with httpx.Client(timeout=self.timeout) as client:
                return client.request(method, url, headers=headers, params=params, json=json)
        except httpx.HTTPError as exc:
            raise GitHubError(f"GitHub is unreachable ({type(exc).__name__}).", 502) from exc

    def _request(self, method: str, path: str, *, subject: str, **kwargs: Any) -> httpx.Response:
        """A successful response, or the `GitHubError` describing the failure."""
        response = self._send(method, path, **kwargs)
        if response.status_code >= 400:
            raise github_error(response, subject)
        return response

    def _request_optional(
        self, path: str, *, subject: str, accept: str = _JSON
    ) -> httpx.Response | None:
        """Like `_request` for a GET, but None when the resource does not exist."""
        response = self._send("GET", path, accept=accept)
        if response.status_code == 404:
            return None
        if response.status_code >= 400:
            raise github_error(response, subject)
        return response

    def list_repositories(self, username: str) -> list[GitHubRepository]:
        """The user's own public repositories, most recently pushed first."""
        if not _USERNAME_RE.match(username):
            raise GitHubError(f"'{username}' is not a valid GitHub username.", 400)
        response = self._request(
            "GET",
            f"/users/{username}/repos",
            subject=f"the user '{username}'",
            params={"type": "owner", "sort": "pushed", "per_page": MAX_REPOSITORIES},
        )
        return [
            GitHubRepository.from_api(raw) for raw in response.json() if isinstance(raw, dict)
        ]

    def repository_brief(self, owner: str, repo: str) -> tuple[GitHubRepository, str]:
        """The repository and a Markdown brief of it (metadata, languages, README)."""
        validate_repository_path(owner, repo)
        subject = f"the repository '{owner}/{repo}'"
        response = self._request("GET", f"/repos/{owner}/{repo}", subject=subject)
        repository = GitHubRepository.from_api(response.json())
        languages = self._request_optional(f"/repos/{owner}/{repo}/languages", subject=subject)
        readme = self._request_optional(
            f"/repos/{owner}/{repo}/readme", subject=subject, accept=_RAW
        )
        language_names = list((languages.json() if languages is not None else {}) or {})
        readme_text = readme.text if readme is not None else ""
        return repository, format_repository_brief(
            repository, language_names[:MAX_LANGUAGES], readme_text
        )

    def _require_token(self) -> None:
        if not self.can_publish():
            raise GitHubError(
                f"Your GitHub account is not connected for publishing. {_TOKEN_HINT}", 409
            )

    def get_profile_readme(self, username: str) -> tuple[str, str | None]:
        """The profile README (`<user>/<user>/README.md`) and its blob sha; ("", None) if absent."""
        validate_repository_path(username, username)
        response = self._request_optional(
            f"/repos/{username}/{username}/contents/{PROFILE_README_PATH}",
            subject=f"the profile README of '{username}'",
        )
        if response is None:
            return "", None
        payload = response.json()
        content = base64.b64decode(str(payload.get("content") or "")).decode("utf-8", "replace")
        return content, str(payload.get("sha") or "") or None

    def publish_profile_readme(self, username: str, content: str, message: str) -> tuple[str, bool]:
        """Commit `content` as the profile README; returns its URL and whether it was created."""
        self._require_token()
        _, sha = self.get_profile_readme(username)
        body: dict[str, Any] = {
            "message": message,
            "content": base64.b64encode(content.encode("utf-8")).decode("ascii"),
        }
        if sha:
            body["sha"] = sha
        response = self._send(
            "PUT", f"/repos/{username}/{username}/contents/{PROFILE_README_PATH}", json=body
        )
        if response.status_code == 404:
            raise GitHubError(
                f"Create the public repository '{username}/{username}' on GitHub first: "
                "its README becomes your profile README.",
                404,
            )
        if response.status_code >= 400:
            raise github_error(response, f"the profile README of '{username}'")
        html_url = str((response.json().get("content") or {}).get("html_url") or "")
        return html_url, response.status_code == 201

    def update_repository(
        self, owner: str, repo: str, changes: RepositoryChanges
    ) -> GitHubRepository:
        """Apply the given changes (only those set) and return the repository as it is now."""
        self._require_token()
        validate_repository_path(owner, repo)
        fields = changes.settings()
        if not fields and changes.topics is None:
            raise GitHubError("Choose at least one change to apply.", 400)
        path = f"/repos/{owner}/{repo}"
        subject = f"the repository '{owner}/{repo}'"
        # Topics first: they use the current name, which the settings may change.
        if changes.topics is not None:
            self._request(
                "PUT", f"{path}/topics", subject=subject, json={"names": changes.topics}
            )
        if not fields:
            response = self._request("GET", path, subject=subject)
            return GitHubRepository.from_api(response.json())
        try:
            response = self._request("PATCH", path, subject=subject, json=fields)
        except GitHubError as exc:
            if changes.topics is None:
                raise
            raise GitHubError(
                f"The topics were updated, but the other changes were not. {exc}", exc.status_code
            ) from exc
        return GitHubRepository.from_api(response.json())

    def repository_sections(self, owner: str, repo: str) -> RepositorySections:
        """Which of the optional sidebar sections the repository has content for."""
        validate_repository_path(owner, repo)

        def has_any(kind: str) -> bool:
            response = self._request_optional(
                f"/repos/{owner}/{repo}/{kind}", subject=f"the repository '{owner}/{repo}'"
            )
            return bool(response.json()) if response is not None else False

        return RepositorySections(releases=has_any("releases"), deployments=has_any("deployments"))


def format_repository_brief(
    repository: GitHubRepository, languages: list[str], readme: str
) -> str:
    """The Markdown the Career Intake reads: metadata first, then the trimmed README."""
    lines = [f"# GitHub repository: {repository.full_name}", ""]
    facts = [
        ("Repository", repository.html_url),
        ("Description", repository.description),
        ("Website", repository.homepage),
        ("Languages", ", ".join(languages) or repository.language),
        ("Topics", ", ".join(repository.topics)),
        ("Created", repository.created_at[:10]),
        ("Last pushed", repository.pushed_at[:10]),
        ("Stars", str(repository.stars) if repository.stars else ""),
        ("Fork", "yes" if repository.fork else ""),
        ("Archived", "yes" if repository.archived else ""),
    ]
    lines.extend(f"- {label}: {value}" for label, value in facts if value)
    body = readme.strip()
    if body:
        if len(body) > MAX_README_CHARS:
            body = f"{body[:MAX_README_CHARS].rstrip()}\n\n[README truncated]"
        lines.extend(["", "## README", "", body])
    else:
        lines.extend(["", "(This repository has no README.)"])
    return "\n".join(lines) + "\n"
