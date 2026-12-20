"""
End-to-end integration tests covering the full Career Architect lifecycle:
MongoDB CRUD (Profile Core + linked skills + sections), real pdflatex
compilation, Cloudinary upload/cleanup contracts, archive preview/PDF serving
(with local LaTeX fallback on 404), and pllima.com GitHub deploy triggers.
"""

from __future__ import annotations

import shutil
import tempfile
import unittest
from pathlib import Path
from typing import Any
from unittest.mock import MagicMock, patch

from bson.objectid import ObjectId
from fastapi.testclient import TestClient

from src.api.app import create_app
from src.api.service import DocumentStudioService
from src.db.client import DatabaseClient
from src.utils.cloudinary_client import CloudinaryClient, CloudinaryUploadResult
from src.utils.pdf_compiler import PDFCompiler
from tests.fake_mongo import FakeDB
from tests.shared_fixtures import LocalClient

_MINIMAL_LATEX = r"""\documentclass[10pt,a4paper]{article}
\usepackage[T1]{fontenc}
\usepackage{lmodern}
\begin{document}
\textbf{Grace Hopper} --- End-to-End Verification Resume.
\end{document}
"""


def _build_e2e_client(
    tmp_dir: str,
) -> tuple[TestClient, ObjectId, ObjectId, list[str], list[str]]:
    prof_oid = ObjectId()
    skill_oid = ObjectId()
    fake_db = FakeDB(
        professionals=[
            {
                "_id": prof_oid,
                "name": "Grace Hopper",
                "contact": {
                    "email": "grace@compiler.org",
                    "website": "grace.dev",
                    "linkedin": "linkedin.com/in/grace",
                    "github": "github.com/grace",
                },
                "location": {"en": "New York, USA"},
                "metadata": {
                    "profilePicturePath": "profile-photo-default.jpg",
                    "defaultLanguage": "en",
                },
                "i18n_strings": {
                    "tagline": {"en": "Compiler Pioneer"},
                    "about": {"en": "Engineered *COBOL* compilers."},
                },
                "focusAreas": [],
                "skills": [
                    {
                        "_id": skill_oid,
                        "category": "hard_skill",
                        "subCategory": "Core",
                        "name": {"en": "Go", "fr": "Go", "pt-br": "Go"},
                        "proficiencyLevel": 5,
                        "metadata": {"displayOrder": 1},
                    }
                ],
                "languages": [],
                "experiences": [],
                "education": [],
                "projects": [],
                "volunteering": [],
                "achievements": [],
                "interests": [],
            }
        ]
    )
    uploaded_urls: list[str] = []
    deleted_urls: list[str] = []

    def _fake_upload(
        local_pdf_path: str,
        *,
        document_type: str,
        language: str,
        public_id_override: str | None = None,
    ) -> CloudinaryUploadResult:
        name = public_id_override or Path(local_pdf_path).name
        if not name.endswith(".pdf"):
            name = f"{name}.pdf"
        folder = "resumes" if document_type == "resume" else "cover-letters"
        url = f"https://res.cloudinary.com/demo/raw/upload/portfolio/{folder}/{language}/{name}"
        uploaded_urls.append(url)
        return CloudinaryUploadResult(
            secure_url=url,
            public_id=f"portfolio/{folder}/{language}/{name}",
            bytes_uploaded=Path(local_pdf_path).stat().st_size,
        )

    def _fake_delete(pdf_url: str) -> bool:
        deleted_urls.append(pdf_url)
        return True

    mock_cloudinary = MagicMock(spec=CloudinaryClient)
    mock_cloudinary.is_configured.return_value = True
    mock_cloudinary.upload_document.side_effect = _fake_upload
    mock_cloudinary.delete_document_by_url.side_effect = _fake_delete
    mock_cloudinary.cleanup_superseded_baseline_assets.return_value = 0

    mock_github = MagicMock()
    mock_github.is_configured.return_value = True
    mock_github.trigger_portfolio_deploy.return_value = True

    db_client = DatabaseClient(db=fake_db, cloudinary_cleanup=_fake_delete)
    service = DocumentStudioService(
        compiler=PDFCompiler(output_dir=tmp_dir),
        db_factory=lambda: db_client,
        cloudinary_client=mock_cloudinary,
        github_deploy_client=mock_github,
    )
    return (LocalClient(create_app(service)), prof_oid, skill_oid, uploaded_urls, deleted_urls)


