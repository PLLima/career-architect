"""FastAPI endpoint for the earlier resumes that a new one can start from."""

from __future__ import annotations

from fastapi import FastAPI
from pydantic import BaseModel, Field

from src.api.schemas import JobCountry, JobText
from src.api.service import DocumentStudioService
from src.db.starting_resumes import list_starting_resumes
from src.utils.document_corpus import CorpusQuery
from src.utils.document_standing import Outcome


class StartingResumesRequest(BaseModel):
    """The position a resume is for, as far as it is known."""

    company: JobText = ""
    role: JobText = ""
    country: JobCountry = "unknown-country"
    professional_id: str | None = Field(default=None, max_length=64)


class StartingResumeSchema(BaseModel):
    """An earlier resume, what it was for, and how far it got."""

    id: str
    role: str
    company: str
    language: str
    saved_at: str
    outcome: Outcome
    # How many of its entries were deleted since.
    removed: int


class StartingResumesResponse(BaseModel):
    """The resumes that one for this position can start from, the best first."""

    resumes: list[StartingResumeSchema] = Field(default_factory=list)


def register_starting_resume_routes(api: FastAPI, studio: DocumentStudioService) -> None:
    """Register what the form of a position offers to start from."""

    # It only reads. The position is in the body and not in the address, because the log of
    # the service holds every address.
    @api.post("/api/pipeline/starting-resumes", response_model=StartingResumesResponse)
    def get_starting_resumes(req: StartingResumesRequest) -> StartingResumesResponse:
        """The earlier resumes whose entries the next one can show."""
        profile = studio.get_professional_snapshot(req.professional_id)
        if not profile:
            return StartingResumesResponse()
        query = CorpusQuery(company=req.company, role=req.role, country=req.country)
        found = list_starting_resumes(studio.create_db_client(), profile, query)
        return StartingResumesResponse(
            resumes=[
                StartingResumeSchema(
                    id=resume.record_id,
                    role=str(resume.metadata.get("targetRole") or ""),
                    company=str(resume.metadata.get("targetCompany") or ""),
                    language=str(resume.metadata.get("targetLanguage") or ""),
                    saved_at=str(resume.metadata.get("generatedAt") or ""),
                    outcome=resume.outcome,
                    removed=resume.removed,
                )
                for resume in found
            ]
        )
