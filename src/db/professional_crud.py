"""
MongoDB CRUD repository for the `professionals` profile document and archived
`resumes` / `coverLetters` records, adhering strictly to `def-database-structure.md`.
"""

from __future__ import annotations

import datetime
import logging
from collections.abc import Iterable, Mapping
from pathlib import Path
from typing import Any

from bson.objectid import ObjectId

from src.api.profile_schemas import (
    EMBEDDED_SECTION_NAMES,
    ArchivedDocumentSchema,
    DocumentArchiveCollection,
    ProfessionalCoreUpdateRequest,
    ProfileSectionCounts,
    ProfileSectionName,
    validate_section_item_payload,
)
from src.db.archive_preview import (
    THUMBNAIL_DPI,
    build_archived_pdf_filename,
    count_archived_pages,
    find_published_pdf,
    render_archived_page_png,
    resolve_archived_pdf_bytes,
)
from src.db.client import DatabaseClient, build_professional_id_match
from src.db.entry_similarity import SimilarEntry, find_similar_entries
from src.db.website_slots import hidden_copy, plan_project_visibility

logger = logging.getLogger(__name__)


class ProfileNotFoundError(LookupError):
    """Raised when no matching `professionals` document exists in MongoDB."""


class ProfileItemNotFoundError(LookupError):
    """Raised when an embedded item or archived document ID cannot be located."""


def serialize_bson_value(value: Any) -> Any:
    """Recursively convert BSON ObjectIds and datetimes into JSON-safe primitives."""
    if isinstance(value, ObjectId):
        return str(value)
    if isinstance(value, datetime.datetime):
        return value.isoformat()
    if isinstance(value, dict):
        return {str(k): serialize_bson_value(v) for k, v in value.items()}
    if isinstance(value, list):
        return [serialize_bson_value(item) for item in value]
    return value


def serialize_professional_doc(raw_doc: dict[str, Any]) -> dict[str, Any]:
    """
    Serialize a `professionals` MongoDB record into canonical JSON-safe shape
    guaranteeing all 14 top-level fields defined in `def-database-structure.md`.
    """
    serialized: dict[str, Any] = serialize_bson_value(raw_doc)
    serialized.setdefault("name", "")
    serialized.setdefault("contact", {})
    serialized.setdefault("location", {})
    serialized.setdefault("metadata", {})
    serialized.setdefault("i18n_strings", {"tagline": {}, "about": {}})
    for section in EMBEDDED_SECTION_NAMES:
        if not isinstance(serialized.get(section), list):
            serialized[section] = []
    return serialized


def _build_id_match(item_id: str) -> Any:
    cleaned = item_id.strip()
    if cleaned and ObjectId.is_valid(cleaned):
        oid = ObjectId(cleaned)
        return {"$in": [oid, str(oid)]}
    return cleaned


_HAS_LATEX_FILTER: dict[str, Any] = {"finalOutput.rawLatexCode": {"$regex": r"\S"}}
_ARCHIVE_SUMMARY_PROJECTION: dict[str, Any] = {"metadata": 1, "finalOutput.pdfUrl": 1}


def _format_archived_doc(
    doc: dict[str, Any],
    collection: DocumentArchiveCollection,
    *,
    has_latex: bool,
) -> ArchivedDocumentSchema:
    raw_meta = doc.get("metadata")
    meta: dict[str, Any] = raw_meta if isinstance(raw_meta, dict) else {}
    raw_final = doc.get("finalOutput")
    final_out: dict[str, Any] = raw_final if isinstance(raw_final, dict) else {}
    raw_gen = meta.get("generatedAt")
    gen_str = (
        raw_gen.isoformat()
        if isinstance(raw_gen, datetime.datetime)
        else str(raw_gen or "")
    )
    return ArchivedDocumentSchema(
        id=str(doc.get("_id") or ""),
        collection=collection,
        target_language=str(meta.get("targetLanguage") or ""),
        target_role=str(meta.get("targetRole") or ""),
        target_company=str(meta.get("targetCompany") or ""),
        target_country=str(meta.get("targetCountry") or ""),
        template_used=str(meta.get("templateUsed") or ""),
        generated_at=gen_str,
        pdf_url=str(final_out.get("pdfUrl") or "").strip(),
        has_latex=has_latex,
    )


