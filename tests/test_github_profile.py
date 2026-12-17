"""
Tests for the GitHub profile sync client and the `/api/github/*` routes.
"""

from __future__ import annotations

import json
import unittest
from collections.abc import Callable
from typing import Any
from unittest.mock import patch

import httpx
from bson import ObjectId
from fastapi.testclient import TestClient

from src.api.app import create_app
from src.api.github_routes import link_projects
from src.api.service import DocumentStudioService
from src.db.client import DatabaseClient
from src.utils.github_profile import (
    MAX_README_CHARS,
    GitHubError,
    GitHubProfileClient,
    GitHubRepository,
    format_repository_brief,
    github_username_from_link,
    validate_repository_path,
)
from tests.fake_mongo import FakeDB

Handler = Callable[[httpx.Request], httpx.Response]


def _repo(name: str = "career-architect", **overrides: Any) -> dict[str, Any]:
    raw: dict[str, Any] = {
        "name": name,
        "full_name": f"ada/{name}",
        "description": "Writes résumés",
        "html_url": f"https://github.com/ada/{name}",
        "homepage": "",
        "language": "Python",
        "topics": ["latex", "fastapi"],
        "stargazers_count": 3,
        "fork": False,
        "archived": False,
        "created_at": "2025-01-02T10:00:00Z",
        "pushed_at": "2026-12-01T10:00:00Z",
    }
    raw.update(overrides)
    return raw


def _client(handler: Handler, *, token: str = "", username: str = "") -> GitHubProfileClient:
    return GitHubProfileClient(
        token=token,
        username=username,
        http_client=httpx.Client(transport=httpx.MockTransport(handler)),
    )


def _router(routes: dict[str, httpx.Response], seen: list[httpx.Request]) -> Handler:
    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return routes.get(request.url.path, httpx.Response(404, json={}))

    return handler


class GitHubHelpersTest(unittest.TestCase):
    """Username parsing, repository validation and brief formatting."""

    def test_username_from_links_and_bare_names(self) -> None:
        """Username from links and bare names."""
        self.assertEqual(github_username_from_link("https://github.com/PLLima"), "PLLima")
        self.assertEqual(github_username_from_link("github.com/ada-l/"), "ada-l")
        self.assertEqual(github_username_from_link("http://www.github.com/ada?tab=repos"), "ada")
        self.assertEqual(github_username_from_link(" ada "), "ada")
        self.assertEqual(github_username_from_link("https://gitlab.com/ada"), "")
        self.assertEqual(github_username_from_link("https://github.com/ada/repo"), "")
        self.assertEqual(github_username_from_link(None), "")

    def test_validate_repository_path_rejects_traversal(self) -> None:
        """Validate repository path rejects traversal."""
        validate_repository_path("ada", "career.architect_v2-x")
        for owner, repo in (("ada", ".."), ("../x", "repo"), ("ada", "a/b"), ("ada", "")):
            with self.assertRaises(GitHubError) as ctx:
                validate_repository_path(owner, repo)
            self.assertEqual(ctx.exception.status_code, 400)

    def test_brief_lists_known_facts_and_truncates_long_readmes(self) -> None:
        """Brief lists known facts and truncates long readmes."""
        repository = GitHubRepository.from_api(_repo(homepage="https://ada.dev", fork=True))
        brief = format_repository_brief(repository, ["Python", "TypeScript"], "x" * 5000)
        self.assertIn("# GitHub repository: ada/career-architect", brief)
        self.assertIn("- Website: https://ada.dev", brief)
        self.assertIn("- Languages: Python, TypeScript", brief)
        self.assertIn("- Topics: latex, fastapi", brief)
        self.assertIn("- Created: 2025-01-02", brief)
        self.assertIn("- Fork: yes", brief)
        self.assertNotIn("Archived", brief)
        self.assertIn("[README truncated]", brief)
        self.assertLess(brief.count("x"), MAX_README_CHARS + 10)

    def test_brief_without_readme_or_languages_says_so(self) -> None:
        """Brief without readme or languages says so."""
        repository = GitHubRepository.from_api(_repo(stargazers_count=0, archived=True))
        brief = format_repository_brief(repository, [], "  ")
        self.assertIn("- Languages: Python", brief)
        self.assertIn("- Archived: yes", brief)
        self.assertNotIn("Stars", brief)
        self.assertIn("(This repository has no README.)", brief)


