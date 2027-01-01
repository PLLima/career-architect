"""
Unit and FastAPI integration tests for the Phase 2 Career Database & Portfolio
Manager CRUD repository, Pydantic schemas, and REST endpoints.
"""

from __future__ import annotations

import datetime
import tempfile
import unittest
from pathlib import Path
from typing import Any
from unittest.mock import MagicMock, patch

import httpx
from bson.objectid import ObjectId
from pydantic import ValidationError

from src.api.app import create_app
from src.api.profile_schemas import (
    ProfileSectionName,
    validate_section_item_payload,
)
from src.api.service import DocumentStudioService
from src.db.client import DatabaseClient
from src.db.professional_crud import (
    ProfessionalRepository,
    serialize_bson_value,
    serialize_professional_doc,
)
from tests.fake_mongo import FakeDB
from tests.shared_fixtures import (
    LocalClient,
    double_degree_timeline,
    paris_trilingual_location,
    python_skill,
)


class TestProfileCrudAPI(unittest.TestCase):  # pylint: disable=too-many-instance-attributes
    """Verify full MongoDB CRUD across core fields, all 9 sections, and archives."""

    def setUp(self) -> None:
        self.prof_oid = ObjectId()
        self.skill_oid = ObjectId()
        self.exp_oid = ObjectId()
        self.proj_oid = ObjectId()
        self.resume_oid = ObjectId()
        self.cl_oid = ObjectId()

        self.seed_prof: dict[str, Any] = {
            "_id": self.prof_oid,
            "name": "Ada Lovelace",
            "contact": {
                "email": "ada@example.com",
                "phone": "+33 6 00 00 00 00",
                "website": "https://ada.dev",
                "linkedin": "https://linkedin.com/in/ada",
                "github": "https://github.com/ada",
            },
            "location": paris_trilingual_location(),
            "metadata": {
                "profilePicturePath": "profile-photo-default.jpg",
                "defaultLanguage": "en",
                "customTag": "keep-me",
            },
            "i18n_strings": {
                "tagline": {"en": "Systems Engineer", "fr": "Ingénieure", "pt-br": "Engenheira"},
                "about": {"en": "Builder.", "fr": "Conceptrice.", "pt-br": "Construtora."},
            },
            "focusAreas": [],
            "skills": [
                python_skill(self.skill_oid, category="Hard Skill")
            ],
            "languages": [],
            "experiences": [
                {
                    "_id": self.exp_oid,
                    "companyUrl": "https://acme.test",
                    "timeline": {"startDate": "2024-01", "endDate": None},
                    "metadata": {"showOnWebsite": True},
                    "title": {"en": "Engineer"},
                    "company": {"en": "Acme"},
                    "location": {"en": "Paris"},
                    "briefDescription": {"en": "Built APIs."},
                    "detailedDescription": {"en": ["Built APIs."]},
                    "techStackRefs": [str(self.skill_oid)],
                }
            ],
            "education": [],
            "projects": [
                {
                    "_id": self.proj_oid,
                    "url": "https://github.com/ada/proj",
                    "timeline": {"startDate": "2025-05", "endDate": "2025-08"},
                    "metadata": {"showOnWebsite": True, "priorityScore": 9},
                    "name": {"en": "Analytical Engine"},
                    "briefDescription": {"en": "Simulator."},
                    "detailedDescription": {"en": ["Built simulator."]},
                    "techStackRefs": [self.skill_oid, "keep-other-id"],
                }
            ],
            "volunteering": [],
            "achievements": [],
            "interests": [],
        }

        self.fake_db = FakeDB(
            professionals=[self.seed_prof],
            resumes=[
                {
                    "_id": self.resume_oid,
                    "professionalId": self.prof_oid,
                    "metadata": {
                        "generatedAt": datetime.datetime(2026, 12, 10, 12, 0, tzinfo=datetime.UTC),
                        "targetLanguage": "en",
                        "targetRole": "Quant Analyst",
                        "targetCompany": "JPMorganChase",
                        "targetCountry": "France",
                        "templateUsed": "targeted_resume",
                    },
                    "finalOutput": {
                        "pdfUrl": "https://res.cloudinary.com/demo/raw/upload/r1.pdf",
                        "rawLatexCode": r"\documentclass{article}",
                    },
                }
            ],
            cover_letters=[
                {
                    "_id": self.cl_oid,
                    "professionalId": str(self.prof_oid),
                    "metadata": {
                        "generatedAt": "2026-12-11T10:00:00+00:00",
                        "targetLanguage": "en",
                        "targetRole": "Quant Analyst",
                        "targetCompany": "JPMorganChase",
                        "targetCountry": "France",
                        "templateUsed": "cover_letter",
                    },
                    "finalOutput": {
                        "pdfUrl": "https://res.cloudinary.com/demo/raw/upload/cl1.pdf",
                        "rawLatexCode": "",
                    },
                }
            ],
        )
        self.mock_cloudinary_cleanup = MagicMock(return_value=True)
        self.mock_github = MagicMock()
        self.mock_github.is_configured.return_value = True
        self.mock_github.trigger_portfolio_deploy.return_value = True

        self.db_client = DatabaseClient(
            db=self.fake_db, cloudinary_cleanup=self.mock_cloudinary_cleanup
        )
        self.service = DocumentStudioService(
            db_factory=lambda: self.db_client,
            github_deploy_client=self.mock_github,
        )
        self.client = LocalClient(create_app(self.service))

    def test_get_profile_and_update_core_preserves_extra_metadata(self) -> None:
        """Verify GET /api/profile returns all 14 fields and PUT /api/profile/core persists."""
        resp = self.client.get("/api/profile")
        self.assertEqual(resp.status_code, 200)
        body = resp.json()
        self.assertEqual(body["profile"]["_id"], str(self.prof_oid))
        self.assertEqual(body["profile"]["name"], "Ada Lovelace")
        self.assertEqual(body["counts"]["skills"], 1)
        self.assertEqual(body["counts"]["experiences"], 1)
        self.assertEqual(body["counts"]["projects"], 1)
        self.assertEqual(body["counts"]["resumes"], 1)
        self.assertEqual(body["counts"]["coverLetters"], 1)

        update_payload: dict[str, Any] = {
            "name": "Ada Byron Lovelace",
            "contact": {
                "email": "ada@lovelace.org",
                "phone": "   ",
                "website": "https://lovelace.org",
                "linkedin": "https://linkedin.com/in/ada",
                "github": "https://github.com/ada",
            },
            "location": {"en": "London, UK", "fr": "Londres, Royaume-Uni"},
            "metadata": {
                "profilePicturePath": "https://img.example.com/ada/photo.jpg",
                "defaultLanguage": "fr",
                "resumeMaxPages": 2,
            },
            "i18n_strings": {
                "tagline": {"en": "Mathematician"},
                "about": {"en": "Pioneered computing."},
            },
        }
        put_resp = self.client.put("/api/profile/core", json=update_payload)
        self.assertEqual(put_resp.status_code, 200)
        updated = put_resp.json()["profile"]
        self.assertEqual(updated["name"], "Ada Byron Lovelace")
        self.assertNotIn("phone", updated["contact"])
        # As the website and the documents use them, which add the `https://` themselves.
        self.assertEqual(updated["contact"]["website"], "lovelace.org")
        self.assertEqual(updated["contact"]["linkedin"], "linkedin.com/in/ada")
        self.assertEqual(updated["contact"]["github"], "github.com/ada")
        self.assertEqual(updated["metadata"]["customTag"], "keep-me")
        self.assertEqual(updated["metadata"]["resumeMaxPages"], 2)

        # Clearing resumeMaxPages and optional website/social links removes them cleanly
        update_payload["metadata"]["resumeMaxPages"] = None
        update_payload["contact"]["website"] = "   "
        update_payload["contact"]["linkedin"] = "   "
        update_payload["contact"]["github"] = None
        put_resp2 = self.client.put("/api/profile/core", json=update_payload)
        self.assertEqual(put_resp2.status_code, 200)
        cleared = put_resp2.json()["profile"]
        self.assertNotIn("resumeMaxPages", cleared["metadata"])
        self.assertNotIn("website", cleared["contact"])
        self.assertNotIn("linkedin", cleared["contact"])
        self.assertNotIn("github", cleared["contact"])
        stored_contact = self.fake_db.professionals.docs[0]["contact"]
        self.assertNotIn("website", stored_contact)
        self.assertNotIn("linkedin", stored_contact)
        self.assertNotIn("github", stored_contact)

        # Blank name rejected by Pydantic validator
        bad_payload = dict(update_payload, name="   ")
        self.assertEqual(
            self.client.put("/api/profile/core", json=bad_payload).status_code, 422
        )

    def test_crud_across_all_nine_embedded_sections_and_skill_ref_cleanup(self) -> None:
        """Verify create, update, and delete across all 9 canonical arrays + ref cleanup."""
        sample_payloads: dict[ProfileSectionName, tuple[dict[str, Any], dict[str, Any]]] = {
            "focusAreas": (
                {
                    "icon": "Cpu",
                    "title": {"en": "Embedded", "fr": "Embarqué", "pt-br": "Embarcados"},
                    "description": {"en": "Firmware"},
                    "metadata": {"displayOrder": 1, "isActive": True},
                },
                {
                    "icon": "Brain",
                    "title": {"en": "AI Systems"},
                    "description": {"en": "ML pipelines"},
                    "metadata": {"displayOrder": 2, "isActive": False},
                },
            ),
            "skills": (
                {
                    "category": "Hard Skill",
                    "subCategory": "Languages",
                    "name": {"en": "Rust", "fr": "Rust", "pt-br": "Rust"},
                    "proficiencyLevel": 4,
                    "metadata": {"displayOrder": 2},
                },
                {
                    "category": "Hard Skill",
                    "subCategory": "Languages",
                    "name": {"en": "Rust & Cargo"},
                    "proficiencyLevel": None,
                    "metadata": {"displayOrder": 3},
                },
            ),
            "languages": (
                {
                    "language": {"en": "French"},
                    "level": {"en": "Fluent - C1"},
                    "frameworkOrStandard": "CEFR",
                    "metadata": {"displayOrder": 1},
                },
                {
                    "language": {"en": "French"},
                    "level": {"en": "Bilingual - C2"},
                    "frameworkOrStandard": "CEFR",
                    "metadata": {"displayOrder": 1},
                },
            ),
            "experiences": (
                {
                    "companyUrl": "https://stripe.com",
                    "timeline": {"startDate": "2026-01", "endDate": None},
                    "metadata": {"showOnWebsite": True},
                    "title": {"en": "SWE Intern"},
                    "company": {"en": "Stripe"},
                    "location": {"en": "Dublin"},
                    "briefDescription": {"en": "Payments"},
                    "detailedDescription": {"en": "Built billing engine."},
                    "techStackRefs": [str(self.skill_oid)],
                },
                {
                    "companyUrl": "https://stripe.com",
                    "timeline": {"startDate": "2026-01", "endDate": "2026-06"},
                    "metadata": {"showOnWebsite": False},
                    "title": {"en": "SWE"},
                    "company": {"en": "Stripe"},
                    "location": {"en": "Dublin"},
                    "briefDescription": {"en": "Payments"},
                    "detailedDescription": {"en": ["Built billing.", "Cut latency."]},
                    "techStackRefs": [],
                },
            ),
            "education": (
                {
                    "institutionUrl": "https://centralesupelec.fr",
                    "timeline": double_degree_timeline(),
                    "metadata": {
                        "ongoing": True,
                        "showOnWebsite": True,
                        "type": "degree",
                    },
                    "degree": {"en": "MEng"},
                    "institution": {"en": "CentraleSupélec"},
                    "country": {"en": "France"},
                    "briefDescription": {"en": "Double degree."},
                    "highlights": {"en": ["BRAFITEC"]},
                    "detailedDescription": {"en": ["Core coursework"]},
                    "resumeDescription": {"en": "Scholarship recipient."},
                },
                {
                    "institutionUrl": "https://centralesupelec.fr",
                    "timeline": {"startDate": "2025-09", "endDate": "2027-06"},
                    "metadata": {
                        "ongoing": False,
                        "showOnWebsite": True,
                        "type": "degree",
                    },
                    "degree": {"en": "Master of Engineering"},
                    "institution": {"en": "CentraleSupélec"},
                    "country": {"en": "France"},
                    "briefDescription": {"en": "Completed."},
                    "highlights": {"en": []},
                    "detailedDescription": {"en": []},
                    "resumeDescription": {"en": ""},
                },
            ),
            "projects": (
                {
                    "url": "https://github.com/ada/engine",
                    "timeline": {"startDate": "2026-06", "endDate": "2026-06"},
                    "metadata": {"showOnWebsite": True, "priorityScore": 10},
                    "name": {"en": "Risk Model"},
                    "briefDescription": {"en": "Calibrated risk."},
                    "detailedDescription": {"en": ["Brier 0.18."]},
                    "techStackRefs": [str(self.skill_oid), str(self.skill_oid)],
                },
                {
                    "url": "https://github.com/ada/engine",
                    "timeline": {"startDate": "2026-06", "endDate": "2026-07"},
                    "metadata": {"showOnWebsite": True, "priorityScore": 8},
                    "name": {"en": "Risk Model v2"},
                    "briefDescription": {"en": "Updated."},
                    "detailedDescription": {"en": ["Brier 0.17."]},
                    "techStackRefs": [],
                },
            ),
            "volunteering": (
                {
                    "organizationUrl": "https://helpout.test",
                    "timeline": {"startDate": "2026-09", "endDate": "2026-10"},
                    "metadata": {"showOnWebsite": True},
                    "roleTitle": {"en": "Volunteer"},
                    "organization": {"en": "Help Out"},
                    "location": {"en": "Paris"},
                    "briefDescription": {"en": "Outreach."},
                    "detailedDescription": {"en": ["6 patrols."]},
                },
                {
                    "organizationUrl": "https://helpout.test",
                    "timeline": {"startDate": "2026-09", "endDate": None},
                    "metadata": {"showOnWebsite": False},
                    "roleTitle": {"en": "Coordinator"},
                    "organization": {"en": "Help Out"},
                    "location": {"en": "Paris"},
                    "briefDescription": {"en": "Outreach lead."},
                    "detailedDescription": {"en": ["10 patrols."]},
                },
            ),
            "achievements": (
                {
                    "link": "https://hack.test",
                    "dateIssued": ["2026-06", "2026-06"],
                    "metadata": {
                        "displayTitle": {"en": "Top 10"},
                        "linkText": {"en": "Proof"},
                        "showOnWebsite": True,
                    },
                    "event": {"en": "Airbus Hackathon"},
                    "eventType": {"en": "Hackathon"},
                    "awardOrRole": {"en": "Top 10 Finalist"},
                    "issuer": {"en": "Airbus & IBM"},
                },
                {
                    "link": "https://hack.test",
                    "dateIssued": "2026-06",
                    "metadata": {
                        "displayTitle": {"en": "Finalist"},
                        "linkText": {"en": "Certificate"},
                        "showOnWebsite": True,
                    },
                    "event": {"en": "Airbus Hackathon 2026"},
                    "eventType": {"en": "Hackathon"},
                    "awardOrRole": {"en": "Top 10 Finalist"},
                    "issuer": {"en": "Airbus"},
                },
            ),
            "interests": (
                {
                    "title": {"en": "Chess"},
                    "description": {"en": "Strategy."},
                    "metadata": {"showOnWebsite": True, "displayOrder": 1},
                },
                {
                    "title": {"en": "Cooking"},
                    "description": {"en": "Gastronomy."},
                    "metadata": {"showOnWebsite": False, "displayOrder": 2},
                },
            ),
        }

        for section, (create_body, update_body) in sample_payloads.items():
            create_resp = self.client.post(
                f"/api/profile/sections/{section}", json=create_body
            )
            self.assertEqual(
                create_resp.status_code, 200, f"Create failed for {section}: {create_resp.text}"
            )
            item_id = create_resp.json()["item_id"]
            self.assertTrue(ObjectId.is_valid(item_id))

            upd_resp = self.client.put(
                f"/api/profile/sections/{section}/{item_id}", json=update_body
            )
            self.assertEqual(
                upd_resp.status_code, 200, f"Update failed for {section}: {upd_resp.text}"
            )
            self.assertEqual(upd_resp.json()["item"]["_id"], item_id)

            del_resp = self.client.delete(
                f"/api/profile/sections/{section}/{item_id}"
            )
            self.assertEqual(del_resp.status_code, 200)
            self.assertTrue(del_resp.json()["deleted"])

        # Deleting seeded Python skill cleans dangling techStackRefs in experiences & projects
        del_skill = self.client.delete(
            f"/api/profile/sections/skills/{self.skill_oid}"
        )
        self.assertEqual(del_skill.status_code, 200)
        del_data = del_skill.json()
        self.assertEqual(del_data["cleaned_skill_refs"], 2)
        self.assertEqual(del_data["profile"]["experiences"][0]["techStackRefs"], [])
        self.assertEqual(
            del_data["profile"]["projects"][0]["techStackRefs"], ["keep-other-id"]
        )

    def test_validation_errors_missing_records_archives_and_deploy(self) -> None:
        """Verify 422 validation errors, 404 guards, document archive delete, and deploy."""
        # Invalid YearMonth date
        bad_exp = self.client.post(
            "/api/profile/sections/experiences",
            json={"timeline": {"startDate": "2026-13"}, "title": {"en": "X"}},
        )
        self.assertEqual(bad_exp.status_code, 422)
        self.assertIn("such as 2025-09", bad_exp.json()["detail"])

        # Empty skill name & blank category
        self.assertEqual(
            self.client.post(
                "/api/profile/sections/skills",
                json={"category": "   ", "subCategory": "Lang", "name": {"en": "C"}},
            ).status_code,
            422,
        )
        self.assertEqual(
            self.client.post(
                "/api/profile/sections/skills",
                json={"category": "Hard", "subCategory": "Lang", "name": {"en": "  "}},
            ).status_code,
            422,
        )
        # Empty dateIssued on achievement
        self.assertEqual(
            self.client.post(
                "/api/profile/sections/achievements",
                json={"dateIssued": [], "event": {"en": "Test"}},
            ).status_code,
            422,
        )
        # Non-dict localized input & non-list techStackRefs
        with self.assertRaises(ValidationError):
            validate_section_item_payload(
                "projects",
                {"timeline": {"startDate": "2026-01"}, "name": "not-a-dict"},
            )
        with self.assertRaises(ValidationError):
            validate_section_item_payload(
                "projects",
                {"timeline": {"startDate": "2026-01"}, "detailedDescription": 123},
            )
        with self.assertRaises(ValidationError):
            validate_section_item_payload(
                "projects",
                {"timeline": {"startDate": "2026-01"}, "techStackRefs": "not-a-list"},
            )
        # Invalid update payload -> 422
        self.assertEqual(
            self.client.put(
                f"/api/profile/sections/experiences/{self.exp_oid}",
                json={"timeline": {"startDate": "bad"}, "title": {"en": "X"}},
            ).status_code,
            422,
        )

        # Missing item_id on update & delete -> 404
        missing_oid = str(ObjectId())
        self.assertEqual(
            self.client.put(
                f"/api/profile/sections/interests/{missing_oid}",
                json={"title": {"en": "X"}},
            ).status_code,
            404,
        )
        self.assertEqual(
            self.client.delete(
                f"/api/profile/sections/interests/{missing_oid}"
            ).status_code,
            404,
        )

    def test_document_archives_deploy_and_empty_db_guards(self) -> None:
        """Verify document archive listing/deletion, portfolio deploy, and empty DB 404s."""
        missing_oid = str(ObjectId())
        # Archived documents listing & deletion
        docs_resp = self.client.get("/api/profile/documents")
        self.assertEqual(docs_resp.status_code, 200)
        docs_body = docs_resp.json()
        self.assertEqual(len(docs_body["resumes"]), 1)
        self.assertTrue(docs_body["resumes"][0]["has_latex"])
        self.assertEqual(len(docs_body["cover_letters"]), 1)
        self.assertFalse(docs_body["cover_letters"][0]["has_latex"])

        del_doc = self.client.delete(
            f"/api/profile/documents/resumes/{self.resume_oid}"
        )
        self.assertEqual(del_doc.status_code, 200)
        self.assertTrue(del_doc.json()["cloudinary_deleted"])
        self.mock_cloudinary_cleanup.assert_called_once()

        # Cloudinary cleanup error is swallowed safely and MongoDB delete still succeeds
        self.mock_cloudinary_cleanup.side_effect = RuntimeError("CDN offline")
        del_cl = self.client.delete(
            f"/api/profile/documents/coverLetters/{self.cl_oid}"
        )
        self.assertEqual(del_cl.status_code, 200)
        self.assertFalse(del_cl.json()["cloudinary_deleted"])

        # Deleting missing archive doc -> 404
        self.assertEqual(
            self.client.delete(
                f"/api/profile/documents/resumes/{missing_oid}"
            ).status_code,
            404,
        )

        # Portfolio deploy routes (configured, unconfigured, runtime error -> 503)
        dep_ok = self.client.post("/api/profile/deploy-portfolio")
        self.assertEqual(dep_ok.status_code, 200)
        self.assertTrue(dep_ok.json()["triggered"])

        self.mock_github.is_configured.return_value = False
        dep_unconf = self.client.post("/api/profile/deploy-portfolio")
        self.assertEqual(dep_unconf.status_code, 200)
        self.assertFalse(dep_unconf.json()["triggered"])

        self.mock_github.is_configured.return_value = True
        self.mock_github.trigger_portfolio_deploy.side_effect = RuntimeError("502")
        self.assertEqual(
            self.client.post("/api/profile/deploy-portfolio").status_code, 503
        )

        # Empty DB returns 404 across profile endpoints
        empty_db = FakeDB(professionals=[])
        empty_client = LocalClient(
            create_app(
                DocumentStudioService(
                    db_factory=lambda: DatabaseClient(db=empty_db)
                )
            )
        )
        self.assertEqual(empty_client.get("/api/profile").status_code, 404)
        self.assertEqual(
            empty_client.get("/api/profile/documents").status_code, 404
        )
        self.assertEqual(
            empty_client.put(
                "/api/profile/core",
                json={"name": "Ada", "contact": {"email": "ada@example.com"}},
            ).status_code,
            404,
        )
        self.assertEqual(
            empty_client.post(
                "/api/profile/sections/interests", json={"title": {"en": "Chess"}}
            ).status_code,
            404,
        )

        # Serialization helpers normalize missing embedded lists and timestamps
        dt = datetime.datetime(2026, 12, 15, 8, 0, tzinfo=datetime.UTC)
        self.assertEqual(serialize_bson_value(dt), dt.isoformat())
        minimal = serialize_professional_doc({"_id": self.prof_oid, "skills": "bad"})
        self.assertEqual(minimal["skills"], [])
        self.assertEqual(minimal["focusAreas"], [])
        self.assertIsInstance(ProfessionalRepository(self.db_client), ProfessionalRepository)

    def test_archive_listing_returns_every_summary_without_latex_bodies(self) -> None:
        """Listing is uncapped, newest-first, and never fetches `rawLatexCode` bodies."""
        base = datetime.datetime(2026, 1, 1, tzinfo=datetime.UTC)
        self.fake_db.resumes.docs = [
            {
                "_id": ObjectId(),
                "professionalId": self.prof_oid,
                "metadata": {
                    "generatedAt": base + datetime.timedelta(hours=idx),
                    "targetRole": f"Role {idx}",
                },
                "finalOutput": {
                    "pdfUrl": "",
                    # Even rows carry LaTeX; odd rows are blank or whitespace-only.
                    "rawLatexCode": r"\documentclass{article}" if idx % 2 == 0 else " \n ",
                },
            }
            for idx in range(130)
        ]
        resumes, _ = ProfessionalRepository(self.db_client).list_archived_documents()

        self.assertEqual(len(resumes), 130)
        self.assertEqual(resumes[0].target_role, "Role 129")
        self.assertEqual(resumes[-1].target_role, "Role 0")
        self.assertFalse(resumes[0].has_latex)
        self.assertTrue(resumes[1].has_latex)
        for projection in self.fake_db.resumes.find_projections:
            self.assertIsNotNone(projection)
            self.assertNotIn("finalOutput.rawLatexCode", projection or {})
            self.assertNotIn("finalOutput", projection or {})

    def test_archived_document_preview_caching_and_local_pdf(self) -> None:
        """Verify Cloudinary fetch, disk PNG caching, local output PDF, and missing file guard."""
        fake_png = b"\x89PNG\r\n\x1a\nfake-preview-bytes"
        with tempfile.TemporaryDirectory() as tmp_dir:
            tmp_path = Path(tmp_dir)
            cache_dir = tmp_path / "cache"
            out_root = tmp_path / "output"
            out_root.mkdir()
            local_pdf = out_root / "sample.pdf"
            local_pdf.write_bytes(b"%PDF-1.4\n%%EOF\n")

            mock_resp = MagicMock(status_code=200, content=b"%PDF-1.4\nbody")
            mock_client = MagicMock()
            mock_client.__enter__.return_value.get.return_value = mock_resp
            repo = ProfessionalRepository(self.db_client)
            with (
                patch("src.db.archive_preview.httpx.Client", return_value=mock_client),
                patch(
                    "src.db.archive_preview.render_pdf_page_png",
                    return_value=fake_png,
                ) as mock_render,
            ):
                first = repo.get_archived_document_page_png(
                    "resumes", str(self.resume_oid), cache_dir=cache_dir
                )
                second = repo.get_archived_document_page_png(
                    "resumes", str(self.resume_oid), cache_dir=cache_dir
                )
                pdf_bytes, filename = repo.get_archived_document_pdf_bytes(
                    "resumes", str(self.resume_oid), cache_dir=cache_dir
                )
            self.assertEqual(first, fake_png)
            self.assertEqual(second, fake_png)
            self.assertEqual(pdf_bytes, b"%PDF-1.4\nbody")
            self.assertTrue(filename.endswith("_resume.pdf"))
            mock_render.assert_called_once()

            local_oid = ObjectId()
            self.fake_db.resumes.docs.append(
                {
                    "_id": local_oid,
                    "professionalId": self.prof_oid,
                    "finalOutput": {"pdfUrl": str(local_pdf)},
                }
            )
            with patch(
                "src.db.archive_preview.render_pdf_page_png",
                return_value=fake_png,
            ):
                local_bytes = repo.get_archived_document_page_png(
                    "resumes",
                    str(local_oid),
                    cache_dir=cache_dir,
                    output_root=out_root,
                )
            self.assertEqual(local_bytes, fake_png)

            # Cloudinary 404 falls back cleanly to local rawLatexCode compilation
            latex_fallback_oid = ObjectId()
            self.fake_db.resumes.docs.append(
                {
                    "_id": latex_fallback_oid,
                    "professionalId": self.prof_oid,
                    "metadata": {"targetLanguage": "en", "targetRole": "SWE"},
                    "finalOutput": {
                        "pdfUrl": "https://res.cloudinary.com/demo/raw/upload/missing.pdf",
                        "rawLatexCode": r"\documentclass{article}\begin{document}Hi\end{document}",
                    },
                }
            )
            mock_404 = MagicMock()
            mock_404.__enter__.return_value.get.return_value = MagicMock(
                status_code=404, content=b""
            )
            with (
                patch("src.db.archive_preview.httpx.Client", return_value=mock_404),
                patch(
                    "src.db.archive_preview._compile_latex_fallback_pdf",
                    return_value=b"%PDF-1.7\ncompiled",
                ) as mock_compile,
                patch(
                    "src.db.archive_preview.render_pdf_page_png",
                    return_value=fake_png,
                ),
            ):
                fb_png = repo.get_archived_document_page_png(
                    "resumes",
                    str(latex_fallback_oid),
                    cache_dir=cache_dir,
                )
            self.assertEqual(fb_png, fake_png)
            mock_compile.assert_called_once()

            missing_local_oid = ObjectId()
            self.fake_db.resumes.docs.append(
                {
                    "_id": missing_local_oid,
                    "professionalId": self.prof_oid,
                    "finalOutput": {"pdfUrl": str(out_root / "missing.pdf")},
                }
            )
            with self.assertRaises(FileNotFoundError):
                repo.get_archived_document_page_png(
                    "resumes",
                    str(missing_local_oid),
                    cache_dir=cache_dir,
                    output_root=out_root,
                )

    def _check_saving_documents_to_a_folder(self) -> None:
        """Download as a file, or save several into a folder picked in the desktop app."""
        pdfs = [
            (b"%PDF-1.7\none", "quant_en_resume.pdf"),
            (b"%PDF-1.7\ntwo", "quant_en_resume.pdf"),
        ]
        with (
            tempfile.TemporaryDirectory() as tmp_dir,
            patch(
                "src.db.professional_crud.ProfessionalRepository.get_archived_document_pdf_bytes",
                side_effect=pdfs + pdfs[:1],
            ) as fetch_pdf,
        ):
            download = self.client.get(
                f"/api/profile/documents/resumes/{self.resume_oid}/pdf?download=true"
            )
            self.assertTrue(download.headers["content-disposition"].startswith("attachment;"))
            items = [
                {"collection": "resumes", "doc_id": str(self.resume_oid)},
                {"collection": "coverLetters", "doc_id": str(self.resume_oid)},
            ]
            saved = self.client.post(
                "/api/profile/documents/save-local",
                json={"items": items[1:], "destination_dir": tmp_dir},
            )
            # The first PDF went to the download above.
            self.assertEqual(saved.status_code, 200, saved.text)
            self.assertEqual(saved.json()["saved_files"], ["quant_en_resume.pdf"])
            fetch_pdf.side_effect = pdfs
            again = self.client.post(
                "/api/profile/documents/save-local",
                json={"items": items, "destination_dir": tmp_dir},
            ).json()
            self.assertEqual(again["count"], 2)
            self.assertEqual(
                again["saved_files"], ["quant_en_resume (2).pdf", "quant_en_resume (3).pdf"]
            )
            self.assertEqual(
                (Path(tmp_dir) / "quant_en_resume.pdf").read_bytes(), b"%PDF-1.7\ntwo"
            )
            fetch_pdf.assert_any_call(
                "coverLetters", str(self.resume_oid), professional_id=None
            )
            fetch_pdf.side_effect = None
            fetch_pdf.return_value = pdfs[0]
            missing_folder = self.client.post(
                "/api/profile/documents/save-local",
                json={"items": items[:1], "destination_dir": f"{tmp_dir}/missing"},
            )
            self.assertEqual(missing_folder.status_code, 400)
            self.assertEqual(missing_folder.json()["detail"], "The chosen folder does not exist.")
        too_many = self.client.post(
            "/api/profile/documents/save-local",
            json={"items": [items[0]] * 501, "destination_dir": "/tmp"},
        )
        self.assertEqual(too_many.status_code, 422)
        unknown = self.client.post(
            "/api/profile/documents/save-local",
            json={
                "items": [{"collection": "resumes", "doc_id": str(ObjectId())}],
                "destination_dir": "/tmp",
            },
        )
        self.assertEqual(unknown.status_code, 404)

    def test_archived_document_pages_are_counted_and_rendered_separately(self) -> None:
        """Each page of a document has its own cached image; a page past the end is a 404."""
        page_one = b"\x89PNG\r\n\x1a\npage-1"
        page_two = b"\x89PNG\r\n\x1a\npage-2"
        base = f"/api/profile/documents/resumes/{self.resume_oid}/pages"
        with tempfile.TemporaryDirectory() as tmp_dir:
            cache_dir = Path(tmp_dir)
            repo = ProfessionalRepository(self.db_client)
            with (
                patch(
                    "src.db.archive_preview._download_cloudinary_pdf",
                    return_value=b"%PDF-1.4\nbody",
                ),
                patch("src.db.archive_preview.DEFAULT_PREVIEW_CACHE_DIR", cache_dir),
                patch("src.db.archive_preview.get_pdf_page_count", return_value=2),
                patch(
                    "src.db.archive_preview.render_pdf_page_png",
                    side_effect=[page_one, page_two, IndexError("no page 3"), page_one, page_one],
                ) as mock_render,
            ):
                self.assertEqual(
                    repo.count_archived_document_pages("resumes", str(self.resume_oid)),
                    2,
                )
                self.assertEqual(self.client.get(base).json(), {"page_count": 2})
                first = self.client.get(f"{base}/1.png")
                second = self.client.get(f"{base}/2.png")
                again = self.client.get(f"{base}/2.png")
                missing = self.client.get(f"{base}/3.png")
                kept = sorted(cache_dir.iterdir())
                sized = [self.client.get(f"{base}/1.png?dpi=211") for _ in range(2)]
                wrong = [self.client.get(f"{base}/1.png?dpi={dpi}") for dpi in (35, 301, "x")]
                # A window can have any size, so these pictures are not kept.
                self.assertEqual(sorted(cache_dir.iterdir()), kept)
        self.assertEqual([page.content for page in sized], [page_one, page_one])
        self.assertEqual(mock_render.call_args.kwargs["dpi"], 211)
        self.assertEqual([page.status_code for page in wrong], [422, 422, 422])
        self.assertEqual((first.content, second.content), (page_one, page_two))
        self.assertEqual(again.content, page_two)
        self.assertEqual(first.headers["content-type"], "image/png")
        self.assertEqual(missing.status_code, 404)
        self.assertEqual(mock_render.call_count, 5)

    def test_archived_document_preview_http_errors_and_ssrf_guards(self) -> None:
        """Verify HTTP 200 PNG response, SSRF/path-traversal 400s, 404s, and upstream 502s."""
        fake_png = b"\x89PNG\r\n\x1a\nfake-preview-bytes"
        with patch(
            "src.db.professional_crud.ProfessionalRepository.get_archived_document_page_png",
            return_value=fake_png,
        ):
            ok_resp = self.client.get(
                f"/api/profile/documents/resumes/{self.resume_oid}/preview.png"
            )
        self.assertEqual(ok_resp.status_code, 200)
        self.assertEqual(ok_resp.headers["content-type"], "image/png")
        self.assertEqual(ok_resp.content, fake_png)

        with patch(
            "src.db.professional_crud.ProfessionalRepository.get_archived_document_pdf_bytes",
            return_value=(b"%PDF-1.7\nbody", "quant_en_resume.pdf"),
        ):
            pdf_resp = self.client.get(
                f"/api/profile/documents/resumes/{self.resume_oid}/pdf"
            )
        self.assertEqual(pdf_resp.status_code, 200)
        self.assertEqual(pdf_resp.headers["content-type"], "application/pdf")
        self.assertIn("quant_en_resume.pdf", pdf_resp.headers["content-disposition"])

        self._check_saving_documents_to_a_folder()

        bad_host_oid = ObjectId()
        traversal_oid = ObjectId()
        empty_url_oid = ObjectId()
        bad_remote_oid = ObjectId()
        self.fake_db.resumes.docs.extend(
            [
                {
                    "_id": bad_host_oid,
                    "professionalId": self.prof_oid,
                    "finalOutput": {"pdfUrl": "http://169.254.169.254/latest.pdf"},
                },
                {
                    "_id": traversal_oid,
                    "professionalId": self.prof_oid,
                    "finalOutput": {"pdfUrl": "/etc/passwd"},
                },
                {
                    "_id": bad_remote_oid,
                    "professionalId": self.prof_oid,
                    "finalOutput": {
                        "pdfUrl": "https://res.cloudinary.com/demo/raw/upload/bad.pdf"
                    },
                },
            ]
        )
        self.fake_db.coverLetters.docs.append(
            {
                "_id": empty_url_oid,
                "professionalId": self.prof_oid,
                "finalOutput": {"pdfUrl": ""},
            }
        )

        self.assertEqual(
            self.client.get(
                f"/api/profile/documents/resumes/{bad_host_oid}/preview.png"
            ).status_code,
            400,
        )
        self.assertEqual(
            self.client.get(
                f"/api/profile/documents/resumes/{traversal_oid}/preview.png"
            ).status_code,
            400,
        )
        self.assertEqual(
            self.client.get(
                f"/api/profile/documents/coverLetters/{empty_url_oid}/preview.png"
            ).status_code,
            404,
        )
        self.assertEqual(
            self.client.get(
                f"/api/profile/documents/resumes/{ObjectId()}/preview.png"
            ).status_code,
            404,
        )

        error_clients: list[MagicMock] = []
        for status_code, body, err in (
            (503, b"error", None),
            (200, b"<html>not a pdf</html>", None),
            (0, b"", httpx.ConnectError("offline")),
        ):
            client_mock = MagicMock()
            if err is not None:
                client_mock.__enter__.return_value.get.side_effect = err
            else:
                client_mock.__enter__.return_value.get.return_value = MagicMock(
                    status_code=status_code, content=body
                )
            error_clients.append(client_mock)

        for mock_client in error_clients:
            with patch(
                "src.db.archive_preview.httpx.Client", return_value=mock_client
            ):
                self.assertEqual(
                    self.client.get(
                        f"/api/profile/documents/resumes/{bad_remote_oid}/preview.png"
                    ).status_code,
                    502,
                )
                self.assertEqual(
                    self.client.get(
                        f"/api/profile/documents/resumes/{bad_remote_oid}/pdf"
                    ).status_code,
                    502,
                )


if __name__ == "__main__":
    unittest.main()
