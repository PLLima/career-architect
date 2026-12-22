"""
Tests for the skills of one-page resumes: only what the shown entries prove.
"""

from __future__ import annotations

import json
import unittest
from dataclasses import replace
from typing import Any
from unittest.mock import MagicMock

from src.api.blueprint_stage import BlueprintJob, write_blueprint
from src.utils.blueprint_composer import summary_of, with_listed_skills
from src.utils.data_sanitizer import (
    compact_professional_data_for_llm,
    sanitize_professional_data,
)
from src.utils.latex_renderer import (
    ResumeSelectionPayload,
    render_deterministic_master_cv,
    render_resume_from_selection,
)
from src.utils.pii_shield import PIIShield
from src.utils.shared_selection import SharedSelection, with_entry_refs
from src.utils.shown_skills import keep_skills, proven_skill_ids
from tests.shared_fixtures import trilingual_profile

GENERALIST = "generalist_online_resume"


def _skill(skill_id: str, name: str, category: str = "hard_skill") -> dict[str, Any]:
    return {
        "_id": skill_id,
        "category": category,
        "subCategory": "Languages",
        "name": {"en": name, "fr": name, "pt-br": name},
    }


def _profile() -> dict[str, Any]:
    """The fictional profile, with linked skills and two that no shown entry proves."""
    profile = trilingual_profile()
    profile["skills"] += [_skill("sk-5", "React & Next.js"), _skill("sk-6", "Java")]
    profile["projects"][0]["techStackRefs"] = ["sk-1"]
    profile["projects"][1]["techStackRefs"] = ["sk-2", "sk-4"]
    return profile


def _blueprint(skills_title: str) -> str:
    return (
        "## Summary\nEngineer.\n\n"
        f"## {skills_title}\n### Core\n- **Languages:** C#, Java, Python, React\n"
        "**Spoken Languages**\n- English\n\n"
        "## Projects\n### UK Energy Forecasting\n- Java is not mentioned in the database.\n"
        "<!-- selection: proj-2, exp-1 -->"
    )


def _job(
    language: str, strategy: str = GENERALIST, *, title: str = "", asked_for: str = ""
) -> BlueprintJob:
    sanitized = sanitize_professional_data(_profile(), strategy, target_language=language)
    reasoner = MagicMock()
    reasoner.analyze_and_filter.return_value = _blueprint(title or "Technical & Language Skills")
    reasoner.translate_blueprint.return_value = json.dumps({"summary": "Ingénieure."})
    return BlueprintJob(
        reasoner=reasoner,
        shield=PIIShield(),
        job_description="Context",
        candidate=compact_professional_data_for_llm(with_entry_refs(sanitized), strategy),
        sanitized=sanitized,
        strategy=strategy,
        document_type="resume",
        language=language,
        asked_for=asked_for,
    )


