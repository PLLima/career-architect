"""
Cloudinary raw-document upload and cleanup client following def-cloudinary-structure.md.
"""

import hashlib
import io
import logging
import os
import re
import time
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any
from urllib.parse import unquote, urlparse

import httpx
from PIL import Image, ImageOps, UnidentifiedImageError

from src.config import Config
from src.utils.safe_files import write_file

logger = logging.getLogger(__name__)

_VERSION_SEGMENT_RE = re.compile(r"(/(?:raw|image)/upload)/v\d+/")
_ASSET_AFTER_UPLOAD_RE = re.compile(r"/(raw|image)/upload/(?:v\d+/)?(.+)$")

_DOCUMENT_NAME_RE = re.compile(r"_(?:resume|cover-letter)\.pdf$", re.IGNORECASE)

_BASELINE_ASSET_TOKENS: dict[str, tuple[str, ...]] = {
    "master_cv": ("_master-cv_", "_master-curriculum-vitae_"),
    "generalist_online_resume": (
        "_generalist-online-resume_",
        "_generalist-software-engineer_",
    ),
}

# Resumes kept once per language are published under one name each, overwritten
# at every publish: links to them, older ones included, open the newest PDF
# instead of a file the previous publish deleted.
_BASELINE_PUBLIC_NAMES: dict[str, str] = {
    "master_cv": "master-cv",
    "generalist_online_resume": "generalist-online-resume",
}


@dataclass(frozen=True)
class CloudinaryLatexAssetSpec:
    """Mapping between a LaTeX filename and its Cloudinary profile asset."""

    local_filename: str
    cloudinary_name: str
    asset_format: str
    resource_type: str = "image"


MANAGED_LATEX_ASSETS: dict[str, CloudinaryLatexAssetSpec] = {
    "ProfilePhoto.jpg": CloudinaryLatexAssetSpec(
        local_filename="ProfilePhoto.jpg",
        cloudinary_name="profile-photo-default",
        asset_format="jpg",
        resource_type="image",
    ),
    "ProfilePhoto_light.jpg": CloudinaryLatexAssetSpec(
        local_filename="ProfilePhoto_light.jpg",
        cloudinary_name="profile-photo-default-light",
        asset_format="jpg",
        resource_type="image",
    ),
    "Signature.pdf": CloudinaryLatexAssetSpec(
        local_filename="Signature.pdf",
        cloudinary_name="signature",
        asset_format="pdf",
        resource_type="image",
    ),
}


_PROFILE_PHOTO_OPTIMIZATION_TARGETS: dict[str, tuple[int, int, int]] = {
    # (max_edge_px, jpeg_quality, reencode_size_threshold_bytes)
    # 600 px at 2.1 cm = 725 PPI; 1000 px at 2.4 cm = 1,058 PPI.
    "ProfilePhoto_light.jpg": (600, 88, 200_000),
    "ProfilePhoto.jpg": (1000, 92, 500_000),
}


def optimize_cached_profile_photo(raw_bytes: bytes, filename: str) -> bytes:
    """
    Downscale oversized or progressive local cached profile photos to a crisp,
    baseline RGB JPEG with EXIF stripped. Prevents multi-megapixel embedded
    images (e.g. 3812x3812) from inflating PDFs or exhausting WebKitGTK's
    Canvas2D command buffer in preview viewers. Cloudinary originals are untouched.
    """
    target = _PROFILE_PHOTO_OPTIMIZATION_TARGETS.get(filename)
    if target is None or not raw_bytes:
        return raw_bytes

    max_edge_px, quality, size_threshold = target
    try:
        with Image.open(io.BytesIO(raw_bytes)) as opened:
            is_progressive = bool(opened.info.get("progressive") or opened.info.get("progression"))
            img = ImageOps.exif_transpose(opened)
            width, height = img.size
            needs_resize = max(width, height) > max_edge_px
            needs_reencode = any(
                (
                    needs_resize,
                    is_progressive,
                    len(raw_bytes) > size_threshold,
                    img.mode != "RGB",
                )
            )
            if not needs_reencode:
                return raw_bytes

            rgb_img = img.convert("RGB")
            if needs_resize:
                rgb_img.thumbnail((max_edge_px, max_edge_px), Image.Resampling.LANCZOS)

            output = io.BytesIO()
            rgb_img.save(
                output,
                format="JPEG",
                quality=quality,
                optimize=True,
                progressive=False,
            )
            return output.getvalue()
    except (UnidentifiedImageError, OSError, ValueError):
        return raw_bytes


