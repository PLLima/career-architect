"""
An invented database as the app stores it today, and the same one as versions up to v2.5.0
stored it, to see that the update turns one into the other.
"""

from __future__ import annotations

import contextlib
import copy
import datetime
import functools
import io
import json
import shutil
import tempfile
import unittest
from collections.abc import Callable, Mapping
from pathlib import Path
from typing import Any
from unittest.mock import MagicMock, patch

from bson.objectid import ObjectId

from scripts.database_update.copies import make_copy
from scripts.database_update.snapshot import Records, read_everything
from scripts.update_database import main
from src.api.app import create_app
from src.api.pipeline_helpers import persist_compiled_document
from src.api.schemas import SaveDocumentRequest
from src.api.service import DocumentStudioService
from src.db.client import DatabaseClient
from src.db.companies import CompanyProfile, store_company
from tests.fake_mongo import FakeDB
from tests.shared_fixtures import JsonStubAgent, LocalClient

_SINCE_2026 = {"timeline": {"startDate": "2026-01", "endDate": None}}
_ENTRIES: tuple[tuple[str, dict[str, Any]], ...] = (
    ("skills", {"category": "hard_skill", "subCategory": "Languages", "name": {"en": "Rust"}}),
    ("languages", {"language": {"en": "French"}, "level": {"en": "Fluent – C1"}}),
    ("focusAreas", {"title": {"en": "Compilers"}}),
    ("education", {"institution": {"en": "MIT"}, "degree": {"en": "BSc"}, **_SINCE_2026}),
    ("projects", {"name": {"en": "Weather Map"}, **_SINCE_2026}),
    ("projects", {"name": {"en": "Chess Engine"}, **_SINCE_2026}),
    ("experiences", {"company": {"en": "Acme"}, "title": {"en": "Engineer"}, **_SINCE_2026}),
    ("experiences", {"company": {"en": "Acme"}, "title": {"en": "Intern"}, **_SINCE_2026}),
    (
        "experiences",
        {"company": {"en": "R&D Labs"}, "title": {"en": "Tester", "fr": "Testeuse"}, **_SINCE_2026},
    ),
    (
        "volunteering",
        {"organization": {"en": "Code Club"}, "roleTitle": {"en": "Tutor"}, **_SINCE_2026},
    ),
    ("achievements", {"event": {"en": "Hackathon"}, "dateIssued": ["2026-05"]}),
    ("interests", {"title": {"en": "Chess"}}),
)
# The lists of the oldest resumes, by section.
_OLD_LISTS = {
    "education": "includedEducationIds",
    "projects": "includedProjectIds",
    "experiences": "includedExperienceIds",
    "volunteering": "includedVolunteeringIds",
    "achievements": "includedAchievementIds",
    "interests": "includedInterestIds",
}
ACME = r"\resumeExperience{Acme}{Paris}{Engineer}{Jan 2026 -- Present}"
PAGE = rf"""\documentclass{{article}}
\begin{{document}}
\section*{{Summary}} Builds engines at Globex.
\section*{{Education}}
\resumeExperience{{MIT}}{{Boston}}{{BSc}}{{2026}}
\section*{{Technical Projects}}
\resumeDatedLine{{\textbf{{Chess Engine}}}}{{2026}}
\begin{{itemize}} \item Beats the \textbf{{Weather Map}}. \end{{itemize}}
\section*{{Experience}}
{ACME}
\section*{{Achievements}}
\begin{{itemize}} \item \textbf{{Hackathon}}, 2026 \end{{itemize}}
\end{{document}}
"""
PLAN = """## Professional Summary
Builds engines.

## Education
### **MIT** | BSc

## Technical Projects
### **Chess Engine**

## Experience
### **Acme** | Engineer

## Achievements
- **Hackathon**"""


