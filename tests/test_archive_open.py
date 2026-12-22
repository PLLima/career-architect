"""Tests for "Open PDF": the published copy of a saved document, or the local one."""

import unittest
from typing import Any
from unittest.mock import MagicMock, patch

import httpx
from bson.objectid import ObjectId

from src.api.app import create_app
from src.api.service import DocumentStudioService
from src.db.client import DatabaseClient
from tests.fake_mongo import FakeDB
from tests.shared_fixtures import LocalClient

_CLOUD = "https://res.cloudinary.com/demo"
_NAME = "2026-11-18_21-25-00_analyst_acme_france_en_resume.pdf"


class TestOpenArchivedDocument(unittest.TestCase):
    """
    "Open PDF" always showed the local copy, and 49 records named a folder that the public ID
    of their PDF does not have.
    """

    def setUp(self) -> None:
        professional = {"_id": ObjectId(), "name": "Ada Lovelace"}
        self.published, self.elsewhere = ObjectId(), ObjectId()
        resumes = [
            {
                "_id": doc_id,
                "professionalId": professional["_id"],
                "finalOutput": {"pdfUrl": url},
            }
            for doc_id, url in (
                (self.published, f"{_CLOUD}/raw/upload/portfolio/resumes/en/{_NAME}"),
                (self.elsewhere, "http://169.254.169.254/a.pdf"),
            )
        ]
        database = DatabaseClient(db=FakeDB(professionals=[professional], resumes=resumes))
        service = DocumentStudioService(db_factory=lambda: database)
        self.client = LocalClient(create_app(service))
        http = MagicMock()
        self.head = http.__enter__.return_value.head
        for patched in (
            patch("src.db.archive_preview.httpx.Client", return_value=http),
            patch(
                "src.db.professional_crud.resolve_archived_pdf_bytes",
                return_value=b"%PDF-1.7 local",
            ),
        ):
            patched.start()
            self.addCleanup(patched.stop)

    def _open(self, doc_id: ObjectId) -> Any:
        return self.client.get(
            f"/api/profile/documents/resumes/{doc_id}/open", follow_redirects=False
        )

    def test_the_published_copy_opens_where_cloudinary_has_it(self) -> None:
        """The browser goes to the public address, and does not tell it where it came from."""
        address = f"{_CLOUD}/image/upload/{_NAME}"
        self.head.side_effect = lambda url: MagicMock(status_code=200 if url == address else 404)
        opened = self._open(self.published)
        self.assertEqual((opened.status_code, opened.headers["location"]), (307, address))
        self.assertEqual(opened.headers["cache-control"], "no-store")
        self.assertEqual(opened.headers["referrer-policy"], "no-referrer")

    def test_the_local_copy_opens_when_none_is_published(self) -> None:
        """Nothing at any address, no connection, or an address that is not Cloudinary's."""
        refused = AssertionError("asked a host that is not allowed")
        cases: tuple[tuple[str, Exception | list[MagicMock], ObjectId], ...] = (
            ("missing", [MagicMock(status_code=404)] * 3, self.published),
            ("offline", httpx.ConnectError("offline"), self.published),
            ("another host", refused, self.elsewhere),
        )
        for name, answer, doc_id in cases:
            with self.subTest(case=name):
                self.head.side_effect = answer
                opened = self._open(doc_id)
                self.assertEqual((opened.status_code, opened.content), (200, b"%PDF-1.7 local"))
                self.assertEqual(opened.headers["content-type"], "application/pdf")

    def test_an_unknown_document_is_a_404(self) -> None:
        """Nothing is asked of Cloudinary for it."""
        self.assertEqual(self._open(ObjectId()).status_code, 404)
        self.head.assert_not_called()


if __name__ == "__main__":
    unittest.main()