def optimize_cached_profile_photo_file(file_path: str, filename: str) -> bool:
    """
    Atomically optimize an already-cached local profile photo file in place when
    it exceeds the local resolution/size target. Returns True if rewritten.
    """
    if filename not in _PROFILE_PHOTO_OPTIMIZATION_TARGETS or not os.path.exists(
        file_path
    ):
        return False
    try:
        with open(file_path, "rb") as handle:
            original = handle.read()
    except OSError:
        return False

    optimized = optimize_cached_profile_photo(original, filename)
    if optimized == original:
        return False

    try:
        write_file(file_path, optimized)
        logger.info(
            "Optimized local cached asset '%s' (%d -> %d bytes).",
            filename,
            len(original),
            len(optimized),
        )
        return True
    except OSError:
        return False


def prepare_profile_photo_variants(raw_bytes: bytes) -> tuple[bytes, bytes]:
    """
    Strip EXIF metadata and produce both managed baseline RGB JPEG variants:
    `(ProfilePhoto.jpg [<=1000px], ProfilePhoto_light.jpg [<=600px])`.
    """
    if not raw_bytes:
        raise ValueError("Uploaded profile photo is empty.")
    try:
        with Image.open(io.BytesIO(raw_bytes)) as opened:
            transposed = ImageOps.exif_transpose(opened)
            if transposed.mode in {"RGBA", "LA", "P"}:
                rgba = transposed.convert("RGBA")
                canvas = Image.new("RGB", rgba.size, (255, 255, 255))
                canvas.paste(rgba, mask=rgba.split()[-1])
                base_rgb = canvas
            else:
                base_rgb = transposed.convert("RGB")
    except (UnidentifiedImageError, OSError, ValueError) as exc:
        raise ValueError(f"Invalid image file: {exc}") from exc

    def _encode(max_edge: int, quality: int) -> bytes:
        copy_img = base_rgb.copy()
        if max(copy_img.size) > max_edge:
            copy_img.thumbnail((max_edge, max_edge), Image.Resampling.LANCZOS)
        buf = io.BytesIO()
        copy_img.save(
            buf,
            format="JPEG",
            quality=quality,
            optimize=True,
            progressive=False,
        )
        return buf.getvalue()

    return (_encode(1000, 92), _encode(600, 88))


def prepare_signature_pdf(raw_bytes: bytes) -> bytes:
    """
    Validate an uploaded PDF signature or convert an image signature (PNG/JPEG/WebP)
    into a clean, EXIF-free single-page PDF for LaTeX `\\includegraphics`.
    """
    if not raw_bytes:
        raise ValueError("Uploaded signature file is empty.")
    if raw_bytes.startswith(b"%PDF-"):
        return raw_bytes
    try:
        with Image.open(io.BytesIO(raw_bytes)) as opened:
            transposed = ImageOps.exif_transpose(opened)
            if transposed.mode in {"RGBA", "LA", "P"}:
                rgba = transposed.convert("RGBA")
                canvas = Image.new("RGB", rgba.size, (255, 255, 255))
                canvas.paste(rgba, mask=rgba.split()[-1])
                rgb_img = canvas
            else:
                rgb_img = transposed.convert("RGB")
            buf = io.BytesIO()
            rgb_img.save(buf, format="PDF", resolution=150.0)
            return buf.getvalue()
    except (UnidentifiedImageError, OSError, ValueError) as exc:
        raise ValueError(
            f"Signature must be a valid PDF or image (PNG/JPEG/WebP): {exc}"
        ) from exc


