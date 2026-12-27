"""
MongoDB Database Client Module
"""

import logging
from collections.abc import Callable
from typing import Any, Literal

from bson.objectid import ObjectId
from pymongo import MongoClient

from src.config import Config
from src.utils.cloudinary_client import strip_cloudinary_version
from src.utils.document_types import DOCUMENT_TYPES, read_type

logger = logging.getLogger(__name__)

BASELINE_SINGLETON_TIERS: dict[str, str] = {
    "master_cv": "Master CV",
    "generalist_online_resume": "Generalist Online Resume",
}

_BASELINE_ROLE_ALIASES: dict[str, tuple[str, ...]] = {
    "master_cv": ("Master CV", "master-cv", "master-curriculum-vitae"),
    "generalist_online_resume": (
        "Generalist Online Resume",
        "generalist-online-resume",
        "generalist-software-engineer",
    ),
}

# Which entries a saved resume shows; the oldest ones list them in another form.
_CHOSEN_ENTRIES = {"resumeChoice": 1, "contentRefs": 1}

_LEGACY_ROLE_TO_TIER: dict[str, str] = {
    alias.lower(): tier
    for tier, aliases in _BASELINE_ROLE_ALIASES.items()
    for alias in aliases
}


def normalize_professional_id(professional_id: Any) -> Any:
    """Normalize valid 24-hex ObjectId strings to `bson.ObjectId` for consistent storage."""
    if isinstance(professional_id, ObjectId):
        return professional_id
    if isinstance(professional_id, str):
        cleaned = professional_id.strip()
        if cleaned and ObjectId.is_valid(cleaned):
            return ObjectId(cleaned)
    return professional_id


def build_professional_id_match(professional_id: Any) -> Any:
    """
    Build a MongoDB match expression covering both `ObjectId` and string representations
    when `professional_id` is a valid 24-hex ObjectId, preserving exact match otherwise.
    """
    if isinstance(professional_id, ObjectId):
        return {"$in": [professional_id, str(professional_id)]}
    if isinstance(professional_id, str):
        cleaned = professional_id.strip()
        if cleaned and ObjectId.is_valid(cleaned):
            oid = ObjectId(cleaned)
            return {"$in": [oid, str(oid)]}
    return professional_id


def _resolve_baseline_tier(template_used: Any, target_role: Any) -> str | None:
    if isinstance(template_used, str):
        document_type = read_type(template_used)
        if document_type in DOCUMENT_TYPES:
            return document_type if document_type in BASELINE_SINGLETON_TIERS else None
    if isinstance(target_role, str):
        return _LEGACY_ROLE_TO_TIER.get(target_role.strip().lower())
    return None


def _extract_pdf_url(doc: dict[str, Any]) -> str:
    final_output = doc.get("finalOutput")
    if isinstance(final_output, dict):
        pdf_url = final_output.get("pdfUrl")
        if isinstance(pdf_url, str):
            return pdf_url.strip()
    return ""


def _baseline_filter(tier: str, professional_id: Any) -> dict[str, Any]:
    """The records of a baseline resume, in every language."""
    return {
        "professionalId": build_professional_id_match(professional_id),
        "$or": [
            {"metadata.templateUsed": {"$regex": f"^{tier}(?:_|$)"}},
            {"metadata.targetRole": {"$in": list(_BASELINE_ROLE_ALIASES[tier])}},
        ],
    }


def build_baseline_singleton_filter(
    resume_data: dict[str, Any],
) -> dict[str, Any] | None:
    """
    Constructs a MongoDB deletion filter for baseline singleton resume tiers
    (`master_cv` and `generalist_online_resume`) scoped to `(professionalId, targetLanguage)`.

    Matches both `ObjectId` and string `professionalId`, versioned `metadata.templateUsed`
    prefixes (`master_cv*`, `generalist_online_resume*`), and legacy `metadata.targetRole`
    aliases. Returns None for append-only application tiers or incomplete scope metadata.
    """
    metadata = resume_data.get("metadata")
    if not isinstance(metadata, dict):
        return None

    tier = _resolve_baseline_tier(
        metadata.get("templateUsed"), metadata.get("targetRole")
    )
    if tier is None:
        return None

    professional_id = resume_data.get("professionalId")
    target_language = metadata.get("targetLanguage")
    has_valid_language = isinstance(target_language, str) and bool(target_language)
    if professional_id is None or not has_valid_language:
        return None

    return {
        **_baseline_filter(tier, professional_id),
        "metadata.targetLanguage": target_language,
    }


