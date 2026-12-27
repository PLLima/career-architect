"""
The real service for `npm --prefix frontend run check:app`, with nothing real around it:
an invented profile in a database in memory, a model that answers from a script, and no
way to the network or to the credentials of this computer.

    python -m tests.app_check_service <port> <folder for its files>
"""

# pylint: disable=wrong-import-position
from __future__ import annotations

import json
import os
import re
import sys
import time
from collections.abc import Sequence
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any
from unittest.mock import patch

PORT, FOLDER = int(sys.argv[1]), Path(sys.argv[2]).resolve()
_PRIVATE_PREFIXES = ("GEMINI", "GOOGLE", "CLOUDINARY", "GITHUB", "MONGO", "OLLAMA", "LLM")


def _forget_this_computer() -> None:
    """Before the settings are read: no key, no stored file, and an empty settings file."""
    settings = FOLDER / "settings.env"
    settings.write_text("", encoding="utf-8")
    for name in [name for name in os.environ if name.startswith(_PRIVATE_PREFIXES)]:
        del os.environ[name]
    os.environ.update(
        CAREER_ARCHITECT_SETTINGS_FILE=str(settings),
        GEMINI_API_KEY="none",
        LLM_PROVIDER="gemini",
        **dict.fromkeys(("TMPDIR", "TEMP", "TMP"), str(FOLDER)),
    )
    # Its documents, the photo and the signature are looked for in the folder it runs in.
    os.chdir(FOLDER)


_forget_this_computer()

import httpx
from bson.objectid import ObjectId
from fastapi import FastAPI

from src.agents.base import BaseAgent
from src.api.app import create_app
from src.api.service import DocumentStudioService
from src.db.client import DatabaseClient
from src.desktop_backend import serve
from src.utils.cloudinary_client import CloudinaryClient, CloudinaryCredentials
from src.utils.company_research import CompanyResearchClient
from src.utils.gemini_research import GeminiCompanyResearcher
from src.utils.github_deploy import GitHubDeployClient
from src.utils.github_profile import GitHubProfileClient
from tests.app_check_answers import answer_to
from tests.app_check_github import ScriptedGitHub
from tests.fake_mongo import FakeDB
from tests.shared_fixtures import choice_answer, trilingual_profile

SUMMARY = "Computer engineer who builds simulators."
CHOICE = choice_answer(
    {
        "proj-2": "It is close to the work the posting describes.",
        "exp-1": "Real users.",
        "edu-1": "It taught the methods the posting names.",
    },
    SUMMARY,
    targets=["exp-1"],
)
# For the entries of an earlier resume: only its summary is new.
NEW_SUMMARY = choice_answer(
    {"exp-1": "Real users."},
    "Computer engineer who tests what others build.",
    targets=["exp-1"],
)
LETTER_PLAN = f"""## Opening

{SUMMARY} [Why?](#why "It is what the posting asks for first.")

## Proof

The portal of Acme Systems serves 120+ cases.
"""
LATEX = r"""\documentclass[10pt,a4paper]{article}
\usepackage[T1]{fontenc}
\usepackage{lmodern}
\begin{document}
\textbf{Ada Lovelace} --- A document of the automatic check.

PLAN
\end{document}
"""
_MARKUP_RE = re.compile(r"\[Why\?\]\(.*?\)|[^\w\s.,+-]|_")
_DELETED_BRACE_RE = re.compile(r"\\begin\{document(?!\})")
# What the app adds before a plan is for the model, not for the page.
_PLAN_START_RE = re.compile(r"^## (?:Professional Summary|Opening)$", re.MULTILINE)


class Conditions:  # pylint: disable=too-few-public-methods
    """What the check makes harder for one test: a slow model, or no connection to it."""

    seconds_per_answer = 0.0
    is_offline = False

    @classmethod
    def meet(cls) -> None:
        """Before each answer of the model."""
        time.sleep(cls.seconds_per_answer)
        if cls.is_offline:
            raise httpx.ConnectError("[Errno -3] Temporary failure in name resolution")


class ScriptedAgent(BaseAgent):
    """Answers every request that is not a stage of a document."""

    def generate(  # pylint: disable=too-many-arguments
        self,
        prompt: str,
        model_name: str,
        *,
        think: bool | None = None,
        thinking_level: str | None = None,
        keep_alive: float | str | None = None,
        images: Sequence[str | bytes] | None = None,
        json_answer: bool = False,
    ) -> str:
        Conditions.meet()
        return answer_to(prompt)


class ScriptedStage:
    """The same choice each time, and a page with the words of a letter's or a free plan."""

    model_name = "scripted"
    provider = "scripted"

    def analyze_and_filter(self, *_args: Any, document_type: str, **_options: Any) -> str:
        """Stage 1: the entries of a resume, or the plan of a letter."""
        Conditions.meet()
        return CHOICE if document_type == "resume" else LETTER_PLAN

    def translate_blueprint(self, prompt: str, **_options: Any) -> str:
        """The texts of the plan in another language, or those for the entries of another one."""
        Conditions.meet()
        if "Its entries are chosen already" in prompt:
            return NEW_SUMMARY
        return json.dumps({"summary": "Résumé.", "reasons": {}})

    def generate_latex(self, filtered_content: str, *_args: Any, **_options: Any) -> str:
        """Stage 2."""
        Conditions.meet()
        start = _PLAN_START_RE.search(filtered_content)
        plan = start.group() + filtered_content[start.end():] if start else filtered_content
        return LATEX.replace("PLAN", _MARKUP_RE.sub("", plan))

    def fix_latex(self, *_args: Any, broken_latex: str, **_options: Any) -> str:
        """A repair of the brace the check deletes."""
        return _DELETED_BRACE_RE.sub(r"\\begin{document}", broken_latex)

    def edit_letter(self, *_args: Any, **_options: Any) -> str:
        """The wording of a letter stays as it is."""
        return ""