def _has_valid_asset_magic_bytes(data: bytes, asset_format: str) -> bool:
    fmt = asset_format.lower()
    if fmt in {"jpg", "jpeg"}:
        return data.startswith(b"\xff\xd8\xff")
    if fmt == "pdf":
        return data.startswith(b"%PDF-")
    if fmt == "png":
        return data.startswith(b"\x89PNG\r\n\x1a\n")
    return len(data) > 0


@dataclass(frozen=True)
class CloudinaryCredentials:
    """Resolved Cloudinary API credentials."""

    cloud_name: str
    api_key: str
    api_secret: str


@dataclass(frozen=True)
class CloudinaryUploadResult:
    """Structured result returned after uploading a PDF to Cloudinary."""

    public_id: str
    secure_url: str
    bytes_uploaded: int | None = None


def parse_cloudinary_url(cloudinary_url: str) -> CloudinaryCredentials | None:
    """Parse `cloudinary://<api_key>:<api_secret>@<cloud_name>` into credentials."""
    raw = cloudinary_url.strip()
    if not raw:
        return None
    parsed = urlparse(raw)
    if parsed.scheme != "cloudinary":
        return None
    if not parsed.username or not parsed.password or not parsed.hostname:
        return None
    return CloudinaryCredentials(
        cloud_name=unquote(parsed.hostname),
        api_key=unquote(parsed.username),
        api_secret=unquote(parsed.password),
    )


def build_cloudinary_asset_folder(
    document_type: str,
    language: str,
    root_folder: str = "portfolio",
) -> str:
    """
    Build the Cloudinary Media Library `asset_folder` matching def-cloudinary-structure.md:
    `portfolio/{resumes|cover-letters}/{language}`.
    """
    folder_type = "resumes" if document_type == "resume" else "cover-letters"
    normalized_lang = language.strip().lower().replace("_", "-")
    root = root_folder.strip("/")
    return f"{root}/{folder_type}/{normalized_lang}"


def build_cloudinary_public_id(
    pdf_path: str,
    document_type: str,
    language: str,
    root_folder: str = "portfolio",
) -> str:
    """
    Build the Cloudinary raw `public_id` matching def-cloudinary-structure.md:
    `portfolio/{resumes|cover-letters}/{language}/{filename.pdf}`.
    """
    asset_folder = build_cloudinary_asset_folder(
        document_type=document_type,
        language=language,
        root_folder=root_folder,
    )
    filename = os.path.basename(pdf_path)
    return f"{asset_folder}/{filename}"


def build_baseline_filename(
    strategy: str, language: str, document_type: str = "resume"
) -> str | None:
    """
    The fixed file name of a resume kept once per language, such as
    `generalist-online-resume_en_resume.pdf`, or None for every other document.
    """
    slug = _BASELINE_PUBLIC_NAMES.get(strategy) if document_type == "resume" else None
    if slug is None:
        return None
    normalized_lang = language.strip().lower().replace("_", "-")
    return f"{slug}_{normalized_lang}_resume.pdf"


def strip_cloudinary_version(url: str) -> str:
    """Remove `/v<digits>/` version segments from Cloudinary delivery URLs."""
    return _VERSION_SEGMENT_RE.sub(r"\1/", url, count=1)


def extract_asset_info_from_url(url: str) -> tuple[str, str] | None:
    """
    Extract `(resource_type, public_id)` from a Cloudinary `/raw/upload/` or
    legacy `/image/upload/` PDF URL. Raw assets retain their file extension;
    image-typed PDFs omit the extension per Cloudinary's destroy API contract.
    """
    parsed = urlparse(url)
    if parsed.scheme not in ("http", "https") or "cloudinary.com" not in parsed.netloc:
        return None
    match = _ASSET_AFTER_UPLOAD_RE.search(parsed.path)
    if not match:
        return None
    resource_type = match.group(1)
    public_id = unquote(match.group(2)).lstrip("/")
    if resource_type == "image" and public_id.lower().endswith(".pdf"):
        public_id = public_id[:-4]
    return (resource_type, public_id)


