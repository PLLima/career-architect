"""Applications that go another way than most: a test first, checks, or a waiting list."""

from __future__ import annotations

from typing import Any

from src.utils.application_status import ALWAYS_HINT, STAGES_HINT
from tests.test_applications import ApplicationsTest

TEST_FIRST = ["assessment", "preparation", "documents", "interview", "offer"]


class StageOrderTest(ApplicationsTest):
    """The order of the stages at one employer."""

    def setUp(self) -> None:
        super().setUp()
        self.resume_id, told = self.save_document()
        self.app_id = told["id"]

    def put(self, stages: Any) -> Any:
        """Choose an order."""
        return self.client.put(f"/api/applications/{self.app_id}/stages", json={"stages": stages})

    def test_an_order_is_chosen_and_given_up(self) -> None:
        """An application starts with the usual one, which is empty."""
        self.assertEqual(self.listed()[0]["stage_order"], [])
        writes = self.db.applications.writes
        chosen = self.put(TEST_FIRST)
        self.assertEqual(chosen.status_code, 200, chosen.text)
        self.assertEqual(chosen.json()["stage_order"], TEST_FIRST)
        self.assertEqual(self.db.applications.writes, writes + 1)
        self.step(self.app_id, "documents", "waiting")
        self.assertEqual(self.listed()[0]["stage_order"], TEST_FIRST, "a step does not change it")
        self.assertEqual(self.put([]).json()["stage_order"], [])

    def test_an_order_that_cannot_be_is_refused(self) -> None:
        """With one sentence that says what to do, and nothing is stored."""
        self.put(TEST_FIRST)
        for stages, hint in (
            (["interview", "offer"], ALWAYS_HINT),
            (["hired"], STAGES_HINT),
            ("offer", STAGES_HINT),
            ([{"stage": "offer"}], STAGES_HINT),
            (None, STAGES_HINT),
        ):
            with self.subTest(stages):
                refused = self.put(stages)
                self.assertEqual(refused.status_code, 422)
                self.assertEqual([error["msg"] for error in refused.json()["detail"]], [hint])
        self.assertEqual(self.listed()[0]["stage_order"], TEST_FIRST)

    def test_a_stored_order_that_cannot_be_is_the_usual_one(self) -> None:
        """Changed by hand, it does not keep the list from opening."""
        for wrong in (["offer", "documents"], "offer", {"a": 1}, None):
            with self.subTest(wrong):
                self.db.applications.docs[0]["stageOrder"] = wrong
                self.assertEqual(self.listed()[0]["stage_order"], [])

    def test_an_order_chosen_while_a_step_is_stored_keeps_both(self) -> None:
        """The order is worked out again on what is stored now."""
        with self.changed_meanwhile(notes="Written elsewhere"):
            self.assertEqual(self.put(TEST_FIRST).status_code, 200)
        application = self.listed()[0]
        self.assertEqual(application["stage_order"], TEST_FIRST)
        self.assertEqual(application["notes"], "Written elsewhere")


class OtherStagesTest(ApplicationsTest):
    """What the usual order does not have."""

    def test_checks_can_follow_an_accepted_offer(self) -> None:
        """An offer that depends on a visa is not the end of it."""
        _, told = self.save_document()
        for stage, state in (("offer", "accepted"), ("checks", "waiting"), ("offer", "accepted")):
            stepped = self.step(told["id"], stage, state)
            self.assertEqual(stepped.status_code, 200, stepped.text)
        self.assertEqual(len(self.listed()[0]["history"]), 4)
        refused = self.step(told["id"], "checks", "accepted")
        self.assertEqual(refused.status_code, 422)

    def test_a_waiting_list_keeps_an_application_open(self) -> None:
        """So the letter for the same position joins it, and only an offer is never waitlisted."""
        _, first = self.save_document()
        for stage in ("documents", "assessment", "interview", "checks"):
            with self.subTest(stage):
                self.assertEqual(self.step(first["id"], stage, "waitlisted").status_code, 200)
        _, second = self.save_document("cover_letter")
        self.assertEqual((second["id"], second["is_new"]), (first["id"], False))
        for stage in ("preparation", "offer"):
            with self.subTest(stage):
                self.assertEqual(self.step(first["id"], stage, "waitlisted").status_code, 422)
