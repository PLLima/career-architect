"""Which entries were on the resumes that got further, and what the next choice hears of it."""

from __future__ import annotations

import tempfile
import unittest
from typing import Any

from src.prompts.entry_choice_prompt import get_track_record_rule
from src.utils.document_corpus import HistoricalCorpus
from src.utils.document_standing import Standing
from src.utils.track_record import ENOUGH_RESUMES, TrackRecord, read_track_record
from tests.fake_mongo import FakeCollection
from tests.test_document_standing import application, resume
from tests.test_kept_entries import OLD_PLAN, PROFILE_ID, Studio
from tests.test_shared_selection import profile_with_choices

ROLE = "Data Platform Engineer"


def showing(number: int, *entry_ids: str, role: str = "Data Scientist", **more: Any) -> Any:
    """A saved resume with these entries."""
    entries = [{"section": "projects", "id": entry_id, "title": "?"} for entry_id in entry_ids]
    metadata = {"targetRole": role, "templateUsed": "targeted_resume", **more}
    return resume(number, **metadata) | {"resumeChoice": {"entries": entries}}


class ReadTrackRecordTest(unittest.TestCase):
    """What is counted, and when there is too little to say."""

    def setUp(self) -> None:
        self.profile = profile_with_choices()

    def _read(self, *resumes: Any, role: str = ROLE, **options: Any) -> TrackRecord:
        """The record of these resumes, which all led to an interview unless said."""
        standings = {str(number): Standing.INTERVIEW for number in range(1, len(resumes) + 1)}
        corpus = HistoricalCorpus(resumes, standings=standings | options.pop("standings", {}))
        return read_track_record(
            corpus, options.pop("strategy", "targeted_resume"), role, self.profile
        )

    def test_the_resumes_that_showed_each_entry_are_counted(self) -> None:
        """By `_id`, each resume once, whichever way it says what it shows."""
        found = self._read(
            showing(1, "proj-1", "proj-2"),
            showing(2, "proj-2"),
            resume(3, targetRole=ROLE) | {"contentRefs": {"includedProjectIds": ["proj-2"]}},
            resume(4, targetRole=ROLE) | {"finalOutput": {"latexPromptContext": OLD_PLAN}},
        )
        self.assertEqual(found.resumes, 4)
        self.assertEqual((found.shown["proj-1"], found.shown["proj-2"]), (1, 4))
        self.assertEqual(found.shown["exp-1"], 1)

    def test_only_those_that_got_further_for_a_similar_role_count(self) -> None:
        """Two that count are too few to say anything."""
        others = (
            showing(3, "proj-2", role="Civil Engineer"),
            showing(4, "proj-2", role=""),
            showing(5, "proj-2"),
            showing(6, "proj-2"),
            showing(7, "proj-2", templateUsed="networking_resume"),
            # Nobody can tell what this one showed.
            showing(8),
        )
        standings = {"5": Standing.UNKNOWN, "6": Standing.REJECTED}
        two = (showing(1, "proj-2"), showing(2, "proj-2"))
        self.assertEqual(self._read(*two, *others, standings=standings), TrackRecord())
        found = self._read(*two, *others, showing(9, "proj-1"), standings=standings)
        self.assertEqual((found.resumes, dict(found.shown)), (3, {"proj-2": 2, "proj-1": 1}))

    def test_a_resume_that_answers_no_position_has_none(self) -> None:
        """Nor has one whose position nobody named, whose title is like every other."""
        resumes = [showing(number, "proj-2") for number in range(1, ENOUGH_RESUMES + 1)]
        self.assertEqual(self._read(*resumes).resumes, ENOUGH_RESUMES)
        for strategy in ("generalist_online_resume", "master_cv"):
            self.assertEqual(self._read(*resumes, strategy=strategy), TrackRecord())
        nameless = [showing(number, "proj-2", role="") for number in range(1, 4)]
        self.assertEqual(self._read(*nameless, role=" "), TrackRecord())

    def test_a_handout_learns_from_handouts(self) -> None:
        """What worked at an event is counted apart from what answered a posting."""
        resumes = [
            showing(number, "proj-2", templateUsed="networking_resume") for number in range(1, 4)
        ]
        self.assertEqual(self._read(*resumes, strategy="networking_resume").shown, {"proj-2": 3})
        self.assertEqual(self._read(*resumes), TrackRecord())

    def test_the_line_is_short_and_says_what_it_is_for(self) -> None:
        """The most frequent first, and nothing when no entry offered now was on them."""
        line = get_track_record_rule(4, {"proj-1": 1, "proj-3": 0, "exp-1": 3})
        self.assertIn("showed each entry: exp-1 (3), proj-1 (1). An entry", line)
        self.assertIn("NEVER against the posting", line)
        self.assertNotIn("proj-3", line)
        self.assertEqual(get_track_record_rule(4, {"proj-3": 0}), "")
        self.assertEqual(get_track_record_rule(0, {}), "")


