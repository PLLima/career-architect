"""
Tests for the GitHub profile sync client and the `/api/github/*` routes.
"""

from __future__ import annotations

import base64
import json
import unittest
from collections.abc import Callable
from typing import Any
from unittest.mock import patch

import httpx
from bson import ObjectId
from fastapi.testclient import TestClient

from src.api.app import create_app
from src.api.github_common import link_projects
from src.api.service import DocumentStudioService
from src.db.client import DatabaseClient
from src.utils.github_profile import (
    MAX_DESCRIPTION_CHARS,
    MAX_README_CHARS,
    GitHubError,
    GitHubProfileClient,
    GitHubRepository,
    RepositoryChanges,
    format_repository_brief,
    github_username_from_link,
    validate_repository_path,
)
from src.utils.repository_suggestions import RepositorySuggestion
from tests.fake_mongo import FakeDB
from tests.shared_fixtures import LocalClient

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
            (httpx.Response(401), 403, "access token is valid"),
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


def _readme_payload(text: str, sha: str = "abc") -> dict[str, Any]:
    return {"content": base64.b64encode(text.encode()).decode(), "sha": sha}


class GitHubWritesTest(unittest.TestCase):
    """Profile README and repository description writes."""

    def test_get_profile_readme_decodes_content(self) -> None:
        """The README content is decoded and its sha kept."""
        client = _client(
            _router(
                {
                    "/repos/ada/ada/contents/README.md": httpx.Response(
                        200, json=_readme_payload("# Hi é")
                    )
                },
                [],
            )
        )
        self.assertEqual(client.get_profile_readme("ada"), ("# Hi é", "abc"))
        missing = _client(lambda request: httpx.Response(404))
        self.assertEqual(missing.get_profile_readme("ada"), ("", None))

    def test_writes_need_a_token(self) -> None:
        """Without a token nothing is sent and the error explains what to set."""
        seen: list[httpx.Request] = []
        client = _client(_router({}, seen))
        for call in (
            lambda: client.publish_profile_readme("ada", "# Hi", "msg"),
            lambda: client.update_repository("ada", "x", RepositoryChanges(description="New")),
        ):
            with self.assertRaises(GitHubError) as ctx:
                call()
            self.assertEqual(ctx.exception.status_code, 409)
            self.assertIn("not connected for publishing", str(ctx.exception))
        self.assertEqual(seen, [])

    def test_publish_updates_an_existing_readme_with_its_sha(self) -> None:
        """An existing README is replaced by sending its sha."""
        seen: list[httpx.Request] = []

        def handler(request: httpx.Request) -> httpx.Response:
            seen.append(request)
            if request.method == "GET":
                return httpx.Response(200, json=_readme_payload("old", "sha-1"))
            readme_url = "https://github.com/ada/ada/blob/main/README.md"
            return httpx.Response(200, json={"content": {"html_url": readme_url}})

        client = _client(handler, token="t")
        url, created = client.publish_profile_readme("ada", "# New é", "Update")
        self.assertEqual(url, "https://github.com/ada/ada/blob/main/README.md")
        self.assertFalse(created)
        body = json.loads(seen[1].content)
        self.assertEqual(body["sha"], "sha-1")
        self.assertEqual(body["message"], "Update")
        self.assertEqual(base64.b64decode(body["content"]).decode(), "# New é")

    def test_publish_creates_a_missing_readme(self) -> None:
        """A missing README is created without a sha."""
        seen: list[httpx.Request] = []

        def handler(request: httpx.Request) -> httpx.Response:
            seen.append(request)
            if request.method == "GET":
                return httpx.Response(404)
            return httpx.Response(201, json={"content": {}})

        url, created = _client(handler, token="t").publish_profile_readme("ada", "# Hi", "m")
        self.assertEqual((url, created), ("", True))
        self.assertNotIn("sha", json.loads(seen[1].content))

    def test_publish_explains_a_missing_profile_repository(self) -> None:
        """Without the <user>/<user> repository the error says to create it."""
        client = _client(lambda request: httpx.Response(404), token="t")
        with self.assertRaises(GitHubError) as ctx:
            client.publish_profile_readme("ada", "# Hi", "m")
        self.assertEqual(ctx.exception.status_code, 404)
        self.assertIn("Create the public repository 'ada/ada'", str(ctx.exception))

    def test_publish_reports_refused_writes(self) -> None:
        """A refused write keeps GitHub's status."""

        def handler(request: httpx.Request) -> httpx.Response:
            return httpx.Response(404 if request.method == "GET" else 403)

        with self.assertRaises(GitHubError) as ctx:
            _client(handler, token="t").publish_profile_readme("ada", "# Hi", "m")
        self.assertEqual(ctx.exception.status_code, 403)

    def test_update_repository_sends_only_the_chosen_changes(self) -> None:
        """Topics go first with the current name, then the other chosen details."""
        seen: list[httpx.Request] = []

        def handler(request: httpx.Request) -> httpx.Response:
            seen.append(request)
            return httpx.Response(200, json=_repo("y", description="New"))

        client = _client(handler, token="t")
        changes = RepositoryChanges(name="y", description="New", topics=["cli"])
        self.assertEqual(client.update_repository("ada", "x", changes).name, "y")
        self.assertEqual(
            [(r.method, r.url.path, json.loads(r.content)) for r in seen],
            [
                ("PUT", "/repos/ada/x/topics", {"names": ["cli"]}),
                ("PATCH", "/repos/ada/x", {"name": "y", "description": "New"}),
            ],
        )
        seen.clear()
        client.update_repository("ada", "x", RepositoryChanges(topics=[]))
        self.assertEqual([r.method for r in seen], ["PUT", "GET"])
        with self.assertRaises(GitHubError) as ctx:
            client.update_repository("ada", "x", RepositoryChanges())
        self.assertEqual(ctx.exception.status_code, 400)

    def test_update_repository_says_what_was_applied_before_a_failure(self) -> None:
        """A refused rename after the topics changed is reported as such."""

        def handler(request: httpx.Request) -> httpx.Response:
            return httpx.Response(200 if request.method == "PUT" else 422, json={})

        client = _client(handler, token="t")
        with self.assertRaises(GitHubError) as ctx:
            client.update_repository("ada", "x", RepositoryChanges(name="y", topics=["cli"]))
        self.assertEqual(ctx.exception.status_code, 422)
        self.assertIn("The topics were updated", str(ctx.exception))
        self.assertIn("another of your repositories", str(ctx.exception))
        with self.assertRaises(GitHubError) as ctx:
            client.update_repository("ada", "x", RepositoryChanges(name="y"))
        self.assertNotIn("topics were updated", str(ctx.exception))

    def test_repository_sections_report_releases_and_deployments(self) -> None:
        """Sections exist when GitHub lists anything for them."""
        client = _client(
            _router(
                {
                    "/repos/ada/x/releases": httpx.Response(200, json=[{"id": 1}]),
                    "/repos/ada/x/deployments": httpx.Response(200, json=[]),
                },
                [],
            )
        )
        sections = client.repository_sections("ada", "x")
        self.assertEqual((sections.releases, sections.deployments), (True, False))
        self.assertFalse(
            _client(lambda request: httpx.Response(404)).repository_sections("ada", "x").releases
        )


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
    return LocalClient(app), fake_db


