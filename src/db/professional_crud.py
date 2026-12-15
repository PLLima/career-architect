"""
MongoDB CRUD repository for the `professionals` profile document and archived
`resumes` / `coverLetters` records, adhering strictly to `def-database-structure.md`.
"""

from __future__ import annotations

import datetime
import hashlib
import logging
import os
import tempfile
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

import httpx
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
from src.db.client import DatabaseClient, build_professional_id_match
from src.utils.pdf_compiler import render_pdf_page_png

logger = logging.getLogger(__name__)

_PNG_MAGIC = b"\x89PNG\r\n\x1a\n"
_MAX_REMOTE_PDF_BYTES = 15 * 1024 * 1024
_ALLOWED_PREVIEW_HOSTS = frozenset({"res.cloudinary.com"})
_DEFAULT_PREVIEW_CACHE_DIR = (
    Path(tempfile.gettempdir()) / "career_architect_archive_previews"
)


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


def _format_archived_doc(
    doc: dict[str, Any], collection: DocumentArchiveCollection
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
        has_latex=bool(str(final_out.get("rawLatexCode") or "").strip()),
    )


def _preview_cache_path(
    cache_dir: Path,
    collection_name: DocumentArchiveCollection,
    doc_id: str,
    pdf_url: str,
) -> Path:
    digest = hashlib.sha256(
        f"{collection_name}:{doc_id}:{pdf_url}".encode()
    ).hexdigest()[:24]
    return cache_dir / f"{digest}.png"


def _resolve_preview_source(
    pdf_url: str, *, output_root: Path
) -> tuple[str, str]:
    """Validate that `pdf_url` is an HTTPS Cloudinary URL or local output PDF."""
    cleaned = pdf_url.strip()
    parsed = urlparse(cleaned)
    if parsed.scheme in {"http", "https"}:
        hostname = (parsed.hostname or "").lower()
        if parsed.scheme != "https" or hostname not in _ALLOWED_PREVIEW_HOSTS:
            raise ValueError(
                "Only HTTPS Cloudinary PDFs or local output PDFs can be previewed."
            )
        return ("remote", cleaned)

    resolved_root = output_root.resolve()
    resolved_target = Path(cleaned).resolve()
    try:
        resolved_target.relative_to(resolved_root)
    except ValueError as exc:
        raise ValueError(
            "Local PDF preview path must reside inside the output directory."
        ) from exc
    if resolved_target.suffix.lower() != ".pdf" or not resolved_target.is_file():
        raise FileNotFoundError(f"Local preview PDF not found: {cleaned}")
    return ("local", str(resolved_target))


