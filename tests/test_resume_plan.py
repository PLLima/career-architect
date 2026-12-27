"""The plan of a resume says what the page prints, and reading it back loses nothing."""

from __future__ import annotations

import random
import unittest
from itertools import product

from src.prompts.local_prompts import get_section_titles
from src.prompts.strategy_rules import CulturalStandard
from src.utils.data_sanitizer import sanitize_professional_data
from src.utils.resume_content import (
    EntryTag,
    LabeledLine,
    ResumeChoice,
    ResumeContent,
    ResumeEntry,
    ResumeSection,
    build_resume_content,
    section_order,
)
from src.utils.resume_plan import read_plan, write_plan
from tests.shared_fixtures import rich_profile, trilingual_profile

LANGUAGES = ("en", "fr", "pt-br")
STANDARDS: tuple[CulturalStandard, ...] = ("anglo_saxon", "continental")
STRATEGIES = ("generalist_online_resume", "targeted_resume", "networking_resume")

# Texts as people store them, with everything that Markdown or a plan gives a meaning to.
_TRICKY_TEXTS = (
    "Cut the loop from **4 ms to 0.9 ms** & saved 38%.",
    "Score de Brier : **0,18** ; 40 000 lignes à 99,95\u00a0%",
    'Published the "best of three" ensemble | see *Annex A*',
    "Ranked #1 of 140 → invited to the final",
    "**Next.js** portal (120+ cases) – C#, C++ and R&D",
    "Snake_case names, A* search and 100_000 rows",
    "Docs at [the site](https://ada.dev/docs) – 2025",
    "> 90% accuracy with ~4,000 rows",
    "Data: cleaned, Role: none, Date: unknown",
    "Fusée\u2011sonde l'été ‘24",
)
_TRICKY_NAMES = (
    "Airbus & IBM Hackathon 2026",
    "Calculateur de vol : fusée\u2011sonde",
    "Model (v2) [beta]",
    "A* Path Finder",
    'The "Rover"',
    "R&D | Data Platform",
    "Projects",
    "1st prize",
)
_DATES = ("", "2026", "Jun 2026", "Févr. 2026 -- Présent", "Diplôme attendu\u00a0: Juin 2027")
_AWARD_DATES = ("", "2026", "Jun 2026", "Dez de 2026", "2020 & 2021")
_URLS = ("", "https://ada.dev/x_%28y%29?a=1&b=2#c", "http://ada.dev")
_TAGS: tuple[EntryTag, ...] = ("target", "secondary")


def _sanitized(language: str, strategy: str) -> dict[str, object]:
    return sanitize_professional_data(rich_profile(), strategy, target_language=language)


def content_of(
    language: str = "en",
    strategy: str = "targeted_resume",
    standard: CulturalStandard | None = None,
    **choice: object,
) -> ResumeContent:
    """A resume of the invented profile, with two entries of each kind unless told otherwise."""
    fields = {
        "refs": (
            "exp-1",
            "proj-1",
            "proj-2",
            "exp-2",
            "edu-1",
            "award-1",
            "award-2",
            "int-1",
            "int-2",
        ),
        "target_matches": frozenset({"exp-1"}),
        "reasons": {"exp-1": 'It says "FastAPI", as the posting does.', "award-1": "Recent."},
        "headline": "SEEKING: INTERNSHIP -- JUL 2027" if strategy == "networking_resume" else "",
        "summary": "Student who builds **embedded** systems : C++.",
        **choice,
    }
    return build_resume_content(
        _sanitized(language, strategy),
        ResumeChoice(**fields),  # type: ignore[arg-type]
        language=language,
        strategy=strategy,
        cultural_standard=standard or ("anglo_saxon" if language == "en" else "continental"),
    )