class GitHubProfileClientTest(unittest.TestCase):
    """REST calls, authentication and error mapping."""

    def test_list_repositories_sends_owner_filter_and_token(self) -> None:
        """List repositories sends owner filter and token."""
        seen: list[httpx.Request] = []
        client = _client(
            _router({"/users/ada/repos": httpx.Response(200, json=[_repo(), "junk"])}, seen),
            token=" secret ",
        )
        repositories = client.list_repositories("ada")
        self.assertEqual([r.name for r in repositories], ["career-architect"])
        self.assertEqual(repositories[0].stars, 3)
        self.assertEqual(seen[0].url.params["type"], "owner")
        self.assertEqual(seen[0].url.params["sort"], "pushed")
        self.assertEqual(seen[0].headers["authorization"], "Bearer secret")
        self.assertTrue(client.can_publish())

    def test_anonymous_requests_send_no_authorization(self) -> None:
        """Anonymous requests send no authorization."""
        seen: list[httpx.Request] = []
        client = _client(_router({"/users/ada/repos": httpx.Response(200, json=[])}, seen))
        self.assertEqual(client.list_repositories("ada"), [])
        self.assertNotIn("authorization", seen[0].headers)
        self.assertFalse(client.can_publish())

    def test_list_repositories_rejects_invalid_usernames(self) -> None:
        """List repositories rejects invalid usernames."""
        client = _client(lambda request: httpx.Response(200, json=[]))
        with self.assertRaises(GitHubError) as ctx:
            client.list_repositories("../etc")
        self.assertEqual(ctx.exception.status_code, 400)

    def test_errors_map_to_readable_statuses(self) -> None:
        """Errors map to readable statuses."""
        cases = [
            (httpx.Response(404), 404, "could not find the user 'ada'"),
            (httpx.Response(403, headers={"x-ratelimit-remaining": "0"}), 429, "rate limit"),
            (httpx.Response(401), 403, "GITHUB_PROFILE_TOKEN"),
            (httpx.Response(500), 502, "HTTP 500"),
        ]
        for response, status, text in cases:
            client = _client(_router({"/users/ada/repos": response}, []))
            with self.assertRaises(GitHubError) as ctx:
                client.list_repositories("ada")
            self.assertEqual(ctx.exception.status_code, status)
            self.assertIn(text, str(ctx.exception))

    def test_network_failures_are_reported_as_unreachable(self) -> None:
        """Network failures are reported as unreachable."""
        def handler(request: httpx.Request) -> httpx.Response:
            raise httpx.ConnectError("down", request=request)

        with self.assertRaises(GitHubError) as ctx:
            _client(handler).list_repositories("ada")
        self.assertEqual(ctx.exception.status_code, 502)
        self.assertIn("ConnectError", str(ctx.exception))

    def test_repository_brief_reads_languages_and_raw_readme(self) -> None:
        """Repository brief reads languages and raw readme."""
        seen: list[httpx.Request] = []
        client = _client(
            _router(
                {
                    "/repos/ada/career-architect": httpx.Response(200, json=_repo()),
                    "/repos/ada/career-architect/languages": httpx.Response(
                        200, json={"Python": 900, "Rust": 100}
                    ),
                    "/repos/ada/career-architect/readme": httpx.Response(
                        200, text="# Career Architect\nBuilds CVs."
                    ),
                },
                seen,
            )
        )
        repository, brief = client.repository_brief("ada", "career-architect")
        self.assertEqual(repository.full_name, "ada/career-architect")
        self.assertIn("- Languages: Python, Rust", brief)
        self.assertIn("## README\n\n# Career Architect\nBuilds CVs.", brief)
        self.assertEqual(seen[2].headers["accept"], "application/vnd.github.raw+json")

    def test_repository_brief_tolerates_missing_readme_and_languages(self) -> None:
        """Repository brief tolerates missing readme and languages."""
        client = _client(
            _router({"/repos/ada/x": httpx.Response(200, json=_repo("x"))}, [])
        )
        _, brief = client.repository_brief("ada", "x")
        self.assertIn("(This repository has no README.)", brief)

    def test_repository_brief_reports_failed_optional_reads(self) -> None:
        """Repository brief reports failed optional reads."""
        client = _client(
            _router(
                {
                    "/repos/ada/x": httpx.Response(200, json=_repo("x")),
                    "/repos/ada/x/languages": httpx.Response(500),
                },
                [],
            )
        )
        with self.assertRaises(GitHubError) as ctx:
            client.repository_brief("ada", "x")
        self.assertEqual(ctx.exception.status_code, 502)

    def test_default_client_uses_a_real_httpx_client(self) -> None:
        """Default client uses a real httpx client."""
        client = GitHubProfileClient(token="", username="ada", timeout=0.01)
        self.assertEqual(client.configured_username, "ada")
        with patch.object(
            httpx.Client, "request", return_value=httpx.Response(200, json=[_repo()])
        ) as request:
            self.assertEqual(len(client.list_repositories("ada")), 1)
        self.assertEqual(request.call_args.args[0], "GET")


