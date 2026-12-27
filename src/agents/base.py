"""
Base Agent Module supporting hybrid Cloud (Gemini) and Local (Ollama) LLM providers.
"""

import base64
import logging
import re
from abc import ABC, abstractmethod
from collections.abc import Sequence
from typing import Any

import ollama
from google import genai
from google.genai import types as genai_types

from src.config import Config, GeminiTierName, StageName
from src.utils.running_work import raise_if_stopped

logger = logging.getLogger(__name__)

_THINK_BLOCK_RE = re.compile(r"<think>.*?</think>", re.IGNORECASE | re.DOTALL)
_UNCLOSED_THINK_RE = re.compile(r"<think>.*$", re.IGNORECASE | re.DOTALL)


def strip_thinking_blocks(text: str) -> str:
    """Remove complete or truncated `<think>` reasoning blocks from model output."""
    cleaned = _THINK_BLOCK_RE.sub("", text)
    return _UNCLOSED_THINK_RE.sub("", cleaned).strip()


def _is_unsupported_thinking_error(exc: Exception) -> bool:
    """Return True when Ollama rejects the `think` flag for a non-thinking model."""
    lowered = str(exc).lower()
    return any(
        marker in lowered
        for marker in ("does not support thinking", "thinking is not supported")
    )


def _detect_image_mime_type(raw_bytes: bytes) -> str:
    """Detect PNG, JPEG, or WebP MIME type from image header magic bytes."""
    if raw_bytes.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if raw_bytes.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if len(raw_bytes) >= 12 and raw_bytes[:4] == b"RIFF" and raw_bytes[8:12] == b"WEBP":
        return "image/webp"
    return "image/png"


def _coerce_image_bytes(image: str | bytes) -> bytes:
    """Convert raw bytes or base64/data-URL strings into raw image bytes."""
    if isinstance(image, bytes):
        return image
    payload = image.strip()
    if payload.lower().startswith("data:") and "," in payload:
        payload = payload.split(",", 1)[1]
    return base64.b64decode(payload, validate=False)


def _extract_grounding_urls(response: genai_types.GenerateContentResponse) -> tuple[str, ...]:
    """Extract deduplicated web grounding URLs from a Gemini API response."""
    urls: list[str] = []
    seen: set[str] = set()
    candidates = response.candidates or []
    for candidate in candidates:
        metadata = candidate.grounding_metadata
        if not metadata or not metadata.grounding_chunks:
            continue
        for chunk in metadata.grounding_chunks:
            web = chunk.web
            uri = web.uri.strip() if web and web.uri else ""
            if uri.startswith(("https://", "http://")) and uri not in seen:
                seen.add(uri)
                urls.append(uri)
    return tuple(urls)


class BaseAgent(ABC):
    """
    Abstract base class for LLM interactions.
    Ensures switching between Cloud Gemini and Local Ollama stays uniform.
    """

    @abstractmethod
    def generate(
        self,
        prompt: str,
        model_name: str,
        *,
        think: bool | None = None,
        thinking_level: str | None = None,
        keep_alive: float | str | None = 0,
        images: Sequence[str | bytes] | None = None,
        json_answer: bool = False,
    ) -> str:
        """Generate response from the model. `json_answer`: hold it to one JSON value."""


