"""
Unit tests for Gemini Google Search company research and fallback resilience.
"""

import json
import unittest
from unittest.mock import MagicMock, patch

from src.config import Config
from src.utils.company_profile import CompanyProfile
from src.utils.company_research import CompanyResearchClient
from src.utils.gemini_research import GeminiCompanyResearcher
from src.utils.strategy_resolution import StrategyResolution


class TestGeminiCompanyResearcher(unittest.TestCase):
    """Verify Gemini grounded search parsing, invariants, and fallback behavior."""

    def _make_fallback_stub(self) -> MagicMock:
        fallback = MagicMock(spec=CompanyResearchClient)
        fallback.resolve_strategy.return_value = StrategyResolution(
            strategy="targeted_resume",
            cultural_standard="continental",
            resolved_language="fr",
            rationale="Fallback Wikipedia/DDG resolution.",
            company_profile=CompanyProfile(
                company_type="local_corporate",
                origin_country="FR",
                summary="Fallback brief.",
                sources=("https://en.wikipedia.org/wiki/Thales_Group",),
            ),
        )
        return fallback

    def test_baseline_tiers_bypass_gemini_api_entirely(self) -> None:
        """Verify master_cv and generalist_online_resume never call Gemini Search."""
        fallback = self._make_fallback_stub()
        mock_agent_factory = MagicMock()

        researcher = GeminiCompanyResearcher(
            fallback_client=fallback,
            agent_factory=mock_agent_factory,
        )
        result = researcher.resolve_strategy(
            company="",
            role="",
            country="France",
            requested_strategy="generalist_online_resume",
            language="fr",
        )

        mock_agent_factory.assert_not_called()
        fallback.resolve_strategy.assert_called_once()
        self.assertEqual(result.rationale, "Fallback Wikipedia/DDG resolution.")

    def test_grounded_json_parses_profile_merges_citations_and_honors_jd_lang(
        self,
    ) -> None:
        """Verify fenced JSON parsing, grounding URL priority, and JD language guard."""
        fallback = self._make_fallback_stub()
        mock_agent = MagicMock()
        fenced_payload = json.dumps(
            {
                "company_type": "scaleup",
                "origin_country": "FR",
                "resolved_language": "en",
                "cultural_standard": "continental",
                "rationale": "French AI scaleup hiring in French for Paris R&D.",
                "company_summary": "Mistral AI builds frontier open-weight models.",
                "engineering_focus": "CUDA kernels, inference engines, distributed training.",
                "sources": [
                    "https://mistral.ai/news",
                    "https://mistral.ai/about",
                ],
            }
        )
        mock_agent.generate_with_search.return_value = (
            f"```json\n{fenced_payload}\n```",
            ("https://mistral.ai/about", "https://docs.mistral.ai"),
        )

        researcher = GeminiCompanyResearcher(
            fallback_client=fallback,
            agent_factory=lambda: mock_agent,
            model_name="gemini-helium",
        )
        french_jd = (
            "Nous recherchons un ingénieur systèmes embarqués pour rejoindre notre "
            "équipe à Paris. Expérience avec Linux, C++ et Python requise."
        )
        with patch.object(Config, "GEMINI_USE_GOOGLE_SEARCH", True):
            resolution = researcher.resolve_strategy(
                company="Mistral AI",
                role="Systems Engineer",
                country="France",
                job_description=french_jd,
                requested_strategy="auto",
                language="auto",
            )

        fallback.resolve_strategy.assert_not_called()
        self.assertEqual(resolution.strategy, "targeted_resume")
        self.assertEqual(resolution.company_type, "scaleup")
        self.assertEqual(resolution.origin_country, "France")
        self.assertEqual(resolution.cultural_standard, "continental")
        # Clear French JD overrides model's 'en' guess.
        self.assertEqual(resolution.resolved_language, "fr")
        self.assertEqual(
            resolution.sources,
            (
                "https://mistral.ai/about",
                "https://docs.mistral.ai",
                "https://mistral.ai/news",
            ),
        )
        self.assertIn("CUDA kernels", resolution.engineering_focus)

    def test_explicit_language_always_overrides_model_guess(self) -> None:
        """Verify explicit language choice cannot be overwritten by Gemini output."""
        fallback = self._make_fallback_stub()
        mock_agent = MagicMock()
        mock_agent.generate_with_search.return_value = (
            json.dumps(
                {
                    "company_type": "multinational",
                    "origin_country": "US",
                    "resolved_language": "en",
                    "cultural_standard": "anglo_saxon",
                    "rationale": "US multinational engineering office.",
                    "company_summary": "Global payments infrastructure firm.",
                    "engineering_focus": "Distributed Ruby/Go/Rust ledger systems.",
                    "sources": [],
                }
            ),
            (),
        )

        researcher = GeminiCompanyResearcher(
            fallback_client=fallback,
            agent_factory=lambda: mock_agent,
        )
        with patch.object(Config, "GEMINI_USE_GOOGLE_SEARCH", True):
            resolution = researcher.resolve_strategy(
                company="Stripe",
                role="Backend Engineer",
                country="Brazil",
                requested_strategy="networking_resume",
                language="pt-br",
            )

        self.assertEqual(resolution.strategy, "networking_resume")
        self.assertEqual(resolution.resolved_language, "pt-br")
        self.assertEqual(resolution.cultural_standard, "anglo_saxon")

    def test_falls_back_to_wikipedia_ddg_on_api_error_or_bad_json(self) -> None:
        """Verify network errors or malformed JSON trigger clean fallback."""
        fallback = self._make_fallback_stub()
        failing_agent = MagicMock()
        failing_agent.generate_with_search.side_effect = RuntimeError("403 quota")

        researcher = GeminiCompanyResearcher(
            fallback_client=fallback,
            agent_factory=lambda: failing_agent,
        )
        with patch.object(Config, "GEMINI_USE_GOOGLE_SEARCH", True):
            res_error = researcher.resolve_strategy(
                company="Thales",
                role="Embedded Engineer",
                country="France",
            )
        self.assertEqual(res_error.rationale, "Fallback Wikipedia/DDG resolution.")

        bad_json_agent = MagicMock()
        bad_json_agent.generate_with_search.return_value = ("not json at all", ())
        researcher_bad = GeminiCompanyResearcher(
            fallback_client=fallback,
            agent_factory=lambda: bad_json_agent,
        )
        with patch.object(Config, "GEMINI_USE_GOOGLE_SEARCH", True):
            res_bad = researcher_bad.resolve_strategy(
                company="Thales",
                role="Embedded Engineer",
                country="France",
            )
        self.assertEqual(res_bad.rationale, "Fallback Wikipedia/DDG resolution.")
        self.assertEqual(fallback.resolve_strategy.call_count, 2)

    def test_invalid_cultural_standard_empty_rationale_and_source_cap(self) -> None:
        """Verify invalid standard falls back, empty rationale synthesizes, and sources cap at 4."""
        fallback = self._make_fallback_stub()

        invalid_std_agent = MagicMock()
        invalid_std_agent.generate_with_search.return_value = (
            '{"company_type": "startup", "cultural_standard": "mars"}',
            (),
        )
        researcher_bad = GeminiCompanyResearcher(
            fallback_client=fallback,
            agent_factory=lambda: invalid_std_agent,
        )
        with patch.object(Config, "GEMINI_USE_GOOGLE_SEARCH", True):
            res_bad = researcher_bad.resolve_strategy(
                company="Thales", role="Engineer", country="France"
            )
        self.assertEqual(res_bad.rationale, "Fallback Wikipedia/DDG resolution.")

        no_rationale_agent = MagicMock()
        no_rationale_agent.generate_with_search.return_value = (
            (
                '{"company_type": "startup", "cultural_standard": "continental",'
                ' "resolved_language": "fr", "rationale": "",'
                ' "sources": ["https://a.example", "https://b.example",'
                ' "https://c.example", "https://d.example", "https://e.example"]}'
            ),
            ("https://grounding.example",),
        )
        researcher_ok = GeminiCompanyResearcher(
            fallback_client=fallback,
            agent_factory=lambda: no_rationale_agent,
        )
        with patch.object(Config, "GEMINI_USE_GOOGLE_SEARCH", True):
            res_ok = researcher_ok.resolve_strategy(
                company="Mistral", role="Engineer", country="France"
            )
        self.assertIn("Gemini Google Search classified employer", res_ok.rationale)
        self.assertEqual(len(res_ok.company_profile.sources), 4)

    def test_a_handout_without_a_role_asks_for_the_open_ones(self) -> None:
        """The company of an event is searched for the roles that it offers."""
        mock_agent = MagicMock()
        json_payload = (
            '{"company_type":"quant_ib","origin_country":"UK",'
            '"resolved_language":"en","cultural_standard":"anglo_saxon",'
            '"rationale":"Quant fund uses Anglo-Saxon standard.",'
            '"company_summary":"Global quantitative investment manager.",'
            '"engineering_focus":"Open Paris roles: Quant Developer Intern (C++/Python).",'
            '"sources":["https://acme-capital.example/careers"]}'
        )
        mock_agent.generate_with_search.return_value = (
            json_payload,
            ("https://acme-capital.example/careers",),
        )
        gemini_researcher = GeminiCompanyResearcher(agent_factory=lambda: mock_agent)
        res = gemini_researcher.resolve_strategy(
            company="Acme Capital",
            role="",
            country="France",
            job_description="[Networking Event Context]\n- Event / Occasion: Career Fair",
            requested_strategy="networking_resume",
            language="auto",
        )
        self.assertEqual(res.strategy, "networking_resume")
        sent_prompt = mock_agent.generate_with_search.call_args.kwargs["prompt"]
        self.assertIn("Networking Handout Role Discovery", sent_prompt)
        self.assertIn("Quant Developer Intern", res.engineering_focus)


if __name__ == "__main__":
    unittest.main()