def _random_content(rng: random.Random, language: str, strategy: str) -> ResumeContent:
    """A resume with texts that nobody chose to be easy to read back."""

    def texts(most: int) -> tuple[str, ...]:
        return tuple(rng.sample(_TRICKY_TEXTS, rng.randint(0, most)))

    def entry(section: str) -> ResumeEntry:
        is_project = section == "projects"
        is_award = section == "achievements"
        return ResumeEntry(
            title=rng.choice(_TRICKY_NAMES),
            url=rng.choice(_URLS),
            role="" if is_project else rng.choice(("", "Engineer & Lead", "2nd: Finalist")),
            place="" if is_project else rng.choice(("", "Paris, France", "Grid | Data Institute")),
            date=rng.choice(_AWARD_DATES if is_award else _DATES),
            bullets=() if is_award else texts(3),
            tag=rng.choice(_TAGS) if section in {"projects", "experiences"} else "",
            reason=rng.choice(("", "It fits (well) & 'proves' C++: 100%.")),
        )

    titles = get_section_titles(language)
    sections = []
    for name in section_order(strategy, "continental"):
        section = ResumeSection(name, titles[name])
        if name == "summary":
            headline = "SEEKING: STAGE -- 6 MOIS" if strategy == "networking_resume" else ""
            section = ResumeSection(
                name,
                titles[name],
                headline=headline,
                paragraphs=tuple(rng.sample(_TRICKY_TEXTS[:7], 2)),
            )
        elif name in {"skills", "interests"}:
            lines = [
                LabeledLine(label, rng.choice(("C++, R & D", "x: y")))
                for label in ("AI: Tools", "Échecs")
            ]
            section = ResumeSection(name, titles[name], lines=(*lines, LabeledLine("Chess")))
        elif entries := [entry(name) for _ in range(rng.randint(name == "projects", 3))]:
            section = ResumeSection(name, titles[name], entries=tuple(entries))
        if section:
            sections.append(section)
    return ResumeContent(language, strategy, tuple(sections))


class TestReadingAWrittenPlan(unittest.TestCase):
    """The property everything else rests on: a plan that was written reads as it was meant."""

    def test_every_language_and_strategy_comes_back_the_same(self) -> None:
        """The invented profile, with every section it can show."""
        for language, strategy, standard in product(LANGUAGES, STRATEGIES, STANDARDS):
            with self.subTest(language=language, strategy=strategy, standard=standard):
                content = content_of(language, strategy, standard)
                plan = write_plan(content)
                self.assertEqual(read_plan(plan, strategy=strategy, language=language), content)
                self.assertEqual(
                    write_plan(read_plan(plan, strategy=strategy, language=language) or content),
                    plan,
                )

    def test_a_small_profile_comes_back_the_same(self) -> None:
        """Untranslated entries, missing links and a volunteering-free page."""
        for language, strategy in product(LANGUAGES, STRATEGIES):
            data = sanitize_professional_data(
                trilingual_profile(), strategy, target_language=language
            )
            refs = ("edu-1", "edu-2", "proj-1", "proj-2", "exp-1", "award-1", "award-2")
            content = build_resume_content(
                data,
                ResumeChoice(refs=refs, summary="Student."),
                language=language,
                strategy=strategy,
                cultural_standard="continental",
            )
            self.assertEqual(
                read_plan(write_plan(content), strategy=strategy, language=language), content
            )

    def test_texts_full_of_markdown_come_back_the_same(self) -> None:
        """Two hundred resumes made of the texts that are hardest to read back."""
        rng = random.Random(7)
        for number in range(200):
            language, strategy = rng.choice(LANGUAGES), rng.choice(STRATEGIES)
            content = _random_content(rng, language, strategy)
            plan = write_plan(content)
            with self.subTest(number=number, plan=plan):
                self.assertEqual(read_plan(plan, strategy=strategy, language=language), content)

    def test_the_plan_keeps_the_form_the_studio_shows(self) -> None:
        """Tags and reasons are where the Document Studio looks for them."""
        plan = write_plan(content_of())
        self.assertIn(
            "### [**Acme Systems**](https://acme.test) [TARGET MATCH] "
            "[Why?](#why \"It says 'FastAPI', as the posting does.\")\n"
            "**Role:** Software Engineer | **Location:** Paris, France | "
            "**Date:** Jan 2026 -- Present\n- Split a monolith",
            plan,
        )
        self.assertIn(
            "[SECONDARY ENTRY]\n**Date:** Feb 2026 -- Aug 2026\n- Real-time **C++**", plan
        )
        self.assertIn(
            '- **Airbus & IBM Hackathon** | *Top 10 Finalist* | Jun 2026 [Why?](#why "Recent.")',
            plan,
        )
        self.assertIn("**Intitulé\u00a0:** Ingénieure logiciel", write_plan(content_of("fr")))


