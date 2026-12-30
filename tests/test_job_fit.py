"""Which jobs fit a person, and why: levels, fields, places, tools and the number."""

from __future__ import annotations

import unittest
from typing import Any

from src.utils.job_fit import (
    Judgment,
    SeenJob,
    Wanted,
    count_fit,
    judge,
    notes_on,
    tools_named,
)
from src.utils.job_levels import (
    JobLevel,
    level_in_text,
    levels_before,
    levels_of,
    levels_since,
)
from src.utils.job_places import countries_of, is_remote
from src.utils.job_text import read_facts
from src.utils.job_tools import (
    has_own_tools,
    own_tools_in,
    proven_by,
    tool_skills,
    tools_in,
)
from src.utils.match_career import read_career

WANTED = Wanted(frozenset({"quant", "software", "machine_learning"}), frozenset({"internship"}))
SPOKEN = ("English", "French", "Portuguese")


class LevelTest(unittest.TestCase):
    """For whom a job is, by its title and its kind of contract."""

    def _check(self, level: JobLevel, *titles: str) -> None:
        for title in titles:
            with self.subTest(title=title):
                self.assertIn(level, levels_of(title))

    def test_internships_in_every_language(self) -> None:
        """An internship is called differently everywhere."""
        self._check(
            "internship",
            "Software Engineering Intern - Fullstack (x/f/m) - Paris",
            "Summer 2027 Engineering Internship/Co-op",
            "Campus Quantitative Researcher (M1/M2 Intern)",
            "Spring 2027 Graduate Engineer Internship/Co-op",
            "PhD GenAI Research Scientist Intern",
            "Stage - Ingénieur Data H/F",
            "Stage de Césure : Analyste IA",
            "STAGE Développeur Informatique H/F",
            "Stagiaire en machine learning",
            "Off-Cycle Analyst, Global Markets",
            "2027 Summer Analyst Program",
            "Praktikum Product Marketing (x/f/m)",
            "Praktikant:in Softwareentwicklung",
            "Estágio em Engenharia de Software",
            "Estagiária de Dados",
            "Tirocinio Ingegneria del Software",
            "Industrial Placement - Technology",
        )

    def test_words_that_only_look_like_an_internship(self) -> None:
        """Part of a rocket, of a company or of a building, and people who look after interns."""
        for title in (
            "Senior Software Engineer (Internal Developer Platform team)",
            "Internal Audit Manager",
            "International Policy Lead",
            "Pipe Welder, Stage 0 Ground Fabrication",
            "Propulsion Engineer, Stage Systems",
            "Stage Manager",
            "Early Stage Venture Associate",
            "Growth-stage Account Executive",
            "Campus Recruiter, Technology",
            "University Talent Acquisition Analyst",
            "Intern Program Manager (12 month contract)",
            "PhD Sourcing Specialist",
            "Recruiter, PhD & Research",
            "Bastrop Campus Planning Manager",
            "Senior Territory Account Executive - 2027",
            "Senior Stage Fluid Systems Engineer II",
            "Test Engineer II – Stage Fluids",
        ):
            with self.subTest(title=title):
                self.assertLessEqual(set(levels_of(title)), {"regular", "senior", "lead"})

    def test_jobs_with_experience(self) -> None:
        """Senior ones and those that lead others, and the jobs that only sound like them."""
        for title, levels in (
            ("Accountant", ("regular",)),
            ("Senior Nurse", ("senior",)),
            ("Principal Engineer", ("senior",)),
            ("Mechanical Engineer III", ("senior",)),
            ("Développeur confirmé H/F", ("senior",)),
            ("Head of Marketing", ("lead",)),
            ("Filialleiter (m/w/d)", ("lead",)),
            ("Directeur de magasin H/F", ("lead",)),
            ("Lead Data Engineer", ("senior", "lead")),
            ("Senior Director, Sales", ("senior", "lead")),
            ("Store Manager", ("regular", "lead")),
            ("Staff Nurse", ("regular",)),
            ("Senior Living Caregiver", ("regular",)),
            ("Lead Generation Specialist", ("regular",)),
            ("Head Office Receptionist", ("regular",)),
        ):
            with self.subTest(title=title):
                self.assertEqual(levels_of(title), levels)

    def test_jobs_for_students_doctorates_and_volunteering(self) -> None:
        """Each is a kind of its own, and not a job for graduates."""
        self._check(
            "student_job", "Werkstudent (m/w/d) Marketing", "Working Student - Tech",
            "Student Assistant - Microbiology", "Auxiliaire de vie - job étudiant H/F",
            "Bijbaan Keukenhulp", "Studentenjob als Koordinator",
        )  # fmt: skip
        self._check(
            "doctoral", "Postdoctoral Fellow, Neuroimaging", "PhD Position in Marine Biology",
            "Doctorant en géomécanique", "Doktorand (m/w/d)", "Thèse CIFRE - Batteries",
        )  # fmt: skip
        self._check(
            "volunteering", "Shop Volunteer", "Mission de bénévolat", "Vrijwilliger Gasthuis",
            "Ehrenamtliche Betreuer:innen", "Freiwilliges Soziales Jahr",
        )  # fmt: skip
        self.assertEqual(levels_of("Volunteer Coordinator"), ("regular",))
        self.assertEqual(levels_of("Student Success Coach"), ("regular",))
        both = levels_of("Quantum Intern / Working Student")
        self.assertEqual(both, ("internship", "student_job"))

    def test_beginners_in_east_asian_languages(self) -> None:
        """Which put no space between words."""
        self._check("internship", "长期实习生", "インターン", "마케팅 인턴")
        self._check("graduate", "【27届校招】工程师", "【新卒採用】営業職")

    def test_the_kinds_that_an_older_version_knew(self) -> None:
        """What was chosen then keeps its meaning, in both directions."""
        self.assertEqual(levels_since(["internship"]), ["internship"])
        self.assertEqual(levels_since(["regular"]), ["regular", "senior", "lead"])
        self.assertEqual(levels_before(["senior", "lead", "graduate"]), ["graduate", "regular"])
        self.assertEqual(levels_before(["volunteering"]), [])

    def test_apprenticeships_and_jobs_for_graduates(self) -> None:
        """Each is a level of its own, and one job can be for two."""
        self._check(
            "apprenticeship", "Alternance - Développeur Java H/F", "Apprenti(e) Data Analyst",
            "Alternant Cybersécurité", "Apprentice Controls Technician",
            "Duales Studium Informatik",
        )  # fmt: skip
        self._check(
            "graduate", "Graduate Quant Developer", "Software Engineer, New Grad",
            "VIE - Data Engineer - Singapore", "Junior Quant Researcher",
            "Quantitative Researcher (PhD)",
            "Jeune diplômé - Ingénieur logiciel", "Campus Quantitative Trader (Full-Time)",
        )  # fmt: skip
        self.assertEqual(
            levels_of("Stage ou alternance - Développeur Python"),
            ("internship", "apprenticeship"),
        )
        self.assertEqual(levels_of("La vie en entreprise"), ("regular",))

    def test_a_hint_at_students_is_unclear(self) -> None:
        """Nothing that could be for a student is taken for a job with experience."""
        self._check(
            "unclear", "2027 Launchpad Quant Trading Program",
            "Quantitative Trader/Researcher - 2027",
            "Anthropic Fellows Program",
            "Women in Technology Spring Week",
        )  # fmt: skip

    def test_the_kind_of_contract_says_what_a_title_does_not(self) -> None:
        """Some employers name an internship like the job itself."""
        self.assertEqual(levels_of("Quantitative Researcher"), ("regular",))
        self.assertEqual(levels_of("Quantitative Researcher", "Summer Internship"), ("internship",))
        self.assertEqual(levels_of("Software Engineer", "Full-Time: New Grad"), ("graduate",))
        self.assertEqual(levels_of("Trading Program: May 2027", "Intern"), ("internship",))
        self.assertEqual(levels_of("Analyst", "", "Students & Graduates"), ("unclear",))
        self.assertEqual(levels_of("Candidature spontanée", "CDI"), ("regular",))
        # What the title says counts more than a contract that was filled in carelessly.
        self.assertEqual(levels_of("Operations Intern", "FullTime"), ("internship",))

    def test_a_contract_that_begins_with_the_word_stage(self) -> None:
        """Behind it is how long it takes, or for whom, and never a part of a rocket."""
        for contract in (
            "Stage 6 mois Ingénieur/Cadre/Bac +5",
            "Stage 1,5 mois Agent de maîtrise",
            "Stage Technicien/Employé Bac +2",
            "Stage | Acme",
        ):
            with self.subTest(contract=contract):
                self.assertEqual(levels_of("Développeur H/F", contract), ("internship",))
        self.assertEqual(levels_of("Stage Technicien H/F", "Stage 3 mois"), ("internship",))
        self.assertEqual(levels_of("Engineer", "Regular | Stage Structures"), ("regular",))

    def test_a_job_for_good_on_a_campus_is_for_graduates(self) -> None:
        """A department for beginners says nothing alone, and enough next to the contract."""
        for contract, department in (
            ("Regular", "Campus"),
            ("Full-time | Campus", ""),
            ("Regular", "Manufacturing - Entry Level"),
            ("Employee-Regular | Students and New Grads", ""),
        ):
            with self.subTest(contract=contract, department=department):
                levels = levels_of("Quantitative Researcher", contract, department)
                self.assertEqual(levels, ("graduate",))
        self.assertEqual(levels_of("Quantitative Researcher", "", "Campus"), ("unclear",))
        self.assertEqual(levels_of("Researcher", "FullTime", "Internships"), ("unclear",))
        self.assertEqual(levels_of("Trading Fellow", "FullTime"), ("unclear",))

    def test_the_text_settles_an_unclear_title(self) -> None:
        """A program for students is an internship once its text says so."""
        text = "During this internship, you will work with our traders."
        self.assertEqual(level_in_text(("unclear",), text), ("internship",))
        self.assertEqual(level_in_text(("unclear",), "Join us."), ("unclear",))
        self.assertEqual(level_in_text(("regular",), text), ("regular",))


