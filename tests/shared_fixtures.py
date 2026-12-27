"""
Shared, deterministic sample data reused across Python test modules.

Centralizing these builders keeps fixture data consistent between suites and
prevents pylint `R0801 duplicate-code` violations from copy-pasted test data.
"""

from __future__ import annotations

import json
from collections.abc import Sequence
from pathlib import Path
from typing import Any

import httpx
from fastapi import FastAPI
from fastapi.testclient import TestClient

from src.agents.base import BaseAgent


def paris_trilingual_location() -> dict[str, str]:
    """Return the canonical trilingual Paris-area `location` LocalizedString."""
    return {
        "en": "Paris Area, France",
        "fr": "Région parisienne, France",
        "pt-br": "Região de Paris, França",
    }


def python_skill(
    skill_id: Any,
    *,
    category: str = "hard_skill",
    display_order: int = 1,
) -> dict[str, Any]:
    """Return an embedded `skills` item for Python with the given `_id`."""
    return {
        "_id": skill_id,
        "category": category,
        "subCategory": "Languages",
        "name": {"en": "Python", "fr": "Python", "pt-br": "Python"},
        "proficiencyLevel": 5,
        "metadata": {"displayOrder": display_order},
    }


def smallest_entry(section: str) -> dict[str, Any]:
    """Only what an entry of the section cannot be saved without."""
    timeline = {"timeline": {"startDate": "2026-01"}}
    entries: dict[str, dict[str, Any]] = {
        "focusAreas": {"title": {"en": "Compilers"}},
        "skills": {
            "category": "hard_skill", "subCategory": "Languages", "name": {"en": "Rust"}
        },
        "languages": {"language": {"en": "French"}, "level": {"en": "Fluent – C1"}},
        "experiences": {"title": {"en": "Engineer"}, "company": {"en": "Acme"}, **timeline},
        "education": {"institution": {"en": "MIT"}, "degree": {"en": "BSc"}, **timeline},
        "projects": {"name": {"en": "Engine"}, **timeline},
        "volunteering": {
            "roleTitle": {"en": "Tutor"}, "organization": {"en": "Code Club"}, **timeline
        },
        "achievements": {"event": {"en": "Hackathon"}, "dateIssued": ["2026-01"]},
        "interests": {"title": {"en": "Chess"}},
    }
    return entries[section]


def double_degree_timeline() -> dict[str, str]:
    """Return an ongoing double-degree `education.timeline` with coursework end."""
    return {
        "startDate": "2025-09",
        "courseworkEndDate": "2027-06",
        "endDate": "2028-12",
    }


