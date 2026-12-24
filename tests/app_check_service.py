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

from bson.objectid import ObjectId

from src.agents.base import BaseAgent
from src.api.app import create_app
from src.api.service import DocumentStudioService
from src.db.client import DatabaseClient
from src.desktop_backend import serve
from src.utils.company_research import CompanyResearchClient
from src.utils.english_texts import BRIEF_PARTS
from tests.fake_mongo import FakeDB
from tests.shared_fixtures import trilingual_profile

PLAN = """## Professional Summary
Computer engineer who builds simulators.

## Education
### **Analytical Engine Institute**

## Skills
Python, C++
"""
LATEX = r"""\documentclass[10pt,a4paper]{article}
\usepackage[T1]{fontenc}
\usepackage{lmodern}
\begin{document}
\textbf{Ada Lovelace} --- A document of the automatic check.
\end{document}
"""
# What the model "translates": the texts that the check types in French.
TRANSLATIONS = {
    "Rappeler Grace au sujet de la date du stage.": "Call Grace about the date of the internship.",
}
BRIEF = {
    "summary": ["A six-month internship on engine simulators."],
    "responsibilities": ["Write simulators in Python."],
    "requirements": ["A master's degree in progress."],
    "tools": ["Python", "C++"],
    "conditions": ["Toulouse, 1500 euros a month."],
    "process": ["Reference TEST-4711."],
    # No posting says this, so the service has to leave it out.
    "other": ["A bonus of 9999 euros."],
}


_NAMED_TEXT_RE = re.compile(r"<([\w.-]+)>\n(.*?)\n</\1>", re.DOTALL)


class ScriptedAgent(BaseAgent):
    """Answers a request for English texts, the only one that is not a stage of a document."""

    def generate(  # pylint: disable=too-many-arguments
        self,
        prompt: str,
        model_name: str,
        *,
        think: bool | None = None,
        thinking_level: str | None = None,
        keep_alive: float | str | None = None,
        images: Sequence[str | bytes] | None = None,
    ) -> str:
        listed = prompt.partition("OTHER TEXTS")[2]
        texts = dict(_NAMED_TEXT_RE.findall(listed))
        answer: dict[str, Any] = {
            "texts": {name: TRANSLATIONS.get(text, text) for name, text in texts.items()}
        }
        if "<posting>" in prompt:
            answer["brief"] = {part: BRIEF.get(part, []) for part in BRIEF_PARTS}
        return json.dumps(answer)


class ScriptedStage:
    """Both stages of a document: the same plan and the same page for each."""

    model_name = "scripted"

    def analyze_and_filter(self, *_args: Any, **_options: Any) -> str:
        """Stage 1."""
        return PLAN

    def translate_blueprint(self, *_args: Any, **_options: Any) -> str:
        """The texts of the plan in another language."""
        return json.dumps({"summary": "Résumé.", "reasons": {}})

    def generate_latex(self, *_args: Any, **_options: Any) -> str:
        """Stage 2."""
        return LATEX

    def fix_latex(self, *_args: Any, **_options: Any) -> str:
        """A repair."""
        return LATEX

    def edit_letter(self, *_args: Any, **_options: Any) -> str:
        """The wording of a letter stays as it is."""
        return LATEX


class OfflineResearch(CompanyResearchClient):
    """Says the same about every company, without the network."""

    def _get_response(self, url: str, accept: str) -> None:
        return None

    def fetch_company_context(self, company: str, country: str = "") -> tuple[str, list[str]]:
        """What an encyclopedia would say."""
        return f"{company} builds mobile robots for warehouses.", ["https://example.com"]


def _fill(collections: FakeDB) -> None:
    """The database as each test finds it: the invented profile, and nothing else."""
    profile = {**trilingual_profile(), "_id": ObjectId()}
    for collection, documents in vars(FakeDB(professionals=[profile])).items():
        getattr(collections, collection).docs = documents.docs


def _age(collections: FakeDB) -> None:
    """Every saved document is a day older, so that days can be told apart."""
    for document in collections.resumes.docs + collections.coverLetters.docs:
        metadata = document["metadata"]
        saved = datetime.fromisoformat(metadata["generatedAt"])
        metadata["generatedAt"] = (saved - timedelta(days=1)).isoformat()


def main() -> None:
    """Serve the app until the check closes the input."""
    collections = FakeDB(professionals=[])
    _fill(collections)
    database = DatabaseClient(db=collections)
    stage: Any = ScriptedStage()
    service = DocumentStudioService(
        db_factory=lambda: database,
        reasoner_factory=lambda: stage,
        coder_factory=lambda: stage,
        company_research_client=OfflineResearch(),
    )
    app = create_app(service)
    app.add_api_route("/api/check/start", lambda: _fill(collections), methods=["GET"])
    app.add_api_route("/api/check/a-day-later", lambda: _age(collections), methods=["GET"])
    with (
        patch("src.agents.base.AgentFactory.create_agent", return_value=ScriptedAgent()),
        patch("src.api.pipeline_helpers.run_health_probes", return_value=[]),
    ):
        serve(app, port=PORT)


if __name__ == "__main__":
    main()