class PlaceTest(unittest.TestCase):
    """In which countries a job is."""

    def test_places_as_sites_write_them(self) -> None:
        """Cities, states, codes, and several places at once."""
        for place, countries in (
            ("Paris, France", ("France",)),
            ("France, Paris; United Kingdom, London", ("France", "United Kingdom")),
            ("Paris 15e Arrondissement", ("France",)),
            ("London", ("United Kingdom",)),
            ("London, Montreal, Singapore", ("United Kingdom", "Canada", "Singapore")),
            ("Munich - Berlin - Paris", ("Germany", "France")),
            ("Austin, TX | New York City, NY", ("United States",)),
            ("Berlin, DE", ("Germany",)),
            ("Atlanta, Georgia", ("United States",)),
            ("Cambridge, Massachusetts", ("United States",)),
            ("Cambridge, UK", ("United Kingdom",)),
            ("Seattle WA", ("United States",)),
            ("Remote - TX", ("United States",)),
            ("Alabama", ("United States",)),
            ("Hanoi OR Ho Chi Minh City", ("Vietnam",)),
            ("Remote - Brazil; São Paulo, Brazil", ("Brazil",)),
            ("US / Canada", ("United States", "Canada")),
            ("Hybrid", ()),
            ("Flexible - Any Site", ()),
            ("", ()),
        ):
            with self.subTest(place=place):
                self.assertEqual(countries_of([place]), countries)

    def test_remote(self) -> None:
        """In a place, or next to it."""
        self.assertTrue(is_remote(["Remote - Europe"]))
        self.assertTrue(is_remote(["Paris"], "Remote"))
        self.assertFalse(is_remote(["Paris"], "Hybrid"))


