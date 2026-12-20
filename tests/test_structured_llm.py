"""Tests for the shared structured (JSON) model request."""

from __future__ import annotations

import unittest
from typing import Any
from unittest.mock import patch

from src.agents.base import BaseAgent
from src.utils.structured_llm import ask_for_json, extract_json_object

PROFILE = {"contact": {"email": "ada@example.com", "phone": "+44 20 7946 0000"}}


class _StubAgent(BaseAgent):
    """Returns a fixed answer and records how it was asked."""

    def __init__(self, answer: str) -> None:
        self.answer = answer
        self.prompt = ""
        self.options: dict[str, Any] = {}

    def generate(self, prompt: str, model_name: str, **kwargs: Any) -> str:
        self.prompt = prompt
        self.options = {"model_name": model_name, **kwargs}
        return self.answer


class StructuredLlmTest(unittest.TestCase):
    """JSON parsing, masking and the choice of model."""

    def test_reads_plain_fenced_and_surrounded_json(self) -> None:
        """The object is found with a code fence, prose or thinking around it."""
        for raw in (
            '{"a": 1}',
            '```json\n{"a": 1}\n```',
            'Here you go: {"a": 1} Done.',
            '<think>hmm</think>{"a": 1}',
        ):
            with self.subTest(raw=raw):
                self.assertEqual(extract_json_object(raw), {"a": 1})

    def test_rejects_answers_without_a_json_object(self) -> None:
        """Empty, broken and non-object answers raise a readable error."""
        for raw, message in (("", "empty answer"), ("{oops", "could not be read"), ("[1]", "JSON")):
            with self.subTest(raw=raw), self.assertRaisesRegex(ValueError, message):
                extract_json_object(raw)

    def test_contact_data_is_masked_for_the_cloud_only(self) -> None:
        """Gemini never sees the email; a local model does, and the answer is restored."""
        agent = _StubAgent('{"email": "CANDIDATEEMAILTOKEN"}')
        answer = ask_for_json(
            "Write to ada@example.com", professional_data=PROFILE, provider="gemini", agent=agent
        )
        self.assertNotIn("ada@example.com", agent.prompt)
        self.assertEqual(answer.data, {"email": "ada@example.com"})
        self.assertEqual(answer.provider_used, "gemini")
        self.assertIsNone(agent.options["keep_alive"])

        local = _StubAgent("{}")
        ask_for_json(
            "Write to ada@example.com", professional_data=PROFILE, provider="ollama", agent=local
        )
        self.assertIn("ada@example.com", local.prompt)
        self.assertEqual(local.options["keep_alive"], 0)

    def test_the_free_tier_uses_its_own_agent(self) -> None:
        """Without an agent, one is created for the provider and tier."""
        with patch(
            "src.utils.structured_llm.AgentFactory.create_agent", return_value=_StubAgent("{}")
        ) as create:
            ask_for_json("x", professional_data={}, provider="gemini", gemini_tier="free")
            create.assert_called_once_with("gemini", gemini_tier="free")
            create.reset_mock()
            ask_for_json("x", professional_data={}, provider="ollama", images=[b"i"])
            create.assert_called_once_with("ollama")


if __name__ == "__main__":
    unittest.main()
