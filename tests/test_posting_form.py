"""The standard form of a posting that is sorted without a model."""

from __future__ import annotations

import unittest

from src.api.posting_view import sorted_posting
from src.utils.posting_form import PostingForm, posting_form
from src.utils.posting_words import FORM_PARTS, FormPart

ENGLISH = """
Company: Blue Harbor
Place: Lisbon, Portugal
Contract: Internship
About Blue Harbor
Blue Harbor builds boats that need no fuel.
What you'll do
- Design the sensors of our boats
- Test them at sea
Basic qualifications:
- Studies in electronics
- Strong technical skills in Python
Preferred skills and experience:
- Experience with embedded Linux
What we offer
- EUR 1,200 per month
How to apply
Send your resume to the team.
Equal opportunity
We are an equal opportunity employer.
Apply now
Similar jobs
Cook in Porto
"""


def _texts(form: PostingForm, part: FormPart) -> list[str]:
    return [line.text for line in form.get(part, [])]


def _part_of(form: PostingForm, start: str) -> str:
    found = [part for part, lines in form.items() for line in lines if line.text.startswith(start)]
    return found[0] if len(found) == 1 else f"{len(found)} parts have it: {form}"


class PostingFormTest(unittest.TestCase):
    """What each line of a posting belongs to, in any language, with and without headings."""

    def test_headings_say_what_follows(self) -> None:
        """The parts are in their order, and hold the lines below their headings."""
        form = posting_form(ENGLISH, "Boat Engineer", "Blue Harbor")
        self.assertEqual(list(form), [part for part in FORM_PARTS if part != "summary"])
        self.assertEqual(
            _texts(form, "responsibilities"),
            ["Design the sensors of our boats", "Test them at sea"],
        )
        self.assertEqual(
            _texts(form, "requirements"),
            ["Studies in electronics", "Strong technical skills in Python"],
        )
        self.assertEqual(_texts(form, "preferred"), ["Experience with embedded Linux"])
        self.assertEqual(
            _texts(form, "conditions"), ["Contract: Internship", "EUR 1,200 per month"]
        )
        self.assertEqual(_texts(form, "process"), ["Send your resume to the team."])
        self.assertEqual(_texts(form, "team"), ["Blue Harbor builds boats that need no fuel."])

    def test_only_what_surrounds_a_posting_is_left_out(self) -> None:
        """No line gets lost but the headings, buttons, other jobs, and what the app knows."""
        form = posting_form(ENGLISH, "Boat Engineer", "Blue Harbor")
        said = {line.text for lines in form.values() for line in lines}
        lines = {line.removeprefix("- ") for line in ENGLISH.strip().splitlines()}
        self.assertEqual(
            lines - said,
            {
                "Company: Blue Harbor", "Place: Lisbon, Portugal", "About Blue Harbor",
                "What you'll do", "Basic qualifications:", "Preferred skills and experience:",
                "What we offer", "How to apply", "Equal opportunity", "Apply now",
                "Similar jobs", "Cook in Porto",
            },
        )  # fmt: skip

    def test_other_languages(self) -> None:
        """The same parts, whatever language the headings are in."""
        for tasks, profile, offer in (
            ("Vos missions :", "Profil recherché", "Ce que nous offrons"),
            ("Tes missions au quotidien", "Compétences requises :", "Avantages"),
            ("Deine Aufgaben", "Das bringst du mit", "Wir bieten"),
            ("Responsabilidades", "Requisitos", "Benefícios"),
            ("Funciones", "Conocimientos", "Ofrecemos"),
            ("RESPONSIBILITIES", "WHO YOU ARE", "PERKS & BENEFITS"),
            ("✨ The role", "🎯 You might be a good fit if you", "💼 What's in it for you?"),
            ("Vos responsabilités", "Ce poste est fait pour toi si tu", "Indemnités de stage"),
            ("Wat ga je precies doen?", "Wie zoeken wij?", "Ons aanbod:"),
            ("Qué harás", "Lo que buscamos", "Qué ofrecemos"),
            ("Seus desafios", "O que esperamos de você", "O que oferecemos"),
            ("Responsabilità principali", "Requisiti", "Cosa offriamo"),
            ("Zakres obowiązków", "Wymagania", "Oferujemy"),
            ("Om stillingen", "Om dig", "Vi tilbyder"),
            ("Обязанности", "Требования", "Мы предлагаем"),
            ("Οι αρμοδιότητες σου:", "Απαραίτητα προσόντα:", "Οι παροχές μας:"),
            ("İş Tanımı ve Sorumluluklar", "Aranan Nitelikler", "Yan haklar ve ücret"),
            ("【業務内容】", "応募資格", "待遇"),
            ("工作内容", "任职要求", "薪资福利"),
            ("담당 업무", "자격 요건", "복지 및 혜택"),
            ("التوصيف الوظيفي", "المؤهلات", "المزايا"),
            ("תיאור התפקיד", "דרישות", "תנאים"),
        ):
            with self.subTest(tasks=tasks):
                form = posting_form(f"{tasks}\nOne\n{profile}\nTwo\n{offer}\nThree")
                self.assertEqual(_texts(form, "responsibilities"), ["One"])
                self.assertEqual(_texts(form, "requirements"), ["Two"])
                self.assertEqual(_texts(form, "conditions"), ["Three"])

    def test_a_posting_without_headings(self) -> None:
        """How a line begins tells the tasks, and the profile after them."""
        form = posting_form(
            "Notre atelier répare des vélos depuis longtemps, partout en ville.\n"
            "Accueillir les clients et noter leurs besoins.\n"
            "Réparer les freins et les roues.\n"
            "Rigueur et sens du contact.\n"
            "Maîtrise de l'anglais.\n"
            "La connaissance des vélos électriques est un plus.\n"
            "Le stage débute en mars.\n"
            "Pour postuler, envoyez votre CV."
        )
        for start, part in (
            ("Accueillir", "responsibilities"),
            ("Réparer", "responsibilities"),
            ("Rigueur", "requirements"),
            ("Maîtrise", "requirements"),
            ("La connaissance", "preferred"),
            ("Le stage", "conditions"),
            ("Pour postuler", "process"),
        ):
            self.assertEqual(_part_of(form, start), part, start)

    def test_a_line_says_what_it_is_about(self) -> None:
        """What stands in the wrong place goes where it belongs."""
        form = posting_form(
            "Green Field is a leading maker of tractors.\n"
            "We are looking for somebody with a degree in mechanics.\n"
            "What you will need: a warm coat and a good night of sleep\n"
            "The salary is 30,000 a year.\n"
            "The role\n- Repair tractors\n"
            "Requirements\n- Patience\n- A driving license is a plus\n"
            "- We decide regardless of age, gender or origin"
        )
        for start, part in (
            ("Green Field", "team"),
            ("We are looking", "requirements"),
            ("What you will need", "requirements"),
            ("The salary", "conditions"),
            ("A driving", "preferred"),
            ("We decide", "other"),
        ):
            self.assertEqual(_part_of(form, start), part, start)

    def test_points_in_one_line(self) -> None:
        """Some systems lose the ends of the lines, and write marks around what stands out."""
        form = posting_form(
            "**Responsibilities**\nYou will: • sort letters • carry parcels\n"
            "*Requirements*\n1. A bicycle\n2) Strong legs\n1. A bicycle"
        )
        self.assertEqual(_texts(form, "responsibilities"), ["sort letters", "carry parcels"])
        self.assertEqual(_texts(form, "requirements"), ["A bicycle", "Strong legs"])

    def test_tasks_and_profile_below_another_heading(self) -> None:
        """Only when no heading names them, and two lines in a row are about them."""
        tasks = "Préparer les commandes.\nLivrer les clients."
        profile = "Rigueur et ponctualité.\nMaîtrise de l'anglais."
        form = posting_form(f"Ce que nous offrons\n{tasks}\nQui sommes-nous\n{profile}")
        self.assertEqual(len(_texts(form, "responsibilities")), 2)
        self.assertEqual(len(_texts(form, "requirements")), 2)
        named = posting_form(f"Missions\n- Cuisiner\nCe que nous offrons\n{tasks}")
        self.assertEqual(len(_texts(named, "conditions")), 2)

    def test_a_long_paragraph_about_two_parts(self) -> None:
        """It is parted where it begins to tell what somebody does, and who they look for."""
        about = "Notre atelier de Nantes restaure des meubles anciens pour des musées. " * 4
        tasks = "Vous serez à l'établi. Les pièces sont uniques."
        profile = "Vous avez une formation en menuiserie. Vous aimez le bois."
        form = posting_form(f"{about}{tasks} {profile}")
        self.assertEqual(_texts(form, "summary"), [about.strip()])
        self.assertEqual(_texts(form, "responsibilities"), [tasks])
        self.assertEqual(_texts(form, "requirements"), [profile])

    def test_a_task_after_its_name(self) -> None:
        """Many lists name each task before they tell it."""
        form = posting_form("We bake.\nThe oven: old and warm.\nBread quality: compare the loaves.")
        self.assertEqual(_texts(form, "summary"), ["We bake.", "The oven: old and warm."])
        self.assertEqual(_texts(form, "responsibilities"), ["Bread quality: compare the loaves."])

    def test_a_profile_before_its_heading(self) -> None:
        """One line of the introduction does not begin the profile when a heading does later."""
        form = posting_form(
            "Ce stage s'adresse à des étudiants.\nPétrir la pâte.\nCuire les pains.\n"
            "Profil\nCalme"
        )
        self.assertEqual(_texts(form, "summary"), ["Ce stage s'adresse à des étudiants."])
        self.assertEqual(len(_texts(form, "responsibilities")), 2)
        self.assertEqual(_texts(form, "requirements"), ["Calme"])

    def test_what_nobody_can_go_without_is_no_plus(self) -> None:
        """Some put everything below "Preferred"."""
        form = posting_form(
            "Tasks\n- Drive\nPreferred experience\n- Must have a license\n"
            "- A diploma, not required\n"
            "Benefits\nBonus: five loaves a week\n- Bread"
        )
        self.assertEqual(_texts(form, "requirements"), ["Must have a license"])
        self.assertEqual(_texts(form, "preferred"), ["A diploma, not required"])
        self.assertEqual(_texts(form, "conditions"), ["Bonus: five loaves a week", "Bread"])

    def test_personal_data_can_be_a_task(self) -> None:
        """Only a sentence outside of the lists is about those of the applicants."""
        form = posting_form(
            "Tasks\n- Review how we keep personal data\nWe store your personal data for a year."
        )
        self.assertEqual(len(_texts(form, "responsibilities")), 1)
        self.assertEqual(len(_texts(form, "other")), 1)

    def test_a_text_that_shows_no_parts(self) -> None:
        """It is better read as it is."""
        for text in ("", "\n\n", "Join our talent community!\nWe look forward to meeting you."):
            self.assertEqual(posting_form(text), {})
            self.assertEqual(sorted_posting(text, "", ""), [])

    def test_the_title_is_not_repeated(self) -> None:
        """The view has it above the form."""
        form = posting_form("BAKER (M/F)\nMissions\n- Faire du pain", "Baker (m/f) - Lyon", "")
        self.assertEqual({part: _texts(form, part) for part in form}, {
            "responsibilities": ["Faire du pain"],
        })  # fmt: skip