class ProfessionalRepository:
    """High-level CRUD operations for a user's `professionals` document & archives."""

    def __init__(self, db_client: DatabaseClient) -> None:
        self._db_client = db_client

    def _require_professional(
        self, professional_id: str | None = None
    ) -> dict[str, Any]:
        doc = self._db_client.get_professional_data(professional_id=professional_id)
        if not isinstance(doc, dict):
            raise ProfileNotFoundError(
                "No professional profile found in MongoDB."
            )
        return doc

    def _archive_collection(
        self, collection_name: DocumentArchiveCollection
    ) -> Any:
        return (
            self._db_client.db.resumes
            if collection_name == "resumes"
            else self._db_client.db.coverLetters
        )

    def _count_collection_docs(
        self, collection_name: DocumentArchiveCollection, prof_id: Any
    ) -> int:
        collection = self._archive_collection(collection_name)
        query = (
            {"professionalId": build_professional_id_match(prof_id)}
            if prof_id is not None
            else {}
        )
        if hasattr(collection, "count_documents"):
            return int(collection.count_documents(query))
        return len(list(collection.find(query, {"_id": 1})))

    def _build_counts(
        self, serialized_profile: dict[str, Any], raw_prof_id: Any
    ) -> ProfileSectionCounts:
        section_counts = {
            section: len(serialized_profile.get(section) or [])
            for section in EMBEDDED_SECTION_NAMES
        }
        return ProfileSectionCounts(
            **section_counts,
            resumes=self._count_collection_docs("resumes", raw_prof_id),
            coverLetters=self._count_collection_docs("coverLetters", raw_prof_id),
        )

    def get_profile_snapshot(
        self, professional_id: str | None = None
    ) -> tuple[dict[str, Any], ProfileSectionCounts]:
        """Fetch full serialized profile and live section/document counts."""
        raw_doc = self._require_professional(professional_id)
        serialized = serialize_professional_doc(raw_doc)
        counts = self._build_counts(serialized, raw_doc.get("_id"))
        return (serialized, counts)

    def update_core(
        self,
        req: ProfessionalCoreUpdateRequest,
        *,
        professional_id: str | None = None,
    ) -> tuple[dict[str, Any], ProfileSectionCounts]:
        """Update top-level identity, contact, location, metadata, and i18n_strings."""
        raw_doc = self._require_professional(professional_id)
        prof_oid = raw_doc["_id"]

        contact_dump = req.contact.model_dump()
        if contact_dump.get("phone") is None:
            contact_dump.pop("phone", None)

        existing_meta = (
            dict(raw_doc["metadata"]) if isinstance(raw_doc.get("metadata"), dict) else {}
        )
        incoming_meta = req.metadata.model_dump()
        if incoming_meta.get("resumeMaxPages") is None:
            incoming_meta.pop("resumeMaxPages", None)
            existing_meta.pop("resumeMaxPages", None)
        merged_meta = {**existing_meta, **incoming_meta}

        update_fields = {
            "name": req.name,
            "contact": contact_dump,
            "location": req.location,
            "metadata": merged_meta,
            "i18n_strings": req.i18n_strings.model_dump(),
        }
        self._db_client.db.professionals.update_one(
            {"_id": prof_oid}, {"$set": update_fields}
        )
        return self.get_profile_snapshot(str(prof_oid))

    def _plan_website_hides(
        self,
        raw_doc: Mapping[str, Any],
        section: ProfileSectionName,
        validated_item: Mapping[str, Any],
        *,
        item_id: str | None,
        hide_on_website: Iterable[str],
    ) -> list[dict[str, Any]]:
        """Projects to hide so the save keeps the website within its project cap."""
        if section != "projects":
            return []
        return plan_project_visibility(
            raw_doc, validated_item, item_id=item_id, hide_ids=hide_on_website
        )

    def _hide_on_website(self, prof_oid: Any, projects: list[dict[str, Any]]) -> None:
        for project in projects:
            self._db_client.db.professionals.update_one(
                {"_id": prof_oid, "projects._id": project["_id"]},
                {"$set": {"projects.$": hidden_copy(project)}},
            )

    def check_website_slots(
        self,
        section: ProfileSectionName,
        raw_payload: dict[str, Any],
        *,
        item_id: str | None = None,
        hide_on_website: Iterable[str] = (),
        professional_id: str | None = None,
    ) -> None:
        """
        Raise `WebsiteProjectLimitError` if saving this item (a new one, or
        `item_id`) would exceed the website's project cap; used before
        multi-step saves such as intake.
        """
        raw_doc = self._require_professional(professional_id)
        validated_item = validate_section_item_payload(section, raw_payload)
        self._plan_website_hides(
            raw_doc, section, validated_item, item_id=item_id, hide_on_website=hide_on_website
        )

    def find_similar_entries(
        self,
        section: ProfileSectionName,
        raw_payload: dict[str, Any],
        *,
        exclude_id: str | None = None,
        professional_id: str | None = None,
    ) -> list[SimilarEntry]:
        """Stored entries identical or similar to a candidate entry, best first."""
        raw_doc = self._require_professional(professional_id)
        validated_item = validate_section_item_payload(section, raw_payload)
        stored = serialize_bson_value(raw_doc.get(section) or [])
        return find_similar_entries(section, validated_item, stored, exclude_id=exclude_id)

    def create_section_item(
        self,
        section: ProfileSectionName,
        raw_payload: dict[str, Any],
        *,
        professional_id: str | None = None,
        hide_on_website: Iterable[str] = (),
    ) -> tuple[str, dict[str, Any], dict[str, Any], ProfileSectionCounts]:
        """
        Validate and append a new embedded item with a fresh BSON ObjectId.
        A project shown on a full website needs `hide_on_website` (see
        `website_slots`), whose projects are then hidden.
        """
        raw_doc = self._require_professional(professional_id)
        prof_oid = raw_doc["_id"]
        validated_item = validate_section_item_payload(section, raw_payload)
        to_hide = self._plan_website_hides(
            raw_doc, section, validated_item, item_id=None, hide_on_website=hide_on_website
        )
        self._hide_on_website(prof_oid, to_hide)
        new_oid = ObjectId()
        stored_item = {"_id": new_oid, **validated_item}

        self._db_client.db.professionals.update_one(
            {"_id": prof_oid}, {"$push": {section: stored_item}}
        )
        profile, counts = self.get_profile_snapshot(str(prof_oid))
        return (str(new_oid), serialize_bson_value(stored_item), profile, counts)

    def update_section_item(
        self,
        section: ProfileSectionName,
        item_id: str,
        raw_payload: dict[str, Any],
        *,
        professional_id: str | None = None,
        hide_on_website: Iterable[str] = (),
    ) -> tuple[dict[str, Any], dict[str, Any], ProfileSectionCounts]:
        """
        Validate and replace an existing embedded item in place while preserving
        `_id`. Switching a project onto a full website needs `hide_on_website`.
        """
        raw_doc = self._require_professional(professional_id)
        prof_oid = raw_doc["_id"]
        items = raw_doc.get(section)
        if not isinstance(items, list):
            raise ProfileItemNotFoundError(
                f"Item '{item_id}' not found in '{section}'."
            )

        target_str = item_id.strip()
        existing_entry = next(
            (
                entry
                for entry in items
                if isinstance(entry, dict) and str(entry.get("_id") or "") == target_str
            ),
            None,
        )
        if existing_entry is None:
            raise ProfileItemNotFoundError(
                f"Item '{item_id}' not found in '{section}'."
            )

        validated_item = validate_section_item_payload(section, raw_payload)
        to_hide = self._plan_website_hides(
            raw_doc, section, validated_item, item_id=target_str, hide_on_website=hide_on_website
        )
        self._hide_on_website(prof_oid, to_hide)
        preserved_id = existing_entry["_id"]
        updated_entry = {"_id": preserved_id, **validated_item}

        self._db_client.db.professionals.update_one(
            {"_id": prof_oid, f"{section}._id": preserved_id},
            {"$set": {f"{section}.$": updated_entry}},
        )
        profile, counts = self.get_profile_snapshot(str(prof_oid))
        return (serialize_bson_value(updated_entry), profile, counts)

    def _cleanup_dangling_skill_refs(
        self, raw_doc: dict[str, Any], removed_skill_id: str
    ) -> int:
        """Remove deleted skill IDs from `experiences` and `projects` `techStackRefs`."""
        cleaned_count = 0
        updates: dict[str, Any] = {}
        for ref_section in ("experiences", "projects"):
            entries = raw_doc.get(ref_section)
            if not isinstance(entries, list):
                continue
            section_changed = False
            new_entries: list[Any] = []
            for entry in entries:
                if not isinstance(entry, dict) or not isinstance(
                    entry.get("techStackRefs"), list
                ):
                    new_entries.append(entry)
                    continue
                filtered = [
                    ref
                    for ref in entry["techStackRefs"]
                    if str(ref).strip() != removed_skill_id
                ]
                removed_here = len(entry["techStackRefs"]) - len(filtered)
                if removed_here > 0:
                    cleaned_count += removed_here
                    section_changed = True
                    updated_entry = dict(entry)
                    updated_entry["techStackRefs"] = filtered
                    new_entries.append(updated_entry)
                else:
                    new_entries.append(entry)
            if section_changed:
                updates[ref_section] = new_entries

        if updates:
            self._db_client.db.professionals.update_one(
                {"_id": raw_doc["_id"]}, {"$set": updates}
            )
        return cleaned_count

    def delete_section_item(
        self,
        section: ProfileSectionName,
        item_id: str,
        *,
        professional_id: str | None = None,
    ) -> tuple[int, dict[str, Any], ProfileSectionCounts]:
        """Remove an embedded item by ID and clean up dangling skill references if needed."""
        raw_doc = self._require_professional(professional_id)
        prof_oid = raw_doc["_id"]
        items = raw_doc.get(section)
        target_str = item_id.strip()
        found = isinstance(items, list) and any(
            isinstance(entry, dict) and str(entry.get("_id") or "") == target_str
            for entry in items
        )
        if not found:
            raise ProfileItemNotFoundError(
                f"Item '{item_id}' not found in '{section}'."
            )

        self._db_client.db.professionals.update_one(
            {"_id": prof_oid},
            {"$pull": {section: {"_id": _build_id_match(target_str)}}},
        )
        cleaned_refs = (
            self._cleanup_dangling_skill_refs(raw_doc, target_str)
            if section == "skills"
            else 0
        )
        profile, counts = self.get_profile_snapshot(str(prof_oid))
        return (cleaned_refs, profile, counts)

    def list_archived_documents(
        self, *, professional_id: str | None = None
    ) -> tuple[list[ArchivedDocumentSchema], list[ArchivedDocumentSchema]]:
        """
        List every saved `resumes` / `coverLetters` summary, newest-first.

        Only summary fields leave MongoDB: `has_latex` comes from a server-side
        `distinct` over non-blank `finalOutput.rawLatexCode`, so LaTeX bodies are
        never transferred, and the client paginates the lightweight summaries.
        """
        raw_doc = self._require_professional(professional_id)
        prof_oid = raw_doc["_id"]
        results: dict[DocumentArchiveCollection, list[ArchivedDocumentSchema]] = {
            "resumes": [],
            "coverLetters": [],
        }
        query = {"professionalId": build_professional_id_match(prof_oid)}
        for col_name in ("resumes", "coverLetters"):
            collection = self._archive_collection(col_name)
            latex_ids = {
                str(doc_id)
                for doc_id in collection.distinct("_id", {**query, **_HAS_LATEX_FILTER})
            }
            formatted = [
                _format_archived_doc(
                    doc, col_name, has_latex=str(doc.get("_id")) in latex_ids
                )
                for doc in collection.find(query, _ARCHIVE_SUMMARY_PROJECTION)
            ]
            formatted.sort(key=lambda item: item.generated_at, reverse=True)
            results[col_name] = formatted
        return (results["resumes"], results["coverLetters"])

    def delete_archived_document(
        self,
        collection_name: DocumentArchiveCollection,
        doc_id: str,
        *,
        professional_id: str | None = None,
    ) -> bool:
        """Delete a saved resume or cover letter record and clean up Cloudinary if configured."""
        raw_doc = self._require_professional(professional_id)
        prof_oid = raw_doc["_id"]
        collection = self._archive_collection(collection_name)
        query = {
            "_id": _build_id_match(doc_id),
            "professionalId": build_professional_id_match(prof_oid),
        }
        existing = collection.find_one(query)
        if not isinstance(existing, dict):
            raise ProfileItemNotFoundError(
                f"Archived document '{doc_id}' not found in '{collection_name}'."
            )

        cloudinary_deleted = False
        final_out = existing.get("finalOutput")
        pdf_url = (
            str(final_out.get("pdfUrl") or "").strip()
            if isinstance(final_out, dict)
            else ""
        )
        if pdf_url and self._db_client.cloudinary_cleanup is not None:
            try:
                cloudinary_deleted = bool(self._db_client.cloudinary_cleanup(pdf_url))
            except Exception as exc:  # noqa: BLE001  # pylint: disable=broad-exception-caught
                logger.warning(
                    "Failed to delete Cloudinary asset '%s' for archived %s/%s: %s",
                    pdf_url,
                    collection_name,
                    doc_id,
                    exc,
                )

        collection.delete_one({"_id": existing["_id"]})
        return cloudinary_deleted

    def _find_archived_doc(
        self,
        collection_name: DocumentArchiveCollection,
        doc_id: str,
        *,
        professional_id: str | None = None,
    ) -> dict[str, Any]:
        raw_doc = self._require_professional(professional_id)
        prof_oid = raw_doc["_id"]
        collection = self._archive_collection(collection_name)
        existing = collection.find_one(
            {
                "_id": _build_id_match(doc_id),
                "professionalId": build_professional_id_match(prof_oid),
            },
            {
                "metadata": 1,
                "finalOutput.pdfUrl": 1,
                "finalOutput.rawLatexCode": 1,
            },
        )
        if not isinstance(existing, dict):
            raise ProfileItemNotFoundError(
                f"Archived document '{doc_id}' not found in '{collection_name}'."
            )
        return existing

    def count_archived_document_pages(
        self,
        collection_name: DocumentArchiveCollection,
        doc_id: str,
        *,
        professional_id: str | None = None,
        cache_dir: Path | None = None,
        output_root: Path | None = None,
    ) -> int:
        """How many pages an archived PDF has."""
        existing = self._find_archived_doc(
            collection_name, doc_id, professional_id=professional_id
        )
        return count_archived_pages(
            existing,
            collection_name=collection_name,
            doc_id=doc_id,
            cache_dir=cache_dir,
            output_root=output_root,
        )

    def get_archived_document_page_png(  # pylint: disable=too-many-arguments
        self,
        collection_name: DocumentArchiveCollection,
        doc_id: str,
        *,
        page_number: int = 1,
        dpi: int = THUMBNAIL_DPI,
        professional_id: str | None = None,
        cache_dir: Path | None = None,
        output_root: Path | None = None,
    ) -> bytes:
        """Cached or freshly rasterized PNG bytes for one page of an archived PDF."""
        existing = self._find_archived_doc(
            collection_name, doc_id, professional_id=professional_id
        )
        return render_archived_page_png(
            existing,
            collection_name=collection_name,
            doc_id=doc_id,
            page_number=page_number,
            dpi=dpi,
            cache_dir=cache_dir,
            output_root=output_root,
        )

    def find_published_document(
        self,
        collection_name: DocumentArchiveCollection,
        doc_id: str,
        *,
        professional_id: str | None = None,
    ) -> str | None:
        """The public address of an archived PDF, or None when only a local copy opens."""
        existing = self._find_archived_doc(
            collection_name, doc_id, professional_id=professional_id
        )
        return find_published_pdf(existing, doc_id)

    def get_archived_document_pdf_bytes(
        self,
        collection_name: DocumentArchiveCollection,
        doc_id: str,
        *,
        professional_id: str | None = None,
        cache_dir: Path | None = None,
        output_root: Path | None = None,
    ) -> tuple[bytes, str]:
        """Return archived PDF bytes (with local LaTeX fallback) and download filename."""
        existing = self._find_archived_doc(
            collection_name, doc_id, professional_id=professional_id
        )
        pdf_bytes = resolve_archived_pdf_bytes(
            existing,
            collection_name=collection_name,
            doc_id=doc_id,
            cache_dir=cache_dir,
            output_root=output_root,
        )
        filename = build_archived_pdf_filename(existing, collection_name, doc_id)
        return (pdf_bytes, filename)