def _store_online(request: httpx.Request) -> httpx.Response:
    """The online storage takes every file, and has none of an earlier resume."""
    Conditions.meet()
    address = "https://res.cloudinary.com/check/raw/upload/v1/resume.pdf"
    return httpx.Response(200, json={"secure_url": address, "resources": [], "result": "ok"},
                          request=request)


class OfflineResearch(CompanyResearchClient):
    """Says the same about every company, without the network."""

    def _get_response(self, url: str, accept: str) -> None:
        return None

    def fetch_company_context(self, company: str, country: str = "") -> tuple[str, list[str]]:
        """What an encyclopedia would say."""
        return f"{company} builds mobile robots for warehouses.", ["https://example.com"]


class ScriptedSearch:  # pylint: disable=too-few-public-methods
    """A search that finds pages about one company, and says how often it was asked."""

    company = "TEST Searched Robotics"
    searches = 0

    def generate_with_search(self, prompt: str, **_options: Any) -> tuple[str, tuple[str, ...]]:
        """What the model found; the encyclopedia answers about every other company."""
        Conditions.meet()
        if self.company not in prompt:
            raise LookupError("No page is about this company.")
        ScriptedSearch.searches += 1
        answer = {
            "company_type": "scaleup",
            "origin_country": "France",
            "resolved_language": "en",
            "cultural_standard": "continental",
            "rationale": "A company in France.",
            "company_summary": f"It builds robots for warehouses (search {self.searches}).",
            "engineering_focus": "Its software plans the paths of the robots.",
            "sources": ["https://example.com/robots"],
        }
        return json.dumps(answer), ()


def _fill(collections: FakeDB) -> None:
    """The database as each test finds it: the invented profile, and nothing else."""
    profile = {**trilingual_profile(), "_id": ObjectId()}
    for collection, documents in vars(FakeDB(professionals=[profile])).items():
        getattr(collections, collection).docs = documents.docs


def _tell_at_length(collections: FakeDB) -> None:
    """The entry that answers to the posting has longer details than one page has room for."""
    details = [f"Detail {n} of many, {'told at length, ' * 250}in the end." for n in (1, 2, 3)]
    job = collections.professionals.docs[0]["experiences"][0]
    job["detailedDescription"] = dict.fromkeys(("en", "fr", "pt-br"), details)


def _age(collections: FakeDB) -> None:
    """Every saved document is a day older, so that days can be told apart."""
    for document in collections.resumes.docs + collections.coverLetters.docs:
        metadata = document["metadata"]
        saved = datetime.fromisoformat(metadata["generatedAt"])
        metadata["generatedAt"] = (saved - timedelta(days=1)).isoformat()


def _add_check_routes(
    app: FastAPI, collections: FakeDB, github: ScriptedGitHub, storage: CloudinaryClient
) -> None:
    """What only the check may ask: another start, and conditions for one test."""

    def start() -> None:
        _fill(collections)
        github.start_over()
        storage.credentials = None
        Conditions.seconds_per_answer = 0.0
        Conditions.is_offline = False
        ScriptedSearch.searches = 0

    def set_conditions(
        seconds: float = 0.0, offline: bool = False, storage_set_up: bool = False,
        github_refuses: bool = False, long_texts: bool = False,
    ) -> None:
        Conditions.seconds_per_answer = seconds
        Conditions.is_offline = offline
        github.refuses_updates = github_refuses
        if long_texts:
            _tell_at_length(collections)
        storage.credentials = (
            CloudinaryCredentials("check", "key", "secret") if storage_set_up else None
        )

    for name, answer in {
        "start": start,
        "a-day-later": lambda: _age(collections),
        "conditions": set_conditions,
        "github": github.state,
    }.items():
        app.add_api_route(f"/api/check/{name}", answer, methods=["GET"])


def main() -> None:
    """Serve the app until the check closes the input."""
    collections = FakeDB(professionals=[])
    _fill(collections)
    database = DatabaseClient(db=collections)
    stage: Any = ScriptedStage()
    search: Any = ScriptedSearch()
    github = ScriptedGitHub()
    storage = CloudinaryClient(
        http_client=httpx.Client(transport=httpx.MockTransport(_store_online))
    )
    service = DocumentStudioService(
        db_factory=lambda: database,
        reasoner_factory=lambda: stage,
        coder_factory=lambda: stage,
        company_research_client=OfflineResearch(),
        gemini_research_client=GeminiCompanyResearcher(
            fallback_client=OfflineResearch(), agent_factory=lambda: search
        ),
        cloudinary_client=storage,
        github_deploy_client=GitHubDeployClient(
            token="scripted",
            repo="ada/website",
            workflow="deploy.yml",
            ref="main",
            http_client=github.client(),
        ),
    )
    app = create_app(
        service,
        github_client=GitHubProfileClient(
            token="scripted", username="ada", http_client=github.client()
        ),
    )
    _add_check_routes(app, collections, github, storage)
    with (
        patch("src.agents.base.AgentFactory.create_agent", return_value=ScriptedAgent()),
        patch("src.api.pipeline_helpers.run_health_probes", return_value=[]),
    ):
        serve(app, port=PORT)


if __name__ == "__main__":
    main()
