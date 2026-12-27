"""
Tests for what a model answers about a one-page resume: the form may be loose, and the facts
and the room on the page may not.
"""

from __future__ import annotations

import json
import unittest
from typing import Any
from unittest.mock import MagicMock, patch

from src.agents.base import GeminiAgent, OllamaAgent
from src.agents.reasoner import ReasonerAgent
from src.config import Config
from src.prompts.entry_choice_prompt import get_entry_choice_prompt
from src.prompts.strategy_rules import CulturalStandard, is_one_page_resume, page_budget
from src.utils.entry_choice import EntryOffer
from src.utils.resume_content import ResumeChoice
from src.utils.summary_facts import FactSources
from tests.shared_fixtures import StubAgent

DETAILS = [
    "Built a **LightGBM** model on 4,000 rows, for a team.",
    "Cut the latency from 12 ms to 3 ms.",
    "Wrote the documentation.",
]
DATA: dict[str, Any] = {
    "projects": [
        {"ref": f"proj-{n}", "name": f"Project {n}", "detailedDescription": DETAILS}
        for n in range(1, 6)
    ],
    "experiences": [
        {"ref": f"exp-{n}", "company": f"Company {n}", "briefDescription": "Built tools in Java."}
        for n in range(1, 6)
    ],
    "education": [
        {"ref": "edu-1", "institution": "New School"},
        {"ref": "edu-2", "institution": "Double Degree", "metadata": {"ongoing": True}},
        {"ref": "edu-3", "institution": "Old School"},
    ],
    "achievements": [{"ref": f"award-{n}", "event": f"Award {n}"} for n in range(1, 6)],
    "interests": [{"ref": f"int-{n}", "title": f"Interest {n}"} for n in range(1, 6)],
}
ABOUT = "Engineer of careful machines."
OWN = f"{json.dumps(DATA)}\n{ABOUT}"
ASKED = "Rust internship at Vexillo for 6 months from July 2027."


def _offer(
    strategy: str = "targeted_resume",
    standard: CulturalStandard = "anglo_saxon",
    *,
    data: dict[str, Any] | None = None,
    about: str = ABOUT,
) -> EntryOffer:
    return EntryOffer(
        candidate=data or DATA,
        stored=data or DATA,
        budget=page_budget(strategy, standard),
        sources=FactSources(OWN, ASKED, "en"),
        about=about,
        has_headline=strategy == "networking_resume",
    )


def _read(answer: Any, offer: EntryOffer | None = None) -> ResumeChoice:
    text = answer if isinstance(answer, str) else json.dumps(answer, ensure_ascii=False)
    choice = (offer or _offer()).read(text)
    assert choice is not None
    return choice


def _work(choice: ResumeChoice) -> list[str]:
    return [ref for ref in choice.refs if ref.startswith(("proj", "exp"))]


