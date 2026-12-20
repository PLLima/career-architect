"""
Tests for Career Intake requests to update or delete stored entries
(`src/utils/intake_changes.py` and their use in `src/utils/career_intake.py`).
"""

from __future__ import annotations

import json
import unittest
from typing import Any
from unittest.mock import patch

from bson import ObjectId

from src.utils.career_intake import (
    NOTHING_DRAFTED_MESSAGE,
    draft_career_intake,
    parse_and_normalize_intake_draft,
)
from src.utils.intake_changes import (
    MAX_REFERENCED_ENTRIES,
    format_career_profile,
    format_existing_entries,
    format_stored_context,
    merge_update,
    split_change_requests,
)
from tests.fake_mongo import profile_test_client
from tests.shared_fixtures import StubAgent

ACME_ID = "6a997dee4142bcbd49a90101"
CHESS_ID = "6a997dee4142bcbd49a90102"
ENGINE_ID = "6a997dee4142bcbd49a90103"
PY_ID = "6a997dee4142bcbd49a90001"


def _acme() -> dict[str, Any]:
    return {
        "_id": ACME_ID,
        "companyUrl": "",
        "timeline": {"startDate": "2025-01", "endDate": None},
        "metadata": {"showOnWebsite": True},
        "title": {"en": "Data Intern", "fr": "Stagiaire données"},
        "company": {"en": "Acme Corp"},
        "location": {"en": "Paris"},
        "briefDescription": {"en": "Built *ETL* pipelines.", "fr": "Pipelines *ETL*."},
        "detailedDescription": {"en": ["Cut load time by *40%*."]},
        "techStackRefs": [PY_ID],
    }


def _profile() -> dict[str, Any]:
    return {
        "_id": "prof-1",
        "contact": {"email": "ada@example.com", "phone": "+33 6 12 34 56 78"},
        "skills": [{"_id": PY_ID, "name": {"en": "Python"}, "category": "hard_skill"}],
        "experiences": [_acme()],
        "interests": [{"_id": CHESS_ID, "title": {"en": "Chess"}, "description": {"en": "Blitz"}}],
        "projects": [
            {
                "_id": ENGINE_ID,
                "name": {"en": "Go"},
                "timeline": {"startDate": "2024-01", "endDate": None},
                "metadata": {"showOnWebsite": True, "priorityScore": 5},
            }
        ],
        "languages": [],
    }


class TestExistingEntriesCatalog(unittest.TestCase):
    """What the assistant is told about the stored entries."""

    def test_lists_entries_and_shows_the_ones_the_input_mentions(self) -> None:
        """Ids and labels per section; full content only for entries named in the input."""
        text = format_existing_entries(
            _profile(),
            ["experiences", "interests", "projects", "languages"],
            "Update my ACME CORP internship: it ended in 2025-08. I like Go.",
        )
        self.assertIn(f"- {ACME_ID} | Data Intern · Acme Corp", text)
        self.assertIn(f"- {CHESS_ID} | Chess", text)
        self.assertIn("languages:\n- (none)", text)
        content = text.split("CURRENT CONTENT OF THE ENTRIES THE INPUT MENTIONS:\n")[1]
        self.assertEqual(
            json.loads(content), {"section": "experiences", **_acme()}
        )
        # "Go" is too short to count as a mention.
        self.assertNotIn(ENGINE_ID, content)

    def test_caps_the_entries_shown_in_full(self) -> None:
        """At most a few mentioned entries, and none larger than the budget."""
        many = [
            {"_id": f"int-{n}", "title": {"en": f"Hobby{n}"}, "description": {"en": "x"}}
            for n in range(MAX_REFERENCED_ENTRIES + 2)
        ]
        huge = {"_id": "int-huge", "title": {"en": "Sailing"}, "description": {"en": "y" * 7000}}
        notes = " ".join(f"Hobby{n}" for n in range(len(many))) + " Sailing"
        text = format_existing_entries({"interests": [huge, *many]}, ["interests"], notes)
        content = text.split("MENTIONS:\n")[1].splitlines()
        self.assertEqual(len(content), MAX_REFERENCED_ENTRIES)
        self.assertNotIn("int-huge", "".join(content))
        self.assertNotIn("MENTIONS", format_existing_entries({}, ["interests"], "Sailing"))


