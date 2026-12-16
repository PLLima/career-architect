"""
Shared, deterministic sample data reused across Python test modules.

Centralizing these builders keeps fixture data consistent between suites and
prevents pylint `R0801 duplicate-code` violations from copy-pasted test data.
"""

from __future__ import annotations

from typing import Any

import httpx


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