class TrackRecordOfARunTest(unittest.TestCase):
    """A run tells the model that chooses, and nobody else."""

    def setUp(self) -> None:
        self.studio = Studio(profile_with_choices() | {"_id": PROFILE_ID})
        shown = (("proj-2", "gone"), ("proj-2", "proj-3"), ("proj-2",))
        self.studio.db.resumes = FakeCollection(
            [
                showing(number, *entries) | {"professionalId": PROFILE_ID}
                for number, entries in enumerate(shown, start=1)
            ]
        )
        steps = ("documents/waiting", "interview/rejected")
        self.studio.db.applications = FakeCollection(
            [
                application(*steps, professionalId=PROFILE_ID, resumeId=number)
                for number in range(1, len(shown) + 1)
            ]
        )

    def _asked(self, **options: Any) -> dict[str, Any]:
        """What the model that plans the document was given."""
        self.studio.run(("en",), **options)
        return dict(self.studio.reasoner.analyze_and_filter.call_args.kwargs)

    def test_the_model_that_chooses_hears_it(self) -> None:
        """An entry that was deleted since has no `ref`, so it is not named."""
        asked = self._asked(strategy="targeted_resume", role=ROLE)
        refs = {entry["name"]: entry["ref"] for entry in asked["professional_data"]["projects"]}
        counts = f"{refs['UK Energy Forecasting']} (3), {refs['Chess']} (1). An entry"
        self.assertIn("TRACK RECORD: 3 earlier resumes", asked["job_description"])
        self.assertIn(f"showed each entry: {counts}", asked["job_description"])
        self.assertEqual(len(self.studio.db.resumes.find_projections), 1)

    def test_other_documents_do_not(self) -> None:
        """A letter, a resume that answers no position, and one for other work."""
        for options in (
            {"strategy": "targeted_resume", "role": ROLE, "document_mode": "cover_letter"},
            {"strategy": "generalist_online_resume", "role": ROLE},
            {"strategy": "targeted_resume", "role": "Civil Engineer"},
            {"strategy": "networking_resume", "role": ROLE},
        ):
            with self.subTest(options):
                self.assertNotIn("TRACK RECORD", self._asked(**options)["job_description"])

    def test_a_plan_written_alone_hears_it_too(self) -> None:
        """The same line, whichever way the plan is asked for."""
        with tempfile.TemporaryDirectory() as folder:
            response = self.studio.http(folder).post(
                "/api/pipeline/blueprint",
                json={"strategy": "targeted_resume", "role": ROLE, "provider": "ollama"},
            )
        self.assertEqual(response.status_code, 200, response.text)
        call = self.studio.reasoner.analyze_and_filter.call_args
        self.assertIn("TRACK RECORD: 3 earlier resumes", call.kwargs["job_description"])


if __name__ == "__main__":
    unittest.main()