class TestChangeRequests(unittest.TestCase):
    """How update/delete answers are resolved against the stored entries."""

    def test_splits_changes_from_new_entries(self) -> None:
        """Known ids are changes; unknown ids fall back to new entries or are dropped."""
        answers: list[dict[str, Any]] = [
            {"action": "update", "item_id": ACME_ID, "item": {}},
            {"action": "delete", "item_id": "missing"},
            {"action": "update", "item_id": "missing", "item": {"title": {"en": "X"}}},
            {"section": "interests", "item": {"title": {"en": "Go"}}},
            {"action": "delete", "item_id": CHESS_ID},
        ]
        changes, creates = split_change_requests(list(enumerate(answers)), _profile(), [])
        self.assertEqual(
            [(i, c.action, c.section, c.item_id) for i, c in changes],
            [(0, "update", "experiences", ACME_ID), (4, "delete", "interests", CHESS_ID)],
        )
        self.assertEqual(changes[0][1].stored["company"], {"en": "Acme Corp"})
        self.assertEqual([i for i, _ in creates], [2, 3])

        changes, _ = split_change_requests(
            list(enumerate(answers)), _profile(), ["experiences"]
        )
        self.assertEqual([c.section for _, c in changes], ["experiences"])

    def test_merge_update_changes_only_the_given_fields(self) -> None:
        """Localized text merges per language; empty values never erase stored ones."""
        merged = merge_update(
            _acme(),
            {
                "_id": "other",
                "timeline": {"endDate": "2025-08"},
                "title": {"en": "Data Engineering Intern", "fr": ""},
                "detailedDescription": {"en": ["Cut load time by *45%*."]},
                "location": None,
                "techStackRefs": [],
            },
        )
        self.assertNotIn("_id", merged)
        self.assertEqual(merged["timeline"], {"startDate": "2025-01", "endDate": "2025-08"})
        self.assertEqual(
            merged["title"], {"en": "Data Engineering Intern", "fr": "Stagiaire données"}
        )
        self.assertEqual(merged["detailedDescription"], {"en": ["Cut load time by *45%*."]})
        self.assertEqual(merged["location"], {"en": "Paris"})
        self.assertEqual(merged["techStackRefs"], [PY_ID])


class TestDraftingChanges(unittest.TestCase):
    """Updates and deletes drafted from the assistant's answer."""

    def test_parse_drafts_updates_and_deletes_of_stored_entries(self) -> None:
        """An update shows the stored entry with the changes; a delete shows the entry."""
        raw = json.dumps(
            {
                "entries": [
                    {
                        "action": "update",
                        "item_id": ACME_ID,
                        "item": {"timeline": {"endDate": "2025-08"}},
                        "star_gaps": ["How many pipelines?"],
                    },
                    {"action": "delete", "item_id": CHESS_ID, "rationale": "You asked."},
                    {"section": "experiences", "item": {"title": {"en": "Ignored"}}},
                ],
                "suggested_new_skills": [{"name": {"en": "Airflow"}}],
            }
        )
        drafts = parse_and_normalize_intake_draft(
            raw,
            existing_skills=_profile()["skills"],
            target_sections=["experiences", "interests"],
            profile=_profile(),
        )
        self.assertEqual(len(drafts), 2)
        update, delete = drafts[0], drafts[1]
        self.assertEqual((update.action, update.item_id), ("update", ACME_ID))
        self.assertEqual(update.item_label, "Data Intern · Acme Corp")
        self.assertEqual(update.item["timeline"]["endDate"], "2025-08")
        self.assertEqual(update.item["title"]["fr"], "Stagiaire données")
        self.assertEqual(update.matched_skill_ids, [PY_ID])
        self.assertEqual(update.star_gaps, ["How many pipelines?"])
        self.assertEqual(update.rationale, "Updates the stored experiences entry.")
        # Shared skill suggestions go to the update, never to a delete.
        self.assertEqual([s["name"]["en"] for s in update.suggested_new_skills], ["Airflow"])
        self.assertEqual((delete.action, delete.item_id), ("delete", CHESS_ID))
        self.assertEqual(delete.item["_id"], CHESS_ID)
        self.assertEqual((delete.item_label, delete.rationale), ("Chess", "You asked."))
        self.assertEqual(delete.suggested_new_skills, [])

    def test_draft_shows_masked_stored_entries_to_the_assistant(self) -> None:
        """The prompt lists stored entries, masked like the notes, and the update rule."""
        profile = _profile()
        profile["experiences"][0]["briefDescription"]["en"] = "Reach me at ada@example.com."
        agent = StubAgent(
            json.dumps({"entries": [{"action": "delete", "item_id": CHESS_ID}]})
        )
        result = draft_career_intake(
            notes="Please delete my chess interest and fix my Acme Corp dates.",
            professional_data=profile,
            provider="gemini",
            agent=agent,
        )
        prompt = agent.calls[0]["prompt"]
        self.assertIn("EXISTING ENTRIES (id | label", prompt)
        self.assertIn(f"- {CHESS_ID} | Chess", prompt)
        self.assertIn('"action": "update" or "delete"', prompt)
        self.assertNotIn("ada@example.com", prompt)
        self.assertIn("CANDIDATEEMAILTOKEN", prompt)
        self.assertEqual([d.action for d in result.entries], ["delete"])


