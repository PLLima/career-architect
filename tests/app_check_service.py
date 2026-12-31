"""
The real service for `npm --prefix frontend run check:app`, with nothing real around it:
an invented profile in a database in memory, a model that answers from a script, and no
way to the network or to the credentials of this computer. Its settings are read from the
file `settings.env` in its folder when it starts, as the installed app reads its own.

    python -m tests.app_check_service <port> <folder for its files>
"""

# pylint: disable=wrong-import-position
from __future__ import annotations

import json
import os
import re
import shutil
import sys
import time
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from functools import partial
from pathlib import Path
from typing import Any
from unittest.mock import patch

PORT, FOLDER = int(sys.argv[1]), Path(sys.argv[2]).resolve()
_PRIVATE_PREFIXES = ("GEMINI", "GOOGLE", "CLOUDINARY", "GITHUB", "MONGO", "OLLAMA", "LLM")


def _forget_this_computer() -> None:
    """Before the settings are read: no key and no stored file, only the check's settings."""
    for name in [name for name in os.environ if name.startswith(_PRIVATE_PREFIXES)]:
        del os.environ[name]
    os.environ.update(
        CAREER_ARCHITECT_SETTINGS_FILE=str(FOLDER / "settings.env"),
        **dict.fromkeys(("TMPDIR", "TEMP", "TMP"), str(FOLDER)),
    )
    # Its documents, the photo and the signature are looked for in the folder it runs in.
    os.chdir(FOLDER)


_forget_this_computer()

from bson.objectid import ObjectId
from fastapi import FastAPI
from pymongo.errors import ServerSelectionTimeoutError

