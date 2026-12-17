"""Tests for duplicate/similar Career Database entry detection (`src/db/entry_similarity.py`)."""

from __future__ import annotations

import unittest
from typing import Any

from bson.objectid import ObjectId

from src.db.entry_similarity import (
    MAX_MATCHES,
    entries_identical,
    entry_label,
    find_similar_entries,
    label_similarity,
)
from tests.fake_mongo import profile_test_client
from tests.shared_fixtures import python_skill


def _experience(title: str, company: str, **extra: Any) -> dict[str, Any]:
    return {
        "timeline": {"startDate": "2024-01", "endDate": None},
        "metadata": {"showOnWebsite": True},
        "title": {"en": title},
        "company": {"en": company},
        **extra,
    }


def _project(name: str, url: str = "", **extra: Any) -> dict[str, Any]:
    return {
        "url": url,
        "timeline": {"startDate": "2025-01", "endDate": None},
        "metadata": {"showOnWebsite": True, "priorityScore": 1},
        "name": {"en": name},
        "techStackRefs": [],
        **extra,
    }


class TestEntrySimilarity(unittest.TestCase):
    """Label matching, link matching, identity and ranking."""

    def test_labels_match_across_locales_case_and_accents(self) -> None:
        """Folded labels compare across every locale of both entries."""
        stored = {"name": {"fr": "Moteur de Risque Énergie"}}
        self.assertEqual(
            label_similarity("projects", {"name": {"en": "moteur de risque energie!"}}, stored),
            1.0,
        )
        self.assertLess(
            label_similarity("projects", {"name": {"en": "Weather Station"}}, stored), 0.5
        )
        # Nothing to compare: no similarity.
        self.assertEqual(label_similarity("projects", {"name": {}}, stored), 0.0)
        self.assertEqual(label_similarity("skills", {"name": "Python"}, {"name": 3}), 0.0)

    def test_every_label_field_must_match(self) -> None:
        """An experience needs both its title and its company to match."""
        stored = _experience("Software Engineer", "Acme")
        self.assertGreaterEqual(
            label_similarity("experiences", _experience("Software engineer", "ACME"), stored), 0.99
        )
        self.assertLess(
            label_similarity("experiences", _experience("Software Engineer", "Globex"), stored),
            0.8,
        )
        # A missing company compares on the title alone.
        self.assertEqual(
            label_similarity("experiences", {"title": {"en": "Software Engineer"}}, stored), 1.0
        )

    def test_shared_links_identify_projects(self) -> None:
        """Projects and achievements with the same link are the same entry."""
        stored = _project("Order Book", "https://www.github.com/ada/book/")
        self.assertEqual(
            label_similarity(
                "projects", _project("LOB Simulator", "http://github.com/ada/book"), stored
            ),
            0.95,
        )
        self.assertLess(
            label_similarity("projects", _project("LOB Simulator", "https://github.com/x"), stored),
            0.8,
        )
        self.assertLess(
            label_similarity("projects", _project("LOB Simulator", ""), {**stored, "url": None}),
            0.8,
        )

    def test_identical_ignores_display_metadata_whitespace_and_empty_values(self) -> None:
        """Content equality ignores ids, display-only metadata, spacing and empties."""
        stored = _project(
            "Order Book",
            "https://github.com/ada/book",
            _id="p1",
            techStackRefs=["s1", "s2"],
            briefDescription={"en": "Fast  simulator.", "fr": ""},
        )
        candidate = _project(
            " Order Book ",
            "https://github.com/ada/book",
            techStackRefs=["s2", "s1"],
            briefDescription={"en": "Fast simulator."},
            metadata={"showOnWebsite": False, "priorityScore": 9},
        )
        self.assertTrue(entries_identical(candidate, stored))
        self.assertFalse(
            entries_identical({**candidate, "briefDescription": {"en": "Slow."}}, stored)
        )
        self.assertFalse(entries_identical({}, {}))

    def test_labels_for_dialogs(self) -> None:
        """Labels join the identity fields, preferring English."""
        self.assertEqual(
            entry_label("experiences", _experience("Engineer", "Acme")), "Engineer · Acme"
        )
        self.assertEqual(
            entry_label("education", {"degree": {"pt-br": "Engenharia"}, "institution": "UFRGS"}),
            "Engenharia · UFRGS",
        )
        self.assertEqual(entry_label("interests", {"_id": "i1", "title": {}}), "i1")
        self.assertEqual(entry_label("interests", {"title": {"en": " "}}), "Untitled entry")

    def test_find_similar_entries_ranks_and_filters(self) -> None:
        """Identical first, then by score; excluded, unrelated and junk entries skipped."""
        candidate = _project("Order Book")
        stored = [
            "junk",
            {**_project("Order Books"), "_id": "near"},
            {**_project("Order Book"), "_id": "same"},
            {**_project("Weather Station"), "_id": "other"},
        ]
        matches = find_similar_entries("projects", candidate, stored)
        self.assertEqual([m.item_id for m in matches], ["same", "near"])
        self.assertTrue(matches[0].identical)
        self.assertEqual(matches[0].label, "Order Book")
        self.assertFalse(matches[1].identical)
        self.assertGreaterEqual(matches[1].score, 0.8)

        excluded = find_similar_entries("projects", candidate, stored, exclude_id=" same ")
        self.assertEqual([m.item_id for m in excluded], ["near"])

        many = [{**_project("Order Book"), "_id": str(i)} for i in range(MAX_MATCHES + 2)]
        self.assertEqual(len(find_similar_entries("projects", candidate, many)), MAX_MATCHES)


