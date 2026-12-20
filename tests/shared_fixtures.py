"""
Shared, deterministic sample data reused across Python test modules.

Centralizing these builders keeps fixture data consistent between suites and
prevents pylint `R0801 duplicate-code` violations from copy-pasted test data.
"""

from __future__ import annotations

import json
from collections.abc import Sequence
from typing import Any

import httpx
from fastapi import FastAPI
from fastapi.testclient import TestClient

from src.agents.base import BaseAgent


def paris_trilingual_location() -> dict[str, str]:
    """Return the canonical trilingual Paris-area `location` LocalizedString."""
    return {
        "en": "Paris Area, France",
        "fr": "Région parisienne, France",
        "pt-br": "Região de Paris, França",
    }


def python_skill(
    skill_id: Any,
    *,
    category: str = "hard_skill",
    display_order: int = 1,
) -> dict[str, Any]:
    """Return an embedded `skills` item for Python with the given `_id`."""
    return {
        "_id": skill_id,
        "category": category,
        "subCategory": "Languages",
        "name": {"en": "Python", "fr": "Python", "pt-br": "Python"},
        "proficiencyLevel": 5,
        "metadata": {"displayOrder": display_order},
    }


def double_degree_timeline() -> dict[str, str]:
    """Return an ongoing double-degree `education.timeline` with coursework end."""
    return {
        "startDate": "2025-09",
        "courseworkEndDate": "2027-06",
        "endDate": "2028-12",
    }


def cloudinary_folder_response(resources: list[Any]) -> httpx.Response:
    """
    Return a mocked Cloudinary Admin API `resources/by_asset_folder` payload.

    `resources` is typed loosely so tests can inject malformed entries.
    """
    return httpx.Response(200, json={"resources": resources})


class LocalClient(TestClient):
    """Calls the API at the address the app uses: other hosts are refused."""

    def __init__(self, app: FastAPI, **kwargs: Any) -> None:
        super().__init__(app, base_url="http://127.0.0.1:8000", **kwargs)


class StubAgent(BaseAgent):
    """An LLM agent that records each call and answers with a fixed response."""

    def __init__(self, response: str) -> None:
        self.response = response
        self.calls: list[dict[str, Any]] = []

    def generate(
        self,
        prompt: str,
        model_name: str,
        *,
        think: bool | None = None,
        thinking_level: str | None = None,
        keep_alive: float | str | None = None,
        images: Sequence[str | bytes] | None = None,
    ) -> str:
        self.calls.append(
            {
                "prompt": prompt,
                "model_name": model_name,
                "think": think,
                "thinking_level": thinking_level,
                "keep_alive": keep_alive,
                "images": images,
            }
        )
        return self.response


class JsonStubAgent(StubAgent):
    """A stub agent whose fixed answer is a JSON object."""

    def __init__(self, answer: dict[str, Any]) -> None:
        super().__init__(json.dumps(answer))

    @property
    def prompt(self) -> str:
        """The last prompt it was sent."""
        return str(self.calls[-1]["prompt"])
