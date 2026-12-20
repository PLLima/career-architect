"""Tests for the suggested public details of a GitHub repository."""

from __future__ import annotations

import json
import unittest
from typing import Any

from src.agents.base import BaseAgent
from src.utils.github_profile import MAX_DESCRIPTION_CHARS, GitHubRepository
from src.utils.repository_suggestions import (
    MAX_SUGGESTED_TOPICS,
    clean_name,
    clean_topics,
    homepage_candidates,
    suggest_repository_details,
    suggestion_from_answer,
)

REPOSITORY = GitHubRepository.from_api(
    {
        "name": "INF01047-final",
        "full_name": "ada/INF01047-final",
        "description": "Final project",
        "html_url": "https://github.com/ada/INF01047-final",
        "homepage": "https://old.example/",
        "topics": ["opengl"],
    }
)
BRIEF = (
    "# GitHub repository: ada/INF01047-final\n\n## README\n\nA tower defense game in C++ with "
    "10,000 faces. Play it on https://play.example/td. "
    "![b](https://img.shields.io/badge/x) https://github.com/ada/other ada@example.com"
)


class _StubAgent(BaseAgent):
    """Returns a fixed answer and records the prompt."""

    def __init__(self, answer: dict[str, Any]) -> None:
        self.answer = json.dumps(answer)
        self.prompt = ""

    def generate(self, prompt: str, model_name: str, **kwargs: Any) -> str:
        _ = (model_name, kwargs)
        self.prompt = prompt
        return self.answer


class RepositorySuggestionsTest(unittest.TestCase):
    """Only valid, sourced and new values are proposed."""

    def test_homepages_come_from_the_repository_without_badges_or_code_hosts(self) -> None:
        """Badges, GitHub links, duplicates and non-links are left out."""
        self.assertEqual(
            homepage_candidates(BRIEF, ["https://old.example/", "", "http://play.example/td/"]),
            ["https://old.example/", "http://play.example/td/"],
        )

    def test_topics_and_names_are_made_valid(self) -> None:
        """Topics are lowercase and hyphenated; names keep GitHub's characters."""
        self.assertEqual(
            clean_topics(["Tower Defense", "tower-defense", "C++", "--", 3]),
            ["tower-defense", "cpp", "3"],
        )
        self.assertEqual(len(clean_topics([f"topic-{i}" for i in range(30)])), MAX_SUGGESTED_TOPICS)
        self.assertEqual(clean_topics("opengl"), [])
        self.assertEqual(clean_name(" tower defense! "), "tower-defense")
        self.assertEqual(clean_name(None), "")

    def test_the_answer_is_validated(self) -> None:
        """Unknown websites are dropped, long text cut and unsourced numbers flagged."""
        suggestion = suggestion_from_answer(
            {
                "name": "tower-defense",
                "description": "A 3D game with 10,000 faces\nand 99 levels",
                "topics": ["opengl", "game"],
                "homepage": "https://invented.example",
                "reasons": {"name": " Says what\nit is ", "homepage": "x", "topics": ""},
            },
            REPOSITORY,
            source=BRIEF,
            homepages=["https://play.example/td"],
        )
        self.assertEqual(suggestion.name, "tower-defense")
        self.assertEqual(suggestion.description, "A 3D game with 10,000 faces and 99 levels")
        self.assertEqual(suggestion.homepage, "")
        self.assertEqual(suggestion.topics, ["opengl", "game"])
        self.assertEqual(suggestion.reasons, {"name": "Says what it is"})
        self.assertEqual(
            suggestion.warnings,
            ["Check the number 99: the repository does not mention it."],
        )

    def test_values_that_match_today_are_not_suggested(self) -> None:
        """The current name, description, topics and website need no change."""
        suggestion = suggestion_from_answer(
            {
                "name": "INF01047-final",
                "description": "Final project",
                "topics": ["OpenGL"],
                "homepage": "https://old.example",
                "reasons": "none",
            },
            REPOSITORY,
            source=BRIEF,
            homepages=["https://old.example/"],
        )
        self.assertEqual(
            (suggestion.name, suggestion.description, suggestion.homepage, suggestion.topics),
            ("", "", "", []),
        )

    def test_long_descriptions_are_cut_at_a_word(self) -> None:
        """GitHub's limit is respected."""
        suggestion = suggestion_from_answer(
            {"description": "word " * 100}, REPOSITORY, source="", homepages=[]
        )
        self.assertLessEqual(len(suggestion.description), MAX_DESCRIPTION_CHARS)
        self.assertTrue(suggestion.description.endswith("word…"))

    def test_the_prompt_holds_the_facts_and_masks_contact_data(self) -> None:
        """The linked project is background, and the email never reaches the cloud."""
        agent = _StubAgent({"homepage": "https://play.example/td"})
        suggestion, model = suggest_repository_details(
            REPOSITORY,
            BRIEF,
            professional_data={"contact": {"email": "ada@example.com"}},
            project={
                "url": "",
                "name": {"en": "Tower Defense"},
                "briefDescription": {"en": "Built *fast*"},
            },
            provider="gemini",
            agent=agent,
        )
        self.assertEqual(suggestion.homepage, "https://play.example/td")
        self.assertTrue(model)
        self.assertIn("Tower Defense\nBuilt fast", agent.prompt)
        self.assertIn("- https://play.example/td", agent.prompt)
        self.assertNotIn("ada@example.com", agent.prompt)

        bare = _StubAgent({})
        suggest_repository_details(
            GitHubRepository.from_api({"name": "x"}),
            "No links",
            professional_data={},
            provider="ollama",
            agent=bare,
        )
        self.assertIn("(none)", bare.prompt)
        self.assertNotIn("BACKGROUND", bare.prompt)


if __name__ == "__main__":
    unittest.main()
