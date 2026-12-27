"""
Unit tests for hybrid Cloud (Gemini) and Local (Ollama) agents, thinking controls,
`<think>` stripping, Ollama resource bounds, and CLI PII shielding.
"""

import base64
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

from google.genai import types as genai_types

from src.agents.base import (
    AgentFactory,
    GeminiAgent,
    OllamaAgent,
    strip_thinking_blocks,
)
from src.agents.coder import CoderAgent
from src.agents.reasoner import ReasonerAgent
from src.api.schemas import HealthResponse
from src.config import Config
from src.main import main as run_cli_main
from src.utils.pdf_compiler import CompileResult
from src.utils.pii_shield import EMAIL_PLACEHOLDER, PHONE_PLACEHOLDER
from tests.shared_fixtures import choice_answer, degree_under_way
from tests.test_shared_selection import REASONS, SUMMARY, profile_with_choices


class OnePageResumeCliTest(unittest.TestCase):
    """The command line follows the same path as the app."""

    def test_main_lays_a_one_page_resume_out_without_a_second_call(self) -> None:
        """The model only chooses, is let go at once, and the entries are saved."""
        profile = profile_with_choices()
        profile["_id"] = "prof-1"
        model = MagicMock(model_name="qwen3.5:4b")
        model.analyze_and_filter.return_value = choice_answer(REASONS, SUMMARY)
        database, compiler, offline = MagicMock(), MagicMock(), MagicMock()
        database.get_professional_data.return_value = profile
        offline.is_configured.return_value = False
        compiler.compile_detailed.side_effect = lambda tex, **_kw: CompileResult(
            success=True,
            pdf_path="output/resumes/en/doc.pdf",
            tex_path="output/resumes/en/doc.tex",
            sanitized_latex=tex,
            log_output="",
            diagnostics=(),
            page_count=1,
            page_overflow=False,
        )
        with (
            patch.multiple(
                "src.main",
                DatabaseClient=MagicMock(return_value=database),
                ReasonerAgent=MagicMock(return_value=model),
                CoderAgent=MagicMock(return_value=model),
                PDFCompiler=MagicMock(return_value=compiler),
                CloudinaryClient=MagicMock(return_value=offline),
                GitHubDeployClient=MagicMock(return_value=offline),
            ),
            patch("sys.argv", ["main.py", "resume", "en", "--provider", "ollama"]),
        ):
            run_cli_main()

        self.assertEqual(model.analyze_and_filter.call_count, 1)
        self.assertEqual(model.analyze_and_filter.call_args.kwargs["keep_alive"], 0)
        model.generate_latex.assert_not_called()
        self.assertIn("UK Energy Forecasting", compiler.compile_detailed.call_args.args[0])
        saved = database.save_resume.call_args.args[0]
        self.assertIn("## Professional Summary", saved["finalOutput"]["latexPromptContext"])
        self.assertEqual(set(saved["resumeChoice"]), {"entries"})
        self.assertLessEqual(
            {"proj-2", "exp-1"}, {entry["id"] for entry in saved["resumeChoice"]["entries"]}
        )


