"""Tests for the LinkedIn drafts and their routes."""

from __future__ import annotations

import unittest
from typing import Any
from unittest.mock import patch

from bson import ObjectId
from fastapi.testclient import TestClient

from src.agents.base import BaseAgent
from src.api.app import create_app
from src.api.service import DocumentStudioService
from src.db.client import DatabaseClient
from src.utils.linkedin_drafts import (
    MAX_HASHTAGS,
    MAX_HEADLINE_CHARS,
    MAX_HIGHLIGHTS,
    ModelChoice,
    clean_hashtags,
    draft_linkedin_post,
    draft_linkedin_text,
    find_entry,
)
from tests.fake_mongo import FakeDB
from tests.shared_fixtures import JsonStubAgent, LocalClient

PYTHON, PROJECT, NOTES, AWARD, JOB = (ObjectId() for _ in range(5))


def _profile() -> dict[str, Any]:
    return {
        "_id": ObjectId(),
        "name": "Ada Lovelace",
        "contact": {"email": "ada@example.com", "phone": "", "website": "", "github": ""},
        "metadata": {"profilePicturePath": "", "defaultLanguage": "en"},
        "i18n_strings": {
            "tagline": {"en": "Analytical *engine* programmer"},
            "about": {"en": "Reach me at ada@example.com.", "fr": "Bonjour"},
        },
        "skills": [{"_id": PYTHON, "name": {"en": "Python"}}, {"_id": ObjectId(), "name": {}}],
        "projects": [
            {
                "_id": PROJECT,
                "name": {"en": "Engine", "fr": "Moteur"},
                "url": "https://github.com/ada/engine",
                "briefDescription": {"en": "Built in 36h for the *Paris Hackathon*."},
                "techStackRefs": [str(PYTHON)],
            },
            {"_id": NOTES, "name": {"en": "Notes"}, "url": "https://prize.example/"},
        ],
        "experiences": [{"_id": JOB, "title": {"en": "Engineer"}, "company": {"en": "Acme"}}],
        "achievements": [
            {
                "_id": AWARD,
                "event": {"en": "Paris Hackathon"},
                "awardOrRole": {"en": "1st of 20+ teams"},
                "link": "https://prize.example",
            }
        ],
    }


def _model(agent: BaseAgent) -> ModelChoice:
    return ModelChoice(provider="gemini", agent=agent)


class LinkedInTextTest(unittest.TestCase):
    """The headline and about, a project and an award."""

    def test_intro_keeps_only_stored_skills_and_what_fits(self) -> None:
        """The answer is cut to LinkedIn's limits and its skills are the stored ones."""
        agent = JsonStubAgent(
            {
                "headline": f"Engineer @ Acme | {'x' * 195} | Last part",
                "intro": "I **build** engines.\nFor 77 clients.",
                "projects": [{"title": f"P{i}", "text": "Won"} for i in range(6)] + ["bad"],
                "experience": [{"title": "Acme", "text": ""}, {"title": "Acme", "text": "Built"}],
                "tech_stack": [["python", "Cobol", "Python"], ["Cobol"], "Python"],
                "availability": "",
            }
        )
        draft, model_used = draft_linkedin_text(
            _profile(), "profileCore", None, "fr", _model(agent)
        )
        self.assertTrue(model_used)
        self.assertLessEqual(len(draft.headline), MAX_HEADLINE_CHARS)
        self.assertTrue(draft.headline.endswith("x"))
        self.assertEqual(draft.intro, "I build engines. For 77 clients.")
        self.assertEqual([row.title for row in draft.projects], ["P0", "P1", "P2", "P3"])
        self.assertEqual([row.text for row in draft.experience], ["Built"])
        self.assertEqual(draft.tech_stack, ["Python"])
        self.assertEqual(len(draft.warnings), 1)
        self.assertIn("77", draft.warnings[0])
        # Written in French from the French text, without the email address.
        self.assertIn("French", agent.prompt)
        self.assertIn("CURRENT ABOUT: Bonjour", agent.prompt)
        self.assertIn("SKILLS: Python", agent.prompt)

    def test_private_contact_data_is_masked(self) -> None:
        """The cloud model never sees the email address."""
        agent = JsonStubAgent({"headline": "Engineer"})
        draft_linkedin_text(_profile(), "profileCore", None, "en", _model(agent))
        self.assertNotIn("ada@example.com", agent.prompt)
        self.assertIn("CANDIDATEEMAILTOKEN", agent.prompt)

    def test_a_project_is_told_with_its_awards_and_skills(self) -> None:
        """The model gets the project's award by its event, or by a shared link."""
        agent = JsonStubAgent({"context": "A 36h sprint.", "actions": "Built.", "results": "1st."})
        profile = _profile()
        draft, _ = draft_linkedin_text(
            profile,
            "projects",
            find_entry(profile, "projects", str(PROJECT)),
            "en",
            _model(agent),
        )
        self.assertEqual((draft.context, draft.results), ("A 36h sprint.", "1st."))
        self.assertIn("1st of 20+ teams", agent.prompt)
        self.assertIn("SKILLS USED: Python", agent.prompt)
        self.assertNotIn(str(PYTHON), agent.prompt)

        draft_linkedin_text(
            profile, "projects", find_entry(profile, "projects", str(NOTES)), "en", _model(agent)
        )
        self.assertIn("1st of 20+ teams", agent.prompt)
        self.assertNotIn("SKILLS USED", agent.prompt)

    def test_an_award_is_told_with_the_work_behind_it(self) -> None:
        """Entries that mention the award's event are part of the material."""
        agent = JsonStubAgent({"description": "Awarded 1st Place out of 20+ teams."})
        profile = _profile()
        draft, _ = draft_linkedin_text(
            profile,
            "achievements",
            find_entry(profile, "achievements", str(AWARD)),
            "pt-br",
            _model(agent),
        )
        self.assertEqual(draft.description, "Awarded 1st Place out of 20+ teams.")
        self.assertEqual(draft.warnings, [])
        self.assertIn("Built in 36h", agent.prompt)
        self.assertNotIn("Acme", agent.prompt.split("ENTRY\n", 1)[1])
        self.assertIn("Brazilian Portuguese", agent.prompt)

    def test_an_empty_answer_is_an_error(self) -> None:
        """Nothing to show is reported instead of an empty draft."""
        with self.assertRaisesRegex(ValueError, "empty answer"):
            draft_linkedin_text(_profile(), "profileCore", None, "en", _model(JsonStubAgent({})))