class ReadingTheAnswerTest(unittest.TestCase):
    """Local models rarely keep to the form they are given."""

    def test_the_asked_form_is_read_whole(self) -> None:
        """Entries in their order, reasons, target matches and the summary."""
        choice = _read(
            {
                "entries": [
                    {"ref": "exp-4", "why": "Real users.", "target": True},
                    {"ref": "proj-5", "why": "Built for 4,000 rows."},
                    {"ref": "award-3", "why": "A win."},
                ],
                "summary": "Engineer of **LightGBM** models.",
            }
        )
        self.assertEqual(_work(choice)[:2], ["exp-4", "proj-5"])
        self.assertEqual(choice.target_matches, {"exp-4"})
        self.assertEqual(choice.reasons["proj-5"], "Built for 4,000 rows.")
        self.assertIn("award-3", choice.refs)
        self.assertEqual(choice.summary, "Engineer of **LightGBM** models.")
        self.assertEqual(choice.headline, "")

    def test_other_forms_give_the_same_entries(self) -> None:
        """Lists of refs, sections, keys as refs, other spellings, and text around it all."""
        for answer in (
            {"entries": ["proj-3", "exp-2"]},
            {"entries": "proj-3, exp-2"},
            {"projects": [{"id": "PROJ-3"}], "experiences": [{"ref": "`exp-2`"}]},
            {"entries": {"proj-3": "It fits.", "exp-2": {"why": "It fits."}}},
            {"entries": [["Project 3"], "experience_2"]},
            [{"ref": "proj-3"}, {"ref": "exp-2"}],
            'Here it is:\n```json\n{"entries": ["proj-3", "exp-2"]}\n```',
            "I choose proj-3 first, and then exp-2.",
            '{"entries": [{"ref": "proj-3", "why": "A."}, {"ref": "exp-2", "why": "B',
        ):
            with self.subTest(answer=answer):
                self.assertEqual(_work(_read(answer))[:2], ["proj-3", "exp-2"])

    def test_broken_json_keeps_its_whole_parts(self) -> None:
        """A cut answer loses only what was cut."""
        broken = (
            '{"summary": "Engineer of \\"careful\\" machines.", "entries": ['
            '{"ref": "proj-3", "why": "It fits.", "target": true}, {bad}, {"ref": "exp-'
        )
        choice = _read(broken)
        self.assertEqual(choice.summary, 'Engineer of "careful" machines.')
        self.assertEqual(choice.reasons, {"proj-3": "It fits."})
        self.assertEqual(choice.target_matches, {"proj-3"})

    def test_a_ref_inside_a_text_is_no_choice(self) -> None:
        """A reason may talk about another entry."""
        choice = _read({"entries": [{"ref": "proj-5", "why": "exp-5"}], "summary": "proj-4"})
        self.assertEqual(_work(choice)[0], "proj-5")
        self.assertNotIn("proj-4", choice.refs)
        self.assertNotIn("exp-5", choice.refs)

    def test_an_answer_that_names_nothing_is_no_choice(self) -> None:
        """Neither is one that only names entries that do not exist, or no work at all."""
        for answer in ("", "Sorry.", '{"entries": []}', "proj-9, exp-77", '["edu-1"]'):
            with self.subTest(answer=answer):
                self.assertIsNone(_offer().read(answer))

    def test_a_profile_without_work_needs_none_named(self) -> None:
        """There is nothing to choose, so the rest of the answer counts."""
        choice = _read({"summary": "Hi."}, _offer(data={"education": DATA["education"]}))
        self.assertEqual((choice.refs, choice.target_matches), (("edu-2",), frozenset()))


class RoomOnThePageTest(unittest.TestCase):
    """The choice always fills the page, and never more than that."""

    def test_too_many_entries_are_cut_from_the_end(self) -> None:
        """The most relevant come first, so the last ones go."""
        every = [entry["ref"] for section in DATA.values() for entry in section]
        choice = _read({"entries": every})
        self.assertEqual(
            _work(choice), ["proj-1", "proj-2", "proj-3", "exp-1", "exp-2", "exp-3"]
        )
        self.assertEqual([ref for ref in choice.refs if "award" in ref], every[13:16])
        self.assertNotIn("int-1", choice.refs)
        continental = _read({"entries": every}, _offer(standard="continental"))
        self.assertEqual(sum("award" in ref for ref in continental.refs), 2)
        self.assertEqual(sum("int" in ref for ref in continental.refs), 3)

    def test_too_few_entries_are_completed_with_the_newest(self) -> None:
        """A page left half empty is worse than an entry nobody asked for."""
        choice = _read({"entries": ["exp-5"]})
        self.assertEqual(
            _work(choice), ["exp-5", "exp-1", "exp-2", "proj-1", "proj-2", "proj-3"]
        )
        handout = _read({"entries": ["proj-5"]}, _offer("networking_resume"))
        self.assertEqual(len(_work(handout)), 8)
        self.assertEqual(sum(ref.startswith("exp") for ref in handout.refs), 3)
        self.assertFalse(any(ref.startswith("award") for ref in handout.refs))

    def test_a_degree_under_way_is_always_shown(self) -> None:
        """Employers ask for it first; the page has room for two."""
        self.assertIn("edu-2", _read({"entries": ["proj-1"]}).refs)
        named = _read({"entries": ["proj-1", "edu-1", "edu-3"]})
        self.assertEqual([ref for ref in named.refs if "edu" in ref], ["edu-2", "edu-1"])

    def test_a_targeted_resume_always_has_a_target_match(self) -> None:
        """The most relevant entry when none is flagged, and never more than fit."""
        self.assertEqual(_read({"entries": ["exp-2", "proj-1"]}).target_matches, {"exp-2"})
        said = {"entries": [{"ref": f"proj-{n}", "tag": "[TARGET MATCH]"} for n in (1, 2, 3)]}
        self.assertEqual(_read(said).target_matches, {"proj-1", "proj-2"})
        listed = {"entries": ["proj-1", "exp-1"], "target_matches": ["exp-1"]}
        self.assertEqual(_read(listed).target_matches, {"exp-1"})
        for strategy in ("generalist_online_resume", "networking_resume"):
            self.assertEqual(_read(said, _offer(strategy)).target_matches, frozenset())


