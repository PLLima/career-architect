"""
FastAPI routes for the Cloudinary Visual Media Manager (`ProfilePhoto.jpg`,
`ProfilePhoto_light.jpg`, and `Signature.pdf`).
"""

from __future__ import annotations

import base64
import binascii
import os
from typing import Any

import httpx
from fastapi import FastAPI, HTTPException
from fastapi.responses import Response
from pydantic import BaseModel, Field

from src.api.local_downloads import (
    LocalSaveResponse,
    local_save_errors,
    save_files_to_folder,
)
from src.config import Config
from src.utils.cloudinary_client import (
    MANAGED_LATEX_ASSETS,
    CloudinaryLatexAssetSpec,
    prepare_profile_photo_variants,
    prepare_signature_pdf,
)
from src.utils.pdf_compiler import render_pdf_page_png
from src.utils.safe_files import write_file


class ManagedMediaAssetSchema(BaseModel):
    """Metadata for a single managed profile media file."""

    local_filename: str
    cloudinary_name: str
    asset_format: str
    cached_locally: bool
    local_bytes: int | None = None
    cloudinary_bytes: int | None = None
    cloudinary_url: str = ""
    # Of the cloud original; unknown while offline or before the first upload.
    width: int | None = None
    height: int | None = None
    uploaded_at: str = ""


class MediaAssetsResponse(BaseModel):
    """List of managed visual assets and Cloudinary availability status."""

    cloudinary_configured: bool
    assets: list[ManagedMediaAssetSchema]


class MediaSaveRequest(BaseModel):
    """Managed media files to copy into a folder picked on this computer."""

    filenames: list[str] = Field(min_length=1, max_length=len(MANAGED_LATEX_ASSETS))
    destination_dir: str = Field(min_length=1, max_length=1024)


class MediaUploadRequest(BaseModel):
    """Base64-encoded image or PDF upload payload."""

    filename: str
    content_base64: str
    sync_to_cloudinary: bool = True


class ProfilePhotoUploadResponse(BaseModel):
    """Result of EXIF-stripped dual profile photo processing and upload."""

    uploaded_to_cloudinary: bool
    original_bytes: int
    default_bytes: int
    light_bytes: int
    profile_picture_url: str
    assets: list[ManagedMediaAssetSchema]


class SignatureUploadResponse(BaseModel):
    """Result of handwritten signature PDF conversion and upload."""

    uploaded_to_cloudinary: bool
    bytes_written: int
    signature_url: str
    assets: list[ManagedMediaAssetSchema]


class MediaSyncResponse(BaseModel):
    """Result of forcing a Cloudinary -> local cache refresh."""

    synced_files: list[str]
    assets: list[ManagedMediaAssetSchema]


class MediaDeleteResponse(BaseModel):
    """Result of deleting a managed profile photo or signature file."""

    filename: str
    deleted_local: bool
    deleted_cloud: bool
    assets: list[ManagedMediaAssetSchema]