class TestThinkingControlsAndAgents(unittest.TestCase):
    """Test cases for OllamaAgent, GeminiAgent, ReasonerAgent, CoderAgent, and CLI."""

    def test_strip_thinking_blocks_removes_multiline_tags(self) -> None:
        """Verify complete and truncated <think> blocks are stripped cleanly."""
        raw = "<think>\nStep 1: check rules\nStep 2: verify\n</think>\nFinal Blueprint"
        self.assertEqual(strip_thinking_blocks(raw), "Final Blueprint")
        self.assertEqual(strip_thinking_blocks("Plain output"), "Plain output")
        self.assertEqual(
            strip_thinking_blocks("<think>\nTruncated chain that hit num_ctx"),
            "",
        )

    @patch("src.agents.base.ollama.Client")
    def test_ollama_agent_forwards_think_keep_alive_and_resource_bounds(
        self, mock_client_cls: MagicMock
    ) -> None:
        """Verify OllamaAgent forwards num_ctx, num_thread, think, and keep_alive."""
        mock_client = MagicMock()
        mock_client.generate.return_value = {
            "response": "<think>internal chain</think>\nStructured output"
        }
        mock_client_cls.return_value = mock_client

        agent = OllamaAgent()
        result = agent.generate(
            prompt="Analyze",
            model_name="qwen3.5:4b",
            think=True,
            keep_alive="0",
        )

        self.assertEqual(result, "Structured output")
        mock_client.generate.assert_called_once_with(
            model="qwen3.5:4b",
            prompt="Analyze",
            keep_alive="0",
            options={
                "num_ctx": Config.OLLAMA_NUM_CTX,
                "num_thread": Config.OLLAMA_NUM_THREADS,
            },
            think=True,
        )

    @patch("src.agents.base.ollama.Client")
    def test_ollama_agent_retries_without_thinking_when_output_empty_and_raises_if_still_empty(
        self, mock_client_cls: MagicMock
    ) -> None:
        """
        Verify empty Ollama `think=True` responses automatically retry with `think=False`,
        and persistent empty responses raise a descriptive RuntimeError.
        """
        mock_client = MagicMock()
        mock_client.generate.side_effect = [
            {"response": ""},
            {"response": "## Recovered Blueprint"},
        ]
        mock_client_cls.return_value = mock_client

        agent = OllamaAgent()
        with self.assertLogs("src.agents.base", level="WARNING"):
            recovered = agent.generate(
                prompt="Large prompt",
                model_name="qwen3.5:4b",
                think=True,
                keep_alive="5m",
            )
        self.assertEqual(recovered, "## Recovered Blueprint")
        self.assertEqual(mock_client.generate.call_count, 2)
        self.assertIs(mock_client.generate.call_args_list[0].kwargs["think"], True)
        self.assertIs(mock_client.generate.call_args_list[1].kwargs["think"], False)

        # Persistent empty response raises RuntimeError instead of passing "" to Stage 2
        mock_client.generate.side_effect = [
            {"response": "<think>still thinking..."},
            {"response": "   "},
        ]
        with (
            self.assertLogs("src.agents.base", level="WARNING"),
            self.assertRaises(RuntimeError),
        ):
            agent.generate(
                prompt="Too large",
                model_name="qwen3.5:4b",
                think=True,
                keep_alive=0,
            )

    @patch("src.agents.base.ollama.Client")
    def test_ollama_agent_retries_without_think_for_non_thinking_models_and_caches(
        self, mock_client_cls: MagicMock
    ) -> None:
        """Verify non-thinking Ollama models (e.g. qwen2.5-coder:7b) recover from HTTP 400."""
        mock_client = MagicMock()
        mock_client.generate.side_effect = [
            RuntimeError('"qwen2.5-coder:7b" does not support thinking (status code: 400)'),
            {"response": r"\section{Summary}OK"},
            {"response": r"\section{Summary}Second"},
        ]
        mock_client_cls.return_value = mock_client

        agent = OllamaAgent()
        first = agent.generate(
            prompt="Write body",
            model_name="qwen2.5-coder:7b",
            think=False,
            keep_alive=0,
        )
        self.assertEqual(first, r"\section{Summary}OK")
        self.assertIn("think", mock_client.generate.call_args_list[0].kwargs)
        self.assertNotIn("think", mock_client.generate.call_args_list[1].kwargs)

        # Cached as non-thinking: subsequent call skips `think` immediately
        second = agent.generate(
            prompt="Write again",
            model_name="qwen2.5-coder:7b",
            think=False,
            keep_alive=0,
        )
        self.assertEqual(second, r"\section{Summary}Second")
        self.assertNotIn("think", mock_client.generate.call_args_list[2].kwargs)

    def test_gemini_agent_free_tier_key_and_model_aware_thinking_config(self) -> None:
        """Verify Free Tier key resolution and Gemini 2.5 vs 3/4 thinking configs."""
        with patch.object(Config, "GEMINI_FREE_API_KEY", ""):
            with self.assertRaises(ValueError) as ctx:
                GeminiAgent(tier="free")
            self.assertIn("Free Tier is not set up", str(ctx.exception))

        with (
            patch.object(Config, "GEMINI_FREE_API_KEY", "free-project-key"),
            patch("src.agents.base.genai.Client") as mock_genai_cls,
        ):
            mock_client = MagicMock()
            mock_client.models.generate_content.return_value = SimpleNamespace(
                text="Free output",
                candidates=[],
            )
            mock_genai_cls.return_value = mock_client

            free_agent = AgentFactory.create_agent("gemini", gemini_tier="free")
            self.assertIsInstance(free_agent, GeminiAgent)
            self.assertEqual(mock_genai_cls.call_args.kwargs["api_key"], "free-project-key")

            free_agent.generate("Reason", "gemini-2.5-flash", think=True)
            cfg_25_hi = mock_client.models.generate_content.call_args.kwargs["config"]
            self.assertEqual(cfg_25_hi.thinking_config.thinking_budget, -1)

            free_agent.generate("Code", "gemini-2.5-flash", think=False)
            cfg_25_lo = mock_client.models.generate_content.call_args.kwargs["config"]
            self.assertEqual(cfg_25_lo.thinking_config.thinking_budget, 0)

            free_agent.generate("Legacy", "gemini-2.0-flash", think=True)
            cfg_20 = mock_client.models.generate_content.call_args.kwargs["config"]
            self.assertIsNone(cfg_20)

            free_agent.generate("Modern", "gemini-helium", think=True)
            cfg_4_hi = mock_client.models.generate_content.call_args.kwargs["config"]
            self.assertEqual(
                cfg_4_hi.thinking_config.thinking_level,
                genai_types.ThinkingLevel.HIGH,
            )
            # Gemini Helium refuses a thinking budget with HTTP 400.
            self.assertIsNone(cfg_4_hi.thinking_config.thinking_budget)
            for level in ("minimal", "low", "medium", "high"):
                free_agent.generate("Level", "gemini-helium", thinking_level=level)
                cfg = mock_client.models.generate_content.call_args.kwargs["config"]
                self.assertEqual(cfg.thinking_config.thinking_level.value, level.upper())
                self.assertIsNone(cfg.thinking_config.thinking_budget)

            free_reasoner = ReasonerAgent(provider="gemini", gemini_tier="free")
            self.assertEqual(
                free_reasoner.model_name, Config.GEMINI_FREE_REASONER_MODEL
            )
            free_coder = CoderAgent(provider="gemini", gemini_tier="free")
            self.assertEqual(free_coder.model_name, Config.GEMINI_FREE_CODER_MODEL)

    def test_cloud_defaults_use_gemini_helium(self) -> None:
        """The Cloud default is Gemini Helium, which replaced Gemini 4 Hydrogen."""
        config_source = (
            Path(__file__).resolve().parents[1] / "src" / "config.py"
        ).read_text(encoding="utf-8")
        for stage in ("REASONER", "CODER", "RESEARCH"):
            self.assertIn(
                f'os.getenv("GEMINI_{stage}_MODEL", "gemini-helium")', config_source
            )
        health_fields = HealthResponse.model_json_schema()["properties"]
        self.assertEqual(health_fields["gemini_model"]["default"], "gemini-helium")
        self.assertNotIn("hydrogen", config_source)

    def test_gemini_agent_rejects_missing_api_key(self) -> None:
        """Verify GeminiAgent raises a descriptive ValueError when key is empty."""
        with self.assertRaises(ValueError):
            GeminiAgent(api_key="   ")

    @patch("src.agents.base.genai.Client")
    def test_gemini_agent_maps_thinking_levels_and_multimodal_images(
        self, mock_genai_client_cls: MagicMock
    ) -> None:
        """Verify GeminiAgent configures ThinkingLevel and MIME-typed image parts."""
        mock_client = MagicMock()
        mock_client.models.generate_content.return_value = SimpleNamespace(
            text="Structured Gemini output",
            candidates=[],
        )
        mock_genai_client_cls.return_value = mock_client

        agent = GeminiAgent(api_key="test-key")
        png_bytes = b"\x89PNG\r\n\x1a\n" + b"\x00" * 16
        jpeg_b64 = "data:image/jpeg;base64," + base64.b64encode(
            b"\xff\xd8\xff\xe0" + b"\x00" * 8
        ).decode("ascii")

        output = agent.generate(
            prompt="Extract posting",
            model_name="gemini-helium",
            think=True,
            images=[png_bytes, jpeg_b64],
        )

        self.assertEqual(output, "Structured Gemini output")
        call_kwargs = mock_client.models.generate_content.call_args.kwargs
        self.assertEqual(call_kwargs["model"], "gemini-helium")
        self.assertEqual(
            call_kwargs["config"].thinking_config.thinking_level,
            genai_types.ThinkingLevel.HIGH,
        )
        parts = call_kwargs["contents"].parts
        self.assertEqual(len(parts), 3)
        self.assertEqual(parts[0].text, "Extract posting")
        self.assertEqual(parts[1].inline_data.mime_type, "image/png")
        self.assertEqual(parts[2].inline_data.mime_type, "image/jpeg")

        # Verify think=False maps to ThinkingLevel.LOW
        agent.generate(
            prompt="Write LaTeX",
            model_name="gemini-helium",
            think=False,
        )
        low_kwargs = mock_client.models.generate_content.call_args.kwargs
        self.assertEqual(
            low_kwargs["config"].thinking_config.thinking_level,
            genai_types.ThinkingLevel.LOW,
        )

    @patch("src.agents.base.genai.Client")
    def test_gemini_agent_generate_with_search_extracts_grounding_urls(
        self, mock_genai_client_cls: MagicMock
    ) -> None:
        """Verify Google Search grounding attaches tool and deduplicates citation URLs."""
        mock_client = MagicMock()
        mock_response = SimpleNamespace(
            text='{"company_type": "startup"}',
            candidates=[
                SimpleNamespace(
                    grounding_metadata=SimpleNamespace(
                        grounding_chunks=[
                            SimpleNamespace(
                                web=SimpleNamespace(uri="https://mistral.ai/about")
                            ),
                            SimpleNamespace(
                                web=SimpleNamespace(uri="https://mistral.ai/about")
                            ),
                            SimpleNamespace(
                                web=SimpleNamespace(
                                    uri="https://en.wikipedia.org/wiki/Mistral_AI"
                                )
                            ),
                            SimpleNamespace(web=None),
                        ]
                    )
                )
            ],
        )
        mock_client.models.generate_content.return_value = mock_response
        mock_genai_client_cls.return_value = mock_client

        agent = GeminiAgent(api_key="test-key")
        text, urls = agent.generate_with_search(
            prompt="Research Mistral AI",
            model_name="gemini-helium",
            think=False,
        )

        self.assertEqual(text, '{"company_type": "startup"}')
        self.assertEqual(
            urls,
            (
                "https://mistral.ai/about",
                "https://en.wikipedia.org/wiki/Mistral_AI",
            ),
        )
        call_kwargs = mock_client.models.generate_content.call_args.kwargs
        self.assertEqual(len(call_kwargs["config"].tools), 1)
        self.assertIsNotNone(call_kwargs["config"].tools[0].google_search)

    @patch("src.agents.base.genai.Client")
    @patch("src.agents.base.ollama.Client")
    def test_agent_factory_creates_gemini_and_ollama_and_rejects_unknown(
        self,
        _mock_ollama_client: MagicMock,
        _mock_genai_client: MagicMock,
    ) -> None:
        """Verify AgentFactory instantiates both providers and rejects invalid names."""
        with patch.object(Config, "GEMINI_API_KEY", "test-key"):
            self.assertIsInstance(AgentFactory.create_agent("gemini"), GeminiAgent)
        self.assertIsInstance(AgentFactory.create_agent("ollama"), OllamaAgent)
        with self.assertRaises(ValueError):
            AgentFactory.create_agent("unknown-provider")

    @patch("src.agents.reasoner.AgentFactory.create_agent")
    def test_reasoner_agent_forwards_language_think_and_keep_alive(
        self, mock_factory: MagicMock
    ) -> None:
        """Verify ReasonerAgent resolves provider model and passes prompt arguments."""
        mock_llm = MagicMock()
        mock_llm.generate.return_value = "Blueprint"
        mock_factory.return_value = mock_llm

        agent = ReasonerAgent(model_name="qwen3.5:4b", think=True, provider="ollama")
        output = agent.analyze_and_filter(
            job_description="Embedded Linux Engineer",
            professional_data={"name": "Ada"},
            strategy="targeted_resume",
            document_type="resume",
            target_language="fr",
            keep_alive="5m",
        )

        self.assertEqual(output, "Blueprint")
        mock_factory.assert_called_once_with("ollama")
        call_kwargs = mock_llm.generate.call_args.kwargs
        self.assertEqual(call_kwargs["model_name"], "qwen3.5:4b")
        self.assertIs(call_kwargs["think"], True)
        self.assertEqual(call_kwargs["keep_alive"], "5m")
        self.assertIn("Target Language: French (fr)", call_kwargs["prompt"])

        gemini_reasoner = ReasonerAgent(provider="gemini")
        self.assertEqual(gemini_reasoner.model_name, Config.GEMINI_REASONER_MODEL)

    @patch("src.agents.coder.AgentFactory.create_agent")
    def test_coder_agent_forwards_language_think_and_keep_alive(
        self, mock_factory: MagicMock
    ) -> None:
        """Verify CoderAgent passes target_language, think=False, and keep_alive=0."""
        mock_llm = MagicMock()
        mock_llm.generate.return_value = r"\documentclass{article}"
        mock_factory.return_value = mock_llm

        agent = CoderAgent(model_name="qwen3.5:4b", think=False, provider="ollama")
        output = agent.generate_latex(
            filtered_content="Blueprint",
            document_type="resume",
            strategy="targeted_resume",
            target_language="pt-br",
            keep_alive=0,
        )

        self.assertEqual(output, r"\documentclass{article}")
        mock_factory.assert_called_once_with("ollama")
        call_kwargs = mock_llm.generate.call_args.kwargs
        self.assertEqual(call_kwargs["model_name"], "qwen3.5:4b")
        self.assertIs(call_kwargs["think"], False)
        self.assertEqual(call_kwargs["keep_alive"], 0)
        self.assertIn(
            "Target Language: Brazilian Portuguese (pt-br)", call_kwargs["prompt"]
        )

        gemini_coder = CoderAgent(provider="gemini")
        self.assertEqual(gemini_coder.model_name, Config.GEMINI_CODER_MODEL)

    @patch("src.agents.coder.AgentFactory.create_agent")
    def test_coder_agent_fix_latex_forwards_feedback_and_think(
        self, mock_factory: MagicMock
    ) -> None:
        """Verify CoderAgent.fix_latex sends compiler feedback and page count."""
        mock_llm = MagicMock()
        mock_llm.generate.return_value = (
            r"\documentclass{article}\begin{document}Fixed\end{document}"
        )
        mock_factory.return_value = mock_llm

        agent = CoderAgent(model_name="qwen3.5:4b", think=False, provider="ollama")
        repaired = agent.fix_latex(
            broken_latex=r"\documentclass{article}\begin{document}\oops\end{document}",
            error_feedback="Line 1: Undefined control sequence \\oops",
            strategy="targeted_resume",
            target_language="fr",
            page_count=2,
            keep_alive=0,
        )

        self.assertIn("Fixed", repaired)
        call_kwargs = mock_llm.generate.call_args.kwargs
        self.assertEqual(call_kwargs["model_name"], "qwen3.5:4b")
        self.assertIs(call_kwargs["think"], False)
        self.assertEqual(call_kwargs["keep_alive"], 0)
        self.assertIn("French (fr)", call_kwargs["prompt"])
        self.assertIn("Current Compiled Page Count: 2", call_kwargs["prompt"])
        self.assertIn("Undefined control sequence", call_kwargs["prompt"])

    @patch("src.main.GitHubDeployClient")
    @patch("src.main.CloudinaryClient")
    @patch("src.main.PDFCompiler")
    @patch("src.main.CoderAgent")
    @patch("src.main.ReasonerAgent")
    @patch("src.main.DatabaseClient")
    def test_main_keeps_shared_model_warm_between_stages(
        self,
        mock_db_cls: MagicMock,
        mock_reasoner_cls: MagicMock,
        mock_coder_cls: MagicMock,
        mock_compiler_cls: MagicMock,
        mock_cloudinary_cls: MagicMock,
        mock_github_cls: MagicMock,
    ) -> None:
        """Verify Stage 1 keeps Ollama weights warm when Reasoner and Coder share a model."""
        mock_cloudinary = MagicMock()
        mock_cloudinary.is_configured.return_value = False
        mock_cloudinary_cls.return_value = mock_cloudinary

        mock_github = MagicMock()
        mock_github.is_configured.return_value = False
        mock_github_cls.return_value = mock_github

        mock_db = MagicMock()
        mock_db.get_professional_data.return_value = {
            "_id": "prof-1",
            "name": "Ada",
            "location": {"en": "Paris Area, France", "fr": "Région parisienne, France"},
        }
        mock_db.save_resume.return_value = "resume-1"
        mock_db_cls.return_value = mock_db

        mock_reasoner = MagicMock()
        mock_reasoner.model_name = "qwen3.5:4b"
        mock_reasoner.analyze_and_filter.return_value = "Blueprint"
        mock_reasoner_cls.return_value = mock_reasoner

        mock_coder = MagicMock()
        mock_coder.model_name = "qwen3.5:4b"
        mock_coder.generate_latex.return_value = r"\documentclass{article}"
        mock_coder_cls.return_value = mock_coder

        mock_compiler = MagicMock()
        mock_compiler.compile_detailed.return_value = CompileResult(
            success=True,
            pdf_path="output/resumes/fr/doc.pdf",
            tex_path="output/resumes/fr/doc.tex",
            sanitized_latex=r"\documentclass{article}",
            log_output="",
            diagnostics=(),
            page_count=1,
            page_overflow=False,
        )
        mock_compiler_cls.return_value = mock_compiler

        with tempfile.TemporaryDirectory() as tmp_dir:
            jd_path = Path(tmp_dir) / "jd.txt"
            jd_path.write_text("Seeking Embedded Linux Engineer (C/C++).", encoding="utf-8")
            with patch(
                "sys.argv",
                [
                    "main.py",
                    "resume",
                    "fr",
                    "--strategy",
                    "master_cv",
                    "--provider",
                    "ollama",
                    "--jd-file",
                    str(jd_path),
                ],
            ):
                run_cli_main()

        reasoner_kwargs = mock_reasoner.analyze_and_filter.call_args.kwargs
        self.assertEqual(reasoner_kwargs["target_language"], "fr")
        self.assertEqual(reasoner_kwargs["keep_alive"], Config.OLLAMA_KEEP_ALIVE)
        self.assertIn(
            "Seeking Embedded Linux Engineer (C/C++).",
            reasoner_kwargs["job_description"],
        )

        coder_kwargs = mock_coder.generate_latex.call_args.kwargs
        self.assertEqual(coder_kwargs["target_language"], "fr")
        self.assertEqual(coder_kwargs["keep_alive"], 0)

        saved_doc = mock_db.save_resume.call_args.args[0]
        self.assertEqual(
            saved_doc["finalOutput"]["rawLatexCode"], r"\documentclass{article}"
        )
        self.assertEqual(saved_doc["finalOutput"]["latexPromptContext"], "Blueprint")

    @patch("src.main.GitHubDeployClient")
    @patch("src.main.CloudinaryClient")
    @patch("src.main.PDFCompiler")
    @patch("src.main.CoderAgent")
    @patch("src.main.ReasonerAgent")
    @patch("src.main.DatabaseClient")
    def test_main_shields_and_restores_pii_for_gemini_provider(
        self,
        mock_db_cls: MagicMock,
        mock_reasoner_cls: MagicMock,
        mock_coder_cls: MagicMock,
        mock_compiler_cls: MagicMock,
        mock_cloudinary_cls: MagicMock,
        mock_github_cls: MagicMock,
    ) -> None:
        """Verify CLI masks PII before Gemini calls and restores it before compile/save."""
        mock_cloudinary = MagicMock()
        mock_cloudinary.is_configured.return_value = False
        mock_cloudinary_cls.return_value = mock_cloudinary

        mock_github = MagicMock()
        mock_github.is_configured.return_value = False
        mock_github_cls.return_value = mock_github

        mock_db = MagicMock()
        mock_db.get_professional_data.return_value = {
            "_id": "prof-1",
            "name": "Ada",
            "contact": {
                "phone": "+33 6 12 34 56 78",
                "email": "contact@ada.example",
            },
            "education": [degree_under_way()],
        }
        mock_db.save_resume.return_value = "resume-gemini-1"
        mock_db_cls.return_value = mock_db

        mock_reasoner = MagicMock()
        mock_reasoner.model_name = "gemini-helium"
        mock_reasoner.analyze_and_filter.return_value = choice_answer(
            {"edu-1": f"Write to {EMAIL_PLACEHOLDER}."}, "Studies engineering."
        )
        mock_reasoner_cls.return_value = mock_reasoner

        mock_coder = MagicMock()
        mock_coder.model_name = "gemini-helium"
        mock_coder.generate_latex.return_value = (
            f"\\documentclass{{article}}\\begin{{document}}"
            f"{PHONE_PLACEHOLDER} / {EMAIL_PLACEHOLDER}\\end{{document}}"
        )
        mock_coder_cls.return_value = mock_coder

        mock_compiler = MagicMock()
        mock_compiler.compile_detailed.side_effect = lambda tex, **_kw: CompileResult(
            success=True,
            pdf_path="output/resumes/en/doc.pdf",
            tex_path="output/resumes/en/doc.tex",
            sanitized_latex=tex,
            log_output="",
            diagnostics=(),
            page_count=1,
            page_overflow=False,
        )
        mock_compiler_cls.return_value = mock_compiler

        with patch(
            "sys.argv",
            ["main.py", "resume", "en", "--provider", "gemini"],
        ):
            run_cli_main()

        sent_prof = mock_reasoner.analyze_and_filter.call_args.kwargs[
            "professional_data"
        ]
        self.assertEqual(sent_prof["contact"]["phone"], PHONE_PLACEHOLDER)
        self.assertEqual(sent_prof["contact"]["email"], EMAIL_PLACEHOLDER)

        compiled_tex = mock_compiler.compile_detailed.call_args.args[0]
        self.assertIn("+33 6 12 34 56 78", compiled_tex)
        self.assertIn("contact@ada.example", compiled_tex)
        self.assertNotIn(PHONE_PLACEHOLDER, compiled_tex)

        saved_doc = mock_db.save_resume.call_args.args[0]
        plan = saved_doc["finalOutput"]["latexPromptContext"]
        self.assertIn("contact@ada.example", plan)
        self.assertNotIn(EMAIL_PLACEHOLDER, plan)

    @patch("src.agents.base.genai.Client")
    def test_cloud_gemini_cost_optimizations_thinking_levels_and_compact_prompts(
        self, mock_genai_cls: MagicMock
    ) -> None:
        """Verify Cloud Gemini applies compact prompts, scaffolds, and thinking depth."""
        mock_client = MagicMock()
        mock_client.models.generate_content.return_value = SimpleNamespace(
            text="Compact output",
            candidates=[SimpleNamespace(grounding_metadata=None)],
        )
        mock_genai_cls.return_value = mock_client

        # Strategy-aware thinking depth resolution
        self.assertEqual(Config.get_reasoner_thinking_level("master_cv"), "low")
        self.assertEqual(
            Config.get_reasoner_thinking_level("generalist_online_resume"), "medium"
        )
        with patch.object(Config, "GEMINI_REASONER_THINKING_LEVEL", "invalid"):
            self.assertEqual(
                Config.get_reasoner_thinking_level("targeted_resume"), "high"
            )
        with self.assertRaises(ValueError):
            Config.resolve_gemini_tier("enterprise")
        self.assertFalse(Config.get_stage_think("gemini", "research"))

        # Explicit thinking_level mapping on Gemini 2.5 and Gemini 3.5/4 + WebP/fallback MIME
        agent = GeminiAgent(api_key="paid-key")
        webp_bytes = b"RIFF\x00\x00\x00\x00WEBP" + b"\x00" * 8
        unknown_bytes = b"\x00\x01\x02\x03"
        agent.generate(
            "Check",
            "gemini-3.5-flash-lite",
            think=True,
            thinking_level="medium",
            images=[webp_bytes, unknown_bytes],
        )
        cfg_35 = mock_client.models.generate_content.call_args.kwargs["config"]
        self.assertEqual(
            cfg_35.thinking_config.thinking_level,
            genai_types.ThinkingLevel.MEDIUM,
        )
        parts = mock_client.models.generate_content.call_args.kwargs["contents"].parts
        self.assertEqual(parts[1].inline_data.mime_type, "image/webp")
        self.assertEqual(parts[2].inline_data.mime_type, "image/png")

        agent.generate(
            "Check 2.5",
            "gemini-2.5-flash",
            think=True,
            thinking_level="low",
        )
        cfg_25 = mock_client.models.generate_content.call_args.kwargs["config"]
        self.assertEqual(cfg_25.thinking_config.thinking_budget, 1024)

        agent.generate("No think", "gemini-3.5-flash-lite", think=None)
        self.assertIsNone(
            mock_client.models.generate_content.call_args.kwargs["config"]
        )

        # Error re-raising for generate and generate_with_search
        mock_client.models.generate_content.side_effect = RuntimeError("quota hit")
        with self.assertRaises(RuntimeError):
            agent.generate("Fail", "gemini-helium")
        with self.assertRaises(RuntimeError):
            agent.generate_with_search("Fail search", "gemini-helium")

    @patch("src.agents.base.AgentFactory.create_agent")
    def test_cloud_reasoner_and_coder_toggle_compact_vs_legacy_prompts(
        self,
        mock_factory: MagicMock,
    ) -> None:
        """Verify COMPACT_CLOUD_PROMPTS toggles Cloud Stage 1, Stage 2, and repair prompts."""
        mock_llm = MagicMock()
        mock_llm.generate.return_value = r"\section{Summary}OK"
        mock_factory.return_value = mock_llm

        with patch.object(Config, "COMPACT_CLOUD_PROMPTS", True):
            reasoner = ReasonerAgent(provider="gemini")
            reasoner.analyze_and_filter("JD", {"name": "Ada"}, strategy="master_cv")
            r_compact = mock_llm.generate.call_args.kwargs
            self.assertEqual(r_compact["thinking_level"], "low")
            self.assertIn("Linguistic & Stylistic Mastery", r_compact["prompt"])

            coder = CoderAgent(provider="gemini")
            coder.generate_latex(
                "BP", strategy="targeted_resume", use_local_scaffold=True
            )
            c_compact = mock_llm.generate.call_args.kwargs["prompt"]
            self.assertIn("SCAFFOLD ACTIVE", c_compact)
            self.assertIn("Linguistic & Stylistic Mastery", c_compact)

            coder.fix_latex("TEX", "ERR", strategy="targeted_resume")
            f_compact = mock_llm.generate.call_args.kwargs["prompt"]

        with patch.object(Config, "COMPACT_CLOUD_PROMPTS", False):
            reasoner = ReasonerAgent(provider="gemini", think=False)
            reasoner.analyze_and_filter("JD", {"name": "Ada"}, strategy="master_cv")
            r_legacy = mock_llm.generate.call_args.kwargs
            self.assertIsNone(r_legacy["thinking_level"])
            self.assertGreater(len(r_legacy["prompt"]), len(r_compact["prompt"]) * 3)

            coder = CoderAgent(provider="gemini")
            coder.generate_latex(
                "BP", strategy="targeted_resume", use_local_scaffold=False
            )
            c_legacy = mock_llm.generate.call_args.kwargs["prompt"]
            self.assertGreater(len(c_legacy), len(c_compact) * 3)

            coder.fix_latex("TEX", "ERR", strategy="targeted_resume")
            f_legacy = mock_llm.generate.call_args.kwargs["prompt"]
            self.assertGreater(len(f_legacy), len(f_compact) * 3)

    @patch("src.agents.base.ollama.Client")
    def test_ollama_agent_warns_near_ctx_limit_and_forwards_images(
        self, mock_client_cls: MagicMock
    ) -> None:
        """Verify OllamaAgent logs a near-context warning and passes multimodal images."""
        mock_client = MagicMock()
        mock_client.generate.return_value = {"response": "Extracted"}
        mock_client_cls.return_value = mock_client

        agent = OllamaAgent()
        huge_prompt = "x" * 240
        with (
            patch.object(Config, "OLLAMA_NUM_CTX", 80),
            self.assertLogs("src.agents.base", level="WARNING") as logs,
        ):
            out = agent.generate(
                huge_prompt, "qwen3.5:4b", think=False, images=[b"img-bytes"]
            )
        self.assertEqual(out, "Extracted")
        self.assertTrue(any("approaches the context window" in msg for msg in logs.output))
        self.assertEqual(
            mock_client.generate.call_args.kwargs["images"], [b"img-bytes"]
        )

    @patch("src.main.GitHubDeployClient")
    @patch("src.main.CloudinaryClient")
    @patch("src.main.PDFCompiler")
    @patch("src.main.CoderAgent")
    @patch("src.main.ReasonerAgent")
    @patch("src.main.DatabaseClient")
    def test_main_cli_cover_letter_deploy_overflow_and_error_exits(
        self,
        mock_db_cls: MagicMock,
        mock_reasoner_cls: MagicMock,
        mock_coder_cls: MagicMock,
        mock_compiler_cls: MagicMock,
        mock_cloudinary_cls: MagicMock,
        mock_github_cls: MagicMock,
    ) -> None:
        """Verify CLI handles missing DB record, publish, overflow, and cover letters."""
        mock_cloudinary = MagicMock()
        mock_cloudinary.is_configured.return_value = True
        mock_cloudinary.upload_document.return_value = SimpleNamespace(
            secure_url="https://res.cloudinary.com/demo/raw/upload/doc.pdf"
        )
        mock_cloudinary_cls.return_value = mock_cloudinary

        mock_github = MagicMock()
        mock_github.is_configured.return_value = True
        mock_github.trigger_portfolio_deploy.return_value = True
        mock_github_cls.return_value = mock_github

        mock_db = MagicMock()
        mock_db.get_professional_data.return_value = None
        mock_db_cls.return_value = mock_db

        # 1. Missing professional data, or a profile with nothing in it, exits with status 1
        for profile in (None, {"_id": "prof-1", "name": "Ada"}):
            mock_db.get_professional_data.return_value = profile
            with (
                patch("sys.argv", ["main.py", "resume", "en"]),
                self.assertRaises(SystemExit) as ctx_exit,
            ):
                run_cli_main()
            self.assertEqual(ctx_exit.exception.code, 1)

        # 2. Generalist resume with Cloudinary + GitHub deploy + page_overflow + profile photo
        mock_db.get_professional_data.return_value = {
            "_id": "prof-1",
            "name": "Ada",
            "education": [degree_under_way()],
        }
        mock_db.save_resume.return_value = "res-1"
        mock_db.save_cover_letter.return_value = "cl-1"
        mock_reasoner = MagicMock(model_name="gemini-3.5-flash-lite")
        mock_reasoner.analyze_and_filter.return_value = choice_answer({"edu-1": ""}, "")
        mock_reasoner_cls.return_value = mock_reasoner
        mock_coder = MagicMock(model_name="gemini-3.5-flash-lite")
        mock_coder.generate_latex.return_value = r"\section{Summary}Hi"
        mock_coder_cls.return_value = mock_coder
        mock_compiler = MagicMock()
        mock_compiler.compile_detailed.return_value = CompileResult(
            success=True,
            pdf_path="output/doc.pdf",
            tex_path="output/doc.tex",
            sanitized_latex=r"\documentclass{article}\begin{document}Hi\end{document}",
            log_output="",
            diagnostics=(),
            page_count=2,
            page_overflow=True,
        )
        mock_compiler_cls.return_value = mock_compiler

        with patch(
            "sys.argv",
            [
                "main.py",
                "resume",
                "en",
                "--strategy",
                "generalist_online_resume",
                "--profile-photo",
                "ProfilePhoto_light.jpg",
                "--provider",
                "gemini",
                "--gemini-tier",
                "free",
            ],
        ):
            run_cli_main()
        mock_cloudinary.upload_document.assert_called_once()
        self.assertEqual(
            mock_cloudinary.upload_document.call_args.kwargs["public_filename"],
            "generalist-online-resume_en_resume.pdf",
        )
        mock_github.trigger_portfolio_deploy.assert_called_once()

        # 3. Cover letter save branch & compile failure branch
        with patch("sys.argv", ["main.py", "cover_letter", "en", "--provider", "ollama"]):
            run_cli_main()
        mock_db.save_cover_letter.assert_called_once()
        self.assertIsNone(mock_cloudinary.upload_document.call_args.kwargs["public_filename"])

        mock_compiler.compile_detailed.return_value = CompileResult(
            success=False,
            pdf_path="",
            tex_path="output/doc.tex",
            sanitized_latex="",
            log_output="err",
            diagnostics=(),
            page_count=None,
            page_overflow=False,
        )
        with (
            patch.object(Config, "USE_LATEX_SCAFFOLD", False),
            patch("sys.argv", ["main.py", "resume", "en", "--provider", "gemini"]),
        ):
            run_cli_main()

    @patch("src.agents.base.AgentFactory.create_agent")
    def test_free_tier_anglo_guardrails_isolated_from_paid_agents(
        self,
        mock_factory: MagicMock,
    ) -> None:
        """Verify a Free Tier Coder gets the Anglo-Saxon floor while a paid one does not."""
        mock_llm = MagicMock()
        mock_llm.generate.return_value = "Output"
        mock_factory.return_value = mock_llm

        paid_coder = CoderAgent(provider="gemini", gemini_tier="paid")
        paid_coder.generate_latex(
            "Blueprint", cultural_standard="anglo_saxon", use_local_scaffold=True
        )
        self.assertNotIn(
            "FREE-TIER ANGLO-SAXON RENDERING FLOOR",
            mock_llm.generate.call_args.kwargs["prompt"],
        )

        free_coder = CoderAgent(provider="gemini", gemini_tier="free")
        free_coder.generate_latex(
            "Blueprint", cultural_standard="anglo_saxon", use_local_scaffold=True
        )
        self.assertIn(
            "FREE-TIER ANGLO-SAXON RENDERING FLOOR",
            mock_llm.generate.call_args.kwargs["prompt"],
        )


if __name__ == "__main__":
    unittest.main()
