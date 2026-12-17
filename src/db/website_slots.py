"""
Cap on how many projects the portfolio website shows.

`professionals.metadata.websiteMaxProjects` (default 6) limits the projects
whose `metadata.showOnWebsite` is true. A save that would *add* a shown project
beyond the cap (a new project shown on the website, or an existing one switched
on) must name the shown projects to hide in the same request; editing a
project that is already shown is always allowed, even after the cap is lowered.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping, Sequence
from typing import Any

DEFAULT_WEBSITE_MAX_PROJECTS = 6
WEBSITE_MAX_PROJECTS_LIMIT = 50
WEBSITE_PROJECT_LIMIT_CODE = "website_project_limit"


class WebsiteProjectLimitError(ValueError):
    """Raised when a save would show more projects on the website than allowed."""

    def __init__(self, limit: int, shown: list[dict[str, str]], required: int) -> None:
        self.limit = limit
        self.shown = shown
        self.required = required
        plural = "project" if required == 1 else "projects"
        super().__init__(
            f"The website shows at most {limit} projects. Choose {required} shown "
            f"{plural} to hide, or save this project without showing it on the website."
        )

    def to_detail(self) -> dict[str, Any]:
        """HTTP error detail the frontend can use to ask which project to hide."""
        return {
            "code": WEBSITE_PROJECT_LIMIT_CODE,
            "message": str(self),
            "limit": self.limit,
            "required": self.required,
            "shown": self.shown,
        }


def website_max_projects(metadata: Any) -> int:
    """The profile's cap, or the default when it is missing or invalid."""
    raw = metadata.get("websiteMaxProjects") if isinstance(metadata, Mapping) else None
    if isinstance(raw, bool) or not isinstance(raw, int):
        return DEFAULT_WEBSITE_MAX_PROJECTS
    return min(max(raw, 1), WEBSITE_MAX_PROJECTS_LIMIT)


def is_shown_on_website(item: Any) -> bool:
    """Whether an entry is flagged for the website (a missing flag means hidden)."""
    if not isinstance(item, Mapping):
        return False
    metadata = item.get("metadata")
    return isinstance(metadata, Mapping) and metadata.get("showOnWebsite") is True


def _project_label(project: Mapping[str, Any]) -> str:
    name = project.get("name")
    if isinstance(name, Mapping):
        for value in name.values():
            if str(value or "").strip():
                return str(value).strip()
    return str(project.get("_id") or "")


def plan_project_visibility(
    raw_doc: Mapping[str, Any],
    validated_item: Mapping[str, Any],
    *,
    item_id: str | None = None,
    hide_ids: Iterable[str] = (),
) -> list[dict[str, Any]]:
    """
    Return the stored projects to hide so that saving `validated_item` keeps the
    website within its cap, or raise `WebsiteProjectLimitError` when the
    requested `hide_ids` are not enough. Nothing is hidden unless the save adds
    a shown project.
    """
    projects: Sequence[Any] = raw_doc.get("projects") or []
    target = (item_id or "").strip()
    current = next(
        (p for p in projects if isinstance(p, Mapping) and str(p.get("_id") or "") == target),
        None,
    )
    if not is_shown_on_website(validated_item) or is_shown_on_website(current):
        return []

    requested = {str(raw).strip() for raw in hide_ids if str(raw).strip()}
    others_shown = [
        p
        for p in projects
        if is_shown_on_website(p) and str(p.get("_id") or "") != target
    ]
    to_hide = [p for p in others_shown if str(p.get("_id") or "") in requested]
    limit = website_max_projects(raw_doc.get("metadata"))
    required = len(others_shown) + 1 - limit
    if len(to_hide) < required:
        raise WebsiteProjectLimitError(
            limit,
            [{"id": str(p.get("_id")), "name": _project_label(p)} for p in others_shown],
            required,
        )
    return to_hide


def hidden_copy(project: Mapping[str, Any]) -> dict[str, Any]:
    """A copy of a stored project with its website flag switched off."""
    metadata = project.get("metadata")
    return {
        **project,
        "metadata": {**(metadata if isinstance(metadata, Mapping) else {}), "showOnWebsite": False},
    }