class Studio:
    """The app over a database in memory, for one invented person."""

    def __init__(self) -> None:
        self.owner = ObjectId()
        self.db = FakeDB(professionals=[{"_id": self.owner, "name": "Ada Lovelace"}])
        self.client = DatabaseClient(db=self.db)
        self.http = LocalClient(create_app(DocumentStudioService(db_factory=lambda: self.client)))
        core = {
            "name": "Ada Lovelace",
            "contact": {"email": "ada@example.com"},
            "metadata": {"defaultLanguage": "en", "websiteMaxProjects": 6},
        }
        self.ask("PUT", "/api/profile/core", core)
        for section, entry in _ENTRIES:
            self.ask("POST", f"/api/profile/sections/{section}", entry)
        rust = str(self.profile["skills"][0]["_id"])
        job = self.profile["experiences"][0]
        changed = {**_ENTRIES[6][1], "techStackRefs": [rust]}
        self.ask("PUT", f"/api/profile/sections/experiences/{job['_id']}", changed)

    def ask(self, method: str, path: str, content: Any) -> Any:
        """One request of the interface."""
        response = self.http.request(method, path, json=content)
        assert response.status_code == 200, response.text
        return response.json()

    @property
    def profile(self) -> dict[str, Any]:
        """The person, as stored."""
        return self.db.professionals.docs[0]

    def save(self, page: str = PAGE, plan: str = PLAN, **changes: Any) -> dict[str, Any]:
        """Save a finished document as the app does, and return its record."""
        position = {"company": "Globex", "role": "Developer", "country": "France"}
        document = {"blueprint": plan, "latex_code": page, "artifact_id": "a"}
        request = SaveDocumentRequest.model_validate({**document, **position, **changes})
        offline = MagicMock()
        offline.is_configured.return_value = False
        name = f"/tmp/{len(self.db.resumes.docs)}-{len(self.db.coverLetters.docs)}.pdf"
        persist_compiled_document(
            request, pdf_path=name, db_client=self.client, cloudinary=offline, github_deploy=offline
        )
        is_letter = request.document_type == "cover_letter"
        return (self.db.coverLetters if is_letter else self.db.resumes).docs[-1]


def _use_everything(studio: Studio) -> None:
    """Three applications, a resume of each type, a letter, a match and a known company."""
    fair = {"event_name": "Career Fair 2026"}
    studio.save(strategy="networking_resume", company="Initech", application=fair)
    studio.save(
        application={
            "description": "Build engines.\nPaid.",
            "company_research": "Globex makes engines.",
            "answers": [{"question": "Preferred Start Date", "answer": "July 2027"}],
        }
    )
    studio.save(document_type="cover_letter", plan="", page="Dear team,")
    studio.save(company="Umbrella")
    studio.save(strategy="master_cv")
    studio.save(strategy="generalist_online_resume")
    first, second = (f"/api/applications/{one['_id']}" for one in studio.db.applications.docs[:2])
    sent = {"stage": "documents", "state": "waiting", "date": "2026-12-01", "note": "By email."}
    for url, documents in ((first, ["resume"]), (second, ["resume", "cover_letter"])):
        step = {**sent, "channel": "email", "sent_documents": documents}
        studio.ask("POST", f"{url}/status", step)
    studio.ask("POST", f"{second}/status", {"stage": "assessment", "state": "to_do"})
    brief = {"requirements": ["Rust"], "tools": ["Git"]}
    posting = {
        "company": "Globex", "title": "Developer", "country": "France", "description": "Build.",
        "brief": brief,
    }  # fmt: skip
    studio.ask("PUT", f"{second}/posting", posting)
    lines = [
        {"line": 1, "verdict": "met", "refs": ["skill-1"], "note": "It is one of your skills."},
        {"line": 2, "verdict": "missing", "refs": [], "note": "You do not name it."},
    ]
    agent = JsonStubAgent({"lines": lines})
    with patch("src.utils.structured_llm.AgentFactory.create_agent", return_value=agent):
        studio.ask("POST", f"{second}/match", {"provider": "ollama"})
    store_company(studio.db, "Globex", "Developer", CompanyProfile("startup", summary="Engines."))


@functools.cache
def _made_by_the_app() -> FakeDB:
    # The app says each time that it reads the profile.
    with contextlib.redirect_stdout(io.StringIO()):
        studio = Studio()
        _use_everything(studio)
    # The moments that the database returns have no time zone and whole milliseconds.
    for collection in vars(studio.db).values():
        collection.docs = [_as_returned(record) for record in collection.docs]
    return studio.db


def todays_database() -> FakeDB:
    """An invented database as the app stores it today."""
    return copy.deepcopy(_made_by_the_app())


