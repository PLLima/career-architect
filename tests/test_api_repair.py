"""
Integration tests for automatic Stage 2 LaTeX self-repair and seniority-aware page caps.
"""

import json
import shutil
import tempfile
import unittest
from typing import Any
from unittest.mock import MagicMock, patch

from src.api.app import create_app
from src.api.pipeline_helpers import (
    format_verified_header_block,
    resolve_photo_for_document,
    resolve_photo_for_standard,
)
from src.api.service import DocumentStudioService
from src.api.sse import stream_with_keepalive
from src.utils.company_research import CompanyProfile, StrategyResolution
from src.utils.pdf_compiler import PDFCompiler
from tests.shared_fixtures import LocalClient

_ONE_PAGE_TEX = (
    "\\documentclass{article}\n"
    "\\begin{document}\n"
    "Clean single-page resume.\n"
    "\\end{document}\n"
)

_TWO_PAGE_TEX = (
    "\\documentclass{article}\n"
    "\\begin{document}\n"
    "Page one content.\n"
    "\\newpage\n"
    "Page two overflow content.\n"
    "\\end{document}\n"
)


def _parse_sse_events(raw_body: str) -> list[tuple[str, dict[str, Any]]]:
    events: list[tuple[str, dict[str, Any]]] = []
    for block in raw_body.strip().split("\n\n"):
        event_name = ""
        data_lines: list[str] = []
        for line in block.splitlines():
            if line.startswith("event:"):
                event_name = line.removeprefix("event:").strip()
            elif line.startswith("data:"):
                data_lines.append(line.removeprefix("data:").strip())
        if event_name and data_lines:
            events.append((event_name, json.loads("\n".join(data_lines))))
    return events