class HeadingsTest(unittest.TestCase):
    """What a heading is about, and which lines are none."""

    def test_a_heading_with_its_content(self) -> None:
        """One line can be both, and a long one begins the part."""
        long = f"Profil : élève en école de commerce, {'avec le goût du terrain, ' * 3}à Lyon"
        form = posting_form(
            f"Missions\n- Vendre\nDurée : 6 mois à Lyon\n- Conseiller\n{long}\nCurieux"
        )
        self.assertEqual(_texts(form, "conditions"), ["Durée : 6 mois à Lyon"])
        self.assertEqual(_texts(form, "responsibilities"), ["Vendre", "Conseiller"])
        self.assertEqual(_texts(form, "requirements"), [long, "Curieux"])

    def test_headings_inside_of_a_part(self) -> None:
        """The name of a project stays above its lines. One without lines is a line itself."""
        form = posting_form(
            "Vos missions\n"
            "Atelier de peinture :\n- Mélanger les couleurs\n"
            "Atelier de bois :\n- Scier des planches\n"
            "Rien ne suit :\n"
            "Profil\nCalme"
        )
        self.assertEqual(
            [(line.text, line.is_heading) for line in form["responsibilities"]],
            [
                ("Atelier de peinture :", True), ("Mélanger les couleurs", False),
                ("Atelier de bois :", True), ("Scier des planches", False),
                ("Rien ne suit :", False),
            ],
        )  # fmt: skip

    def test_what_only_looks_like_a_heading_stays(self) -> None:
        """A short line can be all that is said about something."""
        form = posting_form("Profil\nPatience\nForce de proposition\nMissions\n- Cuisiner")
        self.assertEqual(_texts(form, "requirements"), ["Patience", "Force de proposition"])

    def test_words_that_name_another_part_elsewhere(self) -> None:
        """A candidate is no application, a process no interview, and an offer can be a job."""
        for heading, part in (
            ("Candidate requirements", "requirements"),
            ("Profil souhaité", "requirements"),
            ("Dans le cadre du processus de vente, les missions sont :", "responsibilities"),
            ("Hiring process", "process"),
            ("Description de l'offre", "summary"),
            ("Les plus :", "preferred"),
        ):
            with self.subTest(heading):
                form = posting_form(f"Tasks\n- Bake\n{heading}\nSome words of this part")
                self.assertEqual(_part_of(form, "Some words"), part)

    def test_a_sentence_that_leads_on_is_kept(self) -> None:
        """What it says is not in the name of the part."""
        said = "We are looking for a gardener who loves roses and can stay for a year or two:"
        form = posting_form(f"{said}\n- Early mornings")
        self.assertEqual(_texts(form, "requirements"), [said, "Early mornings"])

    def test_the_lines_say_what_an_unknown_heading_is_about(self) -> None:
        """At least half of them begin like tasks, or like a profile."""
        form = posting_form(
            "Your daily menu\n- Bake the bread\n- Early, every day\n- Serve the guests\n"
            "Ingredients of our baker\n- Experience with sourdough\n- Ability to get up early"
        )
        self.assertEqual(
            _texts(form, "responsibilities"),
            ["Your daily menu", "Bake the bread", "Early, every day", "Serve the guests"],
        )
        self.assertEqual(
            _texts(form, "requirements"),
            ["Ingredients of our baker", "Experience with sourdough", "Ability to get up early"],
        )
        steps = "The day\n- Meet us\n- Bake a cake"
        said = posting_form(f"Tasks\n- Bake\nInterview process\n{steps}")
        self.assertEqual(_texts(said, "process"), ["The day", "Meet us", "Bake a cake"])

    def test_tasks_that_are_called_what_they_look_for(self) -> None:
        """Only where the profile has a heading of its own, and the tasks have none."""
        tasks = "- Lead the kitchen\n- Plan the week\n- Order the food"
        form = posting_form(f"What we're looking for:\n{tasks}\nRequirements\n- Patience")
        self.assertEqual(len(_texts(form, "responsibilities")), 4)
        self.assertEqual(_texts(form, "requirements"), ["Patience"])
        alone = posting_form(f"What we're looking for:\n{tasks}")
        self.assertEqual(list(alone), ["requirements"])

    def test_a_sentence_with_the_words_of_two_parts(self) -> None:
        """What it is about comes first, unless it only depends on it."""
        for heading, part in (
            ("Le stage vise à développer ces compétences de la forge :", "responsibilities"),
            ("En fonction du profil, les activités regroupent :", "responsibilities"),
            ("Activités du profil Boulanger :", "responsibilities"),
            ("Prérequis pour postuler :", "requirements"),
            ("Ce stage s'adresse à un profil curieux de la mission :", "requirements"),
            ("The successful candidate will possess these skills for the job:", "requirements"),
        ):
            with self.subTest(heading):
                form = posting_form(f"{heading}\n- Some words of this part")
                self.assertEqual(_part_of(form, "Some words"), part)

    def test_headings_right_below_headings(self) -> None:
        """ "Your team" can be what somebody leads, and a company tells about itself last."""
        form = posting_form(
            "What you will own\nYour team\n- Coach the bakers\nRequirements\n- Patience\n"
            "Golden Crust has been baking bread in the old town of the city since 1950, "
            "every day.\n"
            "We bake in the middle of the night, so that our guests have fresh bread "
            "at six o'clock.",
            "Head Baker",
            "Golden Crust",
        )
        self.assertEqual(_texts(form, "responsibilities"), ["Your team", "Coach the bakers"])
        self.assertEqual(_texts(form, "requirements"), ["Patience"])
        self.assertEqual(len(_texts(form, "team")), 2)

    def test_a_profile_in_sentences_after_a_list(self) -> None:
        """The list ends at the next heading, so that "we" below it says what is asked for."""
        asked = (
            "Senior experience in a bakery: we care about what you baked, "
            "not about how long you did it."
        )
        theirs = (
            "Golden Crust has forty shops between the harbor and the hills, "
            "and opens two more each year."
        )
        sought = (
            "Golden Crust is hiring a head baker for its oldest shop, "
            "right in the middle of the old town."
        )
        form = posting_form(
            f"Tasks\n- Bake bread\n{sought}\nWhat we expect from you\n{asked}\n{theirs}",
            "Head Baker",
            "Golden Crust",
        )
        self.assertEqual(_texts(form, "responsibilities"), ["Bake bread", sought])
        self.assertEqual(_texts(form, "requirements"), [asked])
        self.assertEqual(_texts(form, "team"), [theirs])

    def test_what_they_expect_can_be_the_tasks(self) -> None:
        """French postings tell the tasks as what "you" do, under what they expect."""
        form = posting_form(
            "Ce que nous attendons de vous\nVous pétrissez la pâte.\nVous menez l'équipe.\n"
            "Ce que nous recherchons\nVous aimez le pain.\nEt idéalement :\nUn permis"
        )
        tasks = ["Vous pétrissez la pâte.", "Vous menez l'équipe."]
        self.assertEqual(_texts(form, "responsibilities")[-2:], tasks)
        self.assertEqual(_texts(form, "requirements"), ["Vous aimez le pain."])
        self.assertEqual(_texts(form, "preferred")[-1:], ["Un permis"])

    def test_what_we_and_you_do_is_not_always_about_the_company(self) -> None:
        """ "We" is in the headings of every part, and only what follows tells which."""
        for heading, part in (
            ("What we look for in you", "requirements"),
            ("What we expect from you", "requirements"),
            ("Ce que nous recherchons", "requirements"),
            ("Wir suchen", "requirements"),
            ("To thrive in this position, you'll need:", "requirements"),
            ("What you offer", "requirements"),
            ("Even better if you have:", "preferred"),
            ("Bonus points if you have", "preferred"),
            ("Good to have", "preferred"),
            ("What we can do for you", "conditions"),
            ("How we take care of you", "conditions"),
            ("Das kannst du von uns erwarten", "conditions"),
            ("Les missions que nous vous proposons", "responsibilities"),
            ("Das vertrauen wir dir an", "responsibilities"),
            ("In this role, you will get to:", "responsibilities"),
            ("Selon les priorités de l'équipe, vous interviendrez sur :", "responsibilities"),
            ("Description de l'entreprise", "team"),
            ("Company background", "team"),
            ("Golden Crust is an equal opportunity employer", "other"),
            ("What to expect in our hiring process", "process"),
        ):
            with self.subTest(heading):
                form = posting_form(f"Tasks\n- Bake\n{heading}\n- Some words of this part")
                self.assertEqual(_part_of(form, "Some words"), part)

    def test_more_names_of_the_tasks_and_the_profile(self) -> None:
        """A typical day is the tasks, and strengths and behaviors are the profile."""
        for heading, part in (
            ("La tua giornata tipo", "responsibilities"),
            ("Hier ist Ihr Einsatz gefragt:", "responsibilities"),
            ("Il nostro futuro panettiere potresti essere tu se:", "requirements"),
            ("Deine Stärken", "requirements"),
            ("Behaviours:", "requirements"),
        ):
            with self.subTest(heading):
                form = posting_form(f"{heading}\n- Some words of this part")
                self.assertEqual(_part_of(form, "Some words"), part)


class SortedPostingTest(unittest.TestCase):
    """The form as the interface reads it."""

    def test_tools_have_their_own_part(self) -> None:
        """They stand between what is asked for and the conditions."""
        parts = sorted_posting(ENGLISH, "Boat Engineer", "Blue Harbor")
        self.assertEqual(
            [part.part for part in parts],
            [
                "responsibilities", "requirements", "preferred", "tools", "conditions", "process",
                "team", "other",
            ],
        )  # fmt: skip
        self.assertIn("Python", [line.text for line in parts[3].lines])


if __name__ == "__main__":
    unittest.main()