class OllamaAgent(BaseAgent):
    """
    Agent implementation for local Ollama models with CPU thread & KV-cache bounds.
    """

    def __init__(self) -> None:
        self.client = ollama.Client(
            host=Config.OLLAMA_HOST, timeout=Config.OLLAMA_TIMEOUT
        )
        self._non_thinking_models: set[str] = set()

    def _invoke_generate(
        self, kwargs: dict[str, Any], model_name: str
    ) -> Any:
        raise_if_stopped()
        try:
            return self.client.generate(**kwargs)
        except Exception as exc:
            if "think" in kwargs and _is_unsupported_thinking_error(exc):
                self._non_thinking_models.add(model_name.strip().lower())
                logger.info(
                    "Ollama model '%s' does not support the `think` parameter; "
                    "retrying without `think`.",
                    model_name,
                )
                fallback_kwargs = {
                    key: val for key, val in kwargs.items() if key != "think"
                }
                return self.client.generate(**fallback_kwargs)
            raise

    def generate(
        self,
        prompt: str,
        model_name: str,
        *,
        think: bool | None = None,
        thinking_level: str | None = None,
        keep_alive: float | str | None = 0,
        images: Sequence[str | bytes] | None = None,
        json_answer: bool = False,
    ) -> str:
        """Generate response from the local Ollama model."""
        _ = thinking_level  # Cloud Gemini granularity; Ollama uses boolean `think`.
        try:
            estimated_tokens = len(prompt) // 3
            if estimated_tokens >= int(Config.OLLAMA_NUM_CTX * 0.85):
                logger.warning(
                    "Estimated prompt size (~%d tokens) approaches the context window (%d) "
                    "for local model '%s'; output may be constrained.",
                    estimated_tokens,
                    Config.OLLAMA_NUM_CTX,
                    model_name,
                )

            normalized_model = model_name.strip().lower()
            kwargs: dict[str, Any] = {
                "model": model_name,
                "prompt": prompt,
                "keep_alive": keep_alive,
                "options": {
                    "num_ctx": Config.OLLAMA_NUM_CTX,
                    "num_thread": Config.OLLAMA_NUM_THREADS,
                },
            }
            if think is not None and normalized_model not in self._non_thinking_models:
                kwargs["think"] = think
            if images:
                kwargs["images"] = list(images)
            # A model that thinks aloud first could not write its thoughts as JSON.
            if json_answer and not think:
                kwargs["format"] = "json"

            response = self._invoke_generate(kwargs, model_name)
            cleaned = strip_thinking_blocks(str(response["response"] or ""))
            if all(
                (
                    not cleaned,
                    think is True,
                    normalized_model not in self._non_thinking_models,
                )
            ):
                logger.warning(
                    "Ollama model '%s' returned empty output with thinking ON "
                    "(likely exhausted num_ctx=%d); retrying once with thinking OFF.",
                    model_name,
                    Config.OLLAMA_NUM_CTX,
                )
                print(
                    f"⚠️ {model_name} produced empty output with thinking ON; "
                    "retrying with thinking OFF..."
                )
                retry_kwargs = {**kwargs, "think": False}
                retry_response = self._invoke_generate(retry_kwargs, model_name)
                cleaned = strip_thinking_blocks(
                    str(retry_response["response"] or "")
                )

            if not cleaned:
                raise RuntimeError(
                    f"Ollama model '{model_name}' returned empty output. "
                    f"Shorten the prompt or increase the model's context window "
                    f"(currently {Config.OLLAMA_NUM_CTX})."
                )
            return cleaned
        except Exception as exc:
            print(f"❌ OllamaAgent Error: {exc}")
            raise


