"""Tests for the step that corrects the wording of a finished cover letter."""

import unittest
from unittest.mock import MagicMock, patch

from src.agents.coder import CoderAgent
from src.api.latex_stage import (
    RepairTarget,
    Stage2RenderSpec,
    generate_stage2_latex,
)
from src.api.schemas import DocumentType
from src.prompts.letter_editor_prompt import get_letter_editor_prompt
from src.prompts.strategy_rules import LETTER_BOLD_PER_PARAGRAPH, LETTER_PROSE_RULES
from src.utils.fact_checks import changed_fact
from src.utils.letter_editing import finish_letter
from src.utils.pii_shield import PIIShield

_RESULTS = (
    r"In the \textbf{2026 Acme \& Orbit Hackathon}, I collaborated in a \textbf{5-person team} "
    r"using \textbf{Python} to predict \textbf{corrosion}. Calibrating \textbf{XGBoost}, we "
    r"placed \textbf{Top 10 Finalist} with 0.21 kWh half-hourly test error and 0.35 kWh daily "
    r"with LightGBM (4,000+ rows)."
)
_START = (
    r"I hold a scholarship (2025 -- 2026) at \'Ecole Centrale, and I am available to start in "
    r"\textbf{July or August 2027}, whichever suits the team."
)
_LETTER = rf"""\documentclass{{article}}
\usepackage{{graphicx}}
\begin{{document}}
\textbf{{Acme Recruitment Team}}\\
Research\\
Lisbon, Portugal

\vspace{{3mm}}
Dear Hiring Manager,

\vspace{{3mm}}
{_RESULTS}

{_START}

\vspace{{5mm}}
Sincerely,\\[1.5mm]
\includegraphics[height=1.4cm]{{Signature.pdf}}\\
Ada Lovelace

\end{{document}}"""
_GOOD_RESULTS = (
    r"In the \textbf{2026 Acme \& Orbit Hackathon}, I collaborated in a 5-person team using "
    r"Python to predict corrosion. Calibrating XGBoost, we were \textbf{Top 10 finalists}, with "
    r"a half-hourly test error of \textbf{0.21 kWh} and a daily one of 0.35 kWh with LightGBM "
    r"over 4,000+ rows."
)
_GOOD_START = (
    r"I hold a scholarship (2025--2026) at École Centrale. I am available to start in "
    r"\textbf{July or August 2027}, whichever suits the team."
)


def _coder(answer: object, provider: str = "gemini") -> MagicMock:
    coder = MagicMock(provider=provider)
    if isinstance(answer, Exception):
        coder.edit_letter.side_effect = answer
    else:
        coder.edit_letter.return_value = answer
    return coder


def _finish(answer: object, provider: str = "gemini") -> str:
    return finish_letter(_LETTER, _coder(answer, provider), PIIShield(), "en")