class TestProvenSkills(unittest.TestCase):
    """Which stored skills an entry proves."""

    def _proven(self, text: str, name: str, **entry: Any) -> bool:
        shown = {"briefDescription": {"en": text}, **entry}
        return bool(proven_skill_ids([shown], [_skill("x", name)]))

    def test_linked_skills_are_proven(self) -> None:
        """A link counts as an id or as an embedded skill; soft skills never do."""
        skills = [_skill("a", "Java"), _skill("b", "SQL"), _skill("c", "Empathy", "soft_skill")]
        entry = {"techStackRefs": ["a", {"_id": "b"}, "c", "gone"]}
        self.assertEqual(proven_skill_ids([entry], skills), {"a", "b"})

    def test_skills_named_in_the_texts_are_proven(self) -> None:
        """Any part of a compound name counts, in any case, but only as whole words."""
        self.assertTrue(self._proven("Built a *Next.js* portal.", "React & Next.js"))
        self.assertTrue(self._proven("Typed with typescript.", "JavaScript/TypeScript"))
        self.assertTrue(self._proven("Deployed on GCP.", "Google Cloud Platform (GCP)"))
        self.assertTrue(self._proven("Tested with formal\nverification.", "Formal Verification"))
        self.assertTrue(self._proven("Drivers in C, tested.", "C"))
        self.assertTrue(self._proven("Drivers in C/C++.", "C"))
        self.assertTrue(self._proven("Modèle d'apprentissage.", "Modele d'Apprentissage"))
        for text, name in (
            ("A JavaScript app.", "Java"),
            ("Games in C#.", "C"),
            ("Presented to C-level staff; C'est tout.", "C"),
            ("Worked in R&D.", "R"),
            ("Drivers in c.", "C"),
        ):
            self.assertFalse(self._proven(text, name), text)

    def test_the_summary_proves_the_skills_it_names(self) -> None:
        """A skill the page's summary names is listed, even when no entry proves it."""
        skills = [_skill("a", "C"), _skill("b", "C++"), _skill("c", "Java")]
        summary = "Foundation in *low-level programming (C++)*."
        entry = {"techStackRefs": ["a"]}
        self.assertEqual(proven_skill_ids([entry], skills, summary=summary), {"a", "b"})
        self.assertEqual(proven_skill_ids([], skills, summary=summary), {"b"})

    def test_links_and_dates_prove_nothing(self) -> None:
        """An address that holds a skill's name is not a description of the work."""
        links = {"url": "https://a.test/flask", "companyUrl": "https://flask.test"}
        self.assertFalse(self._proven("A site.", "Flask", **links, metadata={"tag": "Flask"}))

    def test_the_job_adds_stored_skills_but_never_stands_alone(self) -> None:
        """A skill the job names is kept when stored; without proven skills nothing is chosen."""
        skills = [_skill("a", "Java"), _skill("b", "SQL"), _skill("c", "Unity")]
        entry = {"title": "Java developer"}
        self.assertEqual(proven_skill_ids([entry], skills, "Needs SQL and Rust"), {"a", "b"})
        self.assertEqual(proven_skill_ids([], skills, "Needs SQL"), frozenset())
        self.assertEqual(proven_skill_ids([entry], None), frozenset())
        self.assertEqual(proven_skill_ids([entry], ["Java", {"name": "Java"}]), frozenset())

    def test_no_choice_keeps_every_skill(self) -> None:
        """An empty choice means that nothing is known, so nothing is removed."""
        skills = [_skill("a", "Java"), _skill("b", "SQL")]
        self.assertEqual(keep_skills(skills, frozenset()), skills)
        self.assertEqual(keep_skills(skills, frozenset({"b"})), skills[1:])
        self.assertIsNone(keep_skills(None, frozenset({"b"})))