class LinkedInPostTest(unittest.TestCase):
    """Announcement posts in several languages."""

    def test_posts_are_cleaned_and_checked(self) -> None:
        """Languages without text are left out; emojis, bold and tags are made valid."""
        english = {
            "hook": "⚡ *36* hours, 1 product",
            "story": "We built **Engine** for 500 users.",
            "highlights": [
                {"emoji": "⚙️", "text": "An *engine*"},
                {"emoji": "gear", "text": "A test"},
                {"emoji": "🔍", "text": " "},
                *({"emoji": "✅", "text": f"Point {'x' * i}"} for i in range(1, 9)),
            ],
            "thanks": "Thanks to Acme!",
        }
        agent = JsonStubAgent(
            {"languages": {"en": english, "fr": "?"}, "hashtags": ["#ETH Zurich", "AI", "ai", "42"]}
        )
        profile = _profile()
        post, _ = draft_linkedin_post(
            profile,
            "projects",
            profile["projects"][0],
            ["en", "fr"],
            notes=" With Grace Hopper. ",
            model=_model(agent),
        )
        self.assertEqual(list(post.languages), ["en"])
        text = post.languages["en"]
        self.assertEqual(text.hook, "⚡ 36 hours, 1 product")
        self.assertEqual(text.story, "We built *Engine* for 500 users.")
        self.assertEqual(len(text.highlights), MAX_HIGHLIGHTS)
        self.assertEqual([row.emoji for row in text.highlights[:2]], ["⚙️", "🔹"])
        self.assertEqual(post.hashtags, ["ETHZurich", "AI"])
        self.assertEqual(len(post.warnings), 1)
        self.assertIn("500", post.warnings[0])
        self.assertIn("With Grace Hopper.", agent.prompt)
        self.assertIn("English (en), French (France) (fr)", agent.prompt)

    def test_tags_are_limited_and_posts_need_text(self) -> None:
        """At most a few hashtags; an answer without any language is an error."""
        self.assertEqual(len(clean_hashtags([f"Tag{i}" for i in range(20)])), MAX_HASHTAGS)
        self.assertEqual(clean_hashtags("Tag"), [])
        profile = _profile()
        with self.assertRaisesRegex(ValueError, "empty answer"):
            draft_linkedin_post(
                profile,
                "projects",
                profile["projects"][0],
                ["en"],
                notes="",
                model=_model(JsonStubAgent({"languages": []})),
            )


class LinkedInRoutesTest(unittest.TestCase):
    """`/api/linkedin/*` read the profile and write nothing to it."""

    def _client(self, *profiles: dict[str, Any]) -> TestClient:
        db_client = DatabaseClient(db=FakeDB(professionals=list(profiles)))
        app = create_app(DocumentStudioService(db_factory=lambda: db_client))
        return LocalClient(app)

    def _post(
        self, client: TestClient, path: str, body: dict[str, Any], answer: dict[str, Any]
    ) -> Any:
        with patch(
            "src.utils.structured_llm.AgentFactory.create_agent", return_value=JsonStubAgent(answer)
        ):
            return client.post(f"/api/linkedin/{path}", json={"provider": "ollama", **body})

    def test_texts_route(self) -> None:
        """One text per section, and a readable error when nothing can be written."""
        client = self._client(_profile())
        intro = self._post(
            client, "texts", {"section": "profileCore"}, {"headline": "Engineer @ Acme"}
        )
        self.assertEqual(intro.status_code, 200)
        self.assertEqual(intro.json()["headline"], "Engineer @ Acme")
        self.assertTrue(intro.json()["model_used"])

        project = {"section": "projects", "item_id": str(PROJECT), "locale": "fr"}
        self.assertEqual(
            self._post(client, "texts", project, {"context": "Un sprint"}).json()["context"],
            "Un sprint",
        )
        self.assertEqual(self._post(client, "texts", project, {}).status_code, 502)
        missing = {"section": "projects", "item_id": "gone"}
        self.assertEqual(self._post(client, "texts", missing, {}).status_code, 404)
        self.assertEqual(
            self._post(client, "texts", {"section": "skills"}, {}).status_code, 422
        )
        self.assertEqual(
            self._post(self._client(), "texts", {"section": "profileCore"}, {}).status_code, 404
        )

    def test_posts_route(self) -> None:
        """A post for an entry, in the languages asked for."""
        client = self._client(_profile())
        body = {"section": "experiences", "item_id": str(JOB), "locales": ["en", "en"]}
        answer = {"languages": {"en": {"hook": "🚀 New role"}}, "hashtags": ["Acme"]}
        response = self._post(client, "posts", body, answer)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["languages"]["en"]["hook"], "🚀 New role")
        self.assertEqual(response.json()["hashtags"], ["Acme"])
        self.assertEqual(
            self._post(client, "posts", {**body, "locales": []}, answer).status_code, 422
        )


if __name__ == "__main__":
    unittest.main()