def published_pdf_addresses(url: str) -> list[str]:
    """
    Where the PDF saved under `url` can be, most likely first.

    Some records name the folder in the address of a PDF that was uploaded as an image, whose
    public ID has no folder: the stored address finds nothing, and the last one here does.
    """
    asset = extract_asset_info_from_url(url)
    if asset is None:
        return [url]
    kind, other = ("raw", "image") if asset[0] == "raw" else ("image", "raw")
    addresses = [url, url.replace(f"/{kind}/upload/", f"/{other}/upload/", 1)]
    root, _, path = strip_cloudinary_version(url).partition(f"/{kind}/upload/")
    folder, _, name = path.rpartition("/")
    if folder and _DOCUMENT_NAME_RE.search(name):
        addresses.append(f"{root}/image/upload/{name}")
    return addresses


def sign_cloudinary_params(params: dict[str, str], api_secret: str) -> str:
    """Compute Cloudinary's SHA-1 API signature over sorted request parameters."""
    filtered = {
        key: str(val)
        for key, val in params.items()
        if val is not None and str(val) != ""
    }
    serialized = "&".join(f"{key}={filtered[key]}" for key in sorted(filtered))
    digest_input = f"{serialized}{api_secret}".encode()
    return hashlib.sha1(digest_input).hexdigest()


