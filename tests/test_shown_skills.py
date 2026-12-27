"""
Tests for the skills of one-page resumes: only what the shown entries prove.
"""

from __future__ import annotations

import unittest
from typing import Any
from unittest.mock import MagicMock

from src.api.blueprint_stage import BlueprintJob, write_blueprint
from src.utils.latex_renderer import render_deterministic_master_cv
from src.utils.plan_text import summary_of
from src.utils.shared_selection import SharedSelection
from src.utils.shown_skills import keep_skills, listed_skill_ids, proven_skill_ids
from tests.shared_fixtures import choice_answer, trilingual_profile
from tests.test_shared_selection import job_for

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
    # The page has room for every project, so the skills of an unshown one need it gone.
    profile["projects"] = profile["projects"][1:]
    profile["skills"] += [_skill("sk-5", "React & Next.js"), _skill("sk-6", "Java")]
    profile["projects"][0]["techStackRefs"] = ["sk-2", "sk-4"]
    return profile


def _job(
    language: str,
    strategy: str = GENERALIST,
    *,
    summary: str = "Engineer.",
    asked_for: str = "",
    translation: str = '{"summary": "Ingénieure."}',
) -> BlueprintJob:
    reasoner = MagicMock()
    reasoner.analyze_and_filter.return_value = choice_answer({"proj-1": "", "exp-1": ""}, summary)
    reasoner.translate_blueprint.return_value = translation
    return job_for(reasoner, language, strategy=strategy, profile=_profile(), asked_for=asked_for)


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
    """The plan's skills section is written from the choice, not by the model."""

    def test_only_proven_skills_are_listed(self) -> None:
        """Skills that no shown entry has stay out, and the spoken languages are complete."""
        text = write_blueprint(_job("en"))
        section = text.split("## Technical & Language Skills")[1].split("## Technical Projects")[0]
        self.assertEqual(
            section.strip().splitlines(),
            [
                "- **Languages:** Python, React & Next.js",
                "- **Spoken Languages:** English (Native), French (Fluent – C1)",
            ],
        )

    def test_the_listed_skills_are_read_from_a_plan(self) -> None:
        """A line that is mostly skills lists them, with or without a label; a sentence does not."""
        skills = _profile()["skills"]
        for line in ("- **Languages:** Python, C#", "Python | C# | Rust", "Python; C#"):
            with self.subTest(line=line):
                text = f"## Skills\n{line}\n- Built with Java, in two weeks, for a client."
                self.assertEqual(listed_skill_ids(text, skills, "en"), {"sk-1", "sk-2"})
        self.assertEqual(listed_skill_ids("", skills, "fr"), frozenset())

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

    def test_a_rule_between_two_sections_is_no_part_of_the_summary(self) -> None:
        """Models drew one after each section, and it was printed as a dash."""
        for rule in ("---", "***", "- - -", "_____"):
            with self.subTest(rule=rule):
                text = f"## Professional Summary\nBuilds tools.\n\n{rule}\n\n## Projects\n- C"
                self.assertEqual(summary_of(text), "Builds tools.")

    def test_the_summary_proves_skills_too(self) -> None:
        """A skill the summary names joins the list, in every language of the run."""
        shared = SharedSelection()
        text = write_blueprint(_job("en", summary="Engineer who builds in *C#*."), shared)
        self.assertIn("- **Languages:** C#, Python, React & Next.js\n", text)
        self.assertIn("C#, Python, React & Next.js\n", write_blueprint(_job("fr"), shared))

    def test_a_targeted_resume_keeps_what_the_job_asks_for(self) -> None:
        """The job's skills are listed when the database holds them."""
        job = _job("en", "targeted_resume", asked_for="Java developer, Kotlin a plus")
        text = write_blueprint(job)
        self.assertIn("- **Languages:** Java, Python, React & Next.js", text)
        self.assertNotIn("Kotlin", text)

    def test_the_other_languages_list_the_same_skills(self) -> None:
        """French and Portuguese take the skills of the first resume, even when chosen again."""
        shared = SharedSelection()
        write_blueprint(_job("en"), shared)
        self.assertIn("Python, React & Next.js\n", write_blueprint(_job("fr"), shared))
        again = _job("pt-br", translation="{}")
        reasoner = again.reasoner
        assert isinstance(reasoner, MagicMock)
        again.sanitized.pop("i18n_strings")
        rewritten = write_blueprint(again, shared)
        reasoner.analyze_and_filter.assert_called_once()
        self.assertIn("Python, React & Next.js\n", rewritten)
        self.assertNotIn("C#", rewritten)

    def test_a_master_cv_keeps_every_skill(self) -> None:
        """A Master CV shows every entry, whether a model writes it or not."""
        job = _job("en", "master_cv")
        written = "## Skills & Languages\n- C#, Java, Python, React"
        assert isinstance(job.reasoner, MagicMock)
        job.reasoner.analyze_and_filter.return_value = written
        self.assertEqual(write_blueprint(job), written)
        self.assertIn("Java", render_deterministic_master_cv(job.sanitized, language="en"))


if __name__ == "__main__":
    unittest.main()
