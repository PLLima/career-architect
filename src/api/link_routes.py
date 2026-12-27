"""
FastAPI endpoint that reads the page of a link somebody pasted. The interface calls it only
after a click on **Read This Link**, once for each link.
"""

from __future__ import annotations

from fastapi import FastAPI, HTTPException, Request
from pydantic import BaseModel

from src.api.safe_to_stop import run_for_page
from src.utils.page_reader import UnreadablePageError, read_page
from src.utils.quoted_page import quoted_page
from src.utils.running_work import RunStoppedError


class ReadLinkRequest(BaseModel):
    """The link, in the body because the log of the service holds every address."""

    url: str


class ReadLinkResponse(BaseModel):
    """What the page of a link says."""

    url: str
    title: str
    # The text between the marks that say where it came from.
    quote: str
    # Whether the page goes on after it.
    is_cut: bool


def register_link_routes(api: FastAPI) -> None:
    """Register `/api/links/*` endpoints on `api`."""

    @api.post("/api/links/read", response_model=ReadLinkResponse)
    def read_link(req: ReadLinkRequest, request: Request) -> ReadLinkResponse:
        """Read one page of the public internet. Nothing is stored."""
        try:
            with run_for_page(request):
                page = read_page(req.url)
        except UnreadablePageError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc
        except RunStoppedError as exc:
            raise HTTPException(status_code=503, detail="The reading was stopped.") from exc
        return ReadLinkResponse(
            url=page.url, title=page.title, quote=quoted_page(page), is_cut=page.is_cut
        )