def connect_to_mongodb() -> Any:
    """
    A connection whose writes are confirmed once they would survive a power cut
    (`journal`), and whose operations give up instead of waiting forever for a network
    that went away.
    """
    return MongoClient(
        Config.MONGODB_URI, journal=True, timeoutMS=Config.MONGODB_TIMEOUT_MS
    )


class DatabaseClient:
    """
    Client for interacting with the MongoDB database containing professional data.
    """

    def __init__(
        self,
        client: Any | None = None,
        db: Any | None = None,
        cloudinary_cleanup: Callable[[str], Any] | None = None,
    ):
        if db is not None:
            self.client: Any = client
            self.db: Any = db
        else:
            self.client = client if client is not None else connect_to_mongodb()
            self.db = self.client[Config.DB_NAME]
        self.cloudinary_cleanup = cloudinary_cleanup

    def get_professional_data(
        self, professional_id: str | None = None
    ) -> dict[str, Any] | None:
        """
        Fetches professional data from the MongoDB database.
        If professional_id is provided, fetches that specific document.
        Otherwise, fetches the first available professional document.
        """
        print("Fetching data for professional from MongoDB...")
        if professional_id:
            return self.db.professionals.find_one({"_id": ObjectId(professional_id)})
        return self.db.professionals.find_one()

    def _remove_superseded_baselines(
        self, singleton_filter: dict[str, Any], *, kept_id: Any, kept_pdf_url: str
    ) -> int:
        """
        Remove the baseline records that the stored one, `kept_id`, replaces, then their
        PDFs. Never deletes `kept_pdf_url` (whatever version its link names) from
        Cloudinary.

        Being stopped halfway leaves an extra record or file, never a missing one, and the
        next save of the same resume removes what is left.
        """
        superseded_filter = {**singleton_filter, "_id": {"$ne": kept_id}}
        superseded_docs = list(
            self.db.resumes.find(superseded_filter, {"finalOutput.pdfUrl": 1})
        )
        delete_result = self.db.resumes.delete_many(superseded_filter)
        kept_file = strip_cloudinary_version(kept_pdf_url) if kept_pdf_url else ""
        for doc in superseded_docs:
            pdf_url = _extract_pdf_url(doc) if isinstance(doc, dict) else ""
            # A resume kept once per language is overwritten under the same name,
            # so an older version of the kept file is the kept file itself.
            if not pdf_url or (kept_file and strip_cloudinary_version(pdf_url) == kept_file):
                continue

            if self.cloudinary_cleanup is not None:
                try:
                    self.cloudinary_cleanup(pdf_url)
                except Exception as exc:  # noqa: BLE001  # pylint: disable=broad-exception-caught
                    logger.warning(
                        "Failed to clean up superseded baseline PDF URL '%s': %s",
                        pdf_url,
                        exc,
                    )
            else:
                logger.info(
                    "Superseding prior baseline resume PDF URL: %s", pdf_url
                )
        return int(getattr(delete_result, "deleted_count", len(superseded_docs)))

    @staticmethod
    def _find_existing_by_pdf_url(
        collection: Any,
        professional_id: Any,
        pdf_url: str,
    ) -> dict[str, Any] | None:
        if not pdf_url:
            return None
        query: dict[str, Any] = {"finalOutput.pdfUrl": pdf_url}
        if professional_id is not None:
            query["professionalId"] = build_professional_id_match(professional_id)
        return collection.find_one(query)

    def save_resume(self, resume_data: dict[str, Any]) -> str:
        """
        Saves a generated resume record to the database.

        Normalizes valid 24-hex `professionalId` strings to `ObjectId`, enforces
        strict per-language singleton retention for `master_cv` and
        `generalist_online_resume` (superseding prior records across both `ObjectId`
        and string IDs, legacy `templateUsed` suffixes, and legacy `targetRole` labels),
        and deduplicates repeat saves of the same `(professionalId, finalOutput.pdfUrl)`
        in place so re-saving an artifact never creates duplicate MongoDB rows.
        """
        payload = dict(resume_data)
        if "professionalId" in payload:
            payload["professionalId"] = normalize_professional_id(
                payload["professionalId"]
            )
        pdf_url = _extract_pdf_url(payload)
        singleton_filter = build_baseline_singleton_filter(payload)
        existing = self._find_existing_by_pdf_url(
            self.db.resumes, payload.get("professionalId"), pdf_url
        )

        if existing is not None:
            kept_id = existing["_id"]
            self.db.resumes.update_one({"_id": kept_id}, {"$set": payload})
        else:
            kept_id = self.db.resumes.insert_one(payload).inserted_id
        if singleton_filter is not None:
            self._remove_superseded_baselines(
                singleton_filter, kept_id=kept_id, kept_pdf_url=pdf_url
            )
        return str(kept_id)

    def get_baseline_resumes(self, tier: str, professional_id: Any) -> list[dict[str, Any]]:
        """The saved records of a baseline resume, one per language, the latest first."""
        projection = {"metadata": 1, "finalOutput.latexPromptContext": 1, **_CHOSEN_ENTRIES}
        docs = list(self.db.resumes.find(_baseline_filter(tier, professional_id), projection))
        return sorted(
            docs,
            key=lambda doc: str((doc.get("metadata") or {}).get("generatedAt") or ""),
            reverse=True,
        )

    def get_resume_entries(self, resume_id: str, professional_id: Any) -> dict[str, Any] | None:
        """What a saved resume of a person was for, and which entries it shows."""
        if professional_id is None:
            return None
        query = {
            "_id": build_professional_id_match(resume_id),
            "professionalId": build_professional_id_match(professional_id),
        }
        projection = {"metadata": 1, "finalOutput.latexPromptContext": 1, **_CHOSEN_ENTRIES}
        return self.db.resumes.find_one(query, projection)

    def save_cover_letter(self, cover_letter_data: dict[str, Any]) -> str:
        """
        Saves a generated cover letter record to the database (append-only per unique
        artifact URL; repeat saves of the same `(professionalId, finalOutput.pdfUrl)`
        update the existing record in place).
        """
        payload = dict(cover_letter_data)
        if "professionalId" in payload:
            payload["professionalId"] = normalize_professional_id(
                payload["professionalId"]
            )
        pdf_url = _extract_pdf_url(payload)
        existing = self._find_existing_by_pdf_url(
            self.db.coverLetters, payload.get("professionalId"), pdf_url
        )
        if existing is not None:
            self.db.coverLetters.update_one(
                {"_id": existing["_id"]}, {"$set": payload}
            )
            return str(existing["_id"])
        result = self.db.coverLetters.insert_one(payload)
        return str(result.inserted_id)

    def get_historical_documents(
        self,
        collection_name: Literal["resumes", "coverLetters"],
        *,
        professional_id: Any | None = None,
        limit: int = 120,
        with_latex: bool = True,
    ) -> list[dict[str, Any]]:
        """
        Fetch projected historical resumes or cover letters ordered newest-first
        for post-web strategy calibration and style-exemplar retrieval. Their LaTeX is most
        of what they weigh, so what needs none of it reads them without.
        """
        collection = (
            self.db.resumes if collection_name == "resumes" else self.db.coverLetters
        )
        query: dict[str, Any] = {}
        if professional_id is not None:
            prof_str = str(professional_id)
            branches: list[dict[str, Any]] = [{"professionalId": prof_str}]
            if ObjectId.is_valid(prof_str):
                branches.append({"professionalId": ObjectId(prof_str)})
            query = {"$or": branches}

        projection = {
            "metadata": 1,
            "finalOutput.latexPromptContext": 1,
            **_CHOSEN_ENTRIES,
            **({"finalOutput.rawLatexCode": 1} if with_latex else {}),
        }
        docs = list(collection.find(query, projection))
        docs.sort(
            key=lambda doc: str(
                (doc.get("metadata") or {}).get("generatedAt") or ""
            ),
            reverse=True,
        )
        return docs[:limit]

    def get_application_outcomes(self, professional_id: Any) -> list[dict[str, Any]]:
        """Which documents each application of a person sent, and the steps that came after."""
        fields = (
            "resumeId", "coverLetterId", "sentDocuments", "statusHistory", "status", "appliedAt",
        )  # fmt: skip
        owner = {"professionalId": build_professional_id_match(professional_id)}
        return list(self.db.applications.find(owner, dict.fromkeys(fields, 1)))