class TestSimilarEntriesApi(unittest.TestCase):
    """`POST /api/profile/sections/{section}/similar` and intake updates."""

    def setUp(self) -> None:
        self.skill_oid = ObjectId()
        self.proj_oid = ObjectId()
        self.client, self.fake_db = profile_test_client(
            skills=[python_skill(self.skill_oid)],
            projects=[
                {
                    "_id": self.proj_oid,
                    **_project("Analytical Engine", techStackRefs=[self.skill_oid]),
                }
            ],
        )

    def test_similar_endpoint(self) -> None:
        """Matches come back best first; editing excludes the entry itself."""
        url = "/api/profile/sections/projects/similar"
        identical = self.client.post(
            url, json=_project("Analytical Engine", techStackRefs=[str(self.skill_oid)])
        )
        self.assertEqual(identical.status_code, 200)
        self.assertEqual(
            identical.json()["matches"],
            [
                {
                    "item_id": str(self.proj_oid),
                    "label": "Analytical Engine",
                    "score": 1.0,
                    "identical": True,
                }
            ],
        )
        similar = self.client.post(url, json=_project("The Analytical Engine"))
        self.assertFalse(similar.json()["matches"][0]["identical"])
        self.assertEqual(
            self.client.post(
                f"{url}?exclude_id={self.proj_oid}", json=_project("Analytical Engine")
            ).json()["matches"],
            [],
        )
        self.assertEqual(self.client.post(url, json={"name": {"en": "x"}}).status_code, 422)

    def test_intake_commit_updates_an_existing_entry(self) -> None:
        """`item_id` replaces that entry; an unknown id fails before creating skills."""
        rust = {"category": "hard_skill", "subCategory": "Languages", "name": {"en": "Rust"}}
        missing = self.client.post(
            "/api/intake/commit",
            json={
                "section": "projects",
                "item": _project("Analytical Engine v2"),
                "new_skills": [rust],
                "item_id": str(ObjectId()),
            },
        )
        self.assertEqual(missing.status_code, 404)
        self.assertEqual(len(self.fake_db.professionals.docs[0]["skills"]), 1)

        updated = self.client.post(
            "/api/intake/commit",
            json={
                "section": "projects",
                "item": _project("Analytical Engine v2"),
                "new_skills": [rust],
                "item_id": str(self.proj_oid),
            },
        )
        self.assertEqual(updated.status_code, 200)
        body = updated.json()
        self.assertTrue(body["updated"])
        self.assertEqual(body["item_id"], str(self.proj_oid))
        self.assertEqual(body["counts"]["projects"], 1)
        self.assertEqual(body["item"]["name"]["en"], "Analytical Engine v2")
        self.assertEqual(body["item"]["techStackRefs"], body["created_skill_ids"])


if __name__ == "__main__":
    unittest.main()