from src.agents.base import GeminiAgent
from src.api.app import create_app
from src.api.service import DocumentStudioService
from src.config import Config
from src.db.client import DatabaseClient
from src.desktop_backend import serve
from src.utils.cloudinary_client import CloudinaryClient, CloudinaryCredentials
from src.utils.company_research import CompanyResearchClient
from src.utils.gemini_research import GeminiCompanyResearcher
from src.utils.github_deploy import GitHubDeployClient
from src.utils.github_profile import GitHubProfileClient
from tests.app_check_answers import answer_to
from tests.app_check_employers import LISTS
from tests.app_check_github import ScriptedGitHub
from tests.app_check_google import InventedGoogle
from tests.app_check_internet import Internet, close_the_door, strays
from tests.app_check_storage import CLOUD, ScriptedStorage, pictures
from tests.app_check_website import WEBSITES, visits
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
# The same choice by a model that makes up a year, an address and what the person can do.
INVENTED_CHOICE = json.dumps(
    {
        "entries": [
            {**entry, "title": "A Made-up Title", "date": "1999", "url": "https://made-up.example"}
            for entry in json.loads(CHOICE)["entries"]
        ],
        "summary": "Engineer with 25 years of experience who leads 300 people at Made-up Corp.",
    }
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


class InventedDatabase:
    """The server of the settings file, as far as the diagnostics ask for it."""

    def __init__(self, internet: Internet, address: str, **_options: Any) -> None:
        self._internet = internet
        self.address = address
        self.admin = self

    def command(self, _name: str) -> dict[str, int]:
        """The answer to a ping."""
        if self._internet.is_offline:
            raise ServerSelectionTimeoutError(f"{self.address}: [Errno -3] Temporary failure")
        return {"ok": 1}

    def close(self) -> None:
        """Nothing is open."""


class ScriptedStage:
    """
    The same choice each time, and a page with the words of a letter's or a free plan. It asks
    the invented Google first, which has to accept the key and to have credit.
    """

    model_name = "scripted"
    provider = "scripted"
    invents_facts = False

    def __init__(self, provider: str | None = None, gemini_tier: str | None = None) -> None:
        del provider
        self._tier = gemini_tier

    def _ask(self, prompt: str) -> None:
        GeminiAgent(tier=self._tier).generate(prompt, self.model_name)

    def analyze_and_filter(
        self, job_description: str, *_args: Any, document_type: str, **_options: Any
    ) -> str:
        """Stage 1: the entries of a resume, or the plan of a letter."""
        self._ask(f"Write a {document_type}.\n{job_description}")
        if document_type != "resume":
            return LETTER_PLAN
        return INVENTED_CHOICE if self.invents_facts else CHOICE

    def translate_blueprint(self, prompt: str, **_options: Any) -> str:
        """The texts of the plan in another language, or those for the entries of another one."""
        self._ask(prompt)
        if "Its entries are chosen already" in prompt:
            return NEW_SUMMARY
        _, _, texts = prompt.partition("Texts to translate:\n")
        reasons = json.loads(texts)["reasons"] if texts else {}
        return json.dumps(
            {
                "summary": "Résumé.",
                "reasons": {ref: f"Traduit : {reason}" for ref, reason in reasons.items()},
            }
        )

    def generate_latex(self, filtered_content: str, *_args: Any, **_options: Any) -> str:
        """Stage 2."""
        self._ask(filtered_content)
        start = _PLAN_START_RE.search(filtered_content)
        plan = start.group() + filtered_content[start.end():] if start else filtered_content
        return LATEX.replace("PLAN", _MARKUP_RE.sub("", plan))

    def fix_latex(self, *_args: Any, broken_latex: str, **_options: Any) -> str:
        """A repair of the brace the check deletes."""
        return _DELETED_BRACE_RE.sub(r"\\begin{document}", broken_latex)

    def edit_letter(self, *_args: Any, **_options: Any) -> str:
        """The wording of a letter stays as it is."""
        return ""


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

    def __init__(self, internet: Internet) -> None:
        self._internet = internet
        self.searches = 0

    def generate_with_search(self, prompt: str, **_options: Any) -> tuple[str, tuple[str, ...]]:
        """What the model found; the encyclopedia answers about every other company."""
        time.sleep(self._internet.seconds_per_answer)
        self._internet.need_connection()
        if self.company not in prompt:
            raise LookupError("No page is about this company.")
        self.searches += 1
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
    """Every saved document and the last look for jobs are a day older."""
    for document in collections.resumes.docs + collections.coverLetters.docs:
        metadata = document["metadata"]
        saved = datetime.fromisoformat(metadata["generatedAt"])
        metadata["generatedAt"] = (saved - timedelta(days=1)).isoformat()
    for digest in collections.jobDigests.docs:
        look = digest["look"]
        look["day"] = (date.fromisoformat(look["day"]) - timedelta(days=1)).isoformat()
        for moment in ("startedAt", "finishedAt"):
            if look.get(moment):
                look[moment] -= timedelta(days=1)


@dataclass(frozen=True)
class InventedServices:
    """Everything outside the app that it talks to."""

    collections: FakeDB
    internet: Internet
    search: ScriptedSearch
    github: ScriptedGitHub
    google: InventedGoogle
    storage: ScriptedStorage
    # The app's own client for that storage: without credentials, none is set up.
    storage_client: CloudinaryClient

    def start(self) -> None:
        """All of it as each test finds it."""
        _fill(self.collections)
        self.github.start_over()
        self.google.start_over()
        self.storage.start_over()
        # The photo and the signature that a test uploaded.
        shutil.rmtree(FOLDER / Config.LATEX_ASSETS_DIR, ignore_errors=True)
        self.search.searches = 0
        visits.clear()
        strays.clear()
        self.set_conditions()

    def set_conditions(  # pylint: disable=too-many-arguments
        self, *, seconds: float = 0.0, offline: bool = False, storage_set_up: bool = False,
        github_refuses: bool = False, long_texts: bool = False, credit_ends_at: str = "",
        invents_facts: bool = False,
    ) -> None:
        """What is not as usual from now on."""
        self.internet.seconds_per_answer = seconds
        self.internet.is_offline = offline
        ScriptedStage.invents_facts = invents_facts
        self.github.refuses_updates = github_refuses
        self.google.credit_ends_at = credit_ends_at
        if long_texts:
            _tell_at_length(self.collections)
        self.storage_client.credentials = (
            CloudinaryCredentials(CLOUD, "key", "secret") if storage_set_up else None
        )


def _add_check_routes(app: FastAPI, services: InventedServices) -> None:
    """What only the check may ask: another start, conditions, and what arrived outside."""
    for name, answer in {
        "start": services.start,
        "a-day-later": lambda: _age(services.collections),
        "conditions": services.set_conditions,
        "github": services.github.state,
        "online": services.storage.state,
        "asked": lambda: services.google.asked,
        "pictures": pictures,
        "strays": lambda: strays,
        "visits": lambda: visits,
    }.items():
        app.add_api_route(f"/api/check/{name}", answer, methods=["GET"])


def main() -> None:
    """Serve the app until the check closes the input."""
    close_the_door()
    collections, storage_client = FakeDB(professionals=[]), CloudinaryClient()
    database = DatabaseClient(
        db=collections,
        cloudinary_cleanup=lambda address: (
            storage_client.is_configured() and storage_client.delete_document_by_url(address)
        ),
    )
    github, google, storage = ScriptedGitHub(), InventedGoogle(answer_to), ScriptedStorage()
    internet = Internet(
        {
            "api.github.com": github.answer,
            "generativelanguage.googleapis.com": google.answer,
            "api.cloudinary.com": storage.answer,
            "res.cloudinary.com": storage.answer,
            **{name: answer for name, (_, answer) in WEBSITES.items()},
        },
        addresses={name: address for name, (address, _) in WEBSITES.items()},
    )
    search: Any = ScriptedSearch(internet)
    services = InventedServices(
        collections, internet, search, github, google, storage, storage_client
    )
    services.start()
    app = create_app(
        DocumentStudioService(
            # Without its setting there is no database, and the app's own client says so.
            db_factory=lambda: database if Config.MONGODB_URI else DatabaseClient(),
            company_research_client=OfflineResearch(),
            gemini_research_client=GeminiCompanyResearcher(
                fallback_client=OfflineResearch(), agent_factory=lambda: search
            ),
            cloudinary_client=storage_client,
            github_deploy_client=GitHubDeployClient(
                token="scripted", repo="ada/website", workflow="deploy.yml", ref="main"
            ),
        ),
        github_client=GitHubProfileClient(token="scripted", username="ada"),
    )
    _add_check_routes(app, services)
    with (
        internet.is_the_only_one(),
        patch("src.utils.health_probes.MongoClient", partial(InventedDatabase, internet)),
        patch("src.api.service.ReasonerAgent", ScriptedStage),
        patch("src.api.service.CoderAgent", ScriptedStage),
        patch("src.api.digest_view.SOURCES", LISTS),
    ):
        serve(app, port=PORT)


if __name__ == "__main__":
    main()
