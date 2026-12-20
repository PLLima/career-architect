"""
Unit and API integration tests for exporting single and batch compiled PDFs
to a user-chosen local folder (`POST /api/artifacts/export-local`) and
downloading with attachment filenames (`GET /api/artifacts/{id}/pdf?download=true`).
"""

import shutil
import tempfile
import unittest
from pathlib import Path
from unittest.mock import MagicMock

from src.api.app import create_app
from src.api.pipeline_helpers import export_pdf_paths_to_directory
from src.api.service import DocumentStudioService
from src.utils.pdf_compiler import PDFCompiler
from tests.shared_fixtures import LocalClient

MINIMAL_TEX = (
    "\\documentclass[11pt]{article}\n"
    "\\begin{document}\n"
    "Local Export Verification PDF\n"
    "\\end{document}\n"
)


class TestLocalPdfExport(unittest.TestCase):
    """Test cases for single and batch local folder PDF export."""

    def setUp(self) -> None:
        self.temp_dir = tempfile.mkdtemp(prefix="ai_resume_local_export_")
        self.service = DocumentStudioService(
            db_factory=MagicMock,
            reasoner_factory=MagicMock,
            coder_factory=MagicMock,
            compiler=PDFCompiler(output_dir=self.temp_dir),
            cloudinary_client=MagicMock(),
            company_research_client=MagicMock(),
            github_deploy_client=MagicMock(),
            jd_image_extractor=MagicMock(),
        )
        self.client = LocalClient(create_app(self.service))

    def tearDown(self) -> None:
        shutil.rmtree(self.temp_dir, ignore_errors=True)

    def test_export_pdf_paths_deduplicates_collisions_and_rejects_invalid_dirs(self) -> None:
        """Same names and files already in the folder get a number; nothing is replaced."""
        with tempfile.TemporaryDirectory() as src_dir, tempfile.TemporaryDirectory() as dst_dir:
            src_a = Path(src_dir) / "resume.pdf"
            src_a.write_bytes(b"%PDF-1.4 A")
            (Path(dst_dir) / "resume.pdf").write_bytes(b"kept")
            resolved_dir, saved = export_pdf_paths_to_directory(
                [str(src_a), str(src_a)], dst_dir
            )
            self.assertEqual(Path(resolved_dir), Path(dst_dir).resolve())
            self.assertEqual(saved, ["resume (2).pdf", "resume (3).pdf"])
            self.assertEqual((Path(dst_dir) / "resume.pdf").read_bytes(), b"kept")
            self.assertEqual((Path(dst_dir) / "resume (3).pdf").read_bytes(), b"%PDF-1.4 A")

        with self.assertRaises(ValueError):
            export_pdf_paths_to_directory([], "/tmp/definitely-missing-dir-xyz-999")
        with self.assertRaises(ValueError):
            export_pdf_paths_to_directory([], "/tmp\nrm -rf")

    def test_export_artifacts_local_endpoint_single_batch_and_download_header(self) -> None:
        """Verify single/batch local export endpoint and `?download=true` disposition."""
        comp_en = self.client.post(
            "/api/latex/compile",
            json={
                "latex_code": MINIMAL_TEX,
                "document_type": "resume",
                "language": "en",
                "role": "generalist-online-resume",
                "company": "none",
                "country": "none",
            },
        )
        comp_fr = self.client.post(
            "/api/latex/compile",
            json={
                "latex_code": MINIMAL_TEX,
                "document_type": "resume",
                "language": "fr",
                "role": "generalist-online-resume",
                "company": "none",
                "country": "none",
            },
        )
        self.assertEqual(comp_en.status_code, 200)
        self.assertEqual(comp_fr.status_code, 200)
        en_id = comp_en.json()["artifact_id"]
        fr_id = comp_fr.json()["artifact_id"]

        dl_resp = self.client.get(f"/api/artifacts/{en_id}/pdf?download=true")
        self.assertEqual(dl_resp.status_code, 200)
        disposition = dl_resp.headers.get("content-disposition", "")
        self.assertIn("attachment;", disposition)
        self.assertIn(".pdf", disposition)

        with tempfile.TemporaryDirectory() as export_dir:
            single_resp = self.client.post(
                "/api/artifacts/export-local",
                json={"artifact_ids": [en_id], "destination_dir": export_dir},
            )
            self.assertEqual(single_resp.status_code, 200)
            self.assertEqual(single_resp.json()["count"], 1)

            batch_resp = self.client.post(
                "/api/artifacts/export-local",
                json={"artifact_ids": [en_id, fr_id], "destination_dir": export_dir},
            )
            self.assertEqual(batch_resp.status_code, 200)
            payload = batch_resp.json()
            self.assertEqual(payload["count"], 2)
            for fname in payload["saved_files"]:
                exported = Path(export_dir) / fname
                self.assertTrue(exported.exists())
                self.assertTrue(exported.read_bytes().startswith(b"%PDF-"))

            missing_resp = self.client.post(
                "/api/artifacts/export-local",
                json={
                    "artifact_ids": ["nonexistent-artifact"],
                    "destination_dir": export_dir,
                },
            )
            self.assertEqual(missing_resp.status_code, 404)

        bad_dir = self.client.post(
            "/api/artifacts/export-local",
            json={
                "artifact_ids": [en_id],
                "destination_dir": "/tmp/ai-resume-missing-folder-xyz-999",
            },
        )
        self.assertEqual(bad_dir.status_code, 400)


if __name__ == "__main__":
    unittest.main()