class TestTaglineAndAbout(unittest.TestCase):
    """Rewrites of the profile's tagline and about/summary seed (`profileCore`)."""

    def _profile_with_core(self) -> dict[str, Any]:
        profile = _profile()
        profile["i18n_strings"] = {
            "tagline": {"en": "Engineer", "fr": "Ingénieur"},
            "about": {"en": "Builds things."},
        }
        return profile

    def test_catalog_shows_the_current_tagline_and_about(self) -> None:
        """The assistant sees the texts it is asked to improve."""
        text = format_existing_entries(self._profile_with_core(), ["profileCore"], "")
        self.assertIn("profileCore (current tagline and about):", text)
        self.assertIn('"tagline": {"en": "Engineer", "fr": "Ingénieur"}', text)
        self.assertIn('"about": {"en": "Builds things."}', text)
        self.assertIn('"tagline": {}', format_existing_entries({}, ["profileCore"], ""))

    def test_parse_drafts_a_tagline_rewrite_merged_into_the_current_texts(self) -> None:
        """Only the requested field changes; missing languages are filled in."""
        raw = json.dumps(
            {
                "entries": [
                    {
                        "action": "update",
                        "section": "profileCore",
                        "item": {
                            "tagline": {"en": "Quant engineer shipping *risk models*"},
                            "headline": {"en": "ignored"},
                        },
                        "star_gaps": ["Which result should lead?"],
                        "suggested_new_skills": [{"name": {"en": "Rust"}}],
                    },
                    {"section": "profileCore", "item": {"about": {"en": ""}}},
                    {"section": "interests", "item": {"title": {"en": "Go"}}},
                ]
            }
        )
        drafts = parse_and_normalize_intake_draft(
            raw, existing_skills=[], profile=self._profile_with_core()
        )
        self.assertEqual([d.section for d in drafts], ["profileCore", "interests"])
        core = drafts[0]
        self.assertEqual((core.action, core.item_id), ("update", None))
        self.assertEqual(core.item_label, "Tagline & About")
        self.assertEqual(
            core.item["tagline"],
            {
                "en": "Quant engineer shipping *risk models*",
                "fr": "Ingénieur",
                "pt-br": "Quant engineer shipping *risk models*",
            },
        )
        self.assertEqual(core.item["about"]["en"], "Builds things.")
        self.assertEqual(core.star_gaps, ["Which result should lead?"])
        self.assertEqual(core.suggested_new_skills, [])
        self.assertEqual(core.rationale, "Updates your tagline and about summary.")

    def test_target_sections_decide_whether_core_and_entries_are_drafted(self) -> None:
        """Only the picked targets are drafted, the tagline and about included."""
        raw = json.dumps(
            {
                "entries": [
                    {"section": "profileCore", "item": {"about": {"en": "New bio."}}},
                    {"section": "interests", "item": {"title": {"en": "Go"}}},
                    {"action": "delete", "item_id": CHESS_ID},
                ]
            }
        )
        only_core = parse_and_normalize_intake_draft(
            raw, existing_skills=[], target_sections=["profileCore"], profile=_profile()
        )
        self.assertEqual([d.section for d in only_core], ["profileCore"])
        no_core = parse_and_normalize_intake_draft(
            raw, existing_skills=[], target_sections=["interests"], profile=_profile()
        )
        self.assertEqual([(d.section, d.action) for d in no_core], [("interests", "delete")])


