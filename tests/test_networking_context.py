"""
Unit tests for Networking Handout PDF/text extraction, SSRF-safe URL fetching,
and web open-role discovery research prompts.
"""

import base64
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

import httpx

from src.utils.company_research import CompanyResearchClient
from src.utils.gemini_research import GeminiCompanyResearcher
from src.utils.networking_context import (
    MAX_UPLOAD_BYTES,
    MAX_URL_FETCH_BYTES,
    MAX_URL_REDIRECTS,
    assemble_networking_job_description,
    extract_text_from_uploaded_file,
    extract_urls_from_text,
    fetch_event_urls_context,
    html_to_readable_text,
    is_safe_public_url,
    normalize_event_urls,
)
from src.utils.pdf_compiler import PDFCompiler


class TestNetworkingContext(unittest.TestCase):
    """Test cases for PDF/text upload extraction, SSRF guards, and networking research."""

    def test_extract_text_from_uploaded_code_and_config_files(self) -> None:
        """Verify source code and config uploads decode as text and unknown types are rejected."""
        code = base64.b64encode(b"def rank(xs):\n    return sorted(xs)\n").decode("ascii")
        self.assertIn("return sorted(xs)", extract_text_from_uploaded_file("ranker.PY", code))
        config = base64.b64encode(b'{"latencyMs": 40}').decode("ascii")
        self.assertIn("latencyMs", extract_text_from_uploaded_file("bench.json", config))
        with self.assertRaisesRegex(ValueError, "source code or config files"):
            extract_text_from_uploaded_file("setup.exe", code)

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

    def test_upload_ssrf_and_fetch_error_branches(self) -> None:
        """Verify PDF/text upload validation, DNS/IP guards, redirects, and MIME handlers."""
        # Upload validation errors
        with self.assertRaises(ValueError):
            extract_text_from_uploaded_file("   ", "YWJj")
        with self.assertRaises(ValueError):
            extract_text_from_uploaded_file("notes.txt", "   ")
        with self.assertRaises(ValueError):
            extract_text_from_uploaded_file("notes.txt", "!!!not-b64!!!")
        with self.assertRaises(ValueError):
            extract_text_from_uploaded_file("notes.txt", "data:text/plain;base64,")
        with self.assertRaises(ValueError):
            extract_text_from_uploaded_file(
                "notes.txt", base64.b64encode(b"   ").decode("ascii")
            )
        with self.assertRaises(ValueError):
            extract_text_from_uploaded_file(
                "huge.txt",
                base64.b64encode(b"a" * (MAX_UPLOAD_BYTES + 1)).decode("ascii"),
            )

        # pdftotext missing, timeout, non-zero exit, and empty PDF text
        pdf_b64 = base64.b64encode(b"%PDF-1.4\nbody").decode("ascii")
        with patch(
            "src.utils.networking_context.subprocess.run",
            side_effect=FileNotFoundError("no pdftotext"),
        ):
            with self.assertRaises(ValueError) as ctx1:
                extract_text_from_uploaded_file("a.pdf", pdf_b64)
            self.assertIn("pdftotext", str(ctx1.exception))

        with patch(
            "src.utils.networking_context.subprocess.run",
            side_effect=subprocess.TimeoutExpired("pdftotext", 20),
        ):
            with self.assertRaises(ValueError) as ctx2:
                extract_text_from_uploaded_file("a.pdf", pdf_b64)
            self.assertIn("timed out", str(ctx2.exception))

        with patch(
            "src.utils.networking_context.subprocess.run",
            return_value=subprocess.CompletedProcess(
                args=[], returncode=1, stdout=b"", stderr=b"corrupt pdf"
            ),
        ):
            with self.assertRaises(ValueError) as ctx3:
                extract_text_from_uploaded_file("a.pdf", pdf_b64)
            self.assertIn("corrupt pdf", str(ctx3.exception))

        with patch(
            "src.utils.networking_context.subprocess.run",
            return_value=subprocess.CompletedProcess(
                args=[], returncode=0, stdout=b"   ", stderr=b""
            ),
        ):
            with self.assertRaises(ValueError) as ctx4:
                extract_text_from_uploaded_file("a.pdf", pdf_b64)
            self.assertIn("no selectable text", str(ctx4.exception))

        # URL syntax, DNS errors, invalid IP, empty resolution, and default socket resolver
        self.assertFalse(is_safe_public_url("")[0])
        self.assertFalse(is_safe_public_url("https://bad.host\n")[0])
        self.assertFalse(
            is_safe_public_url(
                "https://fail.example",
                resolve_ips=MagicMock(side_effect=OSError("dns down")),
            )[0]
        )
        self.assertFalse(
            is_safe_public_url(
                "https://empty.example", resolve_ips=lambda _h: []
            )[0]
        )
        self.assertFalse(
            is_safe_public_url(
                "https://weird.example", resolve_ips=lambda _h: ["not-an-ip"]
            )[0]
        )
        with patch(
            "src.utils.networking_context.socket.getaddrinfo",
            return_value=[(2, 1, 6, "", ("93.184.216.34", 0))],
        ):
            self.assertTrue(is_safe_public_url("https://example.com")[0])

        self.assertEqual(extract_urls_from_text(""), [])
        self.assertEqual(
            len(
                normalize_event_urls(
                    ["", "a.com", "b.com", "c.com", "d.com", "e.com", "f.com"]
                )
            ),
            5,
        )

    def test_fetch_event_urls_mime_redirects_and_default_client(self) -> None:
        """Verify MIME handlers, unsafe redirects, HTTP errors, and default httpx."""
        def _handler(request: httpx.Request) -> httpx.Response:
            u = str(request.url)
            if "plain" in u:
                return httpx.Response(
                    200,
                    headers={"content-type": "text/plain"},
                    text="Plain careers notes",
                )
            if "pdf" in u:
                return httpx.Response(
                    200,
                    headers={"content-type": "application/pdf"},
                    content=b"%PDF-1.4\nvalid",
                )
            if "redir" in u:
                return httpx.Response(
                    302,
                    headers={"location": "http://127.0.0.1/secret"},
                )
            if "127.0.0.1" in u:
                return httpx.Response(200, text="secret")
            if "notfound" in u:
                return httpx.Response(404, text="missing")
            raise httpx.ConnectError("boom")

        with (
            httpx.Client(
                transport=httpx.MockTransport(_handler), follow_redirects=True
            ) as mock_http,
            patch(
                "src.utils.networking_context.subprocess.run",
                return_value=subprocess.CompletedProcess(
                    args=[], returncode=0, stdout=b"PDF career brochure", stderr=b""
                ),
            ),
        ):
            ctx_text, urls_ok = fetch_event_urls_context(
                [
                    "https://plain.example",
                    "https://pdf.example",
                    "https://redir.example",
                    "https://notfound.example",
                    "https://err.example",
                ],
                http_client=mock_http,
                resolve_ips=lambda _h: ["93.184.216.34"],
            )
        self.assertIn("Plain careers notes", ctx_text)
        self.assertIn("PDF career brochure", ctx_text)
        self.assertEqual(len(urls_ok), 2)

        # Without a client, one is opened for the request.
        opened = httpx.Client(
            transport=httpx.MockTransport(
                lambda _r: httpx.Response(
                    200, headers={"content-type": "text/plain"}, text="Hello world"
                )
            )
        )
        with patch("src.utils.networking_context.httpx.Client", return_value=opened):
            default_txt, _ = fetch_event_urls_context(
                ["https://careers.example"],
                resolve_ips=lambda _h: ["93.184.216.34"],
            )
        self.assertIn("Hello world", default_txt)

    def test_redirects_are_checked_before_they_are_followed(self) -> None:
        """A public page cannot send the app to a service of this computer."""
        seen: list[str] = []

        def _handler(request: httpx.Request) -> httpx.Response:
            url = str(request.url)
            seen.append(url)
            targets = {
                "https://moved.example/": "/new",
                "https://trap.example/": "http://127.0.0.1:8000/api/profile",
                "https://loop.example/": "https://loop.example/",
            }
            if url in targets:
                return httpx.Response(302, headers={"location": targets[url]})
            return httpx.Response(
                200, headers={"content-type": "text/plain"}, text="x" * (MAX_URL_FETCH_BYTES + 1)
            )

        with httpx.Client(transport=httpx.MockTransport(_handler)) as mock_http:
            text, fetched = fetch_event_urls_context(
                ["https://moved.example/", "https://trap.example/", "https://loop.example/"],
                http_client=mock_http,
                resolve_ips=lambda _h: ["93.184.216.34"],
            )
        self.assertEqual(fetched, ("https://moved.example/new",))
        self.assertIn("xxx", text)
        self.assertNotIn("http://127.0.0.1:8000/api/profile", seen)
        self.assertEqual(seen.count("https://loop.example/"), MAX_URL_REDIRECTS + 1)

    def test_only_addresses_on_the_public_internet_are_allowed(self) -> None:
        """Private, shared, mapped and multicast addresses are refused."""
        for address in ("10.0.0.1", "100.64.0.1", "169.254.169.254", "::1", "224.0.0.1", "x"):
            with self.subTest(address=address):
                resolver = MagicMock(return_value=[address])
                self.assertFalse(
                    is_safe_public_url("https://a.example", resolve_ips=resolver)[0]
                )
        self.assertFalse(is_safe_public_url("http://[::ffff:127.0.0.1]/")[0])
        self.assertTrue(is_safe_public_url("http://[2606:4700::1111]/")[0])


if __name__ == "__main__":
    unittest.main()
