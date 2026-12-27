"""
Automated integration tests for the FastAPI Document Studio REST and SSE endpoints.
"""

import base64
import shutil
import tempfile
import time
import unittest
from collections.abc import Iterator
from datetime import date
from typing import Any
from unittest.mock import MagicMock, patch

from src.api.app import create_app
from src.api.pipeline_helpers import format_verified_header_block
from src.api.service import DocumentStudioService
from src.api.sse import stream_with_keepalive
from src.config import Config
from src.utils.cloudinary_client import CloudinaryUploadResult
from src.utils.company_profile import CompanyProfile
from src.utils.gemini_research import GeminiCompanyResearcher
from src.utils.jd_image_extractor import (
    ExtractedJobPosting,
    JobDescriptionImageExtractor,
)
from src.utils.pdf_compiler import PDFCompiler
from src.utils.pii_shield import EMAIL_PLACEHOLDER, PHONE_PLACEHOLDER
from src.utils.strategy_resolution import StrategyResolution
from src.utils.target_language import normalize_explicit_language
from tests.shared_fixtures import (
    LocalClient,
    choice_answer,
    degree_under_way,
    sse_events,
)

_SAMPLE_ONE_PAGE_TEX = (
    "\\documentclass{article}\n"
    "\\begin{document}\n"
    "Ada Lovelace -- Software Engineer.\n"
    "\\end{document}\n"
)

_SAMPLE_TWO_PAGE_TEX = (
    "\\documentclass{article}\n"
    "\\begin{document}\n"
    "Page 1\n"
    "\\newpage\n"
    "Page 2\n"
    "\\end{document}\n"
)