class TestStoredContext(unittest.TestCase):
    """The career profile a review, and the tagline and about, are measured against."""

    def test_profile_digest_is_english_newest_first_and_bounded(self) -> None:
        """One line per entry with its dates and summary, dropping what does not fit."""
        profile = _profile()
        profile["experiences"].append(
            {
                **_acme(),
                "_id": "old-job",
                "title": {"en": "Tutor"},
                "timeline": {"startDate": "2020-01", "endDate": "2021-01"},
            }
        )
        profile["achievements"] = [
            {
                "_id": "award",
                "awardOrRole": {"en": "1st place"},
                "event": {"en": "Game Jam"},
                "issuer": {"en": "CStudio"},
                "dateIssued": ["2026-03"],
            }
        ]
        profile["education"] = [
            {
                "_id": "deg",
                "degree": {"fr": "Master"},
                "institution": {"en": "ECP"},
                "highlights": {"en": ["Ranked 2nd", "Scholar"]},
                "briefDescription": None,
            }
        ]
        digest = format_career_profile(profile, 10_000)
        self.assertIn(
            "- experiences: Data Intern · Acme Corp | 2025-01 to present | Built *ETL* pipelines.",
            digest,
        )
        self.assertNotIn("Pipelines *ETL*", digest)
        self.assertLess(digest.index("Data Intern"), digest.index("Tutor"))
        self.assertIn("- achievements: 1st place · Game Jam | 2026-03 | CStudio", digest)
        self.assertIn("- education: Master · ECP | Ranked 2nd; Scholar", digest)
        short = format_career_profile(profile, 100)
        self.assertEqual(len(short.splitlines()), 2)
        self.assertEqual(format_career_profile({}, 100), "")

    def test_chosen_sections_show_their_content_and_the_core_texts(self) -> None:
        """A review of chosen sections sees their entries without naming them."""
        text = format_stored_context(
            _profile(), ["interests"], ["interests", "projects"], "Is this up to date?",
            max_chars=4_000,
        )
        self.assertIn("CONTENT OF THE CHOSEN SECTIONS (English only):", text)
        self.assertIn(
            f'{{"section":"interests","_id":"{CHESS_ID}","title":"Chess","description":"Blitz"}}',
            text,
        )
        self.assertIn("achievements:", text)
        self.assertIn("profileCore (current tagline and about):", text)
        self.assertIn("CAREER PROFILE", text)
        automatic = format_stored_context(
            _profile(), [], ["projects"], "New facts", max_chars=4_000
        )
        self.assertNotIn("CHOSEN SECTIONS", automatic)