class KeptEntriesTest(unittest.TestCase):
    """An answer about entries that are chosen already changes only their order."""

    KEPT = ("edu-3", "proj-1", "proj-4", "exp-2", "exp-5", "award-5")

    def _read_kept(self, answer: Any, standard: CulturalStandard = "anglo_saxon") -> ResumeChoice:
        return _offer(standard=standard).read_kept(json.dumps(answer), self.KEPT)

    def test_all_of_them_are_shown_in_the_order_of_the_answer(self) -> None:
        """One it adds is not, and one it leaves out comes last."""
        choice = self._read_kept({"entries": ["exp-5", "proj-2", "edu-1", "proj-4", "award-1"]})
        self.assertEqual(
            choice.refs, ("exp-5", "proj-4", "proj-1", "exp-2", "edu-3", "award-5")
        )
        self.assertEqual(choice.target_matches, {"exp-5"})

    def test_as_many_answer_the_job_as_the_page_has_room_for(self) -> None:
        """With their reasons; one that is not kept cannot."""
        said = [{"ref": ref, "target": True, "why": f"{ref}!"} for ref in ("proj-5", *self.KEPT)]
        choice = self._read_kept({"entries": said, "summary": "Engineer of careful machines."})
        self.assertEqual(choice.target_matches, {"proj-1", "proj-4"})
        self.assertNotIn("proj-5", choice.reasons)
        self.assertEqual(choice.summary, "Engineer of careful machines.")
        one = self._read_kept({"entries": said}, "continental")
        self.assertEqual(one.target_matches, {"proj-1"})

    def test_an_unreadable_answer_leaves_the_stored_order(self) -> None:
        """And the stored summary; the entries are what the person asked for."""
        choice = _offer().read_kept("I cannot do that.", self.KEPT)
        self.assertEqual(choice.refs, ("proj-1", "proj-4", "exp-2", "exp-5", "edu-3", "award-5"))
        self.assertEqual((choice.target_matches, choice.summary), ({"proj-1"}, ABOUT))

    def test_interests_come_in_where_the_page_has_a_place_for_them(self) -> None:
        """The earlier resume may have followed the other conventions."""
        self.assertEqual(self._read_kept({}, "continental").refs[-3:], ("int-1", "int-2", "int-3"))
        kept = _offer(standard="continental").read_kept("{}", [*self.KEPT, "int-5"])
        self.assertEqual([ref for ref in kept.refs if "int" in ref], ["int-5"])


