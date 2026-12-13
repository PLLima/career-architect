"""
Unit tests for Networking Handout PDF/text extraction, SSRF-safe URL fetching,
and web open-role discovery research prompts.
"""

import base64
import tempfile
import unittest
from pathlib import Path
from unittest.mock import MagicMock

import httpx

from src.utils.company_research import CompanyResearchClient
from src.utils.gemini_research import GeminiCompanyResearcher
from src.utils.networking_context import (
    assemble_networking_job_description,
    extract_text_from_uploaded_file,
    extract_urls_from_text,
    fetch_event_urls_context,
    html_to_readable_text,
    is_safe_public_url,
)
from src.utils.pdf_compiler import PDFCompiler


class TestNetworkingContext(unittest.TestCase):
    """Test cases for PDF/text upload extraction, SSRF guards, and networking research."""

    def test_extract_text_from_uploaded_pdf_and_markdown_files(self) -> None:
        """Verify `.pdf` (via real pdftotext) and `.md`/`.txt` uploads extract clean UTF-8."""
        md_bytes = b"# Career Fair Notes\nTarget team: Distributed Systems."
        md_b64 = base64.b64encode(md_bytes).decode("ascii")
        self.assertIn(
            "Distributed Systems.",
            extract_text_from_uploaded_file("notes.md", md_b64),
        )

        # Compile a minimal real PDF and extract text through pdftotext
        tex = (
            "\\documentclass{article}\n"
            "\\begin{document}\n"
            "Forum CentraleSupelec Quantitative Research Booth\n"
            "\\end{document}\n"
        )
        with tempfile.TemporaryDirectory() as tmp_dir:
            compiler = PDFCompiler(output_dir=tmp_dir)
            compiled = compiler.compile_detailed(
                tex, document_type="resume", language="en"
            )
            self.assertTrue(compiled.success)
            pdf_bytes = Path(compiled.pdf_path).read_bytes()
            encoded_pdf = base64.b64encode(pdf_bytes).decode("ascii")
            pdf_data_url = f"data:application/pdf;base64,{encoded_pdf}"
            extracted = extract_text_from_uploaded_file("brochure.pdf", pdf_data_url)
            self.assertIn("Forum CentraleSupelec", extracted)

        # Reject invalid extension and invalid PDF header
        with self.assertRaises(ValueError):
            extract_text_from_uploaded_file("script.exe", md_b64)
        with self.assertRaises(ValueError):
            extract_text_from_uploaded_file("fake.pdf", md_b64)

    def test_is_safe_public_url_blocks_ssrf_targets(self) -> None:
        """Verify loopback, RFC1918 private IPs, metadata endpoints, and file:// are rejected."""
        self.assertFalse(is_safe_public_url("file:///etc/passwd")[0])
        self.assertFalse(is_safe_public_url("http://localhost:8000/api/health")[0])
        self.assertFalse(is_safe_public_url("http://127.0.0.1/secret")[0])
        self.assertFalse(is_safe_public_url("http://169.254.169.254/latest")[0])
        self.assertFalse(is_safe_public_url("http://10.0.0.5/internal")[0])
        self.assertFalse(is_safe_public_url("https://user:pass@example.com")[0])
        self.assertFalse(
            is_safe_public_url(
                "https://internal.example",
                resolve_ips=lambda _host: ["192.168.1.10"],
            )[0]
        )
        self.assertTrue(
            is_safe_public_url(
                "https://careers.example.com/paris",
                resolve_ips=lambda _host: ["93.184.216.34"],
            )[0]
        )

    def test_fetch_event_urls_context_extracts_html_and_skips_private_urls(self) -> None:
        """Verify public HTML URLs are sanitized and combined with event metadata."""
        def _handler(request: httpx.Request) -> httpx.Response:
            if str(request.url) == "https://forum.example.com/squarepoint":
                return httpx.Response(
                    200,
                    headers={"content-type": "text/html; charset=utf-8"},
                    text=(
                        "<html><head><style>.x{color:red}</style></head>"
                        "<body><h1>Squarepoint Capital</h1>"
                        "<script>evil()</script>"
                        "<p>Open roles: Quant Researcher Intern, C++ Software Engineer.</p>"
                        "</body></html>"
                    ),
                )
            return httpx.Response(404)

        with httpx.Client(transport=httpx.MockTransport(_handler)) as mock_http:
            text, fetched = fetch_event_urls_context(
                [
                    "http://127.0.0.1:8000/private",
                    "https://forum.example.com/squarepoint",
                ],
                http_client=mock_http,
                resolve_ips=lambda _host: ["93.184.216.34"],
            )
            self.assertEqual(fetched, ("https://forum.example.com/squarepoint",))
            self.assertIn("Quant Researcher Intern", text)
            self.assertNotIn("evil()", text)

            assembled = assemble_networking_job_description(
                base_jd="Focus on low-latency C++.",
                event_name="Forum CentraleSupélec 2026",
                event_urls=["https://forum.example.com/squarepoint"],
                http_client=mock_http,
                resolve_ips=lambda _host: ["93.184.216.34"],
            )
            self.assertIn("[Networking Event Context]", assembled)
            self.assertIn("Forum CentraleSupélec 2026", assembled)
            self.assertIn("Quant Researcher Intern", assembled)
            self.assertIn("Focus on low-latency C++.", assembled)

            # Embedded URL extraction from unified context box (no separate event_urls)
            assembled_embedded = assemble_networking_job_description(
                base_jd=(
                    "Meet booth B12 (https://forum.example.com/squarepoint). "
                    "Stack uses Node.js and brochure.pdf."
                ),
                extract_embedded_urls=True,
                http_client=mock_http,
                resolve_ips=lambda _host: ["93.184.216.34"],
            )
            self.assertIn("[Networking Event Context]", assembled_embedded)
            self.assertIn("Quant Researcher Intern", assembled_embedded)
            self.assertNotIn("Node.js,", assembled_embedded)

        self.assertEqual(
            extract_urls_from_text(
                "See https://careers.example.com/jobs, www.forum-cs.fr/booth. "
                "Ignore Node.js and brochure.pdf."
            ),
            [
                "https://careers.example.com/jobs",
                "https://www.forum-cs.fr/booth",
            ],
        )

        self.assertEqual(
            html_to_readable_text("<p>Hello</p><script>x</script><p>World</p>"),
            "Hello\n\nWorld",
        )

    def test_networking_research_infers_open_roles_when_role_is_blank(self) -> None:
        """Verify both Gemini and offline DuckDuckGo research discover open networking roles."""
        mock_agent = MagicMock()
        json_payload = (
            '{"company_type":"quant_ib","origin_country":"UK",'
            '"resolved_language":"en","cultural_standard":"anglo_saxon",'
            '"rationale":"Quant fund uses Anglo-Saxon standard.",'
            '"company_summary":"Global quantitative investment manager.",'
            '"engineering_focus":"Open Paris roles: Quant Developer Intern (C++/Python).",'
            '"sources":["https://squarepoint-capital.com/careers"]}'
        )
        mock_agent.generate_with_search.return_value = (
            json_payload,
            ("https://squarepoint-capital.com/careers",),
        )
        gemini_researcher = GeminiCompanyResearcher(agent_factory=lambda: mock_agent)
        res = gemini_researcher.resolve_strategy(
            company="Squarepoint Capital",
            role="",
            country="France",
            job_description="[Networking Event Context]\n- Event: Forum CS",
            requested_strategy="networking_resume",
            language="auto",
        )
        self.assertEqual(res.strategy, "networking_resume")
        sent_prompt = mock_agent.generate_with_search.call_args.kwargs["prompt"]
        self.assertIn("Networking Handout Role Discovery", sent_prompt)
        self.assertIn("Quant Developer Intern", res.engineering_focus)

        captured_urls: list[str] = []

        def _ddg_handler(request: httpx.Request) -> httpx.Response:
            captured_urls.append(str(request.url))
            return httpx.Response(200, text="<html></html>")

        with httpx.Client(transport=httpx.MockTransport(_ddg_handler)) as mock_http:
            offline = CompanyResearchClient(http_client=mock_http)
            offline.fetch_engineering_focus(
                "Mistral AI", "", is_networking=True, country="France"
            )
        self.assertTrue(
            any("internships" in url and "careers" in url for url in captured_urls)
        )


if __name__ == "__main__":
    unittest.main()