class TestAssistantInitiative(unittest.TestCase):
    """Implied awards, tagline/about upkeep, and answers to review requests."""

    def test_implied_entries_are_kept_next_to_the_chosen_sections(self) -> None:
        """An award and a better about join the project; other strays do not."""
        profile = _profile()
        profile["achievements"] = [
            {"_id": "a1", "awardOrRole": {"en": "Finalist"}, "event": {"en": "Airbus Hackathon"}}
        ]
        raw = json.dumps(
            {
                "entries": [
                    {"section": "projects", "item": {"name": {"en": "Anubis"}}},
                    {
                        "section": "achievements",
                        "implied": True,
                        "item": {"awardOrRole": {"en": "1st"}, "event": {"en": "Game Jam"}},
                    },
                    {
                        "section": "achievements",
                        "implied": True,
                        "item": {
                            "awardOrRole": {"en": "Finalist"},
                            "event": {"en": "Airbus hackathon"},
                        },
                    },
                    {
                        "section": "profileCore",
                        "implied": True,
                        "item": {"about": {"en": "Award-winning engineer."}},
                    },
                    {"section": "interests", "implied": True, "item": {"title": {"en": "Go"}}},
                ]
            }
        )
        drafts = parse_and_normalize_intake_draft(
            raw, existing_skills=[], target_sections=["projects"], profile=profile
        )
        # The award the profile already has is not suggested again.
        self.assertEqual(
            [(d.section, d.implied) for d in drafts],
            [("projects", False), ("achievements", True), ("profileCore", True)],
        )
        automatic = parse_and_normalize_intake_draft(raw, existing_skills=[], profile=profile)
        self.assertEqual(
            [(d.section, d.implied) for d in automatic],
            [
                ("projects", False),
                ("achievements", True),
                ("profileCore", True),
                ("interests", False),
            ],
        )

    def test_every_chosen_section_fits_next_to_the_implied_ones(self) -> None:
        """Choosing all sections is not cut short by the auto-detect limit."""
        sections: list[Any] = [
            "projects", "experiences", "education", "volunteering",
            "languages", "interests", "focusAreas",
        ]
        raw = json.dumps({"entries": [{"section": sec, "item": {}} for sec in sections]})
        drafts = parse_and_normalize_intake_draft(
            raw, existing_skills=[], target_sections=sections
        )
        self.assertEqual([d.section for d in drafts], sections)

    def _draft(self, answer: dict[str, Any]) -> tuple[Any, str]:
        agent = StubAgent(json.dumps(answer))
        result = draft_career_intake(
            notes="Are these sections up to date with my whole career profile?",
            professional_data=_profile(),
            target_sections=["profileCore", "interests"],
            provider="gemini",
            agent=agent,
        )
        return result, agent.calls[0]["prompt"]

    def test_a_review_without_changes_still_answers(self) -> None:
        """The assistant's reply, or a plain explanation, replaces an empty result."""
        answered, prompt = self._draft({"answer": "Both are `current`.", "entries": []})
        self.assertEqual((answered.entries, answered.message), ([], "Both are current."))
        self.assertIn("- experiences: Data Intern · Acme Corp", prompt)
        for rule in ("IMPLIED ACHIEVEMENTS", "TAGLINE & ABOUT UPKEEP", "REVIEWS", "ANSWER"):
            self.assertIn(rule, prompt)
        silent, _ = self._draft({"entries": []})
        self.assertEqual(silent.message, NOTHING_DRAFTED_MESSAGE)
        changed, _ = self._draft(
            {"entries": [{"section": "interests", "item": {"title": {"en": "Go"}}}]}
        )
        self.assertEqual((len(changed.entries), changed.message), (1, ""))


class TestIntakeChangesApi(unittest.TestCase):
    """`POST /api/intake/draft` returns updates and deletes for the review cards."""

    def test_draft_endpoint_returns_change_drafts(self) -> None:
        """Each draft carries its action, the stored entry id and its label."""
        chess_id = ObjectId()
        client, _ = profile_test_client(
            interests=[{"_id": chess_id, "title": {"en": "Chess"}, "description": {"en": "x"}}]
        )
        answer = json.dumps(
            {
                "entries": [
                    {
                        "action": "update",
                        "item_id": str(chess_id),
                        "item": {"description": {"en": "Rapid and blitz."}},
                    }
                ]
            }
        )
        with patch(
            "src.utils.structured_llm.AgentFactory.create_agent", return_value=StubAgent(answer)
        ):
            resp = client.post(
                "/api/intake/draft", json={"notes": "My chess is rapid too.", "provider": "ollama"}
            )
        self.assertEqual(resp.status_code, 200)
        [draft] = resp.json()["drafts"]
        self.assertEqual(draft["action"], "update")
        self.assertEqual(draft["item_id"], str(chess_id))
        self.assertEqual(draft["item_label"], "Chess")
        self.assertEqual(draft["item"]["description"]["en"], "Rapid and blitz.")
        self.assertEqual(draft["item"]["title"]["en"], "Chess")

        core_answer = json.dumps(
            {"entries": [{"section": "profileCore", "item": {"tagline": {"en": "Quant dev"}}}]}
        )
        with patch(
            "src.utils.structured_llm.AgentFactory.create_agent",
            return_value=StubAgent(core_answer),
        ):
            resp = client.post(
                "/api/intake/draft",
                json={
                    "notes": "Make my tagline about quant work.",
                    "provider": "ollama",
                    "target_sections": ["profileCore"],
                },
            )
        self.assertEqual(resp.status_code, 200)
        [core] = resp.json()["drafts"]
        self.assertEqual((core["section"], core["action"]), ("profileCore", "update"))
        self.assertEqual(core["item"]["tagline"]["fr"], "Quant dev")


if __name__ == "__main__":
    unittest.main()