class TextsOfTheAnswerTest(unittest.TestCase):
    """What the model writes is used only when it can be printed and has a source."""

    def _bullets(self, *asked: Any, ref: str = "proj-1") -> tuple[str, ...]:
        said = {"entries": [{"ref": ref, "target": True, "bullets": list(asked)}]}
        return _read(said).bullets.get(ref, ())

    def test_details_are_picked_by_number(self) -> None:
        """In their own order, and only those that exist."""
        self.assertEqual(self._bullets(3, "1", 9, 0, None), (DETAILS[0], DETAILS[2]))
        self.assertEqual(self._bullets(), ())
        self.assertEqual(self._bullets(1, ref="exp-1"), ())

    def test_a_shortened_detail_needs_the_same_facts(self) -> None:
        """Otherwise the stored one is shown."""
        self.assertEqual(
            self._bullets({"n": 2, "text": "Cut the latency by 3 ms."}), (DETAILS[1],)
        )
        shorter = "Cut the latency to 3 ms."
        self.assertEqual(self._bullets({"n": 2, "text": shorter}), (shorter,))
        self.assertEqual(self._bullets({"number": 3, "text": ""}), (DETAILS[2],))
        self.assertEqual(self._bullets({"n": 3, "text": "Led the documentation."}), (DETAILS[2],))

    def test_a_summary_without_a_source_gives_way_to_the_stored_one(self) -> None:
        """Without a stored one, the sentences that have a source stay."""
        invented = "Engineer of LightGBM models. Skilled in Rust."
        answer = {"entries": ["proj-1"], "summary": invented}
        self.assertEqual(_read(answer).summary, ABOUT)
        self.assertEqual(_read(answer, _offer(about="")).summary, "Engineer of LightGBM models.")
        self.assertEqual(_read({"entries": ["proj-1"]}).summary, ABOUT)

    def test_reasons_with_a_new_number_are_left_out(self) -> None:
        """The number may come from the posting, which a reason talks about."""
        said = {"proj-1": "Fits the 6 months.", "proj-2": "Used by 900 people."}
        self.assertEqual(_read(said).reasons, {"proj-1": "Fits the 6 months."})

    def test_the_marks_of_a_model_are_cleaned(self) -> None:
        """LaTeX and list marks become plain text; what a page cannot show is not used."""
        for written, shown in (
            (r"- Engineer of \textbf{LightGBM} \& Java", "Engineer of **LightGBM** & Java"),
            (r"1. Engineer of \emph{careful} machines", "Engineer of *careful* machines"),
            ("Engineer of ``careful'' machines", "Engineer of “careful” machines"),
            ("Engineer of 12~ms loops", "Engineer of 12\u00a0ms loops"),
            ("Engineer of **careful machines", "Engineer of careful machines"),
            (r"\section{Engineer}", ABOUT),
            ('Engineer [Why?](#why "Good")', ABOUT),
            ("Engineer [TARGET MATCH]", ABOUT),
            ("Engineer <!-- hidden -->", ABOUT),
        ):
            with self.subTest(written=written):
                self.assertEqual(
                    _read({"entries": ["proj-1"], "summary": written}).summary, shown
                )

    def test_a_headline_keeps_only_what_somebody_said(self) -> None:
        """In capitals; a placeholder or an invented duration goes, and the rest stays."""
        offer = _offer("networking_resume")
        for written, shown in (
            (
                "**Seeking Rust internship -- 6 months -- start: July 2027.**",
                "SEEKING RUST INTERNSHIP -- 6 MONTHS -- START: JULY 2027",
            ),
            ("Seeking internship: <ROLE> | 6 months", "6 MONTHS"),
            ("Seeking an internship – 9 months", "SEEKING AN INTERNSHIP"),
            (None, ""),
        ):
            with self.subTest(written=written):
                answer = {"entries": ["proj-1"], "headline": written}
                self.assertEqual(_read(answer, offer).headline, shown)
        self.assertEqual(_read({"entries": ["proj-1"], "headline": "SEEKING"}).headline, "")


