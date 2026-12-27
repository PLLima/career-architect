"""
The invented Google of `npm run check:app`. The app reaches it through its own client for
Gemini, so a key that is wrong and an account without credit are refused in the words of the
real one, and nothing leaves the computer.
"""

from __future__ import annotations

import json
from collections.abc import Callable
from typing import Any

import httpx

# In the settings file of the check. Another key is a wrong one.
PAID_KEY = "AIza-check-paid-account"
FREE_KEY = "AIza-check-free-tier"


def _refusal(code: int, status: str, message: str, **details: Any) -> httpx.Response:
    error = {"code": code, "message": message, "status": status, "details": [details]}
    return httpx.Response(code, json={"error": error})


class InventedGoogle:
    """Answers the requests to Gemini from a script, and remembers which key asked for what."""

    def __init__(self, answer_to: Callable[[str], str]) -> None:
        self._answer_to = answer_to
        self.asked: list[dict[str, str]] = []
        self.credit_ends_at = ""
        self.has_credit = True

    def start_over(self) -> None:
        """The account as each test finds it."""
        self.asked = []
        self.credit_ends_at = ""
        self.has_credit = True

    def answer(self, request: httpx.Request) -> httpx.Response:
        """What Google says to one request."""
        key = request.headers["x-goog-api-key"]
        if key not in (PAID_KEY, FREE_KEY):
            return _refusal(
                400,
                "INVALID_ARGUMENT",
                "API key not valid. Please pass a valid API key.",
                reason="API_KEY_INVALID",
                metadata={"consumer": f"api_key:{key}"},
            )
        if request.method == "GET":
            return httpx.Response(200, json={"name": "models/scripted"})
        contents = json.loads(request.content)["contents"]
        prompt = "".join(part.get("text", "") for item in contents for part in item["parts"])
        if self.credit_ends_at and self.credit_ends_at in prompt:
            self.has_credit = False
        if key == PAID_KEY and not self.has_credit:
            return _refusal(
                429,
                "RESOURCE_EXHAUSTED",
                "Your project has exceeded its monthly spending cap.",
            )
        self.asked.append({"tier": "free" if key == FREE_KEY else "paid", "text": prompt})
        content = {"role": "model", "parts": [{"text": self._answer_to(prompt)}]}
        return httpx.Response(200, json={"candidates": [{"content": content}]})
