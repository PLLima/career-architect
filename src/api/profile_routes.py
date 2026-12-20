"""
FastAPI REST endpoints for inspecting and mutating the MongoDB `professionals`
profile document, embedded career sections, archived documents, and portfolio deploys.
"""

from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager
from typing import Annotated, Any

from fastapi import FastAPI, HTTPException, Query
from fastapi.responses import Response
from pydantic import ValidationError

from src.api.http_errors import format_validation_error
from src.api.profile_schemas import (
    ArchivedDocumentPagesResponse,
    ArchivedDocumentsResponse,
    DeleteArchivedDocumentResponse,
    DeployPortfolioResponse,
    DocumentArchiveCollection,
    EmbeddedItemDeleteResponse,
    EmbeddedItemMutationResponse,
    ProfessionalCoreUpdateRequest,
    ProfessionalProfileResponse,
    ProfileSectionName,
    SimilarEntriesResponse,
    SimilarEntryResponse,
)
from src.api.service import DocumentStudioService
from src.db.archive_preview import FULL_PAGE_DPI
from src.db.professional_crud import (
    ProfessionalRepository,
    ProfileItemNotFoundError,
    ProfileNotFoundError,
)
from src.db.website_slots import WebsiteProjectLimitError

# Repeatable `?hide_on_website=<project id>`: shown projects to hide when a save
# would exceed the website's project cap (see `src/db/website_slots.py`).
HideOnWebsiteQuery = Annotated[list[str] | None, Query()]


@contextmanager
def profile_mutation_errors() -> Iterator[None]:
    """
    Map profile write failures to HTTP errors: a missing profile or entry is a
    404, a full website (project cap) a 409 with the shown projects, and an
    invalid entry a 422.
    """
    try:
        yield
    except (ProfileNotFoundError, ProfileItemNotFoundError) as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except WebsiteProjectLimitError as exc:
        raise HTTPException(status_code=409, detail=exc.to_detail()) from exc
    except ValidationError as exc:
        raise HTTPException(status_code=422, detail=format_validation_error(exc)) from exc


@contextmanager
def archived_document_errors() -> Iterator[None]:
    """
    Map failures to read an archived PDF to HTTP errors: a missing document or
    page is a 404, a disallowed source a 400, and a failed download or render
    a 502.
    """
    try:
        yield
    except (
        ProfileNotFoundError,
        ProfileItemNotFoundError,
        FileNotFoundError,
        IndexError,
    ) as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


def _private_png(content: bytes) -> Response:
    return Response(
        content=content,
        media_type="image/png",
        headers={"Cache-Control": "private, max-age=3600"},
    )


def _register_archive_and_deploy_routes(
    api: FastAPI,
    studio: DocumentStudioService,
    repo_factory: Any,
) -> None:
    @api.get("/api/profile/documents", response_model=ArchivedDocumentsResponse)
    def list_archived_documents(
        professional_id: str | None = None,
    ) -> ArchivedDocumentsResponse:
        try:
            resumes, cover_letters = repo_factory().list_archived_documents(
                professional_id=professional_id
            )
        except ProfileNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        return ArchivedDocumentsResponse(
            resumes=resumes, cover_letters=cover_letters
        )

    @api.get(
        "/api/profile/documents/{collection}/{doc_id}/pages",
        response_model=ArchivedDocumentPagesResponse,
    )
    def get_archived_document_pages(
        collection: DocumentArchiveCollection,
        doc_id: str,
        professional_id: str | None = None,
    ) -> ArchivedDocumentPagesResponse:
        """The page count, for paging through a document in the enlarged view."""
        with archived_document_errors():
            page_count = repo_factory().count_archived_document_pages(
                collection, doc_id, professional_id=professional_id
            )
        return ArchivedDocumentPagesResponse(page_count=page_count)

    @api.get("/api/profile/documents/{collection}/{doc_id}/pages/{page_number}.png")
    def get_archived_document_page(
        collection: DocumentArchiveCollection,
        doc_id: str,
        page_number: int,
        professional_id: str | None = None,
    ) -> Response:
        with archived_document_errors():
            png_bytes = repo_factory().get_archived_document_page_png(
                collection,
                doc_id,
                page_number=page_number,
                dpi=FULL_PAGE_DPI,
                professional_id=professional_id,
            )
        return _private_png(png_bytes)

    @api.get("/api/profile/documents/{collection}/{doc_id}/preview.png")
    def get_archived_document_preview(
        collection: DocumentArchiveCollection,
        doc_id: str,
        professional_id: str | None = None,
    ) -> Response:
        with archived_document_errors():
            png_bytes = repo_factory().get_archived_document_page_png(
                collection, doc_id, professional_id=professional_id
            )
        return _private_png(png_bytes)

    @api.get("/api/profile/documents/{collection}/{doc_id}/pdf")
    def get_archived_document_pdf(
        collection: DocumentArchiveCollection,
        doc_id: str,
        professional_id: str | None = None,
    ) -> Response:
        with archived_document_errors():
            pdf_bytes, filename = repo_factory().get_archived_document_pdf_bytes(
                collection, doc_id, professional_id=professional_id
            )
        return Response(
            content=pdf_bytes,
            media_type="application/pdf",
            headers={
                "Content-Disposition": f'inline; filename="{filename}"',
                "Cache-Control": "private, max-age=3600",
            },
        )

    @api.delete(
        "/api/profile/documents/{collection}/{doc_id}",
        response_model=DeleteArchivedDocumentResponse,
    )
    def delete_archived_document(
        collection: DocumentArchiveCollection,
        doc_id: str,
        professional_id: str | None = None,
    ) -> DeleteArchivedDocumentResponse:
        try:
            cloudinary_deleted = repo_factory().delete_archived_document(
                collection, doc_id, professional_id=professional_id
            )
        except (ProfileNotFoundError, ProfileItemNotFoundError) as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        return DeleteArchivedDocumentResponse(
            collection=collection,
            doc_id=doc_id,
            deleted=True,
            cloudinary_deleted=cloudinary_deleted,
        )

    @api.post("/api/profile/deploy-portfolio", response_model=DeployPortfolioResponse)
    def deploy_portfolio() -> DeployPortfolioResponse:
        try:
            triggered, detail = studio.trigger_portfolio_deploy()
        except RuntimeError as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc
        return DeployPortfolioResponse(triggered=triggered, detail=detail)


