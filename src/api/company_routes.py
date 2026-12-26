"""FastAPI endpoint about the companies that were looked up (`src/api/company_lookup.py`)."""

from __future__ import annotations

from typing import Annotated

from fastapi import FastAPI
from pydantic import BaseModel, Field

from src.api.entered_values import checked
from src.api.service import DocumentStudioService
from src.db.companies import look_up_again
from src.utils.company_research import names_a_company


def _named(company: str) -> str:
    if not names_a_company(company):
        raise ValueError("Enter the name of a company.")
    return company


class CompanyRequest(BaseModel):
    """The company it is about, by its name."""

    company: Annotated[str, Field(max_length=200), checked(_named)]


def register_company_routes(api: FastAPI, studio: DocumentStudioService) -> None:
    """Register what a person can ask about a company."""

    @api.post("/api/companies/look-up-again", response_model=CompanyRequest)
    def look_company_up_again(req: CompanyRequest) -> CompanyRequest:
        """Have the next document about this company look it up, instead of using what is kept."""
        look_up_again(studio.create_db_client().db, req.company)
        return req
