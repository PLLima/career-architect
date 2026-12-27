"""
What the scripted model of `npm run check:app` answers: for each kind of request the same
invented texts, so that a test knows what has to be on the screen.
"""

from __future__ import annotations

import json
import re
from typing import Any

from src.utils.english_texts import BRIEF_PARTS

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
# How the lines of that posting compare: the verdict, what proves it, and why.
COMPARED = {
    "A master's degree in progress.": (
        "met", "edu-1", "You are studying for one at CentraleSupélec."
    ),
    "Write simulators in Python.": ("met", "focus-1", "Simulation is one of your focus areas."),
    "Toulouse, 1500 euros a month.": ("missing", "place", "You live near Paris."),
}  # fmt: skip
_POSTING_LINE_RE = re.compile(r"^(\d+)\. (.+)$", re.MULTILINE)
_NAMED_TEXT_RE = re.compile(r"<([\w.-]+)>\n(.*?)\n</\1>", re.DOTALL)

SCREENSHOT = {
    "content_type": "job_posting",
    "job_description": (
        "Software Engineering Intern, Example Robotics, Paris, France. Internship of 6 months "
        "with a flexible start date. You will build simulation tools in Python and C++."
    ),
    "role": "Software Engineering Intern",
    "company": "Example Robotics",
    "country": "France",
}
REPOSITORY = {
    "name": "rocket-engine-simulator",
    "description": "Rocket engine simulator (Python) for students.",
    "topics": ["simulation", "python"],
    # Not one of the repository's own links, so the service has to leave it out.
    "homepage": "https://invented.example",
    "reasons": {"description": "It says what the project is and for whom."},
}


def _in_all(en: str, fr: str = "", pt: str = "") -> dict[str, str]:
    return {"en": en, "fr": fr or en, "pt-br": pt or en}


INTRO = {
    "headline": _in_all(
        "Engineer @ CentraleSupélec | Simulation | Python",
        "Ingénieure @ CentraleSupélec | Simulation | Python",
        "Engenheira @ CentraleSupélec | Simulação | Python",
    ),
    "intro": _in_all(
        "I build simulators that engineers trust.",
        "Je conçois des simulateurs fiables.",
        "Eu construo simuladores confiáveis.",
    ),
    "projects": [
        {
            "title": _in_all("Risk Model", "Modèle de risque", "Modelo de risco"),
            "text": _in_all("A calibrated model.", "Un modèle calibré.", "Um modelo calibrado."),
        }
    ],
    "experience": [],
    "tech_stack": [["Python", "C#"]],
    "availability": _in_all(""),
}
PROJECT = {
    "context": _in_all("A course on risk.", "Un cours sur le risque.", "Um curso sobre risco."),
    "actions": _in_all("We built a model.", "Nous avons conçu un modèle.", "Criamos um modelo."),
    "results": _in_all("It is calibrated.", "Il est calibré.", "Ele é calibrado."),
}
AWARD = {"description": _in_all("A place among the finalists.")}
POST_TEXT = {
    "hook": "🚀 A small team, one working model.",
    "story": "We built a calibrated model together.",
    "highlights": [{"emoji": "⚙️", "text": "A *calibrated* pipeline."}],
    "thanks": "",
}
POST = {
    "languages": {locale: POST_TEXT for locale in ("en", "fr", "pt-br")},
    "hashtags": ["Simulation", "Python"],
}


def _project(name: str, **values: Any) -> dict[str, Any]:
    return {
        "url": "",
        "timeline": {"startDate": "2025-09", "endDate": "2025-12"},
        "metadata": {"showOnWebsite": False, "priorityScore": 50},
        "name": _in_all(name),
        "briefDescription": _in_all(
            "A simulator of a small rocket.",
            "Un simulateur de petite fusée.",
            "Um simulador de um pequeno foguete.",
        ),
        "detailedDescription": {
            "en": ["Simulated a launch in *Python*."],
            "fr": ["Simulation d'un lancement en *Python*."],
            "pt-br": ["Simulei um lançamento em *Python*."],
        },
        "techStackRefs": ["sk-2"],
        **values,
    }


def _skill(name: str) -> dict[str, Any]:
    return {
        "category": "hard_skill",
        "subCategory": "Tools & Environments",
        "name": _in_all(name),
        "proficiencyLevel": None,
    }


def _entry(section: str, item: dict[str, Any] | None = None, **values: Any) -> dict[str, Any]:
    return {
        "action": "create",
        "item_id": None,
        "implied": False,
        "section": section,
        "item": item,
        "matched_skill_ids": ["sk-2"] if section == "projects" else [],
        "suggested_new_skills": [],
        "rationale": "The notes describe it.",
        "star_gaps": [],
        **values,
    }