def trilingual_profile() -> dict[str, Any]:
    """Return a fictional career profile with entries in every section."""
    return {
        "_id": "6a997dee4142bcbd49a90bc4",
        "name": "Ada Lovelace",
        "contact": {
            "email": "ada@example.com",
            "phone": "+33 6 12 34 56 78",
            "website": "ada.dev",
            "linkedin": "linkedin.com/in/ada-lovelace",
            "github": "github.com/ada",
        },
        "location": paris_trilingual_location(),
        "metadata": {
            "profilePicturePath": "ProfilePhoto.jpg",
            "defaultLanguage": "en",
            "resumeMaxPages": 1,
        },
        "i18n_strings": {
            "about": {
                "en": "*Computer Engineering* student building **calibrated** ML & C# systems.",
                "fr": "Étudiante en *ingénierie informatique* : systèmes **C++** et ML.",
                "pt-br": "Estudante de *Engenharia de Computação* com foco em **C++** e ML.",
            }
        },
        "skills": [
            {
                "_id": "sk-1",
                "category": "hard_skill",
                "subCategory": "Languages",
                "name": {"en": "C#", "fr": "C#", "pt-br": "C#"},
            },
            {
                "_id": "sk-2",
                "category": "hard_skill",
                "subCategory": "Languages",
                "name": {"en": "Python", "fr": "Python", "pt-br": "Python"},
            },
            {
                "_id": "sk-3",
                "category": "hard_skill",
                "subCategory": "Frameworks & Libraries",
                "name": {"en": "React", "fr": "React", "pt-br": "React"},
            },
            {
                "_id": "sk-4",
                "category": "soft_skill",
                "subCategory": "Soft Skills",
                "name": {
                    "en": "Leadership",
                    "fr": "Leadership",
                    "pt-br": "Liderança",
                },
            },
        ],
        "languages": [
            {
                "_id": "l-1",
                "language": {"en": "French", "fr": "Français", "pt-br": "Francês"},
                "level": {
                    "en": "Fluent – C1",
                    "fr": "Courant – C1",
                    "pt-br": "Fluente – C1",
                },
            },
            {
                "_id": "l-2",
                "language": {"en": "English", "fr": "Anglais", "pt-br": "Inglês"},
                "level": {
                    "en": "Native",
                    "fr": "Langue maternelle",
                    "pt-br": "Nativo",
                },
            },
        ],
        "education": [
            {
                "_id": "edu-cs",
                "institutionUrl": "https://centralesupelec.fr",
                "timeline": double_degree_timeline(),
                "metadata": {"ongoing": True, "type": "degree"},
                "institution": {
                    "en": "CentraleSupélec",
                    "fr": "CentraleSupélec",
                    "pt-br": "CentraleSupélec",
                },
                "degree": {
                    "en": "Master of Engineering",
                    "fr": "Diplôme d'Ingénieur",
                    "pt-br": "Mestrado em Engenharia",
                },
                "country": {"en": "France", "fr": "France", "pt-br": "França"},
                "resumeDescription": {
                    "en": "Awarded *BRAFITEC* scholarship (100% merit).",
                    "fr": "Lauréate *BRAFITEC* : sélection nationale.",
                    "pt-br": "Bolsista *BRAFITEC* (100% mérito).",
                },
                "highlights": {
                    "en": ["Ranked 2nd out of 26 candidates."],
                    "fr": ["Classée 2e sur 26 candidats."],
                    "pt-br": ["2º lugar entre 26 candidatos."],
                },
                "detailedDescription": {
                    "en": ["Coursework in Machine Learning & Distributed Systems."],
                    "fr": ["Cours en apprentissage automatique et systèmes distribués."],
                    "pt-br": ["Disciplinas em Aprendizado de Máquina e Sistemas Distribuídos."],
                },
            },
            {
                "_id": "edu-old",
                "institutionUrl": "",
                "timeline": {"startDate": "2021-01", "endDate": "2022-06"},
                "metadata": {"ongoing": False, "type": "language_course"},
                "institution": {"en": "Alliance Française"},
                "degree": {"en": "French B2 Diploma"},
                "country": {"en": "Brazil"},
                "briefDescription": {"en": "Completed intensive C1 preparation."},
            },
        ],
        "projects": [
            {
                "_id": "proj-1",
                "url": "https://github.com/ada/corrosion",
                "timeline": {"startDate": "2026-06", "endDate": "2026-06"},
                "metadata": {"priorityScore": 10},
                "name": {"en": "Aircraft Corrosion Risk Model"},
                "briefDescription": {"en": "Calibrated risk model."},
                "detailedDescription": {
                    "en": [
                        "Built *XGBoost* risk pipeline achieving *0.18266* Brier score.",
                        "Prevented data leakage across 100% of temporal folds.",
                    ],
                    "fr": [
                        "Conception d'un pipeline *XGBoost* : score Brier *0,18266*.",
                    ],
                    "pt-br": [
                        "Desenvolvi pipeline *XGBoost* atingindo Brier score *0,18266*.",
                    ],
                },
            },
            {
                "_id": "proj-2",
                "url": "https://github.com/ada/energy",
                "timeline": {"startDate": "2025-11", "endDate": "2026-01"},
                "metadata": {"priorityScore": 8},
                "name": {"en": "UK Energy Forecasting"},
                "briefDescription": {"en": "Forecasting across 4,000+ rows."},
                "detailedDescription": {
                    "en": ["Evaluated *12+ models* with 0.0082 validation RMSE."]
                },
            },
        ],
        "experiences": [
            {
                "_id": "exp-1",
                "companyUrl": "https://acme.test",
                "timeline": {"startDate": "2024-01", "endDate": None},
                "company": {"en": "Acme Systems"},
                "title": {"en": "Software Engineer"},
                "location": {"en": "Paris, France"},
                "detailedDescription": {
                    "en": ["Architected *Next.js* portal serving 120+ cases."]
                },
            }
        ],
        "volunteering": [
            {
                "_id": "vol-1",
                "organizationUrl": "https://outreach.test",
                "timeline": {"startDate": "2026-09", "endDate": "2026-10"},
                "organization": {"en": "Student Outreach"},
                "roleTitle": {"en": "Team Coordinator"},
                "location": {"en": "Paris"},
                "detailedDescription": {"en": ["Coordinated 6 nocturnal patrols."]},
            }
        ],
        "achievements": [
            {
                "_id": "ach-1",
                "link": "https://brafitec.test",
                "dateIssued": ["2025-09", "2026-06"],
                "event": {"en": "BRAFITEC Excellence Scholarship"},
                "awardOrRole": {"en": "Top 100 Nationwide"},
                "issuer": {"en": "CAPES & CDEFI"},
            },
            {
                "_id": "ach-2",
                "link": "",
                "dateIssued": ["2026-06"],
                "event": {"en": "Airbus & IBM Hackathon"},
                "awardOrRole": {"en": "Top 10 Finalist"},
                "issuer": {"en": "Airbus & IBM"},
            },
        ],
        "interests": [
            {
                "_id": "int-1",
                "title": {"en": "Chess", "fr": "Échecs", "pt-br": "Xadrez"},
                "description": {
                    "en": "Tournament tactics",
                    "fr": "Tactique de tournoi",
                    "pt-br": "Tática de torneio",
                },
            }
        ],
    }


