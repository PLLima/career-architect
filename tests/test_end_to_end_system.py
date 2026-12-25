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
from typing import Any, NamedTuple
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


_EMPTY_SECTIONS = (
    "languages",
    "experiences",
    "education",
    "projects",
    "volunteering",
    "achievements",
    "interests",
)


class E2EClient(NamedTuple):
    """The app under test and what its fake services saw."""

    client: TestClient
    prof_oid: ObjectId
    skill_oid: ObjectId
    uploaded_urls: list[str]
    deleted_urls: list[str]
    fake_db: FakeDB


def _build_e2e_client(tmp_dir: str) -> E2EClient:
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
                    "profilePicturePath": "https://img.example.com/grace/photo.jpg",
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
                **{section: [] for section in _EMPTY_SECTIONS},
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
        public_filename: str | None = None,
    ) -> CloudinaryUploadResult:
        # Like Cloudinary: a fixed name is overwritten and its link names a new version.
        name = public_filename or Path(local_pdf_path).name
        folder = "resumes" if document_type == "resume" else "cover-letters"
        version = f"v{1000 + len(uploaded_urls)}/" if public_filename else ""
        url = (
            "https://res.cloudinary.com/demo/raw/upload/"
            f"{version}portfolio/{folder}/{language}/{name}"
        )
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
    return E2EClient(
        LocalClient(create_app(service)), prof_oid, skill_oid, uploaded_urls, deleted_urls, fake_db
    )


class TestEndToEndSystemWorkflow(unittest.TestCase):
    """Exercise database mutations, compile, Cloudinary save/cleanup, previews, and deploy."""

    def _publish_again(
        self, env: E2EClient, compile_payload: dict[str, Any], save_payload: dict[str, Any]
    ) -> str:
        """
        Publishing the generalist resume again overwrites the same file: links the
        website or anyone else kept still work, so nothing is deleted from Cloudinary.
        """
        republish = env.client.post("/api/latex/compile", json=compile_payload)
        save_again = env.client.post(
            "/api/documents/save",
            json={**save_payload, "artifact_id": republish.json()["artifact_id"]},
        )
        self.assertEqual(save_again.status_code, 200)
        body: dict[str, Any] = save_again.json()
        self.assertIn("/v1001/portfolio/resumes/en/", body["pdf_url"])
        self.assertEqual(env.deleted_urls, [])
        self.assertEqual(
            [doc["finalOutput"]["pdfUrl"] for doc in env.fake_db.resumes.docs],
            [body["pdf_url"]],
        )
        return str(body["record_id"])

    def test_full_database_crud_compile_publish_preview_and_deploy_lifecycle(self) -> None:
        """Verify DB CRUD, skill unlink, real compile, Cloudinary, fallback preview, and deploy."""
        with tempfile.TemporaryDirectory() as tmp_dir:
            env = _build_e2e_client(tmp_dir)
            client, prof_oid, skill_oid, uploaded_urls, deleted_urls, _ = env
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
                        "profilePicturePath": "https://img.example.com/grace/photo.jpg",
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

            compile_payload = {
                "latex_code": _MINIMAL_LATEX,
                "document_type": "resume",
                "language": "en",
                "role": "Generalist Online Resume",
                "company": "none",
                "country": "none",
                "strategy": "generalist_online_resume",
            }
            compile_resp = client.post("/api/latex/compile", json=compile_payload)
            self.assertEqual(compile_resp.status_code, 200)
            artifact_id = compile_resp.json()["artifact_id"]

            save_payload = {
                **compile_payload,
                "professional_id": str(prof_oid),
                "trigger_portfolio_deploy": True,
            }
            save_resp = client.post(
                "/api/documents/save", json={**save_payload, "artifact_id": artifact_id}
            )
            self.assertEqual(save_resp.status_code, 200)
            save_body: dict[str, Any] = save_resp.json()
            self.assertTrue(save_body["uploaded_to_cloudinary"])
            self.assertTrue(save_body["portfolio_deploy_triggered"])
            self.assertEqual(len(uploaded_urls), 1)
            self.assertEqual(
                save_body["pdf_url"],
                "https://res.cloudinary.com/demo/raw/upload/v1000/"
                "portfolio/resumes/en/generalist-online-resume_en_resume.pdf",
            )

            saved_doc_id = self._publish_again(env, compile_payload, save_payload)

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
            self.assertIn("The website update started.", deploy_resp.json()["detail"])

    def test_the_master_cv_moves_to_its_fixed_name_and_keeps_it(self) -> None:
        """
        A Master CV saved under a dated name before the fixed names is replaced at its
        next publish; later publishes overwrite the fixed file and delete nothing, and
        the website, which shows only the generalist resume, is not rebuilt.
        """
        if shutil.which("pdflatex") is None:
            self.skipTest("pdflatex not installed in test environment")
        with tempfile.TemporaryDirectory() as tmp_dir:
            env = _build_e2e_client(tmp_dir)
            dated = (
                "https://res.cloudinary.com/demo/raw/upload/portfolio/resumes/en/"
                "2026-12-22_04-06-24_master-cv_none_none_en_resume.pdf"
            )
            env.fake_db.resumes.insert_one(
                {
                    "professionalId": env.prof_oid,
                    "metadata": {"targetLanguage": "en", "templateUsed": "master_cv"},
                    "finalOutput": {"pdfUrl": dated},
                }
            )
            payload = {
                "latex_code": _MINIMAL_LATEX,
                "document_type": "resume",
                "language": "en",
                "strategy": "master_cv",
                "professional_id": str(env.prof_oid),
            }
            published = []
            for _ in range(2):
                compiled = env.client.post("/api/latex/compile", json=payload)
                saved = env.client.post(
                    "/api/documents/save",
                    json={**payload, "artifact_id": compiled.json()["artifact_id"]},
                ).json()
                self.assertFalse(saved["portfolio_deploy_triggered"])
                published.append(saved["pdf_url"])
            fixed = "portfolio/resumes/en/master-cv_en_resume.pdf"
            base = "https://res.cloudinary.com/demo/raw/upload"
            self.assertEqual(published, [f"{base}/v1000/{fixed}", f"{base}/v1001/{fixed}"])
            self.assertEqual(env.deleted_urls, [dated])
            self.assertEqual(
                [doc["finalOutput"]["pdfUrl"] for doc in env.fake_db.resumes.docs],
                [published[1]],
            )


if __name__ == "__main__":
    unittest.main()