_AWARD_ENTRY = {
    "link": "",
    "dateIssued": ["2025-12"],
    "metadata": {"showOnWebsite": False, "outcome": "result"},
    "event": _in_all("TEST Rocket Contest"),
    "eventType": _in_all("Contest", "Concours", "Concurso"),
    "awardOrRole": _in_all("1st Prize", "1er prix", "1º prêmio"),
    "issuer": _in_all("Example Robotics"),
}
# What each kind of notes becomes: the first of these words that they have decides.
_INTAKE: tuple[tuple[str, str, list[dict[str, Any]]], ...] = (
    (
        "up to date",
        "Your projects match the rest of your profile, so nothing needs to change.",
        [],
    ),
    (
        "change the end date",
        "I changed the end of the project.",
        [
            _entry(
                "projects",
                {"timeline": {"startDate": "2025-11", "endDate": "2026-03"}},
                action="update",
                item_id="proj-2",
            )
        ],
    ),
    (
        "delete my interest",
        "This deletes your interest in chess.",
        [_entry("interests", action="delete", item_id="int-1")],
    ),
    (
        "shorter tagline",
        "I made the tagline shorter.",
        [
            _entry(
                "profileCore",
                {
                    "tagline": _in_all(
                        "TEST simulator engineer",
                        "TEST ingénieure en simulation",
                        "TEST engenheira de simulação",
                    )
                },
                action="update",
            )
        ],
    ),
    (
        "won a prize",
        "I drafted the project and its prize.",
        [
            _entry("projects", _project("TEST Rocket Simulator")),
            _entry("achievements", _AWARD_ENTRY, implied=True),
        ],
    ),
    (
        "two projects",
        "I drafted both projects.",
        [
            _entry("projects", _project("TEST Rocket Simulator")),
            _entry("projects", _project("TEST Glider")),
        ],
    ),
    (
        "example.com/rocket",
        "I drafted the project with its link.",
        [_entry("projects", _project("TEST Rocket Simulator", url="example.com/rocket"))],
    ),
    (
        # The text of the page behind a link.
        "A small team of students simulated a launch",
        "I drafted the project of the page.",
        [_entry("projects", _project("TEST Rocket Simulator", url="pages.invalid/rocket"))],
    ),
    (
        "link of its repository",
        "I drafted the project.",
        [
            _entry(
                "projects",
                # Nothing in the notes says this address.
                _project("TEST Rocket Simulator", url="https://github.com/ada/made-up"),
            )
        ],
    ),
    (
        "in 2025 I built",
        "I drafted the project.",
        [
            _entry(
                "projects",
                _project("TEST Rocket Simulator", timeline={"startDate": "2025", "endDate": ""}),
            )
        ],
    ),
    (
        "",
        "I drafted one project.",
        [
            _entry(
                "projects",
                _project("TEST Rocket Simulator"),
                suggested_new_skills=[_skill("TEST Simulink"), _skill("TEST Ansys")],
                star_gaps=["How exact was the simulation?"],
            )
        ],
    ),
)
# The first words of each request that always gets the same answer.
_FIXED: tuple[tuple[str, Any], ...] = (
    ("Return ONLY a valid JSON object with these exact string keys", SCREENSHOT),
    ("You improve how a GitHub repository", REPOSITORY),
    ("You write the headline and the About section", INTRO),
    ("You describe one project", PROJECT),
    ("You describe one honor or award", AWARD),
    ("You write a LinkedIn announcement post", POST),
)


def _drafts(notes: str) -> dict[str, Any]:
    answer, entries = next(
        (answer, entries) for words, answer, entries in _INTAKE if words in notes
    )
    return {"answer": answer, "entries": entries}


def _english_texts(prompt: str) -> dict[str, Any]:
    listed = prompt.partition("OTHER TEXTS")[2]
    texts = dict(_NAMED_TEXT_RE.findall(listed))
    answer: dict[str, Any] = {
        "texts": {name: TRANSLATIONS.get(text, text) for name, text in texts.items()}
    }
    if "<posting>" in prompt:
        answer["brief"] = {part: BRIEF.get(part, []) for part in BRIEF_PARTS}
    return answer


def _match(prompt: str) -> dict[str, Any]:
    listed = prompt.partition("<posting_lines>")[2]
    lines = []
    for number, text in _POSTING_LINE_RE.findall(listed):
        verdict, ref, note = COMPARED.get(text, ("missing", "", ""))
        lines.append({"line": int(number), "verdict": verdict, "refs": [ref], "note": note})
    return {"lines": lines}


def answer_to(prompt: str) -> str:
    """The scripted answer to a request that is not a stage of a document."""
    asked = next((answer for words, answer in _FIXED if words in prompt), None)
    if asked is None and "Career Intake assistant" in prompt:
        asked = _drafts(prompt.partition("CANDIDATE INPUT:\n")[2])
    if asked is None and "You compare a job posting" in prompt:
        asked = _match(prompt)
    return json.dumps(asked if asked is not None else _english_texts(prompt))
