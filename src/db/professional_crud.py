"""
MongoDB CRUD repository for the `professionals` profile document and archived
`resumes` / `coverLetters` records, adhering strictly to `def-database-structure.md`.
"""

from __future__ import annotations

import datetime
import logging
from collections.abc import Callable, Iterable, Mapping, Sequence
from pathlib import Path
from typing import Any

from bson.objectid import ObjectId

from src.api.profile_schemas import (
    EMBEDDED_SECTION_NAMES,
    OPTIONAL_CONTACT_FIELDS,
    ArchivedDocumentSchema,
    DocumentApplication,
    DocumentArchiveCollection,
    ProfessionalCoreUpdateRequest,
    ProfileSectionCounts,
    ProfileSectionName,
    validate_section_item_payload,
)
from src.db.application_records import read_history, read_text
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
from src.utils.countries import country_name
from src.utils.document_types import read_type
from src.utils.kept_entries import KEEPING_STRATEGY, read_earlier_resume
from src.utils.shared_selection import EarlierResume

logger = logging.getLogger(__name__)

# How often a change is worked out again when another one was stored meanwhile.
MAX_WRITE_ATTEMPTS = 5


class ProfileNotFoundError(LookupError):
    """Raised when no matching `professionals` document exists in MongoDB."""


class ProfileItemNotFoundError(LookupError):
    """Raised when an embedded item or archived document ID cannot be located."""


class ProfileBusyError(RuntimeError):
    """Raised when other changes keep being stored while one is worked out."""

    def __init__(self) -> None:
        super().__init__(
            "Your Career Database is being changed by something else. Nothing was saved: "
            "try again in a moment."
        )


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


def _item_position(raw_doc: Mapping[str, Any], section: str, item_id: str) -> int:
    """Where the entry with `item_id` is in its section; raises when it is not there."""
    items = raw_doc.get(section)
    for position, entry in enumerate(items if isinstance(items, list) else []):
        if isinstance(entry, dict) and str(entry.get("_id") or "") == item_id:
            return position
    raise ProfileItemNotFoundError(f"Item '{item_id}' not found in '{section}'.")


def _without_skill(entries: Any, skill_id: str) -> tuple[list[Any], int]:
    """The entries without references to a skill, and how many references were removed."""
    kept_entries: list[Any] = []
    removed = 0
    for entry in entries if isinstance(entries, list) else []:
        refs = entry.get("techStackRefs") if isinstance(entry, dict) else None
        if isinstance(refs, list):
            kept = [ref for ref in refs if str(ref).strip() != skill_id]
            removed += len(refs) - len(kept)
            entry = {**entry, "techStackRefs": kept}
        kept_entries.append(entry)
    return kept_entries, removed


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
        target_country=country_name(str(meta.get("targetCountry") or "")),
        template_used=read_type(
            str(meta.get("templateUsed") or ""), is_letter=collection == "coverLetters"
        ),
        generated_at=gen_str,
        pdf_url=str(final_out.get("pdfUrl") or "").strip(),
        has_latex=has_latex,
    )


def summarize_documents(
    collection: Any, name: DocumentArchiveCollection, query: dict[str, Any]
) -> dict[str, ArchivedDocumentSchema]:
    """
    The summaries of saved documents by ID. Their LaTeX stays in the database, which only
    says whether there is any.
    """
    with_latex = {
        str(doc_id) for doc_id in collection.distinct("_id", {**query, **_HAS_LATEX_FILTER})
    }
    return {
        str(doc["_id"]): _format_archived_doc(doc, name, has_latex=str(doc["_id"]) in with_latex)
        for doc in collection.find(query, _ARCHIVE_SUMMARY_PROJECTION)
    }


