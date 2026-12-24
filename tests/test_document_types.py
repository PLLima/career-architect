"""The five types of documents, however a record names its own."""

from __future__ import annotations

import unittest

from bson.objectid import ObjectId

from src.api.pipeline_helpers import build_document_record
from src.api.schemas import SaveDocumentRequest
from src.db.client import DatabaseClient
from src.db.professional_crud import ProfessionalRepository
from src.utils.document_types import DOCUMENT_TYPES, read_type, stored_type
from tests.fake_mongo import FakeDB


class DocumentTypesTest(unittest.TestCase):
    """What is saved, and what records of earlier versions are read as."""

    def test_earlier_names_are_read_as_one_of_the_five(self) -> None:
        """Layouts and years are not types of documents."""
        for name, expected in {
            "targeted_resume_2026": "targeted_resume",
            "tech_financial_2026": "targeted_resume",
            "online_ats": "targeted_resume",
            "general": "targeted_resume",
            "french_in-person_2026": "networking_resume",
            "Anglo_Saxon_In-Person_2026": "networking_resume",
            "in_person": "networking_resume",
            "generalist_online_resume_2026": "generalist_online_resume",
            "master_cv_2026": "master_cv",
            "cover_letter_signature_2026": "cover_letter",
        }.items():
            with self.subTest(name):
                self.assertEqual(read_type(name), expected)
        for name in DOCUMENT_TYPES:
            self.assertEqual(read_type(name), name)
        self.assertEqual(read_type("generalistic"), "generalistic", "an unknown name stays")

    def test_a_letter_is_a_letter_whatever_it_goes_with(self) -> None:
        """A letter used to be saved under the type of the resume it was written with."""
        self.assertEqual(stored_type("cover_letter", "targeted_resume"), "cover_letter")
        self.assertEqual(stored_type("resume", "networking_resume"), "networking_resume")
        self.assertEqual(stored_type("resume", "in_person"), "networking_resume")
        self.assertEqual(read_type("targeted_resume", is_letter=True), "cover_letter")
        record = build_document_record(
            SaveDocumentRequest(
                document_type="cover_letter",
                language="en",
                strategy="targeted_resume",
                role="Engineer",
                company="Acme",
                country="France",
                blueprint="# Letter",
                latex_code="x",
                artifact_id="a1",
            ),
            ObjectId(),
            "https://cdn.example/letter.pdf",
        )
        self.assertEqual(record["metadata"]["templateUsed"], "cover_letter")

    def test_the_archive_lists_only_the_five(self) -> None:
        """Records that an older version saved need no change to be found by their type."""
        prof_id = ObjectId()

        def saved(name: str) -> dict[str, object]:
            metadata = {"templateUsed": name}
            return {"_id": ObjectId(), "professionalId": prof_id, "metadata": metadata}

        repo = ProfessionalRepository(
            DatabaseClient(
                db=FakeDB(
                    professionals=[{"_id": prof_id, "name": "Ada Lovelace"}],
                    resumes=[saved("tech_financial_2026"), saved("french_in-person_2026")],
                    cover_letters=[saved("targeted_resume")],
                )
            )
        )
        resumes, letters = repo.list_archived_documents()
        self.assertEqual(
            {doc.template_used for doc in resumes}, {"targeted_resume", "networking_resume"}
        )
        self.assertEqual([doc.template_used for doc in letters], ["cover_letter"])


if __name__ == "__main__":
    unittest.main()