class TestReadingAnEditedPlan(unittest.TestCase):
    """What a person changed is what the page prints."""

    def setUp(self) -> None:
        self.content = content_of()
        self.plan = write_plan(self.content)

    def _read(self, plan: str, strategy: str = "targeted_resume") -> ResumeContent:
        content = read_plan(plan, strategy=strategy, language="en")
        assert content is not None, plan
        return content

    def test_words_dates_and_skills_are_taken_as_they_are_typed(self) -> None:
        """A reworded bullet, a new date, a skill that no database holds and a new title."""
        edited = (
            self.plan.replace("Split a monolith into **7** services", "Built 8 services")
            .replace("Jan 2026 -- Present", "since January")
            .replace("- **Languages:** C++,", "- **Languages:** Zig, C++,")
            .replace("## Experience", "## experience")
        )
        content = self._read(edited)
        job = content.section("experiences").entries[0]
        self.assertTrue(job.bullets[0].startswith("Built 8 services"))
        self.assertEqual(job.date, "since January")
        self.assertTrue(content.section("skills").lines[0].text.startswith("Zig, C++"))
        self.assertEqual(content.section("experiences").title, "experience")

    def test_what_is_removed_stays_out(self) -> None:
        """An entry, a bullet, a whole section and the summary."""
        start = self.plan.index("### [**Orbit")
        end = self.plan.index("## Achievements")
        without = self.plan[:start] + self.plan[end:]
        without = without.replace(
            "- Mentored **2** interns through their first production releases.\n", ""
        )
        without = without.replace(self.content.section("summary").paragraphs[0], "")
        without = without[: without.index("## Achievements")]
        content = self._read(without)
        self.assertEqual(
            [job.title for job in content.section("experiences").entries], ["Acme Systems"]
        )
        self.assertEqual(len(content.section("experiences").entries[0].bullets), 2)
        self.assertFalse(content.section("summary"))
        self.assertFalse(content.section("achievements"))

    def test_what_is_typed_by_hand_is_read_in_the_same_form(self) -> None:
        """An entry without a tag or a link, labels in another language and another bullet sign."""
        plan = (
            "## Projects:\n### My Compiler\nDate: 2026\n* Parses **C**.\n• Emits code.\n"
            "### [Rover](https://rover.test) [Target Match]\n\n"
            "## Volunteering & Leadership\n### **Outreach**\n**Lieu :** Paris\n"
        )
        projects, volunteering = self._read(plan).sections
        self.assertEqual(projects.title, "Projects")
        self.assertEqual(
            projects.entries[0],
            ResumeEntry("My Compiler", date="2026", bullets=("Parses **C**.", "Emits code.")),
        )
        self.assertEqual(
            projects.entries[1], ResumeEntry("Rover", "https://rover.test", tag="target")
        )
        self.assertEqual(volunteering.entries, (ResumeEntry("Outreach", place="Paris"),))

    def test_lines_without_a_label_and_paragraphs_are_kept(self) -> None:
        """A list of skills without a category, a second paragraph and an achievement's parts."""
        plan = (
            "## Professional Summary\nFirst.\nSecond.\n"
            "## Skills & Languages\n- C, D\n- **Rust** and Go\n- **Tools**: Git\n"
            "## Projects\n### **P**\n## Achievements\n- **Cup** | Paris | France\n"
            "- **Gala** | *Winner*\n"
        )
        content = self._read(plan)
        self.assertEqual(content.section("summary").paragraphs, ("First.", "Second."))
        self.assertEqual(
            content.section("skills").lines,
            (
                LabeledLine("", "C, D"),
                LabeledLine("", "**Rust** and Go"),
                LabeledLine("Tools", "Git"),
            ),
        )
        self.assertEqual(
            content.section("achievements").entries,
            (ResumeEntry("Cup", place="Paris | France"), ResumeEntry("Gala", role="Winner")),
        )

    def test_a_handout_without_its_headline_has_none(self) -> None:
        """Only a networking resume has one, and only where its first line is all bold."""
        plan = write_plan(content_of(strategy="networking_resume"))
        summary = self._read(plan, "networking_resume").section("summary")
        self.assertEqual(summary.headline, "SEEKING: INTERNSHIP -- JUL 2027")
        without = plan.replace("**SEEKING: INTERNSHIP -- JUL 2027**\n\n", "")
        self.assertEqual(self._read(without, "networking_resume").section("summary").headline, "")
        targeted = self._read(plan).section("summary")
        self.assertEqual(targeted.paragraphs[0], "**SEEKING: INTERNSHIP -- JUL 2027**")


