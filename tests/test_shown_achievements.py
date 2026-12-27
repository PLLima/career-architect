"""Tests for the achievements of a one-page resume: results first, and none told twice."""

from __future__ import annotations

import json
import unittest
from dataclasses import replace
from pathlib import Path
from typing import Any
from unittest.mock import MagicMock

from src.api.blueprint_stage import write_blueprint
from src.prompts.local_prompts import get_section_titles
from src.utils.shared_selection import SharedSelection
from src.utils.shown_achievements import (
    only_took_part,
    with_results_first,
    without_told,
)
from tests.shared_fixtures import choice_answer
from tests.test_shared_selection import REASONS, SUMMARY, job_for, stub_reasoner

HACKATHON = {"event": "Airbus & IBM Hackathon", "awardOrRole": "Top 10 Finalist"}
SCHOLARSHIP = {"event": "BRAFITEC Excellence Scholarship", "awardOrRole": "Top 100 Nationwide"}


class ShownAchievementsTest(unittest.TestCase):
    """Which achievements the list keeps, by `ref`, newest first."""

    def setUp(self) -> None:
        self.offered: dict[str, dict[str, Any]] = {
            "award-1": dict(HACKATHON),
            "award-2": dict(SCHOLARSHIP),
        }

    def _with_role(self, role: str, outcome: str = "") -> None:
        self.offered["award-1"] |= {"awardOrRole": role, "metadata": {"outcome": outcome}}

    def test_an_event_that_the_page_names_is_not_listed_again(self) -> None:
        """Years, case and emphasis aside; a part of a name, or a longer one, tells nothing."""
        both = ["award-1", "award-2"]
        for text, left in (
            ("Top 10 at the *2026 AIRBUS & IBM Hackathon*.", ["award-2"]),
            ("Built for the Airbus & IBM Hackathons league.", both),
            ("Awarded the BRAFITEC scholarship.", both),
            ("", both),
        ):
            with self.subTest(text=text):
                self.assertEqual(without_told(both, self.offered, text, "en"), left)

    def test_a_result_takes_the_place_of_a_plain_participation(self) -> None:
        """An older medal or scholarship goes before a recent "Participant"."""
        self._with_role("Participant")
        self.assertEqual(with_results_first(["award-1"], self.offered, "", "en"), ["award-2"])

    def test_a_participation_fills_a_place_that_would_stay_empty(self) -> None:
        """It stays when every result is shown already, or told by another entry."""
        self._with_role("Participant")
        both = ["award-1", "award-2"]
        self.assertEqual(with_results_first(both, self.offered, "", "en"), both)
        told = "Won the BRAFITEC Excellence Scholarship."
        self.assertEqual(with_results_first(["award-1"], self.offered, told, "en"), ["award-1"])

    def test_the_outcome_field_decides_before_the_words(self) -> None:
        """A selection is a result, and the owner's choice counts more than the text."""
        for role, outcome, is_weak in (
            ("Selected Participant (100+ Builders)", "", False),
            ("Participant", "result", False),
            ("Team Member", "participation", True),
            ("Participação 2026", "", True),
        ):
            with self.subTest(role=role, outcome=outcome):
                self._with_role(role, outcome)
                self.assertIs(only_took_part(self.offered["award-1"], "en"), is_weak)

    def test_the_list_of_achievements_judges_the_words_the_same_way(self) -> None:
        """The interface filters and labels them by the same examples."""
        examples = json.loads(
            Path(__file__).with_name("entry_examples.json").read_text(encoding="utf-8")
        )["tookPart"]
        for is_weak, roles in ((True, examples["yes"]), (False, examples["no"])):
            for role in roles:
                with self.subTest(role=role):
                    self._with_role(role)
                    self.assertIs(only_took_part(self.offered["award-1"], "en"), is_weak)

    def test_every_language_of_a_run_leaves_a_told_one_out(self) -> None:
        """The section goes when none is left, and only what a reader sees tells an event."""
        reasoner = stub_reasoner(
            choice_answer({**REASONS, "edu-1": "Like the Airbus & IBM Hackathon."}, SUMMARY)
        )
        english = job_for(reasoner, "en")
        self.assertIn("## Achievements", write_blueprint(english))
        shared = SharedSelection()
        for language in ("en", "fr"):
            told = job_for(reasoner, language)
            told.sanitized["projects"][1]["briefDescription"] = "Airbus & IBM Hackathon 2026."
            text = write_blueprint(told, shared)
            self.assertNotIn("Top 10 Finalist", text)
            self.assertNotIn(f"## {get_section_titles(language)['achievements']}", text)

    def test_the_plan_lists_a_result_and_a_kept_resume_what_it_had(self) -> None:
        """The swap is made while the entries are chosen, before the plan is written."""
        reasoner: MagicMock = stub_reasoner()
        job = job_for(reasoner, "en")
        candidate = json.loads(json.dumps(job.candidate))
        candidate["achievements"][0]["awardOrRole"] = "Participant"
        text = write_blueprint(replace(job, candidate=candidate))
        self.assertIn("BRAFITEC Excellence Scholarship", text)
        self.assertNotIn("Airbus & IBM Hackathon", text)


if __name__ == "__main__":
    unittest.main()