class JudgmentTest(unittest.TestCase):
    """Whether a job is shown, and why it is not."""

    def _reason(self, job: SeenJob, wanted: Wanted = WANTED) -> str:
        return judge(job, wanted).left_out

    def test_a_job_that_is_looked_for(self) -> None:
        """Its fields are named, and its title says so."""
        judged = judge(SeenJob("Quantitative Developer Intern", places=("Paris",)), WANTED)
        self.assertEqual(judged.fields, ("Software Engineering", "Quantitative Finance"))
        self.assertTrue(judged.is_in_title)
        self.assertEqual((judged.levels, judged.countries), (("internship",), ("France",)))
        self.assertEqual((judged.left_out, judged.needs_text), ("", False))

    def test_every_reason_to_leave_a_job_out(self) -> None:
        """The level, the field, the country and the words of the person."""
        in_france = Wanted(WANTED.fields, WANTED.levels, countries=frozenset({"France"}))
        never = Wanted(WANTED.fields, WANTED.levels, never=("Défense",))
        self.assertEqual(self._reason(SeenJob("Software Engineer")), "level")
        self.assertEqual(self._reason(SeenJob("HR Intern")), "field")
        self.assertEqual(self._reason(SeenJob("Data Engineer Intern")), "field")
        intern = "Software Intern"
        self.assertEqual(self._reason(SeenJob(intern, places=("Berlin",)), in_france), "country")
        self.assertEqual(self._reason(SeenJob(f"{intern} - Defense"), never), "word")

    def test_nothing_is_left_out_in_doubt(self) -> None:
        """A place that is not known, a remote job, and a title that says nothing."""
        in_france = Wanted(WANTED.fields, WANTED.levels, countries=frozenset({"France"}))
        for places in ((), ("Hybrid",), ("Remote - Germany",), ("Berlin; Paris",)):
            with self.subTest(places=places):
                self.assertEqual(
                    self._reason(SeenJob("Software Intern", places=places), in_france),
                    "",
                )
        vague = judge(SeenJob("Summer Analyst Program 2027"), WANTED)
        self.assertEqual((vague.left_out, vague.needs_text), ("", True))
        unclear = judge(SeenJob("Quant Trading Program 2027"), WANTED)
        self.assertEqual((unclear.levels, unclear.left_out), (("unclear",), ""))

    def test_the_text_decides_when_the_title_says_nothing(self) -> None:
        """Then the field is only known from the text."""
        text = "You will write software with our traders. "
        judged = judge(SeenJob("Intern 2027", says=read_facts(text)), WANTED)
        self.assertEqual(judged.fields, ("Software Engineering", "Quantitative Finance"))
        self.assertFalse(judged.is_in_title)
        about_shoes = SeenJob("Intern 2027", says=read_facts("You sell shoes."))
        self.assertEqual(self._reason(about_shoes), "field")
        by_department = judge(SeenJob("Intern 2027", department="Software"), WANTED)
        self.assertEqual(
            (by_department.fields, by_department.needs_text),
            (("Software Engineering",), False),
        )

    def test_the_text_settles_the_level(self) -> None:
        """A program for students is an internship, and then one word about the field is enough."""
        text = "During this internship, you will write software."
        judged = judge(SeenJob("Launchpad Program 2027", says=read_facts(text)), WANTED)
        self.assertEqual(judged.levels, ("internship",))
        self.assertEqual(judged.fields, ("Software Engineering",))
        unclear = judge(SeenJob("Launchpad Program 2027", says=read_facts("Our software.")), WANTED)
        self.assertEqual((unclear.levels, unclear.left_out), (("unclear",), "field"))

    def test_own_words_and_own_focus_areas(self) -> None:
        """They can bring a job back that no field of the app names."""
        wanted = Wanted(
            frozenset(), frozenset({"internship"}),
            own_fields=(("Bioinformatics", ("bioinformatics", "genomics")),), also=("chess",),
        )  # fmt: skip
        self.assertEqual(judge(SeenJob("Genomics Intern"), wanted).fields, ("Bioinformatics",))
        by_word = judge(SeenJob("Chess Academy Intern"), wanted)
        self.assertEqual((by_word.fields, by_word.is_in_title, by_word.left_out), ((), True, ""))