class TestAutoRepairAndSeniorityAPI(unittest.TestCase):
    """Test automatic Stage 2 compile/overflow self-repair and seniority page caps."""

    def setUp(self) -> None:
        self.temp_dir = tempfile.mkdtemp(prefix="ai_resume_repair_api_")
        self.mock_db = MagicMock()
        self.mock_db.get_professional_data.return_value = {
            "_id": "prof-junior",
            "name": "Ada Lovelace",
            "contact": {"email": "contact@ada.example", "phone": "+33 6 00 00 00 00"},
            "experiences": [
                {
                    "title": {"en": "Electronics Maintenance Intern"},
                    "company": {"en": "Braskem"},
                    "timeline": {"startDate": "2022-01", "endDate": "2022-12"},
                }
            ],
        }
        self.mock_db.get_historical_documents.return_value = []

        self.mock_reasoner = MagicMock()
        self.mock_reasoner.model_name = "qwen3.5:4b"
        self.mock_reasoner.analyze_and_filter.return_value = (
            "[TARGET MATCH] Backend APIs"
        )

        self.mock_coder = MagicMock()
        self.mock_coder.model_name = "qwen3.5:4b"
        self.mock_coder.generate_latex.return_value = _ONE_PAGE_TEX
        self.mock_coder.fix_latex.return_value = _ONE_PAGE_TEX

        self.mock_research = MagicMock()
        self.mock_research.resolve_strategy.return_value = StrategyResolution(
            strategy="targeted_resume",
            cultural_standard="anglo_saxon",
            resolved_language="en",
            rationale="Anglo-Saxon tech firm.",
            company_profile=CompanyProfile(
                company_type="multinational",
                origin_country="US",
                summary="Stripe.",
                sources=(),
            ),
        )

        self.service = DocumentStudioService(
            compiler=PDFCompiler(output_dir=self.temp_dir),
            db_factory=lambda: self.mock_db,
            reasoner_factory=lambda: self.mock_reasoner,
            coder_factory=lambda: self.mock_coder,
            company_research_client=self.mock_research,
        )
        self.client = LocalClient(create_app(self.service))

    def tearDown(self) -> None:
        shutil.rmtree(self.temp_dir, ignore_errors=True)

    def _post_resume_stream(
        self, *, role: str, country: str, job_description: str
    ) -> list[tuple[str, dict[str, Any]]]:
        payload = {
            "role": role,
            "company": "Stripe",
            "country": country,
            "job_description": job_description,
            "strategy": "targeted_resume",
            "provider": "ollama",
            "language": "en",
            "document_mode": "resume",
            "document_type": "resume",
        }
        resp = self.client.post("/api/pipeline/stream", json=payload)
        self.assertEqual(resp.status_code, 200)
        return _parse_sse_events(resp.text)

    def test_pipeline_stream_auto_repairs_page_overflow_and_compile_errors(
        self,
    ) -> None:
        """
        Verify Stage 2 automatically repairs 1-page overflow and LaTeX compile
        errors in-flight, emitting repair status events and outputting a clean PDF.
        """
        self.mock_coder.generate_latex.return_value = _TWO_PAGE_TEX
        self.mock_coder.fix_latex.return_value = _ONE_PAGE_TEX

        events = self._post_resume_stream(
            role="Backend Engineer",
            country="Ireland",
            job_description="Build payment APIs.",
        )
        repair_statuses = [
            data
            for name, data in events
            if name == "status" and data.get("stage") == "repair"
        ]
        self.assertEqual(len(repair_statuses), 1)
        self.assertEqual(repair_statuses[0]["message"], "Shortening the resume (EN)...")
        self.assertIn("It has 2 pages and the limit is 1", repair_statuses[0]["detail"])

        self.mock_coder.fix_latex.assert_called_once()
        compiled_payload = dict(events)["compiled"]
        self.assertTrue(compiled_payload["success"])
        self.assertEqual(compiled_payload["page_count"], 1)
        self.assertFalse(compiled_payload["page_overflow"])
        self.assertEqual(compiled_payload["max_pages"], 1)
        self.assertEqual(compiled_payload["auto_repair_attempts"], 1)

        # Stage 2 blueprint-to-LaTeX stream also auto-repairs syntax errors automatically.
        self.mock_coder.fix_latex.reset_mock()
        self.mock_coder.generate_latex.return_value = (
            "\\documentclass{article}\n"
            "\\begin{document}\n"
            "\\undefinedcommandhere\n"
            "\\end{document}\n"
        )
        self.mock_coder.fix_latex.return_value = _ONE_PAGE_TEX

        stage2_resp = self.client.post(
            "/api/pipeline/latex/stream",
            json={
                "blueprint": "[TARGET MATCH] Systems",
                "document_type": "resume",
                "language": "en",
                "strategy": "targeted_resume",
                "role": "Systems Engineer",
                "company": "Stripe",
                "country": "Ireland",
                "compile_pdf": True,
                "provider": "ollama",
            },
        )
        self.assertEqual(stage2_resp.status_code, 200)
        stage2_events = _parse_sse_events(stage2_resp.text)
        stage2_repairs = [
            data
            for name, data in stage2_events
            if name == "status" and data.get("stage") == "repair"
        ]
        self.assertEqual(len(stage2_repairs), 1)
        self.assertEqual(stage2_repairs[0]["message"], "Correcting the resume (EN)...")
        self.assertIn("because of 1 error in the document", stage2_repairs[0]["detail"])
        stage2_compiled = dict(stage2_events)["compiled"]
        self.assertTrue(stage2_compiled["success"])
        self.assertEqual(stage2_compiled["auto_repair_attempts"], 1)

    def test_senior_profile_allows_two_page_targeted_resume_without_auto_repair(
        self,
    ) -> None:
        """Verify >= 8 YoE full-time professionals allow 2-page resumes without overflow."""
        self.mock_db.get_professional_data.return_value = {
            "_id": "prof-senior",
            "name": "Senior Engineer",
            "contact": {"email": "senior@example.com"},
            "experiences": [
                {
                    "title": {"en": "Principal Engineer"},
                    "company": {"en": "BigTech"},
                    "timeline": {"startDate": "2015-01", "endDate": "2026-12"},
                }
            ],
        }
        self.mock_coder.generate_latex.return_value = _TWO_PAGE_TEX

        events = self._post_resume_stream(
            role="Principal Engineer",
            country="United States",
            job_description="Lead architecture.",
        )
        compiled_payload = dict(events)["compiled"]
        self.assertTrue(compiled_payload["success"])
        self.assertEqual(compiled_payload["page_count"], 2)
        self.assertEqual(compiled_payload["max_pages"], 2)
        self.assertFalse(compiled_payload["page_overflow"])
        self.assertEqual(compiled_payload["auto_repair_attempts"], 0)
        self.mock_coder.fix_latex.assert_not_called()

    def test_auto_repair_handles_coder_exception_and_combined_error_branches(self) -> None:
        """Verify auto-repair breaks cleanly on coder errors and helper edge cases."""
        # Broken LaTeX -> coder.fix_latex raises -> graceful stop without crashing stream
        self.mock_coder.generate_latex.return_value = (
            "\\documentclass{article}\n\\begin{document}\n\\badcmd\n\\end{document}\n"
        )
        self.mock_coder.fix_latex.side_effect = RuntimeError("LLM offline")
        events = self._post_resume_stream(
            role="Engineer",
            country="France",
            job_description="C++ backend.",
        )
        compiled = dict(events)["compiled"]
        self.assertFalse(compiled["success"])

        # Pipeline helpers edge checks: non-dict verified header, stream_with_keepalive exception,
        # combined compile error + overflow status text
        self.assertEqual(
            format_verified_header_block(None, "targeted_resume", "en"), ""
        )
        self.assertEqual(
            resolve_photo_for_standard("resume", "continental", "Custom.jpg"),
            "Custom.jpg",
        )
        anglo_res = StrategyResolution(
            strategy="targeted_resume",
            cultural_standard="anglo_saxon",
            resolved_language="en",
            rationale="test",
            company_profile=CompanyProfile(),
        )
        self.assertEqual(
            resolve_photo_for_document("resume", anglo_res, "Custom.jpg"),
            "Custom.jpg",
        )
        self.assertIn(
            "NONE", resolve_photo_for_document("resume", anglo_res, None) or ""
        )

        def _failing_gen():
            yield "event: status\ndata: {}\n\n"
            raise RuntimeError("stream boom")

        chunks = list(stream_with_keepalive(_failing_gen(), heartbeat_seconds=0.5))
        self.assertTrue(any("stream boom" in c for c in chunks))

    def test_api_error_routes_and_service_fallback_branches(self) -> None:
        """Verify HTTP 400/404/500 route guards, missing profiles, and DB fallbacks."""
        self.mock_db.get_professional_data.return_value = None
        resp_404 = self.client.post(
            "/api/pipeline/blueprint",
            json={"role": "Engineer", "company": "Acme", "country": "France"},
        )
        self.assertEqual(resp_404.status_code, 404)

        resp_stream_missing = self.client.post(
            "/api/pipeline/stream",
            json={"role": "Engineer", "company": "Acme", "country": "France"},
        )
        self.assertIn("No professional data found", resp_stream_missing.text)

        self.mock_coder.generate_latex.side_effect = ValueError("bad provider")
        resp_400_latex = self.client.post(
            "/api/pipeline/latex",
            json={"blueprint": "BP", "document_type": "resume", "language": "en"},
        )
        self.assertEqual(resp_400_latex.status_code, 400)

        self.mock_coder.fix_latex.side_effect = ValueError("bad fix")
        resp_400_fix = self.client.post(
            "/api/latex/fix",
            json={
                "latex_code": r"\documentclass{article}\begin{document}x\end{document}",
                "error_feedback": "err",
            },
        )
        self.assertEqual(resp_400_fix.status_code, 400)
        self.mock_coder.fix_latex.side_effect = None
        self.mock_coder.generate_latex.side_effect = None

        resp_save_404 = self.client.post(
            "/api/documents/save",
            json={
                "artifact_id": "nonexistent",
                "document_type": "resume",
                "language": "en",
                "strategy": "targeted_resume",
                "role": "Engineer",
                "company": "Acme",
                "country": "France",
                "blueprint": "BP",
                "latex_code": "TEX",
            },
        )
        self.assertEqual(resp_save_404.status_code, 404)

        compile_res = self.client.post(
            "/api/latex/compile",
            json={
                "latex_code": r"\documentclass{article}\begin{document}Hi\end{document}",
                "document_type": "resume",
                "language": "en",
            },
        ).json()
        with patch(
            "src.api.app.export_pdf_paths_to_directory",
            side_effect=OSError("disk full"),
        ):
            resp_exp_500 = self.client.post(
                "/api/artifacts/export-local",
                json={
                    "artifact_ids": [compile_res["artifact_id"]],
                    "destination_dir": self.temp_dir,
                },
            )
        self.assertEqual(resp_exp_500.status_code, 500)

        self.mock_db.get_professional_data.side_effect = RuntimeError("db crashed")
        self.assertIsNone(self.service.get_professional_snapshot())
        resp_stream_err = self.client.post(
            "/api/pipeline/stream",
            json={
                "role": "Engineer",
                "company": "Acme",
                "country": "France",
                "strategy": "networking_resume",
                "event_name": "Forum CentraleSupélec",
            },
        )
        self.assertIn("db crashed", resp_stream_err.text)

        mock_ext = MagicMock()
        mock_ext.extract_from_inputs.return_value = MagicMock(
            job_description="Extracted",
            role="Engineer",
            company="Acme",
            country="France",
            content_type="job_posting",
        )
        alt_service = DocumentStudioService(
            db_factory=lambda: self.mock_db,
            reasoner_factory=lambda: self.mock_reasoner,
            coder_factory=lambda: self.mock_coder,
            jd_image_extractor=mock_ext,
        )
        alt_client = LocalClient(create_app(service=alt_service))
        resp_img = alt_client.post(
            "/api/jd/extract-image",
            json={"images": ["abc"], "provider": "gemini", "gemini_tier": "free"},
        )
        self.assertEqual(resp_img.status_code, 200)
        self.assertEqual(
            mock_ext.extract_from_inputs.call_args.kwargs["gemini_tier"], "free"
        )

    def test_free_tier_omits_tex_exemplar_and_propagates_upstream_429(self) -> None:
        """
        Verify Gemini Free Tier suppresses raw .tex exemplars in Stage 1 Reasoner
        and upstream 429/503 API errors return their real status code with CORS.
        """
        self.mock_db.get_historical_documents.return_value = [
            {
                "metadata": {
                    "targetLanguage": "en",
                    "templateUsed": "targeted_resume",
                    "targetRole": "Quant Analyst",
                    "targetCompany": "JPMorganChase",
                },
                "finalOutput": {
                    "rawLatexCode": (
                        "\\documentclass{article}\n"
                        "\\begin{document}\n"
                        "\\section{Professional Summary}\n"
                        "Quantitative engineering student with calibrated risk modeling, "
                        "time-series forecasting, and C++ backtesting experience.\n"
                        "\\end{document}\n"
                    )
                },
            }
        ]
        self.mock_db.get_professional_data.return_value["education"] = [
            {
                "institution": {"en": "CentraleSupélec"},
                "degree": {"en": "Master of Engineering"},
                "ongoing": True,
                "timeline": {"courseworkEndDate": "2027-06", "endDate": "2028-12"},
            }
        ]
        # Free Tier must NOT receive raw LaTeX exemplar and MUST collapse courseworkEndDate
        resp_free = self.client.post(
            "/api/pipeline/blueprint",
            json={
                "role": "Quant Analyst",
                "company": "JPMorganChase",
                "country": "France",
                "job_description": "Quantitative Risk Analyst Python C++",
                "provider": "gemini",
                "gemini_tier": "free",
            },
        )
        self.assertEqual(resp_free.status_code, 200)
        free_call_kwargs = self.mock_reasoner.analyze_and_filter.call_args.kwargs
        free_jd = free_call_kwargs["job_description"]
        self.assertNotIn("Historical Approved", free_jd)
        self.assertNotIn(r"\documentclass", free_jd)
        free_edu_tl = free_call_kwargs["professional_data"]["education"][0]["timeline"]
        self.assertNotIn("courseworkEndDate", free_edu_tl)
        self.assertEqual(free_edu_tl["endDate"], "2027-06")

        # Paid Tier still receives exemplar context and preserves courseworkEndDate untouched
        resp_paid = self.client.post(
            "/api/pipeline/blueprint",
            json={
                "role": "Quant Analyst",
                "company": "JPMorganChase",
                "country": "France",
                "job_description": "Quantitative Risk Analyst Python C++",
                "provider": "gemini",
                "gemini_tier": "paid",
            },
        )
        self.assertEqual(resp_paid.status_code, 200)
        paid_call_kwargs = self.mock_reasoner.analyze_and_filter.call_args.kwargs
        paid_jd = paid_call_kwargs["job_description"]
        self.assertIn("Historical Approved", paid_jd)
        paid_edu_tl = paid_call_kwargs["professional_data"]["education"][0]["timeline"]
        self.assertEqual(paid_edu_tl["courseworkEndDate"], "2027-06")
        self.assertEqual(paid_edu_tl["endDate"], "2028-12")

        # Upstream 429 ClientError maps cleanly to HTTP 429 with CORS headers
        class _FakeUpstream429(Exception):
            code = 429

        self.mock_coder.fix_latex.side_effect = _FakeUpstream429(
            "429 RESOURCE_EXHAUSTED monthly spending cap exceeded"
        )
        resp_429 = self.client.post(
            "/api/latex/fix",
            headers={"Origin": "http://localhost:5173"},
            json={
                "latex_code": _ONE_PAGE_TEX,
                "error_feedback": "err",
                "provider": "gemini",
            },
        )
        self.assertEqual(resp_429.status_code, 429)
        self.assertEqual(
            resp_429.headers.get("access-control-allow-origin"),
            "http://localhost:5173",
        )
        self.assertIn("429 RESOURCE_EXHAUSTED", resp_429.json()["detail"])

        # Fix with AI also deterministically escapes bare C# in repaired body
        self.mock_coder.fix_latex.side_effect = None
        self.mock_coder.fix_latex.return_value = (
            "\\documentclass{article}\n"
            "\\begin{document}\n"
            "Skills: Unity/C#, Risk & Research\n"
            "\\end{document}\n"
        )
        resp_fix_ok = self.client.post(
            "/api/latex/fix",
            json={
                "latex_code": _ONE_PAGE_TEX,
                "error_feedback": "Fix C# error",
                "provider": "gemini",
                "gemini_tier": "free",
            },
        )
        self.assertEqual(resp_fix_ok.status_code, 200)
        payload = resp_fix_ok.json()
        self.assertTrue(payload["compile_result"]["success"])
        self.assertIn(r"Unity/C\#, Risk \& Research", payload["latex_code"])


if __name__ == "__main__":
    unittest.main()