class GitHubRoutesTest(unittest.TestCase):
    """Status, repository listing (linked to projects) and briefs."""

    def test_status_prefers_the_configured_username(self) -> None:
        """Status prefers the configured username."""
        client, _ = _api(lambda request: httpx.Response(200), username="grace", token="t")
        body = client.get("/api/github/status").json()
        self.assertEqual(
            body, {"username": "grace", "username_source": "settings", "can_publish": True}
        )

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
        linked = {
            r["name"]: (r["project_label"], bool(r["project_id"])) for r in body["repositories"]
        }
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
        self.assertIn("Add your GitHub link", response.json()["detail"])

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

    def test_profile_readme_routes(self) -> None:
        """The README is read and published for the resolved account."""

        def handler(request: httpx.Request) -> httpx.Response:
            if request.method == "GET":
                return httpx.Response(200, json=_readme_payload("# Old"))
            return httpx.Response(201, json={"content": {"html_url": "https://x"}})

        client, _ = _api(handler, token="t")
        self.assertEqual(
            client.get("/api/github/profile-readme").json(),
            {"username": "ada", "repository": "ada/ada", "exists": True, "content": "# Old"},
        )
        published = client.put(
            "/api/github/profile-readme", json={"content": "# New", "message": "  "}
        )
        self.assertEqual(published.json(), {"html_url": "https://x", "created": True})
        empty = client.put("/api/github/profile-readme", json={"content": ""})
        self.assertEqual(empty.status_code, 422)

    def test_profile_readme_route_errors(self) -> None:
        """GitHub errors keep their status on both README routes."""
        client, _ = _api(lambda request: httpx.Response(500))
        self.assertEqual(client.get("/api/github/profile-readme").status_code, 502)
        self.assertEqual(
            client.put("/api/github/profile-readme", json={"content": "# New"}).status_code, 409
        )

    def test_update_route_only_updates_own_repositories(self) -> None:
        """Repositories of other accounts are refused, as are invalid values."""
        client, _ = _api(
            _router(
                {"/repos/ada/career-architect": httpx.Response(200, json=_repo(description="New"))},
                [],
            ),
            token="t",
        )
        body = client.patch(
            "/api/github/repos/Ada/career-architect", json={"description": " New \n"}
        ).json()
        self.assertEqual(body["repository"]["description"], "New")
        self.assertEqual(body["repository"]["project_label"], "Career Architect")
        self.assertFalse(body["project_relinked"])
        refused = client.patch("/api/github/repos/grace/x", json={"description": "New"})
        self.assertEqual(refused.status_code, 403)
        for invalid in (
            {"description": "d" * (MAX_DESCRIPTION_CHARS + 1)},
            {"name": "two words"},
            {"homepage": "javascript:alert(1)"},
            {"topics": ["Not Valid"]},
        ):
            with self.subTest(invalid=invalid):
                response = client.patch("/api/github/repos/ada/x", json=invalid)
                self.assertEqual(response.status_code, 422)

    def test_update_route_reports_github_errors(self) -> None:
        """A failed update keeps GitHub's status."""
        client, _ = _api(lambda request: httpx.Response(404), token="t")
        response = client.patch("/api/github/repos/ada/x", json={"homepage": " https://x.dev "})
        self.assertEqual(response.status_code, 404)

    def test_a_rename_relinks_the_project(self) -> None:
        """The stored project follows the repository to its new address."""
        client, fake_db = _api(
            lambda request: httpx.Response(200, json=_repo("career-studio")), token="t"
        )
        projects = fake_db.professionals.docs[0]["projects"]
        projects[0].update({"timeline": {"startDate": "2025-01", "endDate": None}})
        body = client.patch(
            "/api/github/repos/ada/career-architect", json={"name": "career-studio"}
        ).json()
        self.assertTrue(body["project_relinked"])
        self.assertEqual(body["repository"]["project_label"], "Career Architect")
        self.assertEqual(
            fake_db.professionals.docs[0]["projects"][0]["url"],
            "https://github.com/ada/career-studio",
        )

    def test_a_rename_survives_a_project_that_cannot_be_saved(self) -> None:
        """An invalid stored project keeps its old link, which GitHub redirects."""
        client, fake_db = _api(
            lambda request: httpx.Response(200, json=_repo("career-studio")), token="t"
        )
        fake_db.professionals.docs[0]["projects"][0]["timeline"] = "broken"
        response = client.patch(
            "/api/github/repos/ada/career-architect", json={"name": "career-studio"}
        )
        self.assertEqual(response.status_code, 200)
        self.assertFalse(response.json()["project_relinked"])

    def test_repositories_the_app_depends_on_keep_their_name(self) -> None:
        """The profile repository and the website's repository cannot be renamed."""
        seen: list[httpx.Request] = []
        client, _ = _api(_router({}, seen), token="t")
        with patch("src.api.github_repository_routes.Config.GITHUB_PORTFOLIO_REPO", "ada/site"):
            for name in ("ada", "Site"):
                with self.subTest(name=name):
                    response = client.patch(
                        f"/api/github/repos/ada/{name}", json={"name": "renamed"}
                    )
                    self.assertEqual(response.status_code, 409)
        self.assertEqual(seen, [])

    def test_suggestions_route(self) -> None:
        """Suggestions come from the repository and its linked project."""
        handler = _router(
            {
                "/repos/ada/career-architect": httpx.Response(200, json=_repo()),
                "/repos/ada/career-architect/releases": httpx.Response(200, json=[{"id": 1}]),
            },
            [],
        )
        client, _ = _api(handler)
        target = "src.api.github_repository_routes.suggest_repository_details"
        suggestion = RepositorySuggestion(description="A career platform.", topics=["resume"])
        with patch(target, return_value=(suggestion, "some-model")) as suggest:
            body = client.post(
                "/api/github/repos/ada/career-architect/suggestions", json={"provider": "ollama"}
            ).json()
        self.assertEqual(body["description"], "A career platform.")
        self.assertEqual(body["topics"], ["resume"])
        self.assertTrue(body["has_releases"])
        self.assertFalse(body["has_deployments"])
        self.assertEqual(body["model_used"], "some-model")
        self.assertEqual(suggest.call_args.kwargs["project"]["name"], {"en": "Career Architect"})
        self.assertEqual(suggest.call_args.kwargs["provider"], "ollama")

        with patch(target, side_effect=ValueError("The model returned an empty answer.")):
            failed = client.post("/api/github/repos/ada/career-architect/suggestions", json={})
        self.assertEqual(failed.status_code, 502)
        missing = client.post("/api/github/repos/ada/gone/suggestions", json={})
        self.assertEqual(missing.status_code, 404)
        other = client.post("/api/github/repos/grace/x/suggestions", json={})
        self.assertEqual(other.status_code, 403)

    def test_link_projects_ignores_projects_without_links(self) -> None:
        """Link projects ignores projects without links."""
        repository = GitHubRepository.from_api(_repo())
        linked = link_projects([repository], [{"_id": "p1", "url": None}])
        self.assertIsNone(linked[0].project_id)
        self.assertEqual(json.loads(linked[0].model_dump_json())["name"], "career-architect")


if __name__ == "__main__":
    unittest.main()