PROFILE: dict[str, Any] = {
    "skills": [
        {"_id": "s1", "category": "hard_skill", "name": {"en": "Python"}},
        {"_id": "s2", "category": "hard_skill", "name": {"en": "C++"}},
        {"_id": "s3", "category": "hard_skill", "name": {"en": "Formal Verification"}},
        {"_id": "s4", "category": "soft_skill", "name": {"en": "Communication"}},
    ],
    "projects": [
        {
            "_id": "p1",
            "name": {"en": "Forecasts"},
            "detailedDescription": {"en": ["Built probability models with PostgreSQL."]},
            "techStackRefs": ["s1"],
        }
    ],
}


class ToolTest(unittest.TestCase):
    """Which tools a text names, and which of them are proven."""

    def test_tools_are_found_under_any_of_their_names(self) -> None:
        """In any language, once each, in the order of the text."""
        text = "Vous maîtrisez le C++, K8s, les probabilités et Python. Go to market. Python!"
        self.assertEqual(
            tools_in(text, ("Python",)), ("C++", "Kubernetes", "Probability", "Python")
        )
        self.assertEqual(tools_in("R&D in C-level sales", ()), ())

    def test_the_skills_of_the_person_are_looked_for_too(self) -> None:
        """Also those that the app does not know, without the soft ones."""
        skills = tool_skills(PROFILE)
        self.assertEqual(skills, ("Python", "C++", "Formal Verification"))
        self.assertEqual(
            tools_in("Formal verification and communication", skills),
            ("Formal Verification",),
        )
        self.assertEqual(tool_skills({"skills": None}), ())

    def test_the_skills_that_the_app_does_not_know_are_looked_for_alone(self) -> None:
        """What a text says about the known tools is stored with it, and theirs are not."""
        skills = tool_skills(PROFILE)
        self.assertTrue(has_own_tools(skills))
        self.assertFalse(has_own_tools(("Python", "C++")))
        self.assertEqual(
            own_tools_in("Python, C++ and formal verification.", skills), ("Formal Verification",)
        )

    def test_what_the_career_database_proves(self) -> None:
        """By a skill, a link or a text, under any name of the tool."""
        career = read_career(PROFILE)
        self.assertEqual(
            proven_by(career, ["Python", "PostgreSQL", "Probability", "Rust"]),
            {"Python", "PostgreSQL", "Probability"},
        )