def find_earlier_resume(
    db_client: DatabaseClient, profile: Mapping[str, Any]
) -> EarlierResume | None:
    """The last saved Generalist Online Resume whose entries the next one can keep, if any."""
    records = db_client.get_baseline_resumes(KEEPING_STRATEGY, profile.get("_id"))
    return read_earlier_resume(records, profile)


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

    def _archive_collection(self, collection_name: DocumentArchiveCollection) -> Any:
        return getattr(self._db_client.db, collection_name)

    def _count_collection_docs(self, collection_name: str, prof_id: Any) -> int:
        collection = getattr(self._db_client.db, collection_name)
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
            applications=self._count_collection_docs("applications", raw_prof_id),
        )

    def get_profile_snapshot(
        self, professional_id: str | None = None
    ) -> tuple[dict[str, Any], ProfileSectionCounts]:
        """Fetch full serialized profile and live section/document counts."""
        raw_doc = self._require_professional(professional_id)
        serialized = serialize_professional_doc(raw_doc)
        counts = self._build_counts(serialized, raw_doc.get("_id"))
        return (serialized, counts)

    def get_earlier_resume(self, professional_id: str | None = None) -> EarlierResume | None:
        """What the next Generalist Online Resume can keep of the last one saved, if any."""
        return find_earlier_resume(
            self._db_client, self._require_professional(professional_id)
        )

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
        for optional_key in OPTIONAL_CONTACT_FIELDS:
            if contact_dump.get(optional_key) is None:
                contact_dump.pop(optional_key, None)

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

    def _change_sections[T](
        self,
        professional_id: str | None,
        change: Callable[[dict[str, Any]], tuple[dict[str, list[Any]], T]],
    ) -> tuple[Any, T]:
        """
        Store what `change` makes of the profile's sections in one write, so that being
        stopped at any moment leaves either all of the change or none of it.

        The write asks for the sections as they were read: when another change was stored
        meanwhile, this one is worked out again instead of undoing it.
        """
        for _ in range(MAX_WRITE_ATTEMPTS):
            raw_doc = self._require_professional(professional_id)
            sections, result = change(raw_doc)
            as_read = {name: raw_doc.get(name, {"$exists": False}) for name in sections}
            written = self._db_client.db.professionals.update_one(
                {"_id": raw_doc["_id"], **as_read}, {"$set": sections}
            )
            if written.matched_count:
                return raw_doc["_id"], result
        raise ProfileBusyError

    def _with_item(
        self,
        raw_doc: Mapping[str, Any],
        section: ProfileSectionName,
        item: dict[str, Any],
        *,
        position: int | None,
        hide_on_website: Iterable[str],
    ) -> list[Any]:
        """
        The section with `item` added, or put at `position`, and with the projects hidden
        that keep the website within its cap.
        """
        entries = list(raw_doc.get(section) or [])
        if section == "projects":
            to_hide = plan_project_visibility(
                raw_doc,
                item,
                item_id=None if position is None else str(item["_id"]),
                hide_ids=hide_on_website,
            )
            hidden_ids = {str(project["_id"]) for project in to_hide}
            entries = [
                hidden_copy(entry) if str(entry.get("_id")) in hidden_ids else entry
                for entry in entries
            ]
        if position is None:
            return [*entries, item]
        entries[position] = item
        return entries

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
        item, profile, counts = self.save_item_with_skills(
            section,
            raw_payload,
            professional_id=professional_id,
            hide_on_website=hide_on_website,
        )
        return (str(item["_id"]), item, profile, counts)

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
        return self.save_item_with_skills(
            section,
            raw_payload,
            item_id=item_id,
            professional_id=professional_id,
            hide_on_website=hide_on_website,
        )

    def save_item_with_skills(  # pylint: disable=too-many-arguments
        self,
        section: ProfileSectionName,
        raw_payload: dict[str, Any],
        *,
        item_id: str | None = None,
        new_skills: Sequence[dict[str, Any]] = (),
        professional_id: str | None = None,
        hide_on_website: Iterable[str] = (),
    ) -> tuple[dict[str, Any], dict[str, Any], ProfileSectionCounts]:
        """
        Add an entry, or replace the one with `item_id`, together with the new skills it
        uses (each with its `_id`): all of them are stored, or none.
        """
        validated_item = validate_section_item_payload(section, raw_payload)
        hide_ids = list(hide_on_website)
        new_oid = ObjectId()
        target = (item_id or "").strip()

        def with_item(raw_doc: dict[str, Any]) -> tuple[dict[str, list[Any]], dict[str, Any]]:
            position = _item_position(raw_doc, section, target) if target else None
            stored_id = new_oid if position is None else raw_doc[section][position]["_id"]
            stored_item = {"_id": stored_id, **validated_item}
            if new_skills:
                raw_doc = {**raw_doc, "skills": [*(raw_doc.get("skills") or []), *new_skills]}
            if "techStackRefs" in stored_item:
                # A skill deleted since the form was opened is not linked again.
                stored_ids = {str(skill.get("_id")) for skill in raw_doc.get("skills") or []}
                stored_item["techStackRefs"] = [
                    ref for ref in stored_item["techStackRefs"] if ref in stored_ids
                ]
            changed: dict[str, list[Any]] = {"skills": raw_doc["skills"]} if new_skills else {}
            changed[section] = self._with_item(
                raw_doc, section, stored_item, position=position, hide_on_website=hide_ids
            )
            return changed, stored_item

        prof_oid, stored_item = self._change_sections(professional_id, with_item)
        profile, counts = self.get_profile_snapshot(str(prof_oid))
        return (serialize_bson_value(stored_item), profile, counts)

    def delete_section_item(
        self,
        section: ProfileSectionName,
        item_id: str,
        *,
        professional_id: str | None = None,
    ) -> tuple[int, dict[str, Any], ProfileSectionCounts]:
        """Remove an embedded item by ID, and with a skill every reference to it."""
        target = item_id.strip()

        def without_item(raw_doc: dict[str, Any]) -> tuple[dict[str, list[Any]], int]:
            position = _item_position(raw_doc, section, target)
            entries = raw_doc[section]
            following = position + 1
            changed: dict[str, list[Any]] = {section: entries[:position] + entries[following:]}
            cleaned = 0
            if section == "skills":
                for user in ("experiences", "projects"):
                    kept, removed = _without_skill(raw_doc.get(user), target)
                    if removed:
                        changed[user] = kept
                        cleaned += removed
            return changed, cleaned

        prof_oid, cleaned_refs = self._change_sections(professional_id, without_item)
        profile, counts = self.get_profile_snapshot(str(prof_oid))
        return (cleaned_refs, profile, counts)

    def _applications_by_document(
        self, owner: dict[str, Any]
    ) -> dict[str, list[DocumentApplication]]:
        """Where the applications of each resume and cover letter stand, by its ID."""
        found: dict[str, list[DocumentApplication]] = {}
        steps = {"statusHistory.stage": 1, "statusHistory.state": 1, "status": 1}
        fields = {"resumeId": 1, "coverLetterId": 1, **steps}
        for application in self._db_client.db.applications.find(owner, fields):
            if history := read_history(application):
                standing = DocumentApplication(
                    id=str(application["_id"]),
                    stage=read_text(history[-1], "stage"),
                    state=read_text(history[-1], "state"),
                )
                for doc_id in filter(None, map(application.get, ("resumeId", "coverLetterId"))):
                    found.setdefault(str(doc_id), []).append(standing)
        return found

    def list_archived_documents(
        self, *, professional_id: str | None = None
    ) -> tuple[list[ArchivedDocumentSchema], list[ArchivedDocumentSchema]]:
        """List every saved `resumes` / `coverLetters` summary, newest-first."""
        raw_doc = self._require_professional(professional_id)
        prof_oid = raw_doc["_id"]
        results: dict[DocumentArchiveCollection, list[ArchivedDocumentSchema]] = {
            "resumes": [],
            "coverLetters": [],
        }
        query = {"professionalId": build_professional_id_match(prof_oid)}
        applications = self._applications_by_document(query)
        for col_name in ("resumes", "coverLetters"):
            summaries = summarize_documents(self._archive_collection(col_name), col_name, query)
            for doc_id, summary in summaries.items():
                summary.applications = applications.get(doc_id, [])
            results[col_name] = sorted(
                summaries.values(), key=lambda item: item.generated_at, reverse=True
            )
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