class TestDocumentStudioAPI(unittest.TestCase):
    """End-to-end API contract tests using FastAPI TestClient and real pdflatex."""

    def setUp(self) -> None:
        tmp_dir = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, tmp_dir, True)

        self.mock_db = MagicMock()
        self.mock_db.get_professional_data.return_value = {
            "_id": "prof-1",
            "name": "Ada Lovelace",
            "location": {
                "en": "Paris Area, France",
                "fr": "Région parisienne, France",
            },
            "contact": {
                "email": "contact@ada.example",
                "phone": "+33 6 00 00 00 00",
            },
            "education": [degree_under_way()],
        }
        self.mock_db.save_resume.return_value = "resume-id-1"
        self.mock_db.save_cover_letter.return_value = "cover-id-1"
        self.mock_db.get_historical_documents.side_effect = (
            lambda collection_name, **_kw: (
                [
                    {
                        "metadata": {
                            "generatedAt": "2026-10-01T10:00:00Z",
                            "targetLanguage": "en",
                            "targetCompany": "Stripe",
                            "targetCountry": "Ireland",
                            "targetRole": "Backend Engineer",
                            "templateUsed": "cover_letter",
                        },
                        "finalOutput": {
                            "rawLatexCode": (
                                "\\documentclass{article}\\begin{document}"
                                "Dear Stripe Engineering Team, I am eager to contribute "
                                "distributed systems and C++ expertise to your core APIs."
                                "\\end{document}"
                            )
                        },
                    }
                ]
                if collection_name == "coverLetters"
                else []
            )
        )

        self.mock_reasoner = MagicMock()
        self.mock_reasoner.model_name = "qwen3.5:4b"
        self.mock_reasoner.analyze_and_filter.return_value = choice_answer(
            {"edu-1": "Embedded Linux."}, "Studies engineering."
        )
        self.mock_reasoner.translate_blueprint.return_value = '{"summary": "Étudie."}'

        self.mock_coder = MagicMock()
        self.mock_coder.model_name = "qwen3.5:4b"
        self.mock_coder.generate_latex.return_value = _SAMPLE_ONE_PAGE_TEX
        self.mock_coder.fix_latex.return_value = _SAMPLE_ONE_PAGE_TEX

        mock_cloudinary = MagicMock()
        mock_cloudinary.is_configured.return_value = True
        mock_cloudinary.upload_document.return_value = CloudinaryUploadResult(
            public_id="portfolio/resumes/en/test_resume.pdf",
            secure_url=(
                "https://res.cloudinary.com/demo/raw/upload/"
                "portfolio/resumes/en/test_resume.pdf"
            ),
            bytes_uploaded=12345,
        )

        self.mock_github_deploy = MagicMock()
        self.mock_github_deploy.is_configured.return_value = True
        self.mock_github_deploy.trigger_portfolio_deploy.return_value = True

        def _resolve_mock(**kwargs: Any) -> StrategyResolution:
            lang = normalize_explicit_language(str(kwargs.get("language", "auto")))
            return StrategyResolution(
                strategy=(
                    "targeted_resume"
                    if kwargs.get("requested_strategy", "auto") == "auto"
                    else kwargs["requested_strategy"]
                ),
                cultural_standard="anglo_saxon",
                resolved_language=lang if lang is not None else "en",
                rationale="Resolved Anglo-Saxon standard for test company.",
                company_profile=CompanyProfile(
                    company_type="multinational",
                    origin_country="US",
                    summary="Test company web brief.",
                    sources=("https://en.wikipedia.org/wiki/Stripe",),
                ),
            )

        mock_research = MagicMock()
        mock_research.resolve_strategy.side_effect = _resolve_mock

        mock_extractor = MagicMock(spec=JobDescriptionImageExtractor)
        mock_extractor.extract_from_inputs.side_effect = (
            lambda *, encoded_images=(), local_paths=(), provider=None: (
                (_ for _ in ()).throw(ValueError("Unsupported image format"))
                if list(encoded_images) == ["bad"]
                else ExtractedJobPosting(
                    job_description="Transcribed posting from screenshot.",
                    role="Systems Engineer",
                    company="Mistral AI",
                    country="France",
                    content_type=(
                        "company_info" if local_paths else "job_posting"
                    ),
                )
            )
        )
        mock_gemini_research = MagicMock(spec=GeminiCompanyResearcher)
        mock_gemini_research.resolve_strategy.side_effect = _resolve_mock
        self.extra_mocks: dict[str, MagicMock] = {
            "cloudinary": mock_cloudinary,
            "extractor": mock_extractor,
            "company_research": mock_research,
            "gemini_research": mock_gemini_research,
        }

        self.service = DocumentStudioService(
            db_factory=lambda: self.mock_db,
            reasoner_factory=lambda: self.mock_reasoner,
            coder_factory=lambda: self.mock_coder,
            compiler=PDFCompiler(output_dir=tmp_dir),
            cloudinary_client=mock_cloudinary,
            github_deploy_client=self.mock_github_deploy,
            company_research_client=mock_research,
            gemini_research_client=mock_gemini_research,
            jd_image_extractor=mock_extractor,
        )
        self.client = LocalClient(create_app(self.service))

    def test_health_endpoint_returns_configuration_snapshot(self) -> None:
        """Verify GET /api/health reports hybrid provider settings and tool availability."""
        response = self.client.get("/api/health")
        self.assertEqual(response.status_code, 200)
        body = response.json()
        expected_provider = Config.resolve_provider(None)
        self.assertEqual(body["status"], "ok")
        self.assertEqual(body["active_provider"], expected_provider)
        self.assertEqual(body["gemini_configured"], Config.is_gemini_configured())
        self.assertEqual(body["gemini_model"], Config.GEMINI_REASONER_MODEL)
        self.assertEqual(body["ollama_model"], Config.REASONER_MODEL)
        self.assertEqual(body["ollama_num_threads"], Config.OLLAMA_NUM_THREADS)
        self.assertIsInstance(body["tesseract_available"], bool)
        self.assertEqual(
            body["reasoner_model"],
            Config.get_stage_model(expected_provider, "reasoner"),
        )
        self.assertEqual(
            body["coder_model"],
            Config.get_stage_model(expected_provider, "coder"),
        )
        self.assertIs(body["cloudinary_configured"], True)
        self.assertIs(body["github_deploy_configured"], True)
        self.assertIs(body["pdflatex_available"], True)
        self.assertIs(body["probed"], False)
        component_ids = [item["id"] for item in body["components"]]
        self.assertIn("mongodb", component_ids)
        self.assertIn("gemini", component_ids)
        self.assertIn("ollama", component_ids)
        self.assertIn("pdflatex", component_ids)

    def test_compile_endpoint_serves_pdf_artifact_and_flags_overflow(self) -> None:
        """Verify POST /api/latex/compile compiles real PDFs and serves them by artifact ID."""
        response = self.client.post(
            "/api/latex/compile",
            json={
                "latex_code": _SAMPLE_TWO_PAGE_TEX,
                "document_type": "resume",
                "language": "en",
                "strategy": "targeted_resume",
                "role": "embedded-engineer",
                "company": "acme",
                "country": "france",
            },
        )
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertTrue(body["success"])
        self.assertEqual(body["page_count"], 2)
        self.assertTrue(body["page_overflow"])
        self.assertIsNotNone(body["artifact_id"])

        pdf_resp = self.client.get(f"/api/artifacts/{body['artifact_id']}/pdf")
        self.assertEqual(pdf_resp.status_code, 200)
        self.assertEqual(pdf_resp.headers["content-type"], "application/pdf")
        self.assertTrue(pdf_resp.content.startswith(b"%PDF-"))

        missing = self.client.get("/api/artifacts/nonexistent-id/pdf")
        self.assertEqual(missing.status_code, 404)

    def test_stage1_blueprint_and_stage2_latex_and_fix_loop(self) -> None:
        """Verify split Stage 1 -> Stage 2 -> AI Fix endpoints work end-to-end."""
        bp_resp = self.client.post(
            "/api/pipeline/blueprint",
            json={
                "document_type": "resume",
                "language": "fr",
                "strategy": "generalist_online_resume",
                "job_description": "Full stack & embedded Linux internship.",
            },
        )
        self.assertEqual(bp_resp.status_code, 200)
        bp_body = bp_resp.json()
        self.assertIn("Studies engineering.", bp_body["blueprint"])
        self.assertIn('**CentraleSupélec** [Why?](#why "Embedded Linux.")', bp_body["blueprint"])
        self.assertEqual(bp_body["resolved_role"], "generalist-online-resume")
        self.assertIn(
            "Full stack & embedded Linux internship.", bp_body["job_description_used"]
        )

        # Phone must be stripped and non-French locales pruned/unwrapped before Reasoner sees data
        passed_prof = self.mock_reasoner.analyze_and_filter.call_args.kwargs[
            "professional_data"
        ]
        self.assertNotIn("phone", passed_prof["contact"])
        self.assertEqual(passed_prof["location"], "Région parisienne, France")

        latex_resp = self.client.post(
            "/api/pipeline/latex",
            json={
                "blueprint": bp_body["blueprint"],
                "document_type": "resume",
                "language": "fr",
                "strategy": "generalist_online_resume",
                "compile_pdf": True,
            },
        )
        self.assertEqual(latex_resp.status_code, 200)
        latex_body = latex_resp.json()
        self.assertTrue(latex_body["compile_result"]["success"])
        self.assertEqual(latex_body["compile_result"]["page_count"], 1)
        self.assertFalse(latex_body["compile_result"]["page_overflow"])

        fix_resp = self.client.post(
            "/api/latex/fix",
            json={
                "latex_code": _SAMPLE_TWO_PAGE_TEX,
                "error_feedback": "Trim vertical spacing to fit on 1 page.",
                "document_type": "resume",
                "language": "fr",
                "strategy": "targeted_resume",
                "page_count": 2,
                "compile_pdf": True,
            },
        )
        self.assertEqual(fix_resp.status_code, 200)
        fix_body = fix_resp.json()
        self.assertTrue(fix_body["compile_result"]["success"])
        self.assertEqual(fix_body["compile_result"]["page_count"], 1)
        self.assertFalse(fix_body["compile_result"]["page_overflow"])

    def test_stream_pipeline_emits_ordered_sse_events_and_lets_go_of_the_model(
        self,
    ) -> None:
        """Verify POST /api/pipeline/stream streams status, blueprint, latex, compiled, done."""
        response = self.client.post(
            "/api/pipeline/stream",
            json={
                "document_type": "resume",
                "language": "en",
                "strategy": "targeted_resume",
                "role": "systems-engineer",
                "company": "stripe",
                "country": "ireland",
                "job_description": "Build low-latency distributed systems.",
                "provider": "ollama",
            },
        )
        self.assertEqual(response.status_code, 200)
        self.assertIn("text/event-stream", response.headers["content-type"])

        events = sse_events(response.text)
        event_names = [name for name, _ in events]
        self.assertEqual(
            event_names,
            [
                "status",
                "status",
                "strategy",
                "status",
                "blueprint",
                "status",
                "latex",
                "status",
                "compiled",
                "done",
            ],
        )

        # The plan of the last resume is the last call that a model is expected for
        self.assertEqual(
            self.mock_reasoner.analyze_and_filter.call_args.kwargs["keep_alive"], 0
        )

        compiled_payload = dict(events)["compiled"]
        self.assertTrue(compiled_payload["success"])
        self.assertEqual(compiled_payload["page_count"], 1)
        self.assertEqual(compiled_payload["document_type"], "resume")

        # Save the compiled artifact to Cloudinary + MongoDB
        save_resp = self.client.post(
            "/api/documents/save",
            json={
                "professional_id": "prof-1",
                "document_type": "resume",
                "language": "en",
                "strategy": "targeted_resume",
                "role": "systems-engineer",
                "company": "stripe",
                "country": "ireland",
                "blueprint": "[TARGET MATCH] Embedded Linux Project",
                "latex_code": compiled_payload["sanitized_latex"],
                "artifact_id": compiled_payload["artifact_id"],
                "upload_to_cloudinary": True,
            },
        )
        self.assertEqual(save_resp.status_code, 200)
        save_body = save_resp.json()
        self.assertEqual(save_body["record_id"], "resume-id-1")
        self.assertTrue(save_body["uploaded_to_cloudinary"])
        self.assertFalse(save_body["portfolio_deploy_triggered"])
        self.assertTrue(save_body["pdf_url"].startswith("https://res.cloudinary.com/"))
        self.mock_db.save_resume.assert_called_once()
        self.mock_github_deploy.trigger_portfolio_deploy.assert_not_called()

    def test_save_generalist_online_resume_triggers_portfolio_deploy_resiliently(
        self,
    ) -> None:
        """Verify publishing generalist_online_resume triggers deploy and tolerates failure."""
        compile_resp = self.client.post(
            "/api/latex/compile",
            json={
                "latex_code": _SAMPLE_ONE_PAGE_TEX,
                "document_type": "resume",
                "language": "en",
                "strategy": "generalist_online_resume",
                "company": "unknown-company",
                "country": "France",
            },
        )
        compile_body = compile_resp.json()
        self.assertIn(
            "_generalist-online-resume_none_none_en_resume.pdf",
            compile_body["pdf_path"],
        )
        artifact_id = compile_body["artifact_id"]

        save_resp = self.client.post(
            "/api/documents/save",
            json={
                "professional_id": "prof-1",
                "document_type": "resume",
                "language": "en",
                "strategy": "generalist_online_resume",
                "role": "generalist-online-resume",
                "latex_code": _SAMPLE_ONE_PAGE_TEX,
                "artifact_id": artifact_id,
                "upload_to_cloudinary": True,
                "trigger_portfolio_deploy": True,
            },
        )
        self.assertEqual(save_resp.status_code, 200)
        self.assertTrue(save_resp.json()["portfolio_deploy_triggered"])
        self.mock_github_deploy.trigger_portfolio_deploy.assert_called_once()
        self.extra_mocks["cloudinary"].cleanup_superseded_baseline_assets.assert_called_once()
        saved_payload = self.mock_db.save_resume.call_args.args[0]
        self.assertEqual(saved_payload["metadata"]["targetRole"], "Generalist Online Resume")
        self.assertEqual(saved_payload["metadata"]["targetCompany"], "none")
        self.assertEqual(saved_payload["metadata"]["targetCountry"], "none")

        # Transient GitHub API failure must not fail the save response
        self.mock_github_deploy.trigger_portfolio_deploy.side_effect = TimeoutError("503")
        with self.assertLogs("src.api.service", level="WARNING"):
            fallback_resp = self.client.post(
                "/api/documents/save",
                json={
                    "professional_id": "prof-1",
                    "document_type": "resume",
                    "language": "en",
                    "strategy": "generalist_online_resume",
                    "role": "generalist-online-resume",
                    "latex_code": _SAMPLE_ONE_PAGE_TEX,
                    "artifact_id": artifact_id,
                    "upload_to_cloudinary": True,
                    "trigger_portfolio_deploy": True,
                },
            )
        self.assertEqual(fallback_resp.status_code, 200)
        self.assertFalse(fallback_resp.json()["portfolio_deploy_triggered"])
        self.assertIn("503", fallback_resp.json()["portfolio_deploy_problem"])

    def test_strategy_resolve_endpoint_and_dual_both_stream_mode(self) -> None:
        """Verify /api/strategy/resolve and document_mode='both' keep shared model warm."""
        resolve_resp = self.client.post(
            "/api/strategy/resolve",
            json={
                "company": "Stripe",
                "role": "Backend Engineer",
                "country": "Ireland",
                "language": "auto",
            },
        )
        self.assertEqual(resolve_resp.status_code, 200)
        resolve_body = resolve_resp.json()
        self.assertEqual(resolve_body["strategy"], "targeted_resume")
        self.assertEqual(resolve_body["cultural_standard"], "anglo_saxon")
        self.assertEqual(resolve_body["resolved_language"], "en")
        self.assertEqual(resolve_body["company_type"], "multinational")
        self.assertEqual(resolve_body["company_summary"], "Test company web brief.")
        self.assertIn("Stripe", resolve_body["corpus_precedent"])

        stream_resp = self.client.post(
            "/api/pipeline/stream",
            json={
                "document_mode": "both",
                "language": "en",
                "strategy": "auto",
                "role": "Backend Engineer",
                "company": "Stripe",
                "country": "Ireland",
                "job_description": "Build payment infrastructure.",
                "provider": "ollama",
            },
        )
        self.assertEqual(stream_resp.status_code, 200)
        events = sse_events(stream_resp.text)

        compiled_events = [data for name, data in events if name == "compiled"]
        self.assertEqual(
            [item["document_type"] for item in compiled_events],
            ["resume", "cover_letter"],
        )
        steps = [(data["step"], data["step_count"]) for name, data in events if name == "status"]
        self.assertEqual(steps, [(number, 8) for number in range(1, 9)])

        # All 4 calls run sequentially keeping weights warm until the final Cover Letter Coder call
        for call in self.mock_reasoner.analyze_and_filter.call_args_list:
            self.assertEqual(call.kwargs["keep_alive"], Config.OLLAMA_KEEP_ALIVE)
        coder_calls = self.mock_coder.generate_latex.call_args_list
        self.assertEqual(len(coder_calls), 2)
        self.assertEqual(coder_calls[0].kwargs["keep_alive"], Config.OLLAMA_KEEP_ALIVE)
        self.assertEqual(coder_calls[1].kwargs["keep_alive"], 0)
        # Anglo-Saxon resume automatically excludes profile photo and passes standard context
        self.assertIn("NONE", coder_calls[0].kwargs["profile_photo_filename"])
        self.assertIn("ANGLO-SAXON STANDARD", coder_calls[0].kwargs["filtered_content"])
        # Cover letter must NEVER receive a profile photo filename or resume tier rules
        self.assertIsNone(coder_calls[1].kwargs["profile_photo_filename"])
        self.assertIn(
            "Document Type: Cover Letter",
            coder_calls[1].kwargs["filtered_content"],
        )
        self.assertNotIn(
            "Resolved Strategy Tier: targeted_resume",
            coder_calls[1].kwargs["filtered_content"],
        )
        # A local model gets no example of a letter, and a cloud model does
        self.assertNotIn(
            "Historical Approved Cover Letter Exemplar",
            coder_calls[1].kwargs["filtered_content"],
        )
        cloud_bp = self.client.post(
            "/api/pipeline/blueprint",
            json={"document_type": "cover_letter", "language": "en", "strategy": "auto",
                  "role": "Backend Engineer", "company": "Stripe", "country": "Ireland",
                  "job_description": "Build payment infrastructure.", "provider": "gemini"},
        )
        self.assertEqual(cloud_bp.status_code, 200)
        self.assertIn(
            "Historical Approved Cover Letter Exemplar",
            cloud_bp.json()["job_description_used"],
        )

    def test_extract_jd_image_endpoint_transcribes_and_validates(self) -> None:
        """Verify POST /api/jd/extract-image supports base64, local_paths, and 400 validation."""
        png_b64 = base64.b64encode(b"\x89PNG\r\n\x1a\n1234").decode("ascii")
        ok_resp = self.client.post(
            "/api/jd/extract-image",
            json={"images": [f"data:image/png;base64,{png_b64}"]},
        )
        self.assertEqual(ok_resp.status_code, 200)
        self.assertEqual(
            ok_resp.json(),
            {
                "job_description": "Transcribed posting from screenshot.",
                "role": "Systems Engineer",
                "company": "Mistral AI",
                "country": "France",
                "content_type": "job_posting",
            },
        )

        local_resp = self.client.post(
            "/api/jd/extract-image",
            json={"local_paths": ["file:///tmp/company_info.png"], "provider": "ollama"},
        )
        self.assertEqual(local_resp.status_code, 200)
        self.assertEqual(local_resp.json()["content_type"], "company_info")
        self.assertEqual(
            self.extra_mocks["extractor"].extract_from_inputs.call_args.kwargs[
                "provider"
            ],
            "ollama",
        )

        bad_resp = self.client.post("/api/jd/extract-image", json={"images": ["bad"]})
        self.assertEqual(bad_resp.status_code, 400)

    def test_multi_language_baseline_stream_runs_all_selected_languages(self) -> None:
        """Verify baseline stream generates EN, FR, PT-BR sequentially in a single SSE run."""
        stream_resp = self.client.post(
            "/api/pipeline/stream",
            json={
                "document_type": "resume",
                "document_mode": "resume",
                "language": "en",
                "languages": ["en", "fr", "pt-br"],
                "strategy": "generalist_online_resume",
                "company": "none",
                "country": "france",
                "job_description": "",
                "provider": "ollama",
            },
        )
        self.assertEqual(stream_resp.status_code, 200)
        events = sse_events(stream_resp.text)

        compiled_events = [data for name, data in events if name == "compiled"]
        self.assertEqual(
            [item["language"] for item in compiled_events],
            ["en", "fr", "pt-br"],
        )
        done_payload = dict(events)["done"]
        self.assertEqual(done_payload["languages"], ["en", "fr", "pt-br"])

        coder_calls = self.mock_coder.generate_latex.call_args_list
        self.assertEqual(len(coder_calls), 3)
        self.assertEqual(coder_calls[0].kwargs["keep_alive"], Config.OLLAMA_KEEP_ALIVE)
        self.assertEqual(coder_calls[1].kwargs["keep_alive"], Config.OLLAMA_KEEP_ALIVE)
        self.assertEqual(coder_calls[2].kwargs["keep_alive"], 0)

    def test_gemini_provider_masks_and_restores_pii_and_uses_gemini_research(
        self,
    ) -> None:
        """Verify Gemini mode routes research to Gemini Search and shields PII end-to-end."""
        self.mock_reasoner.analyze_and_filter.return_value = choice_answer(
            {"edu-1": f"Write to {EMAIL_PLACEHOLDER}."}, "Studies engineering."
        )
        self.mock_coder.generate_latex.return_value = (
            "\\documentclass{article}\n"
            "\\begin{document}\n"
            f"Contact: {PHONE_PLACEHOLDER} and {EMAIL_PLACEHOLDER}\n"
            "\\end{document}\n"
        )
        self.mock_coder.fix_latex.return_value = (
            "\\documentclass{article}\n"
            "\\begin{document}\n"
            f"Repaired: {PHONE_PLACEHOLDER} / {EMAIL_PLACEHOLDER}\n"
            "\\end{document}\n"
        )

        stream_resp = self.client.post(
            "/api/pipeline/stream",
            json={
                "document_type": "resume",
                "document_mode": "resume",
                "language": "auto",
                "strategy": "auto",
                "role": "Embedded Engineer",
                "company": "Stripe",
                "country": "France",
                # What somebody typed, and a page that was read for it.
                "job_description": (
                    "Build distributed systems. Call me: +33 6 00 00 00 00.\n\n"
                    "[Page: Jobs, https://careers.example]\nReferred by contact@ada.example.\n"
                    "[End of page]"
                ),
                "provider": "gemini",
            },
        )
        self.assertEqual(stream_resp.status_code, 200)
        research = self.extra_mocks["gemini_research"].resolve_strategy
        research.assert_called_once()
        self.extra_mocks["company_research"].resolve_strategy.assert_not_called()

        # Neither the search nor the choice of entries is asked with a real phone or email.
        for asked in (research, self.mock_reasoner.analyze_and_filter):
            job_description = asked.call_args.kwargs["job_description"]
            self.assertIn(f"Call me: {PHONE_PLACEHOLDER}", job_description)
            self.assertIn(f"Referred by {EMAIL_PLACEHOLDER}", job_description)
            self.assertNotIn("contact@ada.example", job_description)

        # Reasoner receives masked tokens instead of real phone/email.
        reasoner_prof = self.mock_reasoner.analyze_and_filter.call_args.kwargs[
            "professional_data"
        ]
        self.assertEqual(reasoner_prof["contact"]["phone"], PHONE_PLACEHOLDER)
        self.assertEqual(reasoner_prof["contact"]["email"], EMAIL_PLACEHOLDER)

        # Coder receives masked tokens and never real PII.
        coder_input = self.mock_coder.generate_latex.call_args.kwargs[
            "filtered_content"
        ]
        self.assertIn(PHONE_PLACEHOLDER, coder_input)
        self.assertNotIn("+33 6 00 00 00 00", coder_input)
        self.assertNotIn("contact@ada.example", coder_input)

        # Streamed blueprint and compiled LaTeX restore original PII locally.
        events = dict(sse_events(stream_resp.text))
        self.assertIn("contact@ada.example", events["blueprint"]["blueprint"])
        self.assertNotIn(EMAIL_PLACEHOLDER, events["blueprint"]["blueprint"])
        self.assertIn("+33 6 00 00 00 00", events["latex"]["latex_code"])
        self.assertNotIn(PHONE_PLACEHOLDER, events["latex"]["latex_code"])
        self.assertTrue(events["compiled"]["success"])

        # AI fix endpoint also masks before sending to Gemini and restores locally.
        fix_resp = self.client.post(
            "/api/latex/fix",
            json={
                "latex_code": (
                    "\\documentclass{article}\\begin{document}"
                    "+33 6 00 00 00 00 contact@ada.example\\end{document}"
                ),
                "error_feedback": "Check contact@ada.example line",
                "provider": "gemini",
                "compile_pdf": True,
            },
        )
        self.assertEqual(fix_resp.status_code, 200)
        fix_kwargs = self.mock_coder.fix_latex.call_args.kwargs
        self.assertIn(PHONE_PLACEHOLDER, fix_kwargs["broken_latex"])
        self.assertNotIn("+33 6 00 00 00 00", fix_kwargs["broken_latex"])
        self.assertIn(EMAIL_PLACEHOLDER, fix_kwargs["error_feedback"])
        self.assertIn("+33 6 00 00 00 00", fix_resp.json()["latex_code"])
        self.assertNotIn(PHONE_PLACEHOLDER, fix_resp.json()["latex_code"])

    def test_stream_stage2_latex_endpoint_handles_slash_titles_and_keepalive(
        self,
    ) -> None:
        """
        Verify POST /api/pipeline/latex/stream streams status/latex/compiled/done,
        safely compiles roles containing slashes ('H/F'), respects cultural_standard,
        and emits SSE keepalive comments on slow generation.
        """
        resp = self.client.post(
            "/api/pipeline/latex/stream",
            json={
                "blueprint": "[TARGET MATCH] Data Science Internship",
                "document_type": "resume",
                "language": "fr",
                "strategy": "targeted_resume",
                "role": "Stage - Data Scientist H/F",
                "company": "BNP Paribas",
                "country": "France",
                "cultural_standard": "anglo_saxon",
                "compile_pdf": True,
                "provider": "ollama",
            },
        )
        self.assertEqual(resp.status_code, 200)
        events = sse_events(resp.text)
        self.assertEqual(
            [name for name, _ in events],
            ["status", "latex", "status", "compiled", "done"],
        )
        compiled = dict(events)["compiled"]
        self.assertTrue(compiled["success"])
        self.assertIn("stage-data-scientist-h-f_bnp-paribas_france_fr_resume", compiled["pdf_path"])
        self.assertIn(
            "NONE",
            str(self.mock_coder.generate_latex.call_args.kwargs["profile_photo_filename"]),
        )

        # Verify keepalive comment frames are emitted while an LLM generator pauses
        def _slow_source() -> Iterator[str]:
            time.sleep(0.05)
            yield 'event: done\ndata: {"success": true}\n\n'

        chunks = list(stream_with_keepalive(_slow_source(), heartbeat_seconds=0.015))
        self.assertIn(": keepalive\n\n", chunks)
        self.assertEqual(chunks[-1], 'event: done\ndata: {"success": true}\n\n')

    def test_unhandled_server_error_preserves_cors_and_diagnostic_detail(self) -> None:
        """
        Verify unhandled 500 errors return JSON detail with CORS headers
        instead of opaque WebKitGTK Load failed errors.
        """
        self.mock_coder.generate_latex.side_effect = RuntimeError("Upstream quota hit")
        error_client = LocalClient(
            create_app(self.service), raise_server_exceptions=False
        )
        with self.assertLogs("src.api.app", level="ERROR"):
            resp = error_client.post(
                "/api/pipeline/latex",
                headers={"Origin": "http://localhost:5173"},
                json={
                    "blueprint": "Test blueprint",
                    "document_type": "resume",
                    "language": "en",
                    "strategy": "targeted_resume",
                    "compile_pdf": True,
                },
            )
        self.assertEqual(resp.status_code, 500)
        self.assertEqual(
            resp.headers.get("access-control-allow-origin"),
            "http://localhost:5173",
        )
        self.assertIn("RuntimeError: Upstream quota hit", resp.json()["detail"])

    def test_stage2_injects_verified_candidate_header_and_respects_public_phone_privacy(
        self,
    ) -> None:
        """Verify Stage 2 Coder always receives verified contact/header metadata."""
        self.mock_db.get_professional_data.return_value = {
            "_id": "prof-1",
            "name": "Ada King Lovelace",
            "location": {"en": "Paris Area, France", "fr": "Région parisienne, France"},
            "contact": {
                "phone": "+33 6 00 00 00 00",
                "email": "contact@ada.example",
                "linkedin": "linkedin.com/in/pedro-lubaszewski",
                "github": "github.com/PLLima",
                "website": "pllima.com",
            },
        }
        resp = self.client.post(
            "/api/pipeline/latex",
            json={
                "blueprint": "Cover letter narrative blueprint",
                "document_type": "cover_letter",
                "language": "en",
                "strategy": "targeted_resume",
                "compile_pdf": True,
                "provider": "ollama",
            },
        )
        self.assertEqual(resp.status_code, 200)
        coder_payload = self.mock_coder.generate_latex.call_args.kwargs["filtered_content"]
        self.assertIn(r"\href{mailto:contact@ada.example}{contact@ada.example}", coder_payload)
        self.assertIn("https://linkedin.com/in/pedro-lubaszewski", coder_payload)
        self.assertIn("https://github.com/PLLima", coder_payload)
        self.assertIn("https://pllima.com", coder_payload)
        self.assertIn("Letter Date", coder_payload)

        # Public generalist header omits phone completely
        public_header = format_verified_header_block(
            {
                "name": "Ada King Lovelace",
                "location": {"fr": "Région parisienne, France"},
                "contact": {
                    "email": "contact@ada.example",
                    "github": "github.com/PLLima",
                },
            },
            strategy="generalist_online_resume",
            language="fr",
            document_type="cover_letter",
            current_date=date(2026, 12, 10),
        )
        self.assertIn("OMITTED", public_header)
        self.assertIn("10 décembre 2026", public_header)

    def test_clarify_endpoint_detects_missing_internship_and_motivation_details(
        self,
    ) -> None:
        """Verify POST /api/pipeline/clarify returns targeted gaps and skips baselines."""
        self.mock_db.get_professional_data.return_value = {
            "_id": "prof-1",
            "education": [
                {
                    "metadata": {"ongoing": True},
                    "timeline": {"courseworkEndDate": "2027-06", "endDate": "2028-06"},
                }
            ],
            "experiences": [],
        }

        resp = self.client.post(
            "/api/pipeline/clarify",
            json={
                "document_type": "resume",
                "document_mode": "both",
                "strategy": "targeted_resume",
                "role": "Quantitative Developer Intern",
                "company": "Squarepoint",
                "country": "United Kingdom",
                "job_description": (
                    "Build low-latency C++ research tooling. Visa sponsorship available."
                ),
            },
        )
        self.assertEqual(resp.status_code, 200)
        body = resp.json()
        question_ids = [item["id"] for item in body["questions"]]
        self.assertEqual(
            question_ids,
            [
                "preferred_start_date",
                "preferred_duration",
                "role_motivation",
                "relocation_or_authorization",
            ],
        )
        self.assertEqual(body["questions"][0]["suggested_default"], "July or August 2027")

        # Baseline CVs return zero clarification questions
        baseline_resp = self.client.post(
            "/api/pipeline/clarify",
            json={
                "document_type": "resume",
                "strategy": "generalist_online_resume",
                "company": "none",
                "country": "France",
                "job_description": "",
            },
        )
        self.assertEqual(baseline_resp.status_code, 200)
        self.assertEqual(baseline_resp.json()["questions"], [])

    def test_artifact_page_png_endpoint_renders_and_handles_errors(self) -> None:
        """Verify GET /api/artifacts/{id}/pages/{n}.png streams PNG and maps error codes."""
        compile_resp = self.client.post(
            "/api/latex/compile",
            json={
                "latex_code": (
                    "\\documentclass{article}\n"
                    "\\usepackage[T1]{fontenc}\n"
                    "\\begin{document}\n"
                    "Preview raster test.\n"
                    "\\end{document}\n"
                ),
                "document_type": "resume",
                "language": "fr",
                "role": "Engineer",
                "company": "Acme",
                "country": "France",
                "strategy": "targeted_resume",
            },
        )
        self.assertEqual(compile_resp.status_code, 200)
        artifact_id = compile_resp.json()["artifact_id"]

        page_resp = self.client.get(f"/api/artifacts/{artifact_id}/pages/1.png?dpi=96")
        self.assertEqual(page_resp.status_code, 200)
        self.assertEqual(page_resp.headers["content-type"], "image/png")
        self.assertTrue(page_resp.content.startswith(b"\x89PNG\r\n\x1a\n"))

        bad_page = self.client.get(f"/api/artifacts/{artifact_id}/pages/0.png")
        self.assertEqual(bad_page.status_code, 400)

        oob_page = self.client.get(f"/api/artifacts/{artifact_id}/pages/9.png")
        self.assertEqual(oob_page.status_code, 404)

        missing_art = self.client.get("/api/artifacts/does-not-exist/pages/1.png")
        self.assertEqual(missing_art.status_code, 404)

        with patch(
            "src.api.app.render_pdf_page_png",
            side_effect=RuntimeError("pdftoppm is not installed"),
        ):
            missing_bin = self.client.get(f"/api/artifacts/{artifact_id}/pages/1.png")
        self.assertEqual(missing_bin.status_code, 501)

    def test_extract_file_endpoint_and_networking_event_context_injection(self) -> None:
        """Verify POST /api/jd/extract-file and event_name enrichment on blueprint runs."""
        md_b64 = "SGVsbG8gRm9ydW0gQ2VudHJhbGVTdXBlbGVj"  # "Hello Forum CentraleSupelec"
        ok_resp = self.client.post(
            "/api/jd/extract-file",
            json={"filename": "forum_notes.md", "content_base64": md_b64},
        )
        self.assertEqual(ok_resp.status_code, 200)
        self.assertEqual(ok_resp.json()["text"], "Hello Forum CentraleSupelec")
        self.assertEqual(ok_resp.json()["char_count"], len("Hello Forum CentraleSupelec"))

        bad_resp = self.client.post(
            "/api/jd/extract-file",
            json={"filename": "payload.exe", "content_base64": md_b64},
        )
        self.assertEqual(bad_resp.status_code, 400)

        bp_resp = self.client.post(
            "/api/pipeline/blueprint",
            json={
                "document_type": "resume",
                "language": "auto",
                "strategy": "networking_resume",
                "company": "Squarepoint Capital",
                "country": "France",
                "event_name": "Forum CentraleSupélec 2026",
                "job_description": "",
            },
        )
        self.assertEqual(bp_resp.status_code, 200)
        self.assertIn("Forum CentraleSupélec 2026", bp_resp.json()["job_description_used"])

    def test_local_stage2_assembles_scaffold_from_body_only_output_and_health_reports_free_tier(
        self,
    ) -> None:
        """
        Verify Local Mode wraps body-only Coder output in the deterministic
        scaffold so pdflatex compiles cleanly, and /api/health exposes Free Tier metadata.
        """
        self.mock_coder.generate_latex.return_value = (
            r"\section{Professional Summary}" + "\n"
            r"\noindent\hspace*{1.2em}Compiled cleanly via deterministic local scaffold."
        )
        resp = self.client.post(
            "/api/pipeline/latex",
            json={
                "blueprint": "Compact local blueprint",
                "document_type": "resume",
                "language": "en",
                "strategy": "targeted_resume",
                "cultural_standard": "anglo_saxon",
                "compile_pdf": True,
                "provider": "ollama",
            },
        )
        self.assertEqual(resp.status_code, 200)
        payload = resp.json()
        self.assertTrue(payload["compile_result"]["success"])
        self.assertIn(r"\documentclass[10pt, letterpaper]{article}", payload["latex_code"])
        self.assertIn(r"\textbf{Ada Lovelace}", payload["latex_code"])
        self.assertTrue(
            self.mock_coder.generate_latex.call_args.kwargs.get("use_local_scaffold")
        )

        with patch.object(Config, "GEMINI_FREE_API_KEY", "free-key-123"):
            health = self.client.get("/api/health").json()
        self.assertTrue(health["gemini_free_configured"])
        self.assertEqual(health["gemini_free_model"], Config.GEMINI_FREE_REASONER_MODEL)
        self.assertEqual(health["ollama_coder_model"], Config.CODER_MODEL)


if __name__ == "__main__":
    unittest.main()