def register_profile_routes(
    api: FastAPI, studio: DocumentStudioService
) -> None:
    """Register Career Database & Portfolio Manager CRUD routes on `api`."""

    def _repo() -> ProfessionalRepository:
        return ProfessionalRepository(studio.create_db_client())

    @api.get("/api/profile", response_model=ProfessionalProfileResponse)
    def get_profile(
        professional_id: str | None = None,
    ) -> ProfessionalProfileResponse:
        try:
            profile, counts = _repo().get_profile_snapshot(professional_id)
        except ProfileNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        return ProfessionalProfileResponse(profile=profile, counts=counts)

    @api.put("/api/profile/core", response_model=ProfessionalProfileResponse)
    def update_profile_core(
        req: ProfessionalCoreUpdateRequest,
        professional_id: str | None = None,
    ) -> ProfessionalProfileResponse:
        try:
            profile, counts = _repo().update_core(
                req, professional_id=professional_id
            )
        except ProfileNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        return ProfessionalProfileResponse(profile=profile, counts=counts)

    @api.post(
        "/api/profile/sections/{section}",
        response_model=EmbeddedItemMutationResponse,
    )
    def create_section_item(
        section: ProfileSectionName,
        payload: dict[str, Any],
        professional_id: str | None = None,
        hide_on_website: HideOnWebsiteQuery = None,
    ) -> EmbeddedItemMutationResponse:
        with profile_mutation_errors():
            item_id, item, profile, counts = _repo().create_section_item(
                section,
                payload,
                professional_id=professional_id,
                hide_on_website=hide_on_website or (),
            )
        return EmbeddedItemMutationResponse(
            section=section,
            item_id=item_id,
            item=item,
            profile=profile,
            counts=counts,
        )

    @api.post(
        "/api/profile/sections/{section}/similar",
        response_model=SimilarEntriesResponse,
    )
    def find_similar_section_items(
        section: ProfileSectionName,
        payload: dict[str, Any],
        professional_id: str | None = None,
        exclude_id: str | None = None,
    ) -> SimilarEntriesResponse:
        """Entries identical or similar to `payload`, to offer an update instead."""
        with profile_mutation_errors():
            matches = _repo().find_similar_entries(
                section, payload, exclude_id=exclude_id, professional_id=professional_id
            )
        return SimilarEntriesResponse(
            section=section,
            matches=[
                SimilarEntryResponse(
                    item_id=m.item_id, label=m.label, score=m.score, identical=m.identical
                )
                for m in matches
            ],
        )

    @api.put(
        "/api/profile/sections/{section}/{item_id}",
        response_model=EmbeddedItemMutationResponse,
    )
    def update_section_item(
        section: ProfileSectionName,
        item_id: str,
        payload: dict[str, Any],
        professional_id: str | None = None,
        hide_on_website: HideOnWebsiteQuery = None,
    ) -> EmbeddedItemMutationResponse:
        with profile_mutation_errors():
            item, profile, counts = _repo().update_section_item(
                section,
                item_id,
                payload,
                professional_id=professional_id,
                hide_on_website=hide_on_website or (),
            )
        return EmbeddedItemMutationResponse(
            section=section,
            item_id=item_id,
            item=item,
            profile=profile,
            counts=counts,
        )

    @api.delete(
        "/api/profile/sections/{section}/{item_id}",
        response_model=EmbeddedItemDeleteResponse,
    )
    def delete_section_item(
        section: ProfileSectionName,
        item_id: str,
        professional_id: str | None = None,
    ) -> EmbeddedItemDeleteResponse:
        with profile_mutation_errors():
            cleaned_refs, profile, counts = _repo().delete_section_item(
                section, item_id, professional_id=professional_id
            )
        return EmbeddedItemDeleteResponse(
            section=section,
            item_id=item_id,
            deleted=True,
            cleaned_skill_refs=cleaned_refs,
            profile=profile,
            counts=counts,
        )

    _register_archive_and_deploy_routes(api, studio, _repo)
