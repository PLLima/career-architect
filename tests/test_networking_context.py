"""
Unit tests for the context of a networking handout and its research prompts.
"""

import unittest
from unittest.mock import MagicMock, patch

import httpx

from src.utils.company_research import CompanyResearchClient
from src.utils.gemini_research import GeminiCompanyResearcher
from src.utils.networking_context import (
    assemble_networking_job_description,
    extract_urls_from_text,
    normalize_event_urls,
)
from src.utils.page_reader import GONE, ReadPage, UnreadablePageError


class TestNetworkingContext(unittest.TestCase):
    """Test cases for event pages and networking research."""

    def test_event_pages_are_added_to_the_notes(self) -> None:
        """The links typed in the notes and those of the event, without the ones that fail."""

        def read(url: str) -> ReadPage:
            if "gone" in url:
                raise UnreadablePageError(GONE)
            return ReadPage(url, "Careers", "Open roles: Quant Researcher Intern. " * 200)

        with patch("src.utils.networking_context.read_page", side_effect=read) as reader:
            assembled = assemble_networking_job_description(
                base_jd=(
                    "Meet booth B12 (https://forum.example.com/squarepoint). "
                    "Stack uses Node.js and brochure.pdf."
                ),
                event_name="Forum CentraleSupélec 2026",
                event_urls=["https://gone.example/"],
                extract_embedded_urls=True,
            )
            self.assertEqual(reader.call_count, 2)
            # Notes without an event or a link stay as they are.
            self.assertEqual(assemble_networking_job_description(base_jd="Rust."), "Rust.")
            self.assertEqual(reader.call_count, 2)
        header, page, notes = assembled.split("\n\n")
        self.assertIn("[Networking Event Context]", header)
        self.assertIn("Forum CentraleSupélec 2026", header)
        self.assertTrue(page.startswith("[Source URL: https://forum.example.com/squarepoint]"))
        self.assertLess(len(page), 2_500)
        self.assertIn("Meet booth B12", notes)

    def test_links_are_found_in_notes(self) -> None:
        """Up to five, once each, without names that only look like one."""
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
        self.assertEqual(extract_urls_from_text(""), [])
        names = ["", "a.com", "b.com", "a.com", "c.com", "d.com", "e.com", "f.com"]
        self.assertEqual(len(normalize_event_urls(names)), 5)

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
