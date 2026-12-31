"""
FastAPI endpoint for what the Main Menu says at a glance (`src/db/overview.py`). It only reads.
"""

from __future__ import annotations

from dataclasses import asdict

from fastapi import FastAPI
from pydantic import BaseModel

from src.api.profile_routes import profile_mutation_errors
from src.api.service import DocumentStudioService
from src.db.overview import read_overview


class OverviewResponse(BaseModel):
    """What waits for the person, and since when nobody looked for jobs."""

    your_turn: int
    waiting: int
    last_look_at: str


def register_overview_routes(api: FastAPI, studio: DocumentStudioService) -> None:
    """Register what the Main Menu reads each time it is shown."""

    @api.get("/api/overview", response_model=OverviewResponse)
    def get_overview(professional_id: str | None = None) -> OverviewResponse:
        """Whose turn it is with the applications, and when jobs were last looked for."""
        with profile_mutation_errors():
            overview = read_overview(studio.create_db_client(), professional_id)
        return OverviewResponse(**asdict(overview))
