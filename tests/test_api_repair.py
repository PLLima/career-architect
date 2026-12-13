"""
Integration tests for automatic Stage 2 LaTeX self-repair and seniority-aware page caps.
"""

import json
import shutil
import tempfile
import unittest
from typing import Any
from unittest.mock import MagicMock

from fastapi.testclient import TestClient

from src.api.app import create_app
from src.api.service import DocumentStudioService
from src.utils.company_research import CompanyProfile, StrategyResolution
from src.utils.pdf_compiler import PDFCompiler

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
            "name": "Pedro Lima",
            "contact": {"email": "contact@pllima.com", "phone": "+33 6 00 00 00 00"},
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
        self.client = TestClient(create_app(self.service))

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
        self.assertIn("overflowed to 2 pages", repair_statuses[0]["message"])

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
        self.assertIn("compile error", stage2_repairs[0]["message"].lower())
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


if __name__ == "__main__":
    unittest.main()