class TestPlansInAnotherForm(unittest.TestCase):
    """A line that would be lost or misplaced sends the whole plan to the model."""

    def test_anything_that_cannot_be_accounted_for_is_not_read(self) -> None:
        """Each of these lines, added to a plan that reads well."""
        plan = write_plan(content_of())
        self.assertIsNotNone(read_plan(plan, strategy="targeted_resume", language="en"))
        after_title = "- Split a monolith"
        for old, new in (
            ("## Professional Summary", "Keep it short!\n\n## Professional Summary"),
            ("## Achievements", "## Certifications"),
            ("## Achievements", "# Achievements"),
            (after_title, "Split a monolith"),
            (after_title, "- **Dates:** Jun 2026\n- Split a monolith"),
            (after_title, "**Date:** 2025\n- Split a monolith"),
            (after_title, "**Salary:** 10\n- Split a monolith"),
            (after_title, "- (make this one shorter)\n- Split a monolith"),
            (after_title, "- [SHORTEN THIS] Split a monolith"),
            (after_title, r"- \textbf{Split} a monolith"),
            (after_title, "- 4~000 rows, split from a monolith"),
            (after_title, "    - Split a monolith"),
            ("### [**Acme Systems**](https://acme.test)", "### **Acme Systems** | Paris"),
            ("**Date:** Feb 2026", "**Role:** Lead | **Date:** Feb 2026"),
            ("**Date:** Feb 2026", "**Date:** 2025 | **Date:** Feb 2026"),
            ("Student who builds", "- Student who builds"),
            ("Student who builds", "| Student who builds"),
            ("- **Airbus & IBM Hackathon**", "- Airbus & IBM Hackathon"),
            ("- **Airbus & IBM Hackathon**", "**Airbus & IBM Hackathon**"),
            ("- **Languages:**", "**Languages:**"),
        ):
            with self.subTest(new=new):
                self.assertIn(old, plan)
                changed = plan.replace(old, new, 1)
                self.assertIsNone(read_plan(changed, strategy="targeted_resume", language="en"))

    def test_a_plan_without_any_work_is_not_a_resume(self) -> None:
        """Free text, a letter's plan and an empty one."""
        for plan in ("", "Blueprint", "## Education\n### **MIT**\n", "## Paragraph 1\nHook."):
            self.assertIsNone(read_plan(plan, strategy="targeted_resume", language="en"))

    def test_bullets_before_any_title_belong_to_nothing(self) -> None:
        """A detail or bullet that no entry owns has no place on the page."""
        for line in ("- Built it.", "**Date:** 2026"):
            plan = f"## Technical Projects\n{line}\n### **Rover**\n"
            self.assertIsNone(read_plan(plan, strategy="targeted_resume", language="en"))


if __name__ == "__main__":
    unittest.main()
