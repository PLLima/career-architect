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


def _in_all(english: str, french: str = "", portuguese: str = "") -> dict[str, str]:
    """A written text in every language, the same one where no translation is given."""
    return {"en": english, "fr": french or english, "pt-br": portuguese or english}


def _model(agent: BaseAgent) -> ModelChoice:
    return ModelChoice(provider="gemini", agent=agent)


class LinkedInTextTest(unittest.TestCase):
    """The headline and about, a project and an award."""

    def test_intro_keeps_only_stored_skills_and_what_fits(self) -> None:
        """The answer is cut to LinkedIn's limits and its skills are the stored ones."""
        profile = _profile()
        profile["skills"].append(
            {"_id": ObjectId(), "name": {"en": "Data Mining", "fr": "Fouille de données"}}
        )
        won = _in_all("Won", "Gagné")
        agent = JsonStubAgent(
            {
                "headline": _in_all(
                    "Engineer @ Acme | AI | Last part", f"Ingénieure @ Acme | {'x' * 195} | Fin"
                ),
                "intro": _in_all("I **build** engines.\nFor 77 clients.", "77 clients."),
                "projects": [
                    *({"title": _in_all(f"P{i}"), "text": won} for i in range(6)),
                    "bad",
                ],
                "experience": [
                    {"title": _in_all("Acme"), "text": {}},
                    {"title": _in_all("Acme"), "text": _in_all("Built")},
                ],
                "tech_stack": [["python", "Cobol", "Python"], ["Cobol"], ["data mining"], "Python"],
                "availability": "",
            }
        )
        draft, model_used = draft_linkedin_text(profile, "profileCore", None, _model(agent))
        self.assertTrue(model_used)
        self.assertEqual(list(draft.languages), ["en", "fr", "pt-br"])
        english, french = draft.languages["en"], draft.languages["fr"]
        # The French headline is too long with its last part, so no language keeps it.
        self.assertLessEqual(len(french.headline), MAX_HEADLINE_CHARS)
        self.assertTrue(french.headline.endswith("x"))
        self.assertEqual(english.headline, "Engineer @ Acme | AI")
        self.assertEqual(english.intro, "I build engines. For 77 clients.")
        self.assertEqual([row.title for row in french.projects], ["P0", "P1", "P2", "P3"])
        self.assertEqual(french.projects[0].text, "Gagné")
        self.assertEqual([row.text for row in english.experience], ["Built"])
        self.assertEqual(english.tech_stack, ["Python", "Data Mining"])
        self.assertEqual(french.tech_stack, ["Python", "Fouille de données"])
        self.assertEqual(len(draft.warnings), 1)
        self.assertIn("77", draft.warnings[0])
        # One call for every language, from the texts stored in each.
        self.assertIn("English (en), French (France) (fr), Brazilian Portuguese", agent.prompt)
        self.assertIn("CURRENT ABOUT (fr): Bonjour", agent.prompt)
        self.assertIn("SKILLS: Python, Data Mining", agent.prompt)

    def test_an_answer_without_a_language_changes_nothing(self) -> None:
        """A text left out in one language is an error, not a draft in the others."""
        partial = JsonStubAgent({"headline": {"en": "Engineer", "fr": "Ingénieure"}})
        with self.assertRaisesRegex(ValueError, "left out a language"):
            draft_linkedin_text(_profile(), "profileCore", None, _model(partial))

    def test_numbers_that_differ_between_languages_are_flagged(self) -> None:
        """A translation with another number is named, so that it can be compared."""
        profile = _profile()
        agent = JsonStubAgent(
            {"description": _in_all("1st of 20+ teams", "1er sur 36", "1º de 20 equipes")}
        )
        award = find_entry(profile, "achievements", str(AWARD))
        draft, _ = draft_linkedin_text(profile, "achievements", award, _model(agent))
        self.assertEqual(
            draft.warnings, ["Compare the French text with the English one: their numbers differ."]
        )

    def test_private_contact_data_is_masked(self) -> None:
        """The cloud model never sees the email address."""
        agent = JsonStubAgent({"headline": _in_all("Engineer")})
        draft_linkedin_text(_profile(), "profileCore", None, _model(agent))
        self.assertNotIn("ada@example.com", agent.prompt)
        self.assertIn("CANDIDATEEMAILTOKEN", agent.prompt)

    def test_a_project_is_told_with_its_awards_and_skills(self) -> None:
        """The model gets the project's award by its event, or by a shared link."""
        agent = JsonStubAgent(
            {
                "context": _in_all("A 36h sprint.", "Un sprint de 36 h."),
                "actions": _in_all("Built."),
                "results": _in_all("1st.", "1er."),
            }
        )
        profile = _profile()
        draft, _ = draft_linkedin_text(
            profile, "projects", find_entry(profile, "projects", str(PROJECT)), _model(agent)
        )
        english, french = draft.languages["en"], draft.languages["fr"]
        self.assertEqual((english.context, english.results), ("A 36h sprint.", "1st."))
        self.assertEqual((french.context, french.results), ("Un sprint de 36 h.", "1er."))
        # The stored translations give the terms to use.
        self.assertIn("Moteur", agent.prompt)
        self.assertIn("1st of 20+ teams", agent.prompt)
        self.assertIn("SKILLS USED: Python", agent.prompt)
        self.assertNotIn(str(PYTHON), agent.prompt)

        draft_linkedin_text(
            profile, "projects", find_entry(profile, "projects", str(NOTES)), _model(agent)
        )
        self.assertIn("1st of 20+ teams", agent.prompt)
        self.assertNotIn("SKILLS USED", agent.prompt)

    def test_an_award_is_told_with_the_work_behind_it(self) -> None:
        """Entries that mention the award's event are part of the material."""
        told = "Awarded 1st Place out of 20+ teams."
        agent = JsonStubAgent({"description": _in_all(told)})
        profile = _profile()
        draft, _ = draft_linkedin_text(
            profile, "achievements", find_entry(profile, "achievements", str(AWARD)), _model(agent)
        )
        self.assertEqual(draft.languages["pt-br"].description, told)
        self.assertEqual(draft.warnings, [])
        self.assertIn("Built in 36h", agent.prompt)
        self.assertNotIn("Acme", agent.prompt.split("ENTRY\n", 1)[1])
        self.assertIn("Brazilian Portuguese", agent.prompt)

    def test_an_empty_answer_is_an_error(self) -> None:
        """Nothing to show is reported instead of an empty draft."""
        with self.assertRaisesRegex(ValueError, "empty answer"):
            draft_linkedin_text(_profile(), "profileCore", None, _model(JsonStubAgent({})))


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
            client, "texts", {"section": "profileCore"}, {"headline": _in_all("Engineer @ Acme")}
        )
        self.assertEqual(intro.status_code, 200)
        self.assertEqual(set(intro.json()["languages"]), {"en", "fr", "pt-br"})
        self.assertEqual(intro.json()["languages"]["fr"]["headline"], "Engineer @ Acme")
        self.assertTrue(intro.json()["model_used"])

        project = {"section": "projects", "item_id": str(PROJECT)}
        answer = {"context": _in_all("A sprint", "Un sprint")}
        written = self._post(client, "texts", project, answer)
        self.assertEqual(written.json()["languages"]["fr"]["context"], "Un sprint")
        self.assertEqual(self._post(client, "texts", project, {}).status_code, 502)
        partial = self._post(client, "texts", project, {"context": {"en": "A sprint"}})
        self.assertEqual(partial.status_code, 502)
        self.assertIn("no text was changed", partial.json()["detail"])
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