class PromptTest(unittest.TestCase):
    """One prompt for every model, with the rules of its strategy."""

    def _prompt(
        self, strategy: str, standard: CulturalStandard = "anglo_saxon", language: str = "en"
    ) -> str:
        return get_entry_choice_prompt(
            "Rust internship.",
            {
                "name": "Ada Lovelace",
                "contact": {"email": "ada@example.com"},
                "projects": [{"ref": "proj-1", "name": "Engine", "url": "https://a.test/x"}],
                "about": "Text",
                "languages": ["English"],
            },
            strategy=strategy,
            target_language=language,
            cultural_standard=standard,
        )

    def test_each_strategy_asks_for_what_its_page_holds(self) -> None:
        """Counts come from the same budget that caps the answer."""
        targeted = self._prompt("targeted_resume")
        self.assertIn("3 projects and 3 experiences", targeted)
        self.assertIn("at most 2 in all", targeted)
        self.assertIn('"target": true}', targeted)
        self.assertNotIn("interests, those", targeted)
        continental = self._prompt("targeted_resume", "continental", "fr")
        self.assertIn("At most 2 achievements", continental)
        self.assertIn("At most 3 interests", continental)
        self.assertIn("(the first is 1). At most 3.", continental)
        generalist = self._prompt("generalist_online_resume")
        self.assertIn("the strongest first", generalist)
        for absent in ('"target"', "Clarifications", '"headline"'):
            self.assertNotIn(absent, generalist)
        handout = self._prompt("networking_resume")
        self.assertIn("8 projects and experiences together: 5 projects and 3 experiences", handout)
        self.assertIn('"headline": "..."', handout)
        self.assertNotIn("achievements.", handout)

    def test_contact_data_and_links_are_not_sent(self) -> None:
        """No choice depends on them, and what is not sent cannot leak."""
        prompt = self._prompt("targeted_resume")
        for private in ("Ada Lovelace", "ada@example.com", "https://a.test/x"):
            self.assertNotIn(private, prompt)
        self.assertIn('{"ref":"proj-1","name":"Engine"}', prompt)

    def test_only_a_one_page_resume_is_a_choice(self) -> None:
        """Letters and the Master CV are still written as texts."""
        self.assertTrue(is_one_page_resume("resume", "networking_resume"))
        self.assertFalse(is_one_page_resume("resume", "master_cv"))
        self.assertFalse(is_one_page_resume("cover_letter", "targeted_resume"))


class JsonModeTest(unittest.TestCase):
    """The providers hold a model to JSON where they can."""

    def test_the_reasoner_asks_for_json_only_for_a_choice(self) -> None:
        """With either set of cloud prompts, and in a local model."""
        for provider in ("gemini", "ollama"):
            for is_compact in (True, False):
                stub = StubAgent("{}")
                with (
                    patch("src.agents.reasoner.AgentFactory.create_agent", return_value=stub),
                    patch.object(Config, "COMPACT_CLOUD_PROMPTS", is_compact),
                ):
                    reasoner = ReasonerAgent(model_name="m", provider=provider)
                    reasoner.analyze_and_filter("Job", {}, strategy="targeted_resume")
                    reasoner.analyze_and_filter("Job", {}, strategy="master_cv")
                self.assertEqual([call["json_answer"] for call in stub.calls], [True, False])
                self.assertIn("Return ONLY this JSON object", stub.calls[0]["prompt"])

    @patch("src.agents.base.ollama.Client")
    def test_ollama_holds_a_model_to_json_unless_it_thinks(self, client_cls: MagicMock) -> None:
        """Its thoughts come first, and are no JSON."""
        client = client_cls.return_value
        client.generate.return_value = {"response": "{}"}
        for think, expected in ((False, "json"), (True, None)):
            OllamaAgent().generate("Q", "qwen3.5:4b", think=think, json_answer=True)
            self.assertEqual(client.generate.call_args.kwargs.get("format"), expected)
        OllamaAgent().generate("Q", "qwen3.5:4b", think=False)
        self.assertNotIn("format", client.generate.call_args.kwargs)

    @patch("src.agents.base.genai.Client")
    def test_gemini_answers_with_the_json_type(self, client_cls: MagicMock) -> None:
        """With or without a depth of thinking."""
        generate = client_cls.return_value.models.generate_content
        generate.return_value = MagicMock(text="{}")
        agent = GeminiAgent(api_key="key")
        for think in (None, True):
            agent.generate("Q", "gemini-3.5-flash-lite", think=think, json_answer=True)
            config = generate.call_args.kwargs["config"]
            self.assertEqual(config.response_mime_type, "application/json")
        agent.generate("Q", "gemini-3.5-flash-lite", think=True)
        self.assertIsNone(generate.call_args.kwargs["config"].response_mime_type)


if __name__ == "__main__":
    unittest.main()