class CloudinaryClient:
    """
    Minimal, strongly-typed Cloudinary HTTP client for `resource_type="raw"` PDFs.
    """

    def __init__(
        self,
        credentials: CloudinaryCredentials | None = None,
        root_folder: str = Config.CLOUDINARY_ROOT_FOLDER,
        timeout: float = Config.CLOUDINARY_TIMEOUT,
        http_client: httpx.Client | None = None,
    ):
        self.credentials = (
            credentials if credentials is not None else self._resolve_credentials()
        )
        self.root_folder = root_folder
        self.timeout = timeout
        self._http_client = http_client

    @staticmethod
    def _resolve_credentials() -> CloudinaryCredentials | None:
        if Config.CLOUDINARY_URL:
            parsed = parse_cloudinary_url(Config.CLOUDINARY_URL)
            if parsed is not None:
                return parsed
        if all(
            (
                Config.CLOUDINARY_CLOUD_NAME,
                Config.CLOUDINARY_API_KEY,
                Config.CLOUDINARY_API_SECRET,
            )
        ):
            return CloudinaryCredentials(
                cloud_name=Config.CLOUDINARY_CLOUD_NAME,
                api_key=Config.CLOUDINARY_API_KEY,
                api_secret=Config.CLOUDINARY_API_SECRET,
            )
        return None

    def is_configured(self) -> bool:
        """Return True when valid Cloudinary credentials are available."""
        return self.credentials is not None

    def ping(self, *, timeout: float = 3.0) -> tuple[bool, str]:
        """Verify live Cloudinary API connectivity and credentials via Admin `/ping`."""
        if self.credentials is None:
            return (False, "The cloud storage is not set up.")

        endpoint = (
            f"https://api.cloudinary.com/v1_1/{self.credentials.cloud_name}/ping"
        )
        auth = (self.credentials.api_key, self.credentials.api_secret)
        try:
            if self._http_client is not None:
                response = self._http_client.get(endpoint, auth=auth)
            else:
                transport = httpx.HTTPTransport(retries=1)
                with httpx.Client(timeout=timeout, transport=transport) as client:
                    response = client.get(endpoint, auth=auth)
            if response.status_code == 200:
                return (True, "The cloud storage is connected.")
            return (
                False,
                "Cloudinary refused the connection. Check its values in the settings file.",
            )
        except Exception:  # noqa: BLE001  # pylint: disable=broad-exception-caught
            return (False, "Cloudinary could not be reached. Check your internet connection.")

    def _require_credentials(self) -> CloudinaryCredentials:
        if self.credentials is None:
            raise RuntimeError(
                "Cloudinary is not set up. Follow the setup steps in the README."
            )
        return self.credentials

    def _post(
        self,
        url: str,
        *,
        data: dict[str, str],
        files: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        if self._http_client is not None:
            response = self._http_client.post(url, data=data, files=files)
        else:
            with httpx.Client(timeout=self.timeout) as client:
                response = client.post(url, data=data, files=files)
        response.raise_for_status()
        payload = response.json()
        if not isinstance(payload, dict):
            raise TypeError("Unexpected non-object response from Cloudinary API.")
        return payload

    def upload_document(
        self,
        pdf_path: str,
        *,
        document_type: str,
        language: str,
        overwrite: bool = True,
        public_filename: str | None = None,
    ) -> CloudinaryUploadResult:
        """
        Upload a compiled PDF to Cloudinary with `resource_type="raw"` and return
        a versionless delivery URL matching def-cloudinary-structure.md.

        With `public_filename` (see `build_baseline_filename`) the PDF replaces the
        one published under that name and the CDN copy is invalidated. Its URL then
        keeps the `/v<version>/` segment: Cloudinary serves the newest file whatever
        version a link names, and the new segment keeps browsers, which may cache a
        raw file for 30 days, from showing the previous PDF.
        """
        creds = self._require_credentials()
        if not os.path.exists(pdf_path):
            raise FileNotFoundError(f"PDF file not found for upload: {pdf_path}")

        asset_folder = build_cloudinary_asset_folder(
            document_type=document_type,
            language=language,
            root_folder=self.root_folder,
        )
        public_id = build_cloudinary_public_id(
            pdf_path=public_filename or pdf_path,
            document_type=document_type,
            language=language,
            root_folder=self.root_folder,
        )
        timestamp = str(int(time.time()))
        signed_params = {
            "asset_folder": asset_folder,
            "overwrite": "true" if overwrite else "false",
            "public_id": public_id,
            "timestamp": timestamp,
        }
        if public_filename:
            signed_params["invalidate"] = "true"
        signature = sign_cloudinary_params(signed_params, creds.api_secret)

        endpoint = (
            f"https://api.cloudinary.com/v1_1/{creds.cloud_name}/raw/upload"
        )
        form_data = {
            **signed_params,
            "api_key": creds.api_key,
            "signature": signature,
        }

        with open(pdf_path, "rb") as pdf_handle:
            payload = self._post(
                endpoint,
                data=form_data,
                files={
                    "file": (
                        os.path.basename(pdf_path),
                        pdf_handle,
                        "application/pdf",
                    )
                },
            )

        raw_url = str(payload.get("secure_url") or payload.get("url") or "")
        if not raw_url:
            raise RuntimeError("Cloudinary upload response omitted secure_url.")

        clean_url = raw_url if public_filename else strip_cloudinary_version(raw_url)
        raw_bytes = payload.get("bytes")
        return CloudinaryUploadResult(
            public_id=str(payload.get("public_id") or public_id),
            secure_url=clean_url,
            bytes_uploaded=int(raw_bytes) if isinstance(raw_bytes, int) else None,
        )

    def _destroy_asset(self, *, resource_type: str, public_id: str) -> bool:
        """Execute a signed Cloudinary destroy call with CDN cache invalidation."""
        creds = self._require_credentials()
        timestamp = str(int(time.time()))
        signed_params = {
            "invalidate": "true",
            "public_id": public_id,
            "timestamp": timestamp,
        }
        signature = sign_cloudinary_params(signed_params, creds.api_secret)
        endpoint = (
            f"https://api.cloudinary.com/v1_1/{creds.cloud_name}"
            f"/{resource_type}/destroy"
        )
        form_data = {
            **signed_params,
            "api_key": creds.api_key,
            "signature": signature,
        }
        payload = self._post(endpoint, data=form_data)
        return payload.get("result") == "ok"

    def delete_document_by_url(self, asset_url: str) -> bool:
        """
        Delete a PDF from Cloudinary given its delivery URL, wherever
        `published_pdf_addresses` finds it, so that no public copy is left behind.
        Returns True if deleted, or False if Cloudinary has no such file.
        """
        assets = map(extract_asset_info_from_url, published_pdf_addresses(asset_url))
        return any(
            self._destroy_asset(resource_type=asset[0], public_id=asset[1])
            for asset in assets
            if asset is not None
        )

    def cleanup_superseded_baseline_assets(
        self,
        *,
        language: str,
        strategy: str,
        keep_public_id: str,
    ) -> list[str]:
        """
        Scan the Cloudinary Dynamic Folder `portfolio/resumes/{language}` and destroy
        superseded baseline PDFs (both `raw` and legacy `image` uploads) matching the
        active tier (`master_cv` or `generalist_online_resume`), while preserving
        `keep_public_id`, the other baseline tier, and all targeted/networking resumes.
        """
        tokens = _BASELINE_ASSET_TOKENS.get(strategy)
        if tokens is None or not self.is_configured():
            return []

        creds = self._require_credentials()
        folder = build_cloudinary_asset_folder(
            document_type="resume",
            language=language,
            root_folder=self.root_folder,
        )
        endpoint = (
            f"https://api.cloudinary.com/v1_1/{creds.cloud_name}"
            "/resources/by_asset_folder"
        )
        response = self._get(
            endpoint,
            params={"asset_folder": folder, "max_results": 100},
            auth=(creds.api_key, creds.api_secret),
        )
        if response.status_code != 200:
            return []

        payload = response.json()
        resources = payload.get("resources") if isinstance(payload, dict) else None
        if not isinstance(resources, list):
            return []

        deleted: list[str] = []
        keep_norm = keep_public_id.strip()
        for item in resources:
            if not isinstance(item, dict):
                continue
            res_public_id = str(item.get("public_id") or "").strip()
            if not res_public_id or res_public_id == keep_norm:
                continue
            res_display = str(item.get("display_name") or "").strip().lower()
            haystack = f"{res_public_id.lower()} {res_display}"
            if not any(token in haystack for token in tokens):
                continue
            res_type = str(item.get("resource_type") or "raw").strip().lower()
            if res_type not in {"raw", "image"}:
                res_type = "raw"
            if self._destroy_asset(resource_type=res_type, public_id=res_public_id):
                deleted.append(res_public_id)
        return deleted

    def _get(
        self,
        url: str,
        *,
        params: dict[str, Any] | None = None,
        auth: tuple[str, str] | None = None,
    ) -> httpx.Response:
        if self._http_client is not None:
            return self._http_client.get(url, params=params, auth=auth)
        with httpx.Client(timeout=self.timeout, follow_redirects=True) as client:
            return client.get(url, params=params, auth=auth)

    def _fetch_profile_assets_metadata(
        self, creds: CloudinaryCredentials
    ) -> tuple[dict[str, dict[str, Any]], bool]:
        """
        Query Cloudinary's Dynamic Folder API (`portfolio/images/profile`) to obtain
        authoritative delivery URLs, public IDs, and byte sizes indexed by
        `display_name` / `public_id`. Also reports whether Cloudinary answered cleanly.
        """
        folder = f"{self.root_folder.strip('/')}/images/profile"
        endpoint = (
            f"https://api.cloudinary.com/v1_1/{creds.cloud_name}"
            "/resources/by_asset_folder"
        )
        resolved: dict[str, dict[str, Any]] = {}
        try:
            response = self._get(
                endpoint,
                params={"asset_folder": folder, "max_results": 50},
                auth=(creds.api_key, creds.api_secret),
            )
            if response.status_code != 200:
                return resolved, False
            payload = response.json()
            resources = payload.get("resources") if isinstance(payload, dict) else None
            if not isinstance(resources, list):
                return resolved, False
            for item in resources:
                if not isinstance(item, dict):
                    continue
                secure_url = str(item.get("secure_url") or item.get("url") or "").strip()
                if not secure_url:
                    continue
                raw_bytes = item.get("bytes")
                byte_size = int(raw_bytes) if isinstance(raw_bytes, int) else None
                entry = {
                    "url": secure_url,
                    "public_id": str(item.get("public_id") or "").strip(),
                    "resource_type": str(item.get("resource_type") or "").strip().lower(),
                    "bytes": byte_size,
                    "width": item.get("width"),
                    "height": item.get("height"),
                    "uploaded_at": str(item.get("last_updated") or item.get("created_at") or ""),
                }
                for key_field in ("display_name", "public_id"):
                    key_val = str(item.get(key_field) or "").strip().lower()
                    if key_val:
                        resolved[key_val] = entry
                        resolved[os.path.basename(key_val)] = entry
            return resolved, True
        except Exception as exc:  # noqa: BLE001  # pylint: disable=broad-exception-caught
            logger.debug("Cloudinary profile folder lookup failed: %s", exc)
        return resolved, False

    def _resolve_profile_assets_metadata(
        self, creds: CloudinaryCredentials
    ) -> dict[str, dict[str, Any]]:
        """
        Query Cloudinary's Dynamic Folder API (`portfolio/images/profile`) to obtain
        authoritative delivery URLs and byte sizes indexed by `display_name` / `public_id`.
        """
        return self._fetch_profile_assets_metadata(creds)[0]

    def _resolve_profile_asset_urls(
        self, creds: CloudinaryCredentials
    ) -> dict[str, str]:
        """Return authoritative delivery URLs indexed by normalized asset name."""
        meta = self._resolve_profile_assets_metadata(creds)
        return {key: str(val["url"]) for key, val in meta.items() if val.get("url")}

    def sync_latex_assets(
        self,
        target_dir: str,
        *,
        filenames: Sequence[str] | None = None,
        force: bool = False,
    ) -> dict[str, str]:
        """
        Ensure required LaTeX image/signature assets (`ProfilePhoto.jpg`,
        `ProfilePhoto_light.jpg`, `Signature.pdf`) are cached locally from
        Cloudinary's `portfolio/images/profile` folder.
        """
        creds = self._require_credentials()
        os.makedirs(target_dir, exist_ok=True)

        requested = (
            list(filenames) if filenames is not None else list(MANAGED_LATEX_ASSETS)
        )
        synced: dict[str, str] = {}
        missing_specs: list[CloudinaryLatexAssetSpec] = []

        for name in requested:
            spec = MANAGED_LATEX_ASSETS.get(name)
            if spec is None:
                continue
            dest_path = os.path.join(target_dir, spec.local_filename)
            if not force and os.path.exists(dest_path) and os.path.getsize(dest_path) > 0:
                optimize_cached_profile_photo_file(dest_path, spec.local_filename)
                synced[spec.local_filename] = os.path.abspath(dest_path)
            else:
                missing_specs.append(spec)

        if not missing_specs:
            return synced

        folder_urls = self._resolve_profile_asset_urls(creds)
        for spec in missing_specs:
            url = folder_urls.get(spec.cloudinary_name.lower()) or (
                f"https://res.cloudinary.com/{creds.cloud_name}/"
                f"{spec.resource_type}/upload/{spec.cloudinary_name}.{spec.asset_format}"
            )
            dest_path = os.path.join(target_dir, spec.local_filename)
            try:
                response = self._get(url)
                response.raise_for_status()
                raw_bytes = response.content
                if not _has_valid_asset_magic_bytes(raw_bytes, spec.asset_format):
                    raise ValueError(
                        f"Downloaded bytes for '{spec.local_filename}' did not match "
                        f"expected {spec.asset_format.upper()} signature."
                    )
                cached_bytes = optimize_cached_profile_photo(
                    raw_bytes, spec.local_filename
                )
                write_file(dest_path, cached_bytes)
                synced[spec.local_filename] = os.path.abspath(dest_path)
            except Exception as exc:  # noqa: BLE001  # pylint: disable=broad-exception-caught
                logger.warning(
                    "Failed to sync LaTeX asset '%s' from Cloudinary: %s",
                    spec.local_filename,
                    exc,
                )
        return synced

    def upload_profile_asset(
        self,
        raw_bytes: bytes,
        *,
        spec: CloudinaryLatexAssetSpec,
    ) -> CloudinaryUploadResult:
        """
        Upload a managed profile visual asset (`ProfilePhoto.jpg`,
        `ProfilePhoto_light.jpg`, or `Signature.pdf`) into Cloudinary's
        `{root}/images/profile` Dynamic Folder.
        """
        creds = self._require_credentials()
        asset_folder = f"{self.root_folder.strip('/')}/images/profile"
        timestamp = str(int(time.time()))
        signed_params = {
            "asset_folder": asset_folder,
            "invalidate": "true",
            "overwrite": "true",
            "public_id": spec.cloudinary_name,
            "timestamp": timestamp,
        }
        signature = sign_cloudinary_params(signed_params, creds.api_secret)
        endpoint = (
            f"https://api.cloudinary.com/v1_1/{creds.cloud_name}"
            f"/{spec.resource_type}/upload"
        )
        form_data = {
            **signed_params,
            "api_key": creds.api_key,
            "signature": signature,
        }
        mime = "application/pdf" if spec.asset_format == "pdf" else "image/jpeg"
        payload = self._post(
            endpoint,
            data=form_data,
            files={"file": (spec.local_filename, raw_bytes, mime)},
        )
        raw_url = str(payload.get("secure_url") or payload.get("url") or "")
        if not raw_url:
            raise RuntimeError("Cloudinary upload response omitted secure_url.")
        clean_url = strip_cloudinary_version(raw_url)
        raw_bytes_count = payload.get("bytes")
        return CloudinaryUploadResult(
            public_id=str(payload.get("public_id") or spec.cloudinary_name),
            secure_url=clean_url,
            bytes_uploaded=(
                int(raw_bytes_count) if isinstance(raw_bytes_count, int) else len(raw_bytes)
            ),
        )

    def delete_profile_asset(self, *, spec: CloudinaryLatexAssetSpec) -> bool:
        """
        Delete a managed profile visual asset from Cloudinary (`portfolio/images/profile`)
        with CDN cache invalidation. Returns True if Cloudinary deleted a file, or False
        when no matching cloud copy existed.
        """
        creds = self._require_credentials()
        folder_meta, _ = self._fetch_profile_assets_metadata(creds)
        entry = folder_meta.get(spec.cloudinary_name.lower())
        candidates: list[tuple[str, str]] = []
        if entry and entry.get("public_id"):
            res_type = str(entry.get("resource_type") or spec.resource_type)
            if res_type not in {"image", "raw"}:
                res_type = spec.resource_type
            candidates.append((res_type, str(entry["public_id"])))
        default_pair = (spec.resource_type, spec.cloudinary_name)
        if default_pair not in candidates:
            candidates.append(default_pair)
        for res_type, public_id in candidates:
            if self._destroy_asset(resource_type=res_type, public_id=public_id):
                return True
        return False

    def list_managed_profile_assets(self, target_dir: str) -> list[dict[str, Any]]:
        """Inspect local cache and Cloudinary metadata for all managed profile assets."""
        creds = self.credentials
        folder_meta, folder_ok = (
            self._fetch_profile_assets_metadata(creds) if creds else ({}, False)
        )
        assets: list[dict[str, Any]] = []
        for spec in MANAGED_LATEX_ASSETS.values():
            local_path = os.path.join(target_dir, spec.local_filename)
            cached = os.path.isfile(local_path) and os.path.getsize(local_path) > 0
            local_bytes = os.path.getsize(local_path) if cached else None
            cloud_url = ""
            cloud_bytes: int | None = None
            details: dict[str, Any] = {}
            if creds is not None:
                entry = folder_meta.get(spec.cloudinary_name.lower())
                if entry and entry.get("url"):
                    cloud_url = strip_cloudinary_version(str(entry["url"]))
                elif not folder_ok:
                    cloud_url = (
                        f"https://res.cloudinary.com/{creds.cloud_name}/"
                        f"{spec.resource_type}/upload/{spec.cloudinary_name}.{spec.asset_format}"
                    )
                if entry and isinstance(entry.get("bytes"), int):
                    cloud_bytes = int(entry["bytes"])
                details = entry or {}
            width, height = details.get("width"), details.get("height")
            assets.append(
                {
                    "local_filename": spec.local_filename,
                    "cloudinary_name": spec.cloudinary_name,
                    "asset_format": spec.asset_format,
                    "cached_locally": cached,
                    "local_bytes": local_bytes,
                    "cloudinary_bytes": cloud_bytes,
                    "cloudinary_url": cloud_url,
                    "width": width if isinstance(width, int) else None,
                    "height": height if isinstance(height, int) else None,
                    "uploaded_at": str(details.get("uploaded_at") or ""),
                }
            )
        return assets
