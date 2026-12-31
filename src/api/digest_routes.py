"""
FastAPI endpoints of the Job Digest. Nothing is asked of a site but by a look, by adding a list
and by reading the text of one job, each of which the person asks for.
"""

from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager
from typing import Annotated

from fastapi import FastAPI, HTTPException, Query, Request

from src.api.application_schemas import ApplicationSchema
from src.api.digest_schemas import (
    ApplicationRequest,
    AskedList,
    CopiedPage,
    CopiedPageResult,
    DecisionRequest,
    Digest,
    DigestSearches,
    DigestSources,
    FoundJobDetails,
    FoundJobSchema,
    ListCheck,
    LookRequest,
    NewSource,
    RegionsOfCountry,
    SourcesSwitch,
)
from src.api.digest_service import JobDigest, NoLookError, NoWishError
from src.api.digest_wishes import DigestRoutine, DigestSettings
from src.api.profile_routes import profile_mutation_errors
from src.api.safe_to_stop import run_for_page
from src.api.service import DocumentStudioService
from src.api.sse import EventStreamResponse, stream_with_keepalive
from src.utils.countries import country_name
from src.utils.looks_under_way import LookUnderWayError
from src.utils.places import region_names

LOOK_STOPPED = "The look for new jobs was stopped. You can go on with it."
SOURCE_STOPPED = "The reading was stopped, so the list was not added."
CHECK_STOPPED = "The check was stopped."
TEXT_STOPPED = "The reading was stopped, so nothing was saved."


@contextmanager
def _digest_errors() -> Iterator[None]:
    """
    Like the errors of the profile. What the person has to change is a 422, and a look that
    cannot begin now a 409.
    """
    with profile_mutation_errors():
        try:
            yield
        except (LookUnderWayError, NoLookError, NoWishError) as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from exc
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc


def register_digest_routes(api: FastAPI, studio: DocumentStudioService) -> None:
    """Register `/api/digest*` endpoints on `api`."""

    def _digest(professional_id: str | None) -> JobDigest:
        return JobDigest(studio.create_db_client(), professional_id)

    @api.get("/api/digest", response_model=Digest)
    def read_digest(professional_id: str | None = None) -> Digest:
        with _digest_errors():
            return _digest(professional_id).digest()

    @api.post("/api/digest/look")
    def look_for_jobs(
        req: LookRequest, request: Request, professional_id: str | None = None
    ) -> EventStreamResponse:
        """Look for new jobs, or go on with the last look, and tell how far it is."""
        with _digest_errors(), run_for_page(request, LOOK_STOPPED):
            events = _digest(professional_id).start_look(goes_on=req.goes_on)
        return EventStreamResponse(stream_with_keepalive(events))

    @api.put("/api/digest/settings", response_model=Digest)
    def save_settings(settings: DigestSettings, professional_id: str | None = None) -> Digest:
        with _digest_errors():
            return _digest(professional_id).save_settings(settings)

    @api.put("/api/digest/routine", response_model=Digest)
    def save_routine(routine: DigestRoutine, professional_id: str | None = None) -> Digest:
        """Replace when a look begins by itself, and how much it reads."""
        with _digest_errors():
            return _digest(professional_id).save_routine(routine)

    @api.get("/api/digest/regions", response_model=RegionsOfCountry)
    def read_regions(country: Annotated[str, Query(max_length=100)]) -> RegionsOfCountry:
        """The regions that can be chosen inside a country, none for one that nobody knows."""
        return RegionsOfCountry(country=country_name(country), regions=region_names(country))

    @api.get("/api/digest/searches", response_model=DigestSearches)
    def read_searches(professional_id: str | None = None) -> DigestSearches:
        """The searches to open in the browser. Their sites are asked for nothing."""
        with _digest_errors():
            return _digest(professional_id).searches()

    @api.get("/api/digest/sources", response_model=DigestSources)
    def read_sources(professional_id: str | None = None) -> DigestSources:
        """All lists, which only the view of the lists needs."""
        with _digest_errors():
            return _digest(professional_id).sources()

    @api.post("/api/digest/sources/check", response_model=ListCheck)
    def check_list(
        asked: AskedList, request: Request, professional_id: str | None = None
    ) -> ListCheck:
        """Read a list once and say what is there, before somebody adds it."""
        with _digest_errors(), run_for_page(request, CHECK_STOPPED):
            return _digest(professional_id).check_list(asked.url)

    @api.post("/api/digest/sources/{key}/check", response_model=ListCheck)
    def check_source(
        key: str, request: Request, professional_id: str | None = None
    ) -> ListCheck:
        """Read one of the lists again, and store whether it can be read now."""
        with _digest_errors(), run_for_page(request, CHECK_STOPPED):
            return _digest(professional_id).check_source(key)

    @api.post("/api/digest/sources", response_model=DigestSources)
    def add_source(
        source: NewSource, request: Request, professional_id: str | None = None
    ) -> DigestSources:
        """Read a list once, and add it when it is one."""
        with _digest_errors(), run_for_page(request, SOURCE_STOPPED):
            return _digest(professional_id).add_source(source)

    @api.put("/api/digest/sources", response_model=DigestSources)
    def switch_sources(
        switch: SourcesSwitch, professional_id: str | None = None
    ) -> DigestSources:
        """Have the next look read some lists, or not, in one change."""
        with _digest_errors():
            return _digest(professional_id).switch(switch.keys, is_on=switch.is_on)

    @api.delete("/api/digest/sources/{key}", response_model=DigestSources)
    def remove_source(key: str, professional_id: str | None = None) -> DigestSources:
        with _digest_errors():
            return _digest(professional_id).remove_source(key)

    @api.post("/api/digest/copied-page", response_model=CopiedPageResult)
    def read_copied_page(page: CopiedPage, professional_id: str | None = None) -> CopiedPageResult:
        """Keep the jobs of a page that the person copied. The page itself is not stored."""
        with _digest_errors():
            return _digest(professional_id).read_copied_page(page)

    @api.get("/api/digest/jobs/{job_id}", response_model=FoundJobDetails)
    def read_job(job_id: str, professional_id: str | None = None) -> FoundJobDetails:
        with _digest_errors():
            return _digest(professional_id).job(job_id)

    @api.post("/api/digest/jobs/{job_id}/text", response_model=FoundJobDetails)
    def read_text(
        job_id: str, request: Request, professional_id: str | None = None
    ) -> FoundJobDetails:
        """Open the page of one job, because the person asked for it."""
        with _digest_errors(), run_for_page(request, TEXT_STOPPED):
            return _digest(professional_id).read_text(job_id)

    @api.put("/api/digest/jobs/{job_id}/decision", response_model=FoundJobSchema)
    def decide(
        job_id: str, req: DecisionRequest, professional_id: str | None = None
    ) -> FoundJobSchema:
        with _digest_errors():
            return _digest(professional_id).decide(job_id, req.decision)

    @api.post("/api/digest/jobs/{job_id}/application", response_model=ApplicationSchema)
    def add_to_applications(
        job_id: str, also: ApplicationRequest, professional_id: str | None = None
    ) -> ApplicationSchema:
        """Follow the position in Applications, or find the application that is there."""
        with _digest_errors():
            return _digest(professional_id).add_to_applications(job_id, also)