class TestEndToEndSystemWorkflow(unittest.TestCase):
    """Exercise database mutations, compile, Cloudinary save/cleanup, previews, and deploy."""

    def test_full_database_crud_compile_publish_preview_and_deploy_lifecycle(self) -> None:
        """Verify DB CRUD, skill unlink, real compile, Cloudinary, fallback preview, and deploy."""
        with tempfile.TemporaryDirectory() as tmp_dir:
            client, prof_oid, skill_oid, uploaded_urls, deleted_urls = (
                _build_e2e_client(tmp_dir)
            )
            # 1. Profile Core update
            core_resp = client.put(
                "/api/profile/core",
                json={
                    "name": "Grace M. Hopper",
                    "contact": {
                        "email": "grace@compiler.org",
                        "website": "grace.dev",
                        "linkedin": "linkedin.com/in/grace",
                        "github": "github.com/grace",
                    },
                    "location": {"en": "New York, USA"},
                    "metadata": {
                        "profilePicturePath": "profile-photo-default.jpg",
                        "defaultLanguage": "en",
                    },
                    "i18n_strings": {
                        "tagline": {"en": "Principal Architect"},
                        "about": {"en": "Built *deterministic* **C++** engines."},
                    },
                },
            )
            self.assertEqual(core_resp.status_code, 200)
            self.assertEqual(core_resp.json()["profile"]["name"], "Grace M. Hopper")

            # 2. Skill create -> project link -> skill delete cascades unlink
            skill_resp = client.post(
                "/api/profile/sections/skills",
                json={
                    "category": "hard_skill",
                    "subCategory": "Languages",
                    "name": {"en": "Rust", "fr": "Rust", "pt-br": "Rust"},
                    "proficiencyLevel": 4,
                    "metadata": {"displayOrder": 2},
                },
            )
            self.assertEqual(skill_resp.status_code, 200)
            rust_id = skill_resp.json()["item_id"]

            proj_resp = client.post(
                "/api/profile/sections/projects",
                json={
                    "url": "https://github.com/grace/engine",
                    "timeline": {"startDate": "2026-06", "endDate": "2026-09"},
                    "metadata": {"showOnWebsite": True, "priorityScore": 9},
                    "name": {"en": "Risk Engine"},
                    "briefDescription": {"en": "Built *Rust* risk engine."},
                    "detailedDescription": {"en": ["Achieved *sub-ms* latency."]},
                    "techStackRefs": [str(skill_oid), rust_id],
                },
            )
            self.assertEqual(proj_resp.status_code, 200)
            self.assertEqual(proj_resp.json()["counts"]["projects"], 1)

            del_skill = client.delete(f"/api/profile/sections/skills/{rust_id}")
            self.assertEqual(del_skill.status_code, 200)
            self.assertEqual(del_skill.json()["cleaned_skill_refs"], 1)
            refs = del_skill.json()["profile"]["projects"][0]["techStackRefs"]
            self.assertEqual(refs, [str(skill_oid)])

            # 3. Compile real LaTeX PDF & save to Cloudinary + MongoDB + deploy
            if shutil.which("pdflatex") is None:
                self.skipTest("pdflatex not installed in test environment")

            compile_resp = client.post(
                "/api/latex/compile",
                json={
                    "latex_code": _MINIMAL_LATEX,
                    "document_type": "resume",
                    "language": "en",
                    "role": "Generalist Online Resume",
                    "company": "none",
                    "country": "none",
                    "strategy": "generalist_online_resume",
                },
            )
            self.assertEqual(compile_resp.status_code, 200)
            artifact_id = compile_resp.json()["artifact_id"]

            save_resp = client.post(
                "/api/documents/save",
                json={
                    "artifact_id": artifact_id,
                    "latex_code": _MINIMAL_LATEX,
                    "document_type": "resume",
                    "language": "en",
                    "role": "Generalist Online Resume",
                    "company": "none",
                    "country": "none",
                    "strategy": "generalist_online_resume",
                    "professional_id": str(prof_oid),
                    "trigger_portfolio_deploy": True,
                },
            )
            self.assertEqual(save_resp.status_code, 200)
            save_body: dict[str, Any] = save_resp.json()
            self.assertTrue(save_body["uploaded_to_cloudinary"])
            self.assertTrue(save_body["portfolio_deploy_triggered"])
            self.assertEqual(len(uploaded_urls), 1)
            saved_doc_id = save_body["record_id"]

            # 4. Preview & /pdf succeed via local rawLatexCode fallback on Cloudinary 404
            mock_404 = MagicMock()
            mock_404.__enter__.return_value.get.return_value = MagicMock(
                status_code=404, content=b""
            )
            with patch("src.db.archive_preview.httpx.Client", return_value=mock_404):
                prev_resp = client.get(
                    f"/api/profile/documents/resumes/{saved_doc_id}/preview.png"
                )
                pdf_resp = client.get(
                    f"/api/profile/documents/resumes/{saved_doc_id}/pdf"
                )
            self.assertEqual(prev_resp.status_code, 200)
            self.assertTrue(prev_resp.content.startswith(b"\x89PNG\r\n\x1a\n"))
            self.assertEqual(pdf_resp.status_code, 200)
            self.assertTrue(pdf_resp.content.startswith(b"%PDF"))

            # 5. Delete archived resume + trigger manual website deploy
            del_doc = client.delete(f"/api/profile/documents/resumes/{saved_doc_id}")
            self.assertEqual(del_doc.status_code, 200)
            self.assertTrue(del_doc.json()["cloudinary_deleted"])
            self.assertEqual(len(deleted_urls), 1)

            deploy_resp = client.post("/api/profile/deploy-portfolio")
            self.assertEqual(deploy_resp.status_code, 200)
            self.assertTrue(deploy_resp.json()["triggered"])


if __name__ == "__main__":
    unittest.main()