def _decode_base64_payload(content_base64: str) -> bytes:
    cleaned = (content_base64 or "").strip()
    if "," in cleaned and cleaned.lower().startswith("data:"):
        cleaned = cleaned.split(",", 1)[1]
    try:
        raw = base64.b64decode(cleaned, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise HTTPException(
            status_code=400, detail=f"Invalid base64 payload: {exc}"
        ) from exc
    if not raw:
        raise HTTPException(status_code=400, detail="Uploaded file is empty.")
    return raw


def _store_assets(
    studio: Any, contents: dict[str, bytes], *, sync_to_cloudinary: bool
) -> tuple[bool, dict[str, str]]:
    """
    Keep new versions of managed files. The cloud takes them first, because this
    computer's copies are filled from there: an upload that fails or is interrupted
    leaves the old ones in use here. Returns whether they were uploaded, and the address
    of each.
    """
    cloud = studio.get_cloudinary_client()
    uploads = sync_to_cloudinary and cloud.is_configured()
    addresses: dict[str, str] = {}
    if uploads:
        for filename, content in contents.items():
            stored = cloud.upload_profile_asset(content, spec=MANAGED_LATEX_ASSETS[filename])
            addresses[filename] = stored.secure_url
    target_dir = _assets_dir_for(studio)
    os.makedirs(target_dir, exist_ok=True)
    for filename, content in contents.items():
        write_file(os.path.join(target_dir, filename), content)
    return uploads, addresses


def _update_profile_picture_url(
    studio: Any, profile_url: str, *, allow_empty: bool = False
) -> None:
    """Persist the updated Cloudinary default photo URL into MongoDB `metadata`."""
    if not profile_url and not allow_empty:
        return
    try:
        db_client = studio.create_db_client()
        prof = db_client.get_professional_data()
        if not prof or "_id" not in prof:
            return
        db_client.db["professionals"].update_one(
            {"_id": prof["_id"]},
            {"$set": {"metadata.profilePicturePath": profile_url}},
        )
    except Exception:  # noqa: BLE001  # pylint: disable=broad-exception-caught
        return


def _remove_local_media_file(local_path: str) -> bool:
    """Remove a cached media file if present on this computer."""
    try:
        os.unlink(local_path)
    except FileNotFoundError:
        return False
    return True


def _delete_media_asset(studio: Any, filename: str) -> MediaDeleteResponse:
    """
    Delete a managed media file from Cloudinary first, then clear its profile link
    and remove this computer's copy. An interruption or cloud error leaves the local
    copy in place so trying again finishes cleanly without a gap.
    """
    spec = MANAGED_LATEX_ASSETS.get(filename)
    if spec is None:
        raise HTTPException(status_code=404, detail=f"There is no media file named {filename}.")
    local_path = os.path.join(_assets_dir_for(studio), spec.local_filename)
    has_local = os.path.isfile(local_path)
    cloud = studio.get_cloudinary_client()
    deleted_cloud = False
    if cloud.is_configured():
        try:
            deleted_cloud = cloud.delete_profile_asset(spec=spec)
        except (httpx.HTTPError, OSError, RuntimeError, ValueError) as exc:
            raise HTTPException(
                status_code=502,
                detail=(
                    "Could not delete this file from the cloud, so the copy on this "
                    "computer was kept. Check your internet connection and try again."
                ),
            ) from exc
    if not has_local and not deleted_cloud:
        raise HTTPException(
            status_code=404,
            detail=f"{filename} is not on this computer or in the cloud.",
        )
    if spec.local_filename == "ProfilePhoto.jpg":
        _update_profile_picture_url(studio, "", allow_empty=True)
    deleted_local = _remove_local_media_file(local_path)
    return MediaDeleteResponse(
        filename=spec.local_filename,
        deleted_local=deleted_local,
        deleted_cloud=deleted_cloud,
        assets=_serialize_managed_assets(studio),
    )


def _assets_dir_for(studio: Any) -> str:
    getter = getattr(studio, "get_latex_assets_dir", None)
    if callable(getter):
        return str(getter())
    return str(getattr(studio, "latex_assets_dir", Config.LATEX_ASSETS_DIR))


def _serialize_managed_assets(studio: Any) -> list[ManagedMediaAssetSchema]:
    cloud = studio.get_cloudinary_client()
    return [
        ManagedMediaAssetSchema(**item)
        for item in cloud.list_managed_profile_assets(_assets_dir_for(studio))
    ]


def _register_media_read_routes(api: FastAPI, studio: Any) -> None:
    @api.get("/api/media/assets", response_model=MediaAssetsResponse)
    def get_media_assets() -> MediaAssetsResponse:
        cloud = studio.get_cloudinary_client()
        return MediaAssetsResponse(
            cloudinary_configured=cloud.is_configured(),
            assets=_serialize_managed_assets(studio),
        )

    @api.get("/api/media/local/{filename}")
    def get_local_media_asset(
        filename: str, as_png: bool = False, download: bool = False
    ) -> Response:
        spec, path = _local_media_path(studio, filename)
        if spec.asset_format == "pdf" and as_png:
            png_bytes = render_pdf_page_png(path, page_number=1, dpi=150)
            return Response(
                content=png_bytes,
                media_type="image/png",
                headers={"Cache-Control": "no-store"},
            )
        with open(path, "rb") as handle:
            content = handle.read()
        media_type = "application/pdf" if spec.asset_format == "pdf" else "image/jpeg"
        headers = {"Cache-Control": "no-store"}
        if download:
            headers["Content-Disposition"] = f'attachment; filename="{spec.local_filename}"'
        return Response(content=content, media_type=media_type, headers=headers)

    @api.post("/api/media/save-local", response_model=LocalSaveResponse)
    def save_media_locally(req: MediaSaveRequest) -> LocalSaveResponse:
        """Copy managed media into a folder picked in the desktop app."""
        files: list[tuple[str, bytes]] = []
        for filename in req.filenames:
            spec, path = _local_media_path(studio, filename)
            with open(path, "rb") as handle:
                files.append((spec.local_filename, handle.read()))
        with local_save_errors():
            folder, saved = save_files_to_folder(files, req.destination_dir)
        return LocalSaveResponse(destination_dir=folder, saved_files=saved, count=len(saved))


def _local_media_path(studio: Any, filename: str) -> tuple[CloudinaryLatexAssetSpec, str]:
    """
    A managed asset and the path of its copy on this computer, fetched from the
    cloud first when missing; 404 for an unknown or unavailable asset.
    """
    spec = MANAGED_LATEX_ASSETS.get(filename)
    if spec is None:
        raise HTTPException(status_code=404, detail=f"There is no media file named {filename}.")
    target_dir = _assets_dir_for(studio)
    path = os.path.join(target_dir, spec.local_filename)
    if not os.path.isfile(path):
        cloud = studio.get_cloudinary_client()
        if cloud.is_configured():
            cloud.sync_latex_assets(target_dir, filenames=[spec.local_filename], force=False)
    if not os.path.isfile(path):
        raise HTTPException(
            status_code=404,
            detail=f"{filename} is not on this computer or in the cloud yet.",
        )
    return spec, path


def _register_media_write_routes(api: FastAPI, studio: Any) -> None:
    @api.post("/api/media/profile-photo", response_model=ProfilePhotoUploadResponse)
    def upload_profile_photo(req: MediaUploadRequest) -> ProfilePhotoUploadResponse:
        raw_bytes = _decode_base64_payload(req.content_base64)
        try:
            default_bytes, light_bytes = prepare_profile_photo_variants(raw_bytes)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

        uploaded, addresses = _store_assets(
            studio,
            {"ProfilePhoto.jpg": default_bytes, "ProfilePhoto_light.jpg": light_bytes},
            sync_to_cloudinary=req.sync_to_cloudinary,
        )
        profile_url = addresses.get("ProfilePhoto.jpg", "")
        _update_profile_picture_url(studio, profile_url)

        return ProfilePhotoUploadResponse(
            uploaded_to_cloudinary=uploaded,
            original_bytes=len(raw_bytes),
            default_bytes=len(default_bytes),
            light_bytes=len(light_bytes),
            profile_picture_url=profile_url,
            assets=_serialize_managed_assets(studio),
        )

    @api.post("/api/media/signature", response_model=SignatureUploadResponse)
    def upload_signature(req: MediaUploadRequest) -> SignatureUploadResponse:
        raw_bytes = _decode_base64_payload(req.content_base64)
        try:
            pdf_bytes = prepare_signature_pdf(raw_bytes)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

        uploaded, addresses = _store_assets(
            studio, {"Signature.pdf": pdf_bytes}, sync_to_cloudinary=req.sync_to_cloudinary
        )
        return SignatureUploadResponse(
            uploaded_to_cloudinary=uploaded,
            bytes_written=len(pdf_bytes),
            signature_url=addresses.get("Signature.pdf", ""),
            assets=_serialize_managed_assets(studio),
        )

    @api.post("/api/media/sync", response_model=MediaSyncResponse)
    def sync_media_assets() -> MediaSyncResponse:
        cloud = studio.get_cloudinary_client()
        if not cloud.is_configured():
            raise HTTPException(
                status_code=400,
                detail="Cloud storage is not set up, so there is nothing to sync.",
            )
        synced = cloud.sync_latex_assets(_assets_dir_for(studio), force=True)
        # Nothing came: because nothing is there, or because nobody answered.
        if not synced:
            answered, problem = cloud.ping()
            if not answered:
                raise HTTPException(status_code=502, detail=problem)
        return MediaSyncResponse(
            synced_files=sorted(synced.keys()),
            assets=_serialize_managed_assets(studio),
        )

    @api.delete("/api/media/assets/{filename}", response_model=MediaDeleteResponse)
    def delete_media_asset(filename: str) -> MediaDeleteResponse:
        return _delete_media_asset(studio, filename)


def register_media_manager_routes(api: FastAPI, studio: Any) -> None:
    """Register `/api/media/*` endpoints for profile photo and signature management."""
    _register_media_read_routes(api, studio)
    _register_media_write_routes(api, studio)