def degree_under_way() -> dict[str, Any]:
    """
    The one entry of someone without any work yet: a model still lays such a resume out,
    because its plan has no project and no experience.
    """
    return {
        "institution": {"en": "CentraleSupélec"},
        "degree": {"en": "Master of Engineering", "fr": "Diplôme d'Ingénieur"},
        "metadata": {"ongoing": True, "type": "degree"},
        "timeline": {"courseworkEndDate": "2027-06", "endDate": "2028-12"},
    }


def rich_profile() -> dict[str, Any]:
    """
    A career of a realistic size, translated in full: sections that compete for one page,
    bullets of a real length and characters that LaTeX does not print by itself.
    """
    text = Path(__file__).with_name("rich_profile.json").read_text(encoding="utf-8")
    profile: dict[str, Any] = json.loads(text)
    return profile


def choice_answer(reasons: dict[str, str], summary: str, *, targets: Sequence[str] = ()) -> str:
    """What a model answers for a one-page resume: its entries by `ref`, and the summary."""
    entries = [
        {"ref": ref, "why": reason, **({"target": True} if ref in targets else {})}
        for ref, reason in reasons.items()
    ]
    return json.dumps({"entries": entries, "summary": summary}, ensure_ascii=False)


def matched_profile() -> dict[str, Any]:
    """The profile with an active focus area and one that is switched off."""
    return {
        **trilingual_profile(),
        "focusAreas": [
            {
                "_id": "f-1",
                "title": {"en": "Compilers"},
                "description": {"en": "Making programs run *faster*."},
                "metadata": {"displayOrder": 1, "isActive": True},
            },
            {"_id": "f-2", "title": {"en": "Sales"}, "metadata": {"isActive": False}},
        ],
    }


def cloudinary_folder_response(resources: list[Any]) -> httpx.Response:
    """
    Return a mocked Cloudinary Admin API `resources/by_asset_folder` payload.

    `resources` is typed loosely so tests can inject malformed entries.
    """
    return httpx.Response(200, json={"resources": resources})


def sse_events(raw_body: str) -> list[tuple[str, dict[str, Any]]]:
    """The name and content of each event that a run sent, in their order."""
    parts = (block.partition("\ndata: ") for block in raw_body.split("\n\n"))
    return [
        (name.removeprefix("event: "), json.loads(data))
        for name, _, data in parts
        if name.startswith("event: ")
    ]


class LocalClient(TestClient):
    """Calls the API at the address the app uses: other hosts are refused."""

    def __init__(self, app: FastAPI, **kwargs: Any) -> None:
        super().__init__(app, base_url="http://127.0.0.1:8000", **kwargs)


class StubAgent(BaseAgent):
    """An LLM agent that records each call and answers with a fixed response."""

    def __init__(self, response: str) -> None:
        self.response = response
        self.calls: list[dict[str, Any]] = []

    def generate(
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
        self.calls.append(
            {
                "prompt": prompt,
                "model_name": model_name,
                "think": think,
                "thinking_level": thinking_level,
                "keep_alive": keep_alive,
                "images": images,
                "json_answer": json_answer,
            }
        )
        return self.response


class JsonStubAgent(StubAgent):
    """A stub agent whose fixed answer is a JSON object."""

    def __init__(self, answer: dict[str, Any]) -> None:
        super().__init__(json.dumps(answer))

    @property
    def prompt(self) -> str:
        """The last prompt it was sent."""
        return str(self.calls[-1]["prompt"])