class TestSkillsSection(unittest.TestCase):
    """The blueprint's skills section is written from the choice, not by the model."""

    def test_the_model_cannot_pad_the_list(self) -> None:
        """Skills of entries left out disappear, and the rest of the text stays."""
        text = write_blueprint(_job("en"))
        section = text.split("## Technical & Language Skills")[1].split("## Projects")[0]
        self.assertEqual(
            section.strip().splitlines(),
            [
                "- **Languages:** Python, React & Next.js",
                "- **Spoken Languages:** English (Native), French (Fluent -- C1)",
            ],
        )
        self.assertIn("Java is not mentioned in the database.", text)
        self.assertTrue(text.startswith("## Summary\nEngineer."))

    def test_the_section_is_found_in_every_language(self) -> None:
        """The three languages' titles, as Markdown headings or as bold lines."""
        for language, title in (
            ("en", "TECHNICAL & LANGUAGE SKILLS"),
            ("fr", "Compétences techniques et linguistiques"),
            ("pt-br", "Competências Técnicas e Idiomas"),
        ):
            for heading in (f"## {title}", f"**{title}**"):
                with self.subTest(heading=heading):
                    text = with_listed_skills(
                        f"{heading}\n- Java\n## End",
                        frozenset({"sk-2"}),
                        _job(language).sanitized,
                        language,
                    )
                    self.assertIn("Python", text)
                    self.assertNotIn("Java", text)
                    self.assertTrue(text.startswith(heading) and text.endswith("## End"))

    def test_the_summary_is_found_in_every_language(self) -> None:
        """Its title in the three languages, as a Markdown heading or a bold line."""
        for heading in (
            "## Professional Summary",
            "## PROFIL PROFESSIONNEL",
            "**Resumo Profissional**",
            "## Summary",
        ):
            with self.subTest(heading=heading):
                text = f"{heading}\nBuilds *C++* tools.\nShips fast.\n\n## Projects\n- C"
                self.assertEqual(summary_of(text), "Builds *C++* tools.\nShips fast.")
        self.assertEqual(summary_of("## Projects\n- C"), "")

    def test_the_summary_proves_skills_too(self) -> None:
        """A skill the summary names joins the list, in every language of the run."""
        shared = SharedSelection()
        reasoner = MagicMock()
        reasoner.analyze_and_filter.return_value = _blueprint(
            "Technical & Language Skills"
        ).replace("Engineer.", "Engineer who ships *Java* services.")
        text = write_blueprint(replace(_job("en"), reasoner=reasoner), shared)
        self.assertIn("- **Languages:** Java, Python, React & Next.js\n", text)
        self.assertIn("Java, Python, React & Next.js\n", write_blueprint(_job("fr"), shared))

    def test_a_text_without_the_section_is_left_alone(self) -> None:
        """Nothing is guessed when there is no skills title or no choice."""
        data = _job("en").sanitized
        for text, chosen in (("## Projects\n- Java", {"sk-2"}), ("## Skills\n- Java", set())):
            self.assertEqual(with_listed_skills(text, frozenset(chosen), data, "en"), text)

    def test_a_targeted_resume_keeps_what_the_job_asks_for(self) -> None:
        """The job's skills are listed when the database holds them."""
        job = _job("en", "targeted_resume", asked_for="Java developer, Kotlin a plus")
        text = write_blueprint(job)
        self.assertIn("- **Languages:** Java, Python, React & Next.js", text)
        self.assertNotIn("Kotlin", text)

    def test_the_other_languages_list_the_same_skills(self) -> None:
        """French and Portuguese take the skills of the first resume, even when it is rewritten."""
        shared = SharedSelection()
        write_blueprint(_job("en"), shared)
        self.assertIn("Python, React & Next.js\n", write_blueprint(_job("fr"), shared))
        reasoner = MagicMock()
        reasoner.analyze_and_filter.return_value = _blueprint("Competências Técnicas e Idiomas")
        reasoner.translate_blueprint.return_value = "{}"
        again = replace(_job("pt-br"), reasoner=reasoner)
        again.sanitized.pop("i18n_strings")
        rewritten = write_blueprint(again, shared)
        self.assertEqual(reasoner.analyze_and_filter.call_count, 1)
        self.assertIn("Python, React & Next.js\n", rewritten)
        self.assertNotIn("C#", rewritten)

    def test_a_master_cv_keeps_every_skill(self) -> None:
        """A Master CV shows every entry, whether a model writes it or not."""
        job = _job("en", "master_cv", title="Skills & Languages")
        self.assertIn("C#, Java, Python, React", write_blueprint(job))
        self.assertIn("Java", render_deterministic_master_cv(job.sanitized, language="en"))

    def test_a_resume_rendered_without_a_model_follows_the_rule(self) -> None:
        """The direct renderer lists the skills of the entries it is told to show."""
        latex = render_resume_from_selection(
            _job("en").sanitized,
            ResumeSelectionPayload(project_ids=("proj-1",), experience_ids=("exp-1",)),
            strategy=GENERALIST,
        )
        self.assertIn(r"C\#, React \& Next.js", latex)
        self.assertNotIn("Java", latex)
        self.assertNotIn("Python", latex)

    def test_the_rendered_summary_proves_skills_too(self) -> None:
        """The direct renderer also lists the skills its summary names."""
        latex = render_resume_from_selection(
            _job("en").sanitized,
            ResumeSelectionPayload(
                summary="Ships *Java* services.",
                project_ids=("proj-1",),
                experience_ids=("exp-1",),
            ),
            strategy=GENERALIST,
        )
        self.assertIn(r"C\#, Java, React \& Next.js", latex)
        self.assertNotIn("Python", latex)


if __name__ == "__main__":
    unittest.main()