def _as_returned(value: Any) -> Any:
    if isinstance(value, datetime.datetime):
        return value.replace(tzinfo=None, microsecond=value.microsecond // 1000 * 1000)
    if isinstance(value, dict):
        return {name: _as_returned(item) for name, item in value.items()}
    return [_as_returned(item) for item in value] if isinstance(value, list) else value


def older_database() -> tuple[FakeDB, FakeDB]:
    """The database as versions up to v2.5.0 stored it, and what it has to become."""
    today = todays_database()
    for minute, record in enumerate([*today.resumes.docs, *today.coverLetters.docs]):
        record["metadata"]["generatedAt"] = f"2026-12-20T10:{minute:02}:00+00:00"
        # Nobody can know afterwards which About text a resume was written from.
        record.get("resumeChoice", {}).pop("about", None)
    for posting in today.jobPostings.docs:
        # Nor which text a standard form was written from.
        posting.pop("briefBasis", None)
    older = copy.deepcopy(today)
    postings = {posting["_id"]: posting for posting in older.jobPostings.docs}
    for application in older.applications.docs:
        history = application["statusHistory"]
        days = [step.get("date") for step in history if step["stage"] == "documents"]
        application |= {
            "status": {name: history[-1][name] for name in ("stage", "state")},
            "appliedAt": days[0] if days else None,
        }
        posting = postings[application["jobPostingId"]]
        posting |= {name: application.pop(name) for name in ("source", "eventName")}
        posting.setdefault("brief", None)
    for record in [*older.resumes.docs, *older.coverLetters.docs]:
        moment = datetime.datetime.fromisoformat(record["metadata"]["generatedAt"])
        record["metadata"]["generatedAt"] = moment.replace(tzinfo=None)
        if choice := record.pop("resumeChoice", None):
            record["contentRefs"] = {
                name: [ObjectId(one["id"]) for one in choice["entries"] if section in one.values()]
                for section, name in _OLD_LISTS.items()
            }
    # The oldest one has no list, only its plan and its page.
    del older.resumes.docs[0]["contentRefs"]
    older.resumes.docs[0]["metadata"]["templateUsed"] = "french_in-person_2026"
    older.resumes.docs[1]["professionalId"] = str(older.resumes.docs[1]["professionalId"])
    [profile] = older.professionals.docs
    job = profile["experiences"][0]
    job["techStackRefs"] = [ObjectId(one) for one in job["techStackRefs"]]
    profile["education"][0]["timeline"]["courseworkEndDate"] = None
    return older, today


def stored(database: Any) -> Records:
    """Everything that a database holds."""
    return {name: found for name, found in read_everything(database).items() if found}


def folder_for(test: unittest.TestCase) -> Path:
    """An empty folder that is gone after a test."""
    folder = tempfile.mkdtemp()
    test.addCleanup(shutil.rmtree, folder)
    return Path(folder)


class Command:
    """The command, asked to do something to a database in memory, with files of its own."""

    def __init__(self, database: Any, folder: str | Path) -> None:
        self.database = database
        self.folder = Path(folder)
        self.out = ""
        self.err = ""

    def __call__(self, *options: str | Path) -> int:
        """Runs it, and keeps what it said."""
        out, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            code = main(
                [str(one) for one in options],
                open_database=lambda: contextlib.nullcontext(self.database),
            )
        self.out, self.err = out.getvalue(), err.getvalue()
        return code

    def copy(self) -> Path:
        """A new copy of the database as it is."""
        folder = Path(tempfile.mkdtemp(dir=self.folder)) / "copy"
        make_copy(self.database, folder)
        return folder

    def write(self, *options: str | Path) -> int:
        """Converts the database, with a copy made right before."""
        return self("--write", "--copy", self.copy(), *options)

    def questions(self) -> dict[str, dict[str, Any]]:
        """The questions that are open, by ID."""
        path = Path(tempfile.mkdtemp(dir=self.folder)) / "questions.json"
        code = self("--questions", path)
        assert code == 0, self.err
        if not path.exists():
            return {}
        asked = json.loads(path.read_text(encoding="utf-8"))["questions"]
        return {question["id"]: question for question in asked}

    def answers(self, given: Mapping[str, Any]) -> Path:
        """A file with answers, as somebody fills it in."""
        path = Path(tempfile.mkdtemp(dir=self.folder)) / "answers.json"
        asked = [{"id": name, "answer": answer} for name, answer in given.items()]
        path.write_text(json.dumps({"how": "", "questions": asked}), encoding="utf-8")
        return path


@contextlib.contextmanager
def before_each_write(database: FakeDB, happens: Callable[[int], None]) -> Any:
    """Something happens right before a write, which gets the number of those before it."""
    count = 0
    with contextlib.ExitStack() as stack:
        for collection in vars(database).values():
            write = collection.update_one

            def update_one(
                filt: Any, update: Any, write: Callable[[Any, Any], Any] = write
            ) -> Any:
                nonlocal count
                happens(count)
                count += 1
                return write(filt, update)

            stack.enter_context(patch.object(collection, "update_one", update_one))
        yield