def _rasterize_preview_source(kind: str, source: str) -> bytes:
    """Rasterize page 1 of a validated local or remote Cloudinary PDF into PNG bytes."""
    if kind == "local":
        return render_pdf_page_png(source, 1, dpi=110)

    try:
        with httpx.Client(timeout=10.0, follow_redirects=False) as client:
            resp = client.get(source)
    except httpx.HTTPError as exc:
        raise RuntimeError(f"Failed to download archived PDF: {exc}") from exc

    if resp.status_code != 200:
        raise RuntimeError(
            f"Archived PDF download returned HTTP {resp.status_code}."
        )
    content = resp.content
    if len(content) > _MAX_REMOTE_PDF_BYTES or b"%PDF" not in content[:1024]:
        raise RuntimeError("Archived URL did not return a valid PDF document.")

    tmp_path = ""
    try:
        with tempfile.NamedTemporaryFile(suffix=".pdf", delete=False) as tmp:
            tmp.write(content)
            tmp_path = tmp.name
        return render_pdf_page_png(tmp_path, 1, dpi=110)
    finally:
        if tmp_path and os.path.exists(tmp_path):
            os.unlink(tmp_path)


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

    def _count_collection_docs(
        self, collection_name: DocumentArchiveCollection, prof_id: Any
    ) -> int:
        collection = (
            self._db_client.db.resumes
            if collection_name == "resumes"
            else self._db_client.db.coverLetters
        )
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

    def create_section_item(
        self,
        section: ProfileSectionName,
        raw_payload: dict[str, Any],
        *,
        professional_id: str | None = None,
    ) -> tuple[str, dict[str, Any], dict[str, Any], ProfileSectionCounts]:
        """Validate and append a new embedded item with a fresh BSON ObjectId."""
        raw_doc = self._require_professional(professional_id)
        prof_oid = raw_doc["_id"]
        validated_item = validate_section_item_payload(section, raw_payload)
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
    ) -> tuple[dict[str, Any], dict[str, Any], ProfileSectionCounts]:
        """Validate and replace an existing embedded item in place while preserving `_id`."""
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
        self, *, professional_id: str | None = None, limit: int = 120
    ) -> tuple[list[ArchivedDocumentSchema], list[ArchivedDocumentSchema]]:
        """List saved `resumes` and `coverLetters` ordered newest-first."""
        raw_doc = self._require_professional(professional_id)
        prof_oid = raw_doc["_id"]
        results: dict[DocumentArchiveCollection, list[ArchivedDocumentSchema]] = {
            "resumes": [],
            "coverLetters": [],
        }
        projection = {
            "metadata": 1,
            "finalOutput.pdfUrl": 1,
            "finalOutput.rawLatexCode": 1,
        }
        query = {"professionalId": build_professional_id_match(prof_oid)}
        for col_name in ("resumes", "coverLetters"):
            collection = (
                self._db_client.db.resumes
                if col_name == "resumes"
                else self._db_client.db.coverLetters
            )
            docs = list(collection.find(query, projection))
            formatted = [_format_archived_doc(d, col_name) for d in docs]
            formatted.sort(key=lambda item: item.generated_at, reverse=True)
            results[col_name] = formatted[:limit]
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
        collection = (
            self._db_client.db.resumes
            if collection_name == "resumes"
            else self._db_client.db.coverLetters
        )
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

    def get_archived_document_preview_png(
        self,
        collection_name: DocumentArchiveCollection,
        doc_id: str,
        *,
        professional_id: str | None = None,
        cache_dir: Path | None = None,
        output_root: Path | None = None,
    ) -> bytes:
        """Return cached or freshly rasterized page-1 PNG bytes for an archived PDF."""
        raw_doc = self._require_professional(professional_id)
        prof_oid = raw_doc["_id"]
        collection = (
            self._db_client.db.resumes
            if collection_name == "resumes"
            else self._db_client.db.coverLetters
        )
        existing = collection.find_one(
            {
                "_id": _build_id_match(doc_id),
                "professionalId": build_professional_id_match(prof_oid),
            },
            {"finalOutput.pdfUrl": 1},
        )
        if not isinstance(existing, dict):
            raise ProfileItemNotFoundError(
                f"Archived document '{doc_id}' not found in '{collection_name}'."
            )

        final_out = existing.get("finalOutput")
        pdf_url = (
            str(final_out.get("pdfUrl") or "").strip()
            if isinstance(final_out, dict)
            else ""
        )
        if not pdf_url:
            raise ProfileItemNotFoundError(
                f"Archived document '{doc_id}' has no PDF URL to preview."
            )

        target_cache = cache_dir or _DEFAULT_PREVIEW_CACHE_DIR
        cache_file = _preview_cache_path(
            target_cache, collection_name, doc_id, pdf_url
        )
        if cache_file.is_file():
            cached = cache_file.read_bytes()
            if cached.startswith(_PNG_MAGIC):
                return cached

        kind, source = _resolve_preview_source(
            pdf_url, output_root=output_root or (Path.cwd() / "output")
        )
        png_bytes = _rasterize_preview_source(kind, source)
        try:
            target_cache.mkdir(parents=True, exist_ok=True)
            cache_file.write_bytes(png_bytes)
        except OSError as exc:
            logger.debug("Skipping archive preview cache write: %s", exc)
        return png_bytes