class FitTest(unittest.TestCase):
    """The number, its parts and the notes."""

    def test_field_and_tools_make_half_of_the_number_each(self) -> None:
        """With a calculator: 100 and 67 are 84."""
        judged = Judgment(("internship",), (), ("Software Engineering",), is_in_title=True)
        fit = count_fit(judged, ("Python", "C++", "Rust"), {"Python", "C++"})
        self.assertEqual((fit.score, fit.level), (84, "strong"))
        self.assertEqual([(part.percent, part.share) for part in fit.parts], [(100, 50), (67, 50)])
        self.assertEqual((fit.parts[1].met, fit.parts[1].missing), (("Python", "C++"), ("Rust",)))
        only_text = Judgment(("internship",), (), ("Software Engineering",))
        self.assertEqual(count_fit(only_text, ("Python", "C++", "Rust"), set()).score, 25)

    def test_a_text_that_names_few_tools_proves_little(self) -> None:
        """Only the field counts, and the number stays below a strong fit."""
        judged = Judgment(("internship",), (), ("Software Engineering",), is_in_title=True)
        fit = count_fit(judged, ("Python",), {"Python"})
        self.assertEqual((fit.score, fit.level), (70, "good"))
        self.assertIsNone(fit.parts[1].percent)
        self.assertIn("too few", fit.parts[1].reason)
        unknown = Judgment(("internship",), (), needs_text=True)
        self.assertEqual(count_fit(unknown, (), set()).score, 0)
        by_word = Judgment(("internship",), (), is_in_title=True)
        self.assertIn("own words", count_fit(by_word, (), set()).parts[0].reason)

    def test_the_title_names_tools_too(self) -> None:
        """Some titles say more than the text, and the skills of the person come last."""
        says = read_facts("You know Rust and C++.")
        self.assertEqual(tools_named("C++ Intern", says, ()), ("C++", "Rust"))
        more = ("Formal Verification",)
        self.assertEqual(tools_named("Intern", says, more, more), ("Rust", "C++", *more))

    def _notes(self, title: str, text: str = "", **known: Any) -> list[str]:
        about = {"spoken": SPOKEN, "has_doctorate": False, **known}
        return notes_on(title, read_facts(text), **about)

    def test_a_phd_is_noted_unless_other_studies_do(self) -> None:
        """Only when it is asked for, and the person has none."""
        note = ["Asks for a PhD, or for studies that lead to one."]
        self.assertEqual(self._notes("Quantitative Research Intern (PhD)"), note)
        self.assertEqual(
            self._notes("Intern", "You are currently pursuing a PhD in physics."), note
        )
        self.assertEqual(self._notes("Data Scientist Intern - MS/PhD"), [])
        self.assertEqual(self._notes("Intern", "You are pursuing a PhD or master's degree."), [])
        self.assertEqual(self._notes("Research Intern (PhD)", has_doctorate=True), [])

    def test_who_may_work_there(self) -> None:
        """Citizenship, clearance and visas, from clear words only."""
        only_us = ["Asks for US citizenship, permanent residence or a security clearance."]
        self.assertEqual(
            self._notes("Intern", "To conform to ITAR, you must be a U.S. citizen."),
            only_us,
        )
        self.assertEqual(
            self._notes("Intern", "We are unable to sponsor visas."),
            ["Does not sponsor a work visa."],
        )
        self.assertEqual(self._notes("Intern", "We sponsor visas."), [])
        self.assertEqual(self._notes("High School Internship"), ["Is for high-school students."])

    def test_languages_that_the_person_does_not_speak(self) -> None:
        """Asked for clearly, and not as a plus."""
        self.assertEqual(self._notes("Intern", "Fluent German is required."), ["Asks for German."])
        self.assertEqual(
            self._notes("Intern", "German (C1) and fluent English"),
            ["Asks for German."],
        )
        self.assertEqual(self._notes("Intern", "Fluent German is a plus."), [])
        self.assertEqual(self._notes("Intern", "Maîtrise du français."), [])
        self.assertEqual(self._notes("Intern", "Fluent German is required.", spoken=()), [])
        german = "Wir suchen dich und deine Ideen für das Team, bei uns werden sie gehört. " * 6
        self.assertEqual(self._notes("Praktikum", german), ["The job posting is in German."])
        self.assertEqual(
            self._notes("Intern", "We work with you and the team on our models. " * 20),
            [],
        )


if __name__ == "__main__":
    unittest.main()