class GeminiAgent(BaseAgent):
    """
    Agent implementation for the Google Gemini Developer API (`google-genai`).

    Supports Paid Tier and opt-in Free Tier API keys, model-aware thinking
    configuration (`thinking_level` for Gemini 3/4, `thinking_budget` for
    Gemini 2.5), native multimodal image parts, and Google Search grounding.
    """

    def __init__(
        self,
        api_key: str | None = None,
        *,
        tier: str | None = None,
    ) -> None:
        self.tier = Config.resolve_gemini_tier(tier)
        resolved_key = (
            api_key
            if api_key is not None
            else Config.get_gemini_api_key(self.tier)
        ).strip()
        if not resolved_key:
            if self.tier == "free":
                raise ValueError(
                    "The Gemini Free Tier is not set up. Follow the setup steps in the "
                    "README, or switch to Local Mode."
                )
            raise ValueError(
                "Cloud Mode is not set up: the Gemini API key is missing. Follow the "
                "setup steps in the README, or switch to Local Mode."
            )
        self.client = genai.Client(
            api_key=resolved_key,
            http_options=genai_types.HttpOptions(timeout=Config.GEMINI_TIMEOUT_MS),
        )

    @staticmethod
    def _build_thinking_config(
        think: bool | None,
        model_name: str = "",
        thinking_level: str | None = None,
    ) -> genai_types.ThinkingConfig | None:
        if think is None and thinking_level is None:
            return None
        lowered = model_name.strip().lower()
        if "gemini-2.0" in lowered or "gemini-1." in lowered:
            return None

        resolved_level = (
            thinking_level.strip().lower()
            if isinstance(thinking_level, str) and thinking_level.strip()
            else ("high" if think else "low")
        )
        if "gemini-2.5" in lowered:
            if think is False and thinking_level is None:
                return genai_types.ThinkingConfig(thinking_budget=0)
            budget_map = {
                "minimal": 0,
                "low": 1024,
                "medium": 4096,
                "high": -1,
            }
            return genai_types.ThinkingConfig(
                thinking_budget=budget_map.get(resolved_level, -1)
            )

        level_map = {
            "minimal": genai_types.ThinkingLevel.MINIMAL,
            "low": genai_types.ThinkingLevel.LOW,
            "medium": genai_types.ThinkingLevel.MEDIUM,
            "high": genai_types.ThinkingLevel.HIGH,
        }
        return genai_types.ThinkingConfig(
            thinking_level=level_map.get(resolved_level, genai_types.ThinkingLevel.HIGH)
        )

    @staticmethod
    def _build_contents(
        prompt: str,
        images: Sequence[str | bytes] | None,
    ) -> str | genai_types.Content:
        if not images:
            return prompt
        parts: list[genai_types.Part] = [genai_types.Part.from_text(text=prompt)]
        for item in images:
            raw_bytes = _coerce_image_bytes(item)
            mime_type = _detect_image_mime_type(raw_bytes)
            parts.append(
                genai_types.Part.from_bytes(data=raw_bytes, mime_type=mime_type)
            )
        return genai_types.Content(role="user", parts=parts)

    def generate(
        self,
        prompt: str,
        model_name: str,
        *,
        think: bool | None = None,
        thinking_level: str | None = None,
        keep_alive: float | str | None = 0,
        images: Sequence[str | bytes] | None = None,
        json_answer: bool = False,
    ) -> str:
        """Generate a text response from the Gemini API."""
        _ = keep_alive  # Cloud models are stateless; parameter kept for BaseAgent parity.
        raise_if_stopped()
        try:
            thinking_cfg = self._build_thinking_config(
                think, model_name, thinking_level=thinking_level
            )
            config = (
                genai_types.GenerateContentConfig(
                    thinking_config=thinking_cfg,
                    response_mime_type="application/json" if json_answer else None,
                )
                if thinking_cfg is not None or json_answer
                else None
            )
            contents = self._build_contents(prompt, images)
            response = self.client.models.generate_content(
                model=model_name,
                contents=contents,
                config=config,
            )
            return strip_thinking_blocks(response.text or "")
        except Exception as exc:
            print(f"❌ GeminiAgent Error: {exc}")
            raise

    def generate_with_search(
        self,
        prompt: str,
        model_name: str,
        *,
        think: bool | None = False,
    ) -> tuple[str, tuple[str, ...]]:
        """
        Generate a response grounded with Google Search and return `(text, urls)`.
        """
        raise_if_stopped()
        try:
            thinking_cfg = self._build_thinking_config(think, model_name)
            config = genai_types.GenerateContentConfig(
                tools=[genai_types.Tool(google_search=genai_types.GoogleSearch())],
                thinking_config=thinking_cfg,
            )
            response = self.client.models.generate_content(
                model=model_name,
                contents=prompt,
                config=config,
            )
            text = strip_thinking_blocks(response.text or "")
            urls = _extract_grounding_urls(response)
            return text, urls
        except Exception as exc:
            print(f"❌ GeminiAgent Search Error: {exc}")
            raise


class AgentFactory:
    """Factory to create the appropriate agent based on configuration or request override."""

    @staticmethod
    def create_agent(
        provider: str | None = None,
        *,
        gemini_tier: str | None = None,
    ) -> BaseAgent:
        """Create and return an agent instance for `gemini` (paid/free) or `ollama`."""
        active_provider = Config.resolve_provider(provider)
        if active_provider == "ollama":
            return OllamaAgent()
        if active_provider == "gemini":
            return GeminiAgent(tier=gemini_tier)
        raise ValueError(f"Unsupported LLM provider: {active_provider}")


class StageAgent:
    """The agent of one stage of the pipeline, with its provider, tier, model and thinking mode."""

    stage: StageName

    def __init__(
        self,
        model_name: str | None = None,
        think: bool | None = None,
        provider: str | None = None,
        gemini_tier: str | None = None,
    ) -> None:
        self.provider = Config.resolve_provider(provider)
        self.gemini_tier: GeminiTierName = (
            Config.resolve_gemini_tier(gemini_tier)
            if self.provider == "gemini"
            else "paid"
        )
        self.model_name = model_name or Config.get_stage_model(
            self.provider, self.stage, gemini_tier=self.gemini_tier
        )
        self.think = (
            Config.get_stage_think(self.provider, self.stage)
            if think is None
            else think
        )
        self.llm = (
            AgentFactory.create_agent(self.provider, gemini_tier=self.gemini_tier)
            if self.provider == "gemini" and self.gemini_tier == "free"
            else AgentFactory.create_agent(self.provider)
        )

    @property
    def provider_label(self) -> str:
        """The provider as the progress lines name it, with its free tier."""
        if self.provider == "gemini" and self.gemini_tier == "free":
            return f"{self.provider}:{self.gemini_tier}"
        return self.provider

    @property
    def mode_label(self) -> str:
        """The thinking mode as the progress lines name it."""
        return "thinking ON" if self.think else "thinking OFF"