def _api(
    handler: Handler, *, github_link: str = "https://github.com/ada", **client_kwargs: Any
) -> tuple[TestClient, FakeDB]:
    profile: dict[str, Any] = {
        "_id": ObjectId(),
        "name": "Ada Lovelace",
        "contact": {"email": "", "website": "", "linkedin": "", "github": github_link},
        "metadata": {"profilePicturePath": "", "defaultLanguage": "en"},
        "projects": [
            {
                "_id": ObjectId(),
                "name": {"en": "Career Architect"},
                "url": "https://github.com/Ada/career-architect.git/",
            },
            {"_id": ObjectId(), "name": {"en": "Site"}, "url": "https://ada.dev"},
            {"_id": ObjectId(), "name": {"en": "No link"}, "url": ""},
        ],
    }
    fake_db = FakeDB(professionals=[profile])
    db_client = DatabaseClient(db=fake_db)
    app = create_app(
        DocumentStudioService(db_factory=lambda: db_client),
        github_client=_client(handler, **client_kwargs),
    )
    return TestClient(app), fake_db


class GitHubRoutesTest(unittest.TestCase):
    """Status, repository listing (linked to projects) and briefs."""

    def test_status_prefers_the_configured_username(self) -> None:
        """Status prefers the configured username."""
        client, _ = _api(lambda request: httpx.Response(200), username="grace", token="t")
        body = client.get("/api/github/status").json()
        self.assertEqual(body, {"username": "grace", "username_source": "settings", "can_publish": True})

    def test_status_falls_back_to_the_profile_link_or_nothing(self) -> None:
        """Status falls back to the profile link or nothing."""
        client, _ = _api(lambda request: httpx.Response(200))
        self.assertEqual(
            client.get("/api/github/status").json(),
            {"username": "ada", "username_source": "profile", "can_publish": False},
        )
        client, _ = _api(lambda request: httpx.Response(200), github_link="")
        self.assertEqual(client.get("/api/github/status").json()["username_source"], "")

    def test_status_requires_a_profile(self) -> None:
        """Status requires a profile."""
        client, fake_db = _api(lambda request: httpx.Response(200))
        fake_db.professionals.docs.clear()
        self.assertEqual(client.get("/api/github/status").status_code, 404)

    def test_repositories_are_linked_to_stored_projects(self) -> None:
        """Repositories are linked to stored projects."""
        repos = [
            _repo(),
            _repo("site", homepage="https://ada.dev/"),
            _repo("other", homepage=""),
        ]
        client, _ = _api(
            _router({"/users/ada/repos": httpx.Response(200, json=repos)}, [])
        )
        body = client.get("/api/github/repos").json()
        self.assertEqual(body["username"], "ada")
        linked = {r["name"]: (r["project_label"], bool(r["project_id"])) for r in body["repositories"]}
        self.assertEqual(
            linked,
            {
                "career-architect": ("Career Architect", True),
                "site": ("Site", True),
                "other": ("", False),
            },
        )

    def test_repositories_need_a_github_account(self) -> None:
        """Repositories need a github account."""
        client, _ = _api(lambda request: httpx.Response(200), github_link="")
        response = client.get("/api/github/repos")
        self.assertEqual(response.status_code, 409)
        self.assertIn("GITHUB_USERNAME", response.json()["detail"])

    def test_repository_errors_keep_their_status(self) -> None:
        """Repository errors keep their status."""
        client, _ = _api(lambda request: httpx.Response(404))
        self.assertEqual(client.get("/api/github/repos").status_code, 404)

    def test_brief_returns_a_markdown_file(self) -> None:
        """Brief returns a markdown file."""
        client, _ = _api(
            _router({"/repos/ada/x": httpx.Response(200, json=_repo("x"))}, [])
        )
        body = client.get("/api/github/repos/ada/x/brief").json()
        self.assertEqual(body["filename"], "github-x.md")
        self.assertIn("# GitHub repository: ada/x", body["markdown"])
        self.assertEqual(client.get("/api/github/repos/ada/x..y!/brief").status_code, 400)

    def test_link_projects_ignores_projects_without_links(self) -> None:
        """Link projects ignores projects without links."""
        repository = GitHubRepository.from_api(_repo())
        linked = link_projects([repository], [{"_id": "p1", "url": None}])
        self.assertIsNone(linked[0].project_id)
        self.assertEqual(json.loads(linked[0].model_dump_json())["name"], "career-architect")


if __name__ == "__main__":
    unittest.main()
