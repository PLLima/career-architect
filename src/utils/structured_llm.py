"""
One structured (JSON) request to the configured model: private contact data is
masked before a cloud call and restored in the answer.
"""

from __future__ import annotations

import json
import re
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from typing import Any

from src.agents.base import AgentFactory, BaseAgent, strip_thinking_blocks
from src.config import Config
from src.utils.pii_shield import PIIShield

_JSON_FENCE_RE = re.compile(r"```(?:json)?\s*(\{.*?\})\s*```", re.DOTALL | re.IGNORECASE)


@dataclass(frozen=True)
class StructuredAnswer:
    """The model's JSON object and which model gave it."""

    data: dict[str, Any]
    provider_used: str
    model_used: str


def extract_json_object(raw_output: str) -> dict[str, Any]:
    """The JSON object in a model's answer, with or without a code fence around it."""
    cleaned = strip_thinking_blocks(raw_output).strip()
    if not cleaned:
        raise ValueError("The model returned an empty answer. Try again.")

    candidate = cleaned
    fence = _JSON_FENCE_RE.search(cleaned)
    if fence:
        candidate = fence.group(1)
    elif not cleaned.startswith("{"):
        start_idx = cleaned.find("{")
        end_idx = cleaned.rfind("}")
        if start_idx != -1 and end_idx > start_idx:
            stop_idx = end_idx + 1
            candidate = cleaned[start_idx:stop_idx]

    try:
        parsed = json.loads(candidate)
    except json.JSONDecodeError as exc:
        raise ValueError(f"The model's answer could not be read ({exc}). Try again.") from exc

    if not isinstance(parsed, dict):
        raise ValueError("The model's answer must be a JSON object.")  # noqa: TRY004
    return parsed


def ask_for_json(  # pylint: disable=too-many-arguments
    prompt: str,
    *,
    professional_data: Mapping[str, Any],
    provider: str | None = None,
    gemini_tier: str | None = None,
    images: Sequence[Any] | None = None,
    agent: BaseAgent | None = None,
) -> StructuredAnswer:
    """Send `prompt` to the configured model and return its JSON answer."""
    active_provider = Config.resolve_provider(provider)
    is_cloud = active_provider == "gemini"
    tier = Config.resolve_gemini_tier(gemini_tier) if is_cloud else None
    shield = PIIShield.from_professional_data(professional_data) if is_cloud else PIIShield()
    model_name = Config.get_stage_model(active_provider, "reasoner", gemini_tier=tier)
    if agent is None:
        agent = (
            AgentFactory.create_agent("gemini", gemini_tier="free")
            if tier == "free"
            else AgentFactory.create_agent(active_provider)
        )
    raw_output = agent.generate(
        prompt=shield.mask_text(prompt),
        model_name=model_name,
        think=False,
        keep_alive=None if is_cloud else 0,
        images=list(images) if images else None,
    )
    return StructuredAnswer(
        data=extract_json_object(shield.restore_text(raw_output)),
        provider_used=active_provider,
        model_used=model_name,
    )