class TestLetterEditing(unittest.TestCase):
    """
    A letter of December 23, 2026 proofread itself while it was written and still said
    "we placed Top 10 Finalist" and "0.0074 kWh half-hourly test RMSE", with 43 phrases
    in bold.
    """

    def test_good_edits_replace_the_paragraphs_and_nothing_else(self) -> None:
        """The address, the greeting and the signature are not even sent."""
        coder = _coder(f"[1] {_GOOD_RESULTS}\n\n[2] {_GOOD_START}\n")
        letter = finish_letter(_LETTER, coder, PIIShield(), "en")
        self.assertEqual(
            letter, _LETTER.replace(_RESULTS, _GOOD_RESULTS).replace(_START, _GOOD_START)
        )
        sent, language, records = coder.edit_letter.call_args.args
        self.assertEqual(sent, f"[1] {_RESULTS}\n\n[2] {_START}")
        self.assertEqual((language, records), ("en", ""))

    def test_the_editor_can_separate_facts_that_the_records_keep_apart(self) -> None:
        """A letter of December 23, 2026 made one fact of a game the purpose of another."""
        candidate = {
            "contact": {"email": "ada@example.com"},
            "projects": [
                {
                    "_id": "6a99",
                    "name": {"en": "Maze Game"},
                    "briefDescription": {"en": "Built a game."},
                    "detailedDescription": {
                        "en": ["Rendered **10,000 polygons**.", "Wrote a search for paths."]
                    },
                },
                {"name": {"en": "Untold"}},
            ],
            "experiences": [
                {
                    "company": {"en": "Acme"},
                    "title": {"en": "Tutor"},
                    "briefDescription": {"en": "Answered ada@example.com."},
                }
            ],
            "volunteering": None,
        }
        tied = (
            "In a 2-person team, I co-developed the Maze Game, and we wrote a search for paths "
            "to render 10,000 polygons."
        )
        apart = (
            "In a 2-person team, I co-developed the Maze Game. We wrote a search for paths, and "
            "the game renders 10,000 polygons."
        )
        coder = _coder(f"[1] {apart}")
        shield = PIIShield.from_professional_data(candidate)
        self.assertEqual(finish_letter(tied, coder, shield, "en", candidate), apart)
        records = coder.edit_letter.call_args.args[2]
        self.assertIn(
            "- Maze Game: Rendered 10,000 polygons. Wrote a search for paths.\n- Acme, Tutor: ",
            records,
        )
        for hidden in ("ada@example.com", "Untold", "6a99", "**"):
            self.assertNotIn(hidden, records)

    def test_an_edit_that_changes_a_fact_is_refused(self) -> None:
        """The other paragraph still gets its edit."""
        for name, right, wrong in (
            ("number", "0.21", "0.12"),
            (
                "swapped numbers",
                "0.21 kWh} and a daily one of 0.35",
                "0.35 kWh} and a daily one of 0.21",
            ),
            ("missing number", " over 4,000+ rows", ""),
            ("missing name", " Orbit", " partner"),
            ("new name", "using Python", "using Python and MATLAB"),
            ("swapped tools", "Calibrating XGBoost, we", "With LightGBM and XGBoost, we"),
            ("bigger role", "I collaborated in a", "I led a"),
            ("no team", "I collaborated in a 5-person team", "I took part among 5 people"),
        ):
            with self.subTest(change=name):
                self.assertIn(right, _GOOD_RESULTS)
                bad = _GOOD_RESULTS.replace(right, wrong)
                letter = _finish(f"[1] {bad}\n\n[2] {_GOOD_START}")
                self.assertIn("we placed Top 10 Finalist", letter)
                self.assertNotIn(bad, letter)
                self.assertIn(_GOOD_START, letter)

    def test_the_start_date_stays_a_choice(self) -> None:
        """An editor may not turn two possible months into a period."""
        bad = _GOOD_START.replace("July or August", "July and August")
        letter = _finish(f"[1] {_GOOD_RESULTS}\n\n[2] {bad}")
        self.assertIn("July or August 2027", letter)
        self.assertNotIn("July and August", letter)

    def test_an_edit_that_breaks_the_latex_or_the_length_is_refused(self) -> None:
        """A paragraph must still compile and fit on the page."""
        for name, bad in (
            ("comment", _GOOD_START.replace("whichever", "100% whichever")),
            ("ampersand", _GOOD_RESULTS.replace(r"\&", "&")),
            ("brace", _GOOD_START.replace("2027}", "2027")),
            ("command", _GOOD_START.replace(r"\textbf", r"\input")),
            ("line break", _GOOD_START.replace("whichever", r"\\ whichever")),
            ("longer", _GOOD_START + " I would gladly tell you more about all of this work."),
            ("shorter", r"I can start in \textbf{July or August 2027}."),
        ):
            with self.subTest(change=name):
                number = 1 if bad.startswith("In the") else 2
                self.assertNotIn(bad, _finish(f"[{number}] {bad}"))

    def test_the_letter_survives_an_editor_that_fails(self) -> None:
        """A quota error or an empty answer costs the edit, never the letter."""
        with self.assertLogs("src.utils.letter_editing", level="WARNING"):
            after_error = _finish(RuntimeError("quota"))
        self.assertEqual(after_error, _finish(""))
        self.assertIn("we placed Top 10 Finalist", after_error)

    def test_bold_and_years_are_tidied_without_a_model(self) -> None:
        """Local models never edit, and their letters get the free corrections too."""
        coder = _coder("[1] Anything.", provider="ollama")
        letter = finish_letter(_LETTER, coder, PIIShield(), "en")
        coder.edit_letter.assert_not_called()
        paragraph = next(line for line in letter.splitlines() if line.startswith("In the"))
        self.assertEqual(paragraph.count(r"\textbf{"), LETTER_BOLD_PER_PARAGRAPH)
        self.assertIn("to predict corrosion. Calibrating XGBoost, we placed Top 10", paragraph)
        self.assertIn("(2025--2026)", letter)
        self.assertIn(r"\textbf{Acme Recruitment Team}\\", letter)

    def test_a_list_of_what_the_resume_contains_is_removed(self) -> None:
        """A letter promised "coursework" that the attached resume did not have."""
        ask = "I can start in July or August 2027; would a later start than June be possible?"
        thanks = "Thank you for your time and consideration of my application."
        for language, tour in (
            ("en", "My attached resume lists my coursework, a 3.9/4.0 GPA and Node.js projects."),
            ("en", "The resume gives more details."),
            ("fr", "Mon CV ci-joint détaille mes cours et mes projets."),
            ("pt-br", "Meu currículo em anexo apresenta meus projetos."),
        ):
            with self.subTest(tour=tour):
                for text in (f"{ask} {tour} {thanks}", f"{tour} {ask} {thanks}"):
                    letter = finish_letter(text, _coder("", "ollama"), PIIShield(), language)
                    self.assertEqual(letter, f"{ask} {thanks}")
        # A sentence that says more than that is left alone.
        both = f"{ask} My resume is attached; I would welcome an interview with your team."
        self.assertEqual(finish_letter(both, _coder("", "ollama"), PIIShield(), "en"), both)

    def test_a_university_gets_its_article_in_english(self) -> None:
        """The editor left "at Federal University of ..." as it was."""
        text = (
            "I study at Federal University of Acre, moved from University of Lisbon and met "
            "people of Delft University of Technology and the University of Porto."
        )
        fixed = text.replace("at Federal", "at the Federal").replace("from Univ", "from the Univ")
        self.assertEqual(finish_letter(text, _coder("", "ollama"), PIIShield(), "en"), fixed)
        self.assertEqual(finish_letter(text, _coder("", "ollama"), PIIShield(), "fr"), text)

    def test_the_address_names_the_company_once(self) -> None:
        """The team's line repeated the company of the line below it."""
        letter = _LETTER.replace("Research\\\\", "Acme\\\\")
        self.assertIn("\\textbf{Acme Recruitment Team}\\\\\nAcme\\\\", letter)
        finished = finish_letter(letter, _coder("", "ollama"), PIIShield(), "en")
        self.assertIn("\\textbf{Recruitment Team}\\\\\nAcme\\\\\nLisbon", finished)
        alone = letter.replace("{Acme Recruitment Team}", "{Acme}")
        self.assertIn(
            "\\textbf{Acme}\\\\", finish_letter(alone, _coder("", "ollama"), PIIShield(), "en")
        )

    def test_bold_with_commands_inside_is_unwrapped_whole(self) -> None:
        """Nested braces and escaped ones keep the paragraph balanced."""
        bold = " ".join([r"\textbf{one}"] * 3)
        text = (
            f"The words {bold} come before "
            r"\textbf{the \textit{nested} \} brace} and the rest of this long enough sentence."
        )
        letter = finish_letter(text, _coder("", "ollama"), PIIShield(), "en")
        self.assertIn(r"before the \textit{nested} \} brace and the rest", letter)
        broken = text.replace("brace} and", "brace and")
        self.assertIn(
            r"before the \textit{nested} \} brace and",
            finish_letter(broken, _coder("", "ollama"), PIIShield(), "en"),
        )

    def test_french_accents_and_markdown_are_read_as_the_same_text(self) -> None:
        """The editor may type "ç" for "\\c{c}" and "**" for bold."""
        original = (
            r"J'ai \'et\'e fran\c{c}ais de coeur \`a Lyon chez Acme, et je suis disponible \`a "
            r"partir de juillet ou ao\^ut 2027 pour ce stage."
        )
        edited = (
            "J'ai été français de cœur à Lyon chez Acme, et je suis disponible à partir de "
            "**juillet ou août 2027** pour ce stage."
        )
        letter = finish_letter(original, _coder(f"[1] {edited}"), PIIShield(), "fr")
        self.assertIn(r"\textbf{juillet ou août 2027}", letter)
        wrong = edited.replace("ou août", "et août")
        self.assertEqual(
            finish_letter(original, _coder(f"[1] {wrong}"), PIIShield(), "fr"), original
        )

    def test_personal_details_are_masked_before_a_cloud_model_reads_them(self) -> None:
        """And put back in the letter afterwards."""
        shield = PIIShield.from_professional_data({"contact": {"email": "ada@example.com"}})
        text = "Please write to me at ada@example.com at any time, and I will gladly answer you."
        coder = MagicMock(provider="gemini")
        coder.edit_letter.side_effect = lambda sent, *_: sent.replace("Please write", "Write")
        letter = finish_letter(text, coder, shield, "en")
        self.assertNotIn("ada@example.com", coder.edit_letter.call_args.args[0])
        self.assertEqual(letter, text.replace("Please write", "Write"))

    def test_the_pipeline_edits_letters_and_not_resumes(self) -> None:
        """The edit runs on the assembled document, once."""
        documents: tuple[tuple[DocumentType, int], ...] = (("cover_letter", 1), ("resume", 0))
        for document_type, calls in documents:
            with self.subTest(document=document_type):
                coder = _coder(f"[1] {_GOOD_RESULTS}")
                coder.generate_latex.return_value = f"Dear Hiring Manager,\n\n{_RESULTS}\n"
                latex = generate_stage2_latex(
                    Stage2RenderSpec(
                        provider="gemini",
                        coder=coder,
                        shield=PIIShield(),
                        clean_fn=str,
                        target=RepairTarget(document_type, "en", "targeted_resume", None),
                        sanitized_data={
                            "name": "Ada Lovelace",
                            "projects": [{"name": "Engine", "briefDescription": "Built it."}],
                        },
                    ),
                    "BLUEPRINT",
                )
                self.assertEqual(coder.edit_letter.call_count, calls)
                self.assertIs(_GOOD_RESULTS in latex, bool(calls))
                if calls:
                    self.assertEqual(coder.edit_letter.call_args.args[2], "- Engine: Built it.")

    def test_the_editor_reads_the_rules_and_the_letter_only(self) -> None:
        """The same prose rules as the writing steps, with a little thinking."""
        prompt = get_letter_editor_prompt("[1] Bonjour.", "fr")
        self.assertIn(LETTER_PROSE_RULES, prompt)
        self.assertIn("French", prompt)
        self.assertTrue(prompt.rstrip().endswith("[1] Bonjour."))
        self.assertNotIn("Records", prompt)
        with_records = get_letter_editor_prompt("[1] Bonjour.", "fr", "- Engine: Built it.")
        self.assertIn("FACTS AS RECORDED", with_records)
        self.assertTrue(
            with_records.endswith("- Engine: Built it.\n\nLetter:\n[1] Bonjour.\n")
        )
        with patch("src.agents.coder.AgentFactory.create_agent") as create:
            create.return_value.generate.return_value = "[1] Bonjour !"
            answer = CoderAgent(provider="gemini").edit_letter("[1] Bonjour.", "fr")
        self.assertEqual(answer, "[1] Bonjour !")
        self.assertEqual(create.return_value.generate.call_args.kwargs["prompt"], prompt)


class TestChangedFact(unittest.TestCase):
    """The free check behind the editor."""

    def test_wording_is_free_and_facts_are_not(self) -> None:
        """Plurals, sentence capitals and number notation are wording."""
        original = "We were Top 5 Finalist in Lyon. The error was 10,000 with C++ and 3D maps."
        for edited, changed in (
            ("In Lyon, we were Top 5 finalists. With C++ and 3D maps, the error was 10 000.", ""),
            (original.replace("10,000", "1,000"), "changed a number"),
            (original.replace(" in Lyon", ""), "dropped a name"),
            (original.replace("3D", "2D"), "dropped a name"),
            (original.replace("Lyon", "Lyon, France"), "added a name"),
            (original.replace("The error was", "I managed an error of"), "made a claim bigger"),
        ):
            with self.subTest(edited=edited):
                self.assertEqual(changed_fact(original, edited), changed)


if __name__ == "__main__":
    unittest.main()
