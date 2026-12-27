"""An invented account on GitHub, in memory, for `npm run check:app`."""

from __future__ import annotations

import base64
import json
import re
from typing import Any

import httpx

ACCOUNT = "ada"
README = "# Hello\n\nThese are my own words.\n"
_REPOSITORY_RE = re.compile(r"^/repos/([\w.-]+/[\w.-]+)(/.*)?$")


def _repository(name: str, description: str = "", **values: Any) -> dict[str, Any]:
    return {
        "name": name,
        "full_name": f"{ACCOUNT}/{name}",
        "description": description,
        "html_url": f"https://github.com/{ACCOUNT}/{name}",
        "homepage": "",
        "language": "Python",
        "topics": [],
        "stargazers_count": 0,
        "fork": False,
        "archived": False,
        "created_at": "2025-09-01T10:00:00Z",
        "pushed_at": "2025-12-01T10:00:00Z",
        **values,
    }


# A repository of somebody else, which the app may only read.
THEIRS = _repository(
    "moon-lander",
    "It lands.",
    full_name="grace/moon-lander",
    html_url="https://github.com/grace/moon-lander",
)


class ScriptedGitHub:
    """Answers the requests of the app, and remembers what they changed."""

    def __init__(self) -> None:
        self.readme = README
        self.updates = 0
        self.refuses_updates = False
        self.repositories: dict[str, dict[str, Any]] = {}
        self.start_over()

    def start_over(self) -> None:
        """The account as each test finds it."""
        self.readme = README
        self.updates = 0
        self.refuses_updates = False
        self.repositories = {
            repository["name"]: repository
            for repository in (
                _repository("rocket-simulator", "My rocket.", stargazers_count=3),
                _repository("corrosion", "Risk of corrosion."),
                _repository("someone-elses-tool", "A fork.", fork=True),
            )
        }

    def state(self) -> dict[str, Any]:
        """What is on GitHub now, for the check to compare."""
        return {
            "readme": self.readme,
            "website_updates": self.updates,
            "repositories": self.repositories,
        }

    def answer(self, request: httpx.Request) -> httpx.Response:
        """What GitHub says to one request."""
        path = request.url.path
        if "/actions/workflows/" in path:
            return self._answer_workflow(is_start=path.endswith("/dispatches"))
        if path == f"/users/{ACCOUNT}/repos":
            return httpx.Response(200, json=list(self.repositories.values()))
        found = _REPOSITORY_RE.match(path)
        name, part = (found[1], found[2] or "") if found else ("", "")
        if name == f"{ACCOUNT}/{ACCOUNT}" and part.startswith("/contents/"):
            return self._answer_readme(request)
        repository = self.repositories.get(name.removeprefix(f"{ACCOUNT}/"))
        if name == THEIRS["full_name"] and request.method == "GET":
            repository = THEIRS
        if repository is None:
            return httpx.Response(404, json={"message": "Not Found"})
        return self._answer_repository(request, repository, part)

    def _answer_workflow(self, *, is_start: bool) -> httpx.Response:
        """Whether the update of the website is there, or its start."""
        if not is_start:
            return httpx.Response(200, json={"state": "active"})
        self.updates += not self.refuses_updates
        return httpx.Response(401 if self.refuses_updates else 204)

    def _answer_readme(self, request: httpx.Request) -> httpx.Response:
        if request.method == "PUT":
            self.readme = base64.b64decode(json.loads(request.content)["content"]).decode()
            page = f"https://github.com/{ACCOUNT}/{ACCOUNT}/blob/main/README.md"
            return httpx.Response(200, json={"content": {"html_url": page}})
        content = base64.b64encode(self.readme.encode()).decode()
        return httpx.Response(200, json={"content": content, "sha": "1"})

    def _answer_repository(
        self, request: httpx.Request, repository: dict[str, Any], part: str
    ) -> httpx.Response:
        if part == "/topics" and request.method == "PUT":
            repository["topics"] = json.loads(request.content)["names"]
        elif part == "/languages":
            return httpx.Response(200, json={repository["language"]: 1000})
        elif part == "/readme":
            return httpx.Response(200, text=f"# {repository['name']}\n\nA simulator for students.")
        elif part:
            return httpx.Response(200, json=[])
        elif request.method == "PATCH":
            repository.update(json.loads(request.content))
        return httpx.Response(200, json=repository)
