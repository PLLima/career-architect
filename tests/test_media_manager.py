"""
Unit and API tests for the Cloudinary Visual Media Manager (EXIF-stripped dual
profile photos, PNG-to-PDF signature conversion, local cache, and MongoDB sync).
"""

from __future__ import annotations

import base64
import io
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

import httpx
from fastapi.testclient import TestClient
from PIL import Image

from src.api.app import create_app
from src.api.service import DocumentStudioService
from src.utils.cloudinary_client import (
    CloudinaryClient,
    CloudinaryCredentials,
    prepare_profile_photo_variants,
    prepare_signature_pdf,
)
from src.utils.pdf_compiler import PDFCompiler
from tests.shared_fixtures import LocalClient, cloudinary_folder_response


def _make_sample_png_bytes(width: int = 1400, height: int = 1200) -> bytes:
    img = Image.new("RGBA", (width, height), (165, 39, 51, 200))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def _make_sample_jpeg_with_exif(width: int = 1400, height: int = 1400) -> bytes:
    img = Image.new("RGB", (width, height), (40, 80, 120))
    exif = Image.Exif()
    exif[271] = "CameraCorp"
    exif[272] = "PrivateModel-GPS"
    buf = io.BytesIO()
    img.save(buf, format="JPEG", exif=exif.tobytes())
    return buf.getvalue()


class TestMediaProcessingHelpers(unittest.TestCase):
    """Test EXIF stripping, dual JPEG scaling, and signature PDF conversion."""

    def test_prepare_profile_photo_variants_strips_exif_and_scales_both_tiers(self) -> None:
        """Produce <=1000px default and <=600px light RGB baseline JPEGs with zero EXIF."""
        raw_jpeg = _make_sample_jpeg_with_exif(1600, 1200)
        default_bytes, light_bytes = prepare_profile_photo_variants(raw_jpeg)

        with Image.open(io.BytesIO(default_bytes)) as default_img:
            self.assertEqual(default_img.mode, "RGB")
            self.assertLessEqual(max(default_img.size), 1000)
            self.assertEqual(len(default_img.getexif()), 0)

        with Image.open(io.BytesIO(light_bytes)) as light_img:
            self.assertEqual(light_img.mode, "RGB")
            self.assertLessEqual(max(light_img.size), 600)
            self.assertEqual(len(light_img.getexif()), 0)

        # Also verifies RGBA PNG compositing onto white canvas
        rgba_default, rgba_light = prepare_profile_photo_variants(
            _make_sample_png_bytes(800, 800)
        )
        self.assertTrue(rgba_default.startswith(b"\xff\xd8\xff"))
        self.assertTrue(rgba_light.startswith(b"\xff\xd8\xff"))

        with self.assertRaises(ValueError):
            prepare_profile_photo_variants(b"")
        with self.assertRaises(ValueError):
            prepare_profile_photo_variants(b"not-an-image")

    def test_prepare_signature_pdf_accepts_pdf_and_converts_images(self) -> None:
        """Accept raw PDF signatures directly and convert PNG signatures into PDFs."""
        raw_pdf = b"%PDF-1.4\n%%EOF\n"
        self.assertEqual(prepare_signature_pdf(raw_pdf), raw_pdf)

        converted = prepare_signature_pdf(_make_sample_png_bytes(400, 160))
        self.assertTrue(converted.startswith(b"%PDF-"))

        with self.assertRaises(ValueError):
            prepare_signature_pdf(b"")
        with self.assertRaises(ValueError):
            prepare_signature_pdf(b"invalid-bytes")


class TestMediaManagerEndpoints(unittest.TestCase):
    """Test `/api/media/*` endpoints with isolated Cloudinary and MongoDB fakes."""

    def _build_client(
        self,
        tmp_dir: str,
        *,
        configured: bool = True,
        cloud_entries: list[dict[str, object]] | None = None,
        folder_status: int = 200,
    ) -> tuple[TestClient, MagicMock, list[str]]:
        uploaded_public_ids: list[str] = []
        stored_cloud: list[dict[str, object]] = (
            list(cloud_entries)
            if cloud_entries is not None
            else [
                {
                    "public_id": "profile-photo-default",
                    "display_name": "profile-photo-default",
                    "resource_type": "image",
                    "bytes": 9_816_517,
                    "width": 3000,
                    "height": 4000,
                    "created_at": "2026-12-01T10:00:00Z",
                    "secure_url": (
                        "https://res.cloudinary.com/demo/image/upload/v10/"
                        "profile-photo-default.jpg"
                    ),
                },
                {
                    "public_id": "signature",
                    "display_name": "signature",
                    "resource_type": "image",
                    "bytes": "not-an-int",
                    "secure_url": (
                        "https://res.cloudinary.com/demo/image/upload/v10/"
                        "signature.pdf"
                    ),
                },
            ]
        )

        def _handler(request: httpx.Request) -> httpx.Response:
            url = str(request.url)
            if "/resources/by_asset_folder" in url:
                if folder_status != 200:
                    return httpx.Response(folder_status, json={"error": "down"})
                return cloudinary_folder_response(stored_cloud)
            if url.endswith(("/image/destroy", "/raw/destroy")):
                asked = httpx.QueryParams(request.content.decode("utf-8", errors="replace"))
                target_id = asked.get("public_id", "")
                for idx, item in enumerate(stored_cloud):
                    if item.get("public_id") == target_id:
                        stored_cloud.pop(idx)
                        return httpx.Response(200, json={"result": "ok"})
                return httpx.Response(200, json={"result": "not found"})
            if "/image/upload" in url:
                body = request.content.decode("latin-1", errors="ignore")
                for candidate in (
                    "profile-photo-default-light",
                    "profile-photo-default",
                    "signature",
                ):
                    if candidate in body:
                        uploaded_public_ids.append(candidate)
                        ext = "pdf" if candidate == "signature" else "jpg"
                        return httpx.Response(
                            200,
                            json={
                                "public_id": candidate,
                                "secure_url": (
                                    f"https://res.cloudinary.com/demo/image/upload/v99/"
                                    f"{candidate}.{ext}"
                                ),
                                "bytes": 1234,
                            },
                        )
            return httpx.Response(200, content=b"\xff\xd8\xff\xe0" + b"0" * 32)

        http_client = httpx.Client(transport=httpx.MockTransport(_handler))
        creds = (
            CloudinaryCredentials(
                cloud_name="demo", api_key="key", api_secret="secret"
            )
            if configured
            else None
        )
        cloud = CloudinaryClient(credentials=creds, http_client=http_client)
        if not configured:
            cloud.credentials = None

        fake_db = MagicMock()
        fake_db.get_professional_data.return_value = {
            "_id": "prof-1",
            "metadata": {"profilePicturePath": "old.jpg"},
        }
        fake_db.db = {"professionals": MagicMock()}

        studio = DocumentStudioService(
            db_factory=lambda: fake_db,
            compiler=PDFCompiler(output_dir=tmp_dir, assets_dir=tmp_dir),
            cloudinary_client=cloud,
        )
        return (LocalClient(create_app(studio)), fake_db, uploaded_public_ids)

    def test_upload_profile_photo_and_signature_and_fetch_previews(self) -> None:
        """Upload dual photo variants + PNG signature, verify MongoDB sync and previews."""
        with tempfile.TemporaryDirectory() as tmp_dir:
            client, fake_db, uploaded = self._build_client(tmp_dir, configured=True)

            initial = client.get("/api/media/assets")
            self.assertEqual(initial.status_code, 200)
            self.assertTrue(initial.json()["cloudinary_configured"])
            self.assertEqual(len(initial.json()["assets"]), 3)
            by_name = {a["local_filename"]: a for a in initial.json()["assets"]}
            # Authoritative Cloudinary byte size is reported separately from the
            # optimized local LaTeX cache so the UI can show both accurately.
            self.assertEqual(
                by_name["ProfilePhoto.jpg"]["cloudinary_bytes"], 9_816_517
            )
            self.assertEqual(
                by_name["ProfilePhoto.jpg"]["cloudinary_url"],
                "https://res.cloudinary.com/demo/image/upload/profile-photo-default.jpg",
            )
            # Malformed `bytes` falls back to `None`; assets confirmed absent from
            # Cloudinary's folder report no cloud URL so deleted files stay gone.
            self.assertIsNone(by_name["Signature.pdf"]["cloudinary_bytes"])
            self.assertIsNone(by_name["ProfilePhoto_light.jpg"]["cloudinary_bytes"])
            self.assertEqual(by_name["ProfilePhoto_light.jpg"]["cloudinary_url"], "")

            # 1. Upload profile photo -> uploads BOTH variants & updates MongoDB metadata
            photo_b64 = base64.b64encode(_make_sample_jpeg_with_exif(1200, 1200)).decode()
            photo_resp = client.post(
                "/api/media/profile-photo",
                json={
                    "filename": "headshot.jpg",
                    "content_base64": f"data:image/jpeg;base64,{photo_b64}",
                },
            )
            self.assertEqual(photo_resp.status_code, 200)
            data = photo_resp.json()
            self.assertTrue(data["uploaded_to_cloudinary"])
            self.assertEqual(
                data["profile_picture_url"],
                "https://res.cloudinary.com/demo/image/upload/profile-photo-default.jpg",
            )
            self.assertIn("profile-photo-default", uploaded)
            self.assertIn("profile-photo-default-light", uploaded)
            self.assertTrue(os.path.isfile(os.path.join(tmp_dir, "ProfilePhoto.jpg")))
            self.assertTrue(
                os.path.isfile(os.path.join(tmp_dir, "ProfilePhoto_light.jpg"))
            )
            fake_db.db["professionals"].update_one.assert_called_once()

            # Preview local JPEG directly
            preview_jpg = client.get("/api/media/local/ProfilePhoto.jpg")
            self.assertEqual(preview_jpg.status_code, 200)
            self.assertEqual(preview_jpg.headers["content-type"], "image/jpeg")

            # 2. Upload PNG signature -> converts to PDF & uploads `signature`
            sig_b64 = base64.b64encode(_make_sample_png_bytes(300, 120)).decode()
            sig_resp = client.post(
                "/api/media/signature",
                json={"filename": "sig.png", "content_base64": sig_b64},
            )
            self.assertEqual(sig_resp.status_code, 200)
            self.assertTrue(sig_resp.json()["uploaded_to_cloudinary"])
            self.assertIn("signature", uploaded)

            preview_pdf = client.get("/api/media/local/Signature.pdf")
            self.assertEqual(preview_pdf.status_code, 200)
            self.assertEqual(preview_pdf.headers["content-type"], "application/pdf")

            self._check_downloads(client, tmp_dir)

            # Unknown filename rejected with 404 (prevents path traversal)
            self.assertEqual(
                client.get("/api/media/local/../../etc/passwd").status_code, 404
            )
            self.assertEqual(
                client.get("/api/media/local/not-allowed.png").status_code, 404
            )

            # Force sync succeeds
            sync_resp = client.post("/api/media/sync")
            self.assertEqual(sync_resp.status_code, 200)
            self.assertIn("ProfilePhoto.jpg", sync_resp.json()["synced_files"])

    def _check_downloads(self, client: TestClient, tmp_dir: str) -> None:
        """Download as a file, or save copies into a folder picked in the app."""
        download = client.get("/api/media/local/Signature.pdf?download=true")
        self.assertEqual(
            download.headers["content-disposition"], 'attachment; filename="Signature.pdf"'
        )
        with tempfile.TemporaryDirectory() as out_dir:
            saved = client.post(
                "/api/media/save-local",
                json={
                    "filenames": ["ProfilePhoto.jpg", "Signature.pdf"],
                    "destination_dir": out_dir,
                },
            )
            self.assertEqual(saved.status_code, 200, saved.text)
            self.assertEqual(
                saved.json()["saved_files"], ["ProfilePhoto.jpg", "Signature.pdf"]
            )
            with open(os.path.join(tmp_dir, "Signature.pdf"), "rb") as original:
                self.assertEqual(
                    Path(out_dir, "Signature.pdf").read_bytes(), original.read()
                )
            outside = client.post(
                "/api/media/save-local",
                json={"filenames": ["../../.env"], "destination_dir": out_dir},
            )
            self.assertEqual(outside.status_code, 404)
            self.assertEqual(outside.json()["detail"], "There is no media file named ../../.env.")
            self.assertEqual(sorted(os.listdir(out_dir)), ["ProfilePhoto.jpg", "Signature.pdf"])

    def test_an_upload_that_stops_halfway_leaves_the_old_photo_in_use(self) -> None:
        """The cloud fills this computer's copies, so it takes a new photo first."""
        with tempfile.TemporaryDirectory() as tmp_dir:
            client, fake_db, _ = self._build_client(tmp_dir)
            for name in ("ProfilePhoto.jpg", "ProfilePhoto_light.jpg"):
                Path(tmp_dir, name).write_bytes(b"old")
            photo_b64 = base64.b64encode(_make_sample_jpeg_with_exif(1200, 1200)).decode()
            payload = {"filename": "headshot.jpg", "content_base64": photo_b64}
            with (
                patch.object(
                    CloudinaryClient, "upload_profile_asset", side_effect=RuntimeError("offline")
                ),
                self.assertRaises(RuntimeError),
            ):
                client.post("/api/media/profile-photo", json=payload)
            for name in ("ProfilePhoto.jpg", "ProfilePhoto_light.jpg"):
                self.assertEqual(Path(tmp_dir, name).read_bytes(), b"old")
            fake_db.db["professionals"].update_one.assert_not_called()

    def test_saving_media_fetches_a_missing_copy_from_the_cloud(self) -> None:
        """A file only in the cloud is fetched to this computer, then saved to the folder."""
        with tempfile.TemporaryDirectory() as tmp_dir, tempfile.TemporaryDirectory() as out_dir:
            client, _, _ = self._build_client(tmp_dir, configured=True)
            self.assertFalse(os.path.isfile(os.path.join(tmp_dir, "ProfilePhoto.jpg")))
            saved = client.post(
                "/api/media/save-local",
                json={"filenames": ["ProfilePhoto.jpg"], "destination_dir": out_dir},
            )
            self.assertEqual(saved.status_code, 200, saved.text)
            self.assertEqual(saved.json()["saved_files"], ["ProfilePhoto.jpg"])
            self.assertTrue(os.path.isfile(os.path.join(tmp_dir, "ProfilePhoto.jpg")))
            self.assertEqual(
                Path(out_dir, "ProfilePhoto.jpg").read_bytes(),
                Path(tmp_dir, "ProfilePhoto.jpg").read_bytes(),
            )

    def test_a_sync_without_a_connection_says_so(self) -> None:
        """It said "Nothing to download from the cloud." as if nothing were there."""
        with tempfile.TemporaryDirectory() as tmp_dir:
            client, _, _ = self._build_client(tmp_dir)
            with patch.object(httpx.Client, "get", side_effect=httpx.ConnectError("offline")):
                offline = client.post("/api/media/sync")
            self.assertEqual(offline.status_code, 502)
            self.assertEqual(
                offline.json()["detail"],
                "Cloudinary could not be reached. Check your internet connection.",
            )
            with patch.object(CloudinaryClient, "sync_latex_assets", return_value={}):
                self.assertEqual(client.post("/api/media/sync").json()["synced_files"], [])

    def test_media_validation_errors_and_unconfigured_cloudinary(self) -> None:
        """Reject invalid base64/images and handle local-only mode without Cloudinary."""
        with tempfile.TemporaryDirectory() as tmp_dir:
            client, _, _ = self._build_client(tmp_dir, configured=False)

            local_only = client.get("/api/media/assets").json()["assets"]
            self.assertTrue(
                all(a["cloudinary_bytes"] is None for a in local_only)
            )
            self.assertTrue(all(a["cloudinary_url"] == "" for a in local_only))

            bad_b64 = client.post(
                "/api/media/profile-photo",
                json={"filename": "x.jpg", "content_base64": "!!!not-base64!!!"},
            )
            self.assertEqual(bad_b64.status_code, 400)

            bad_img = client.post(
                "/api/media/signature",
                json={
                    "filename": "bad.bin",
                    "content_base64": base64.b64encode(b"random-text").decode(),
                },
            )
            self.assertEqual(bad_img.status_code, 400)

            sync_unconf = client.post("/api/media/sync")
            self.assertEqual(sync_unconf.status_code, 400)

            missing_local = client.get("/api/media/local/ProfilePhoto.jpg")
            self.assertEqual(missing_local.status_code, 404)
            self.assertEqual(
                missing_local.json()["detail"],
                "ProfilePhoto.jpg is not on this computer or in the cloud yet.",
            )
            missing_save = client.post(
                "/api/media/save-local",
                json={"filenames": ["ProfilePhoto.jpg"], "destination_dir": tmp_dir},
            )
            self.assertEqual(missing_save.status_code, 404)

    def test_offline_folder_lookup_keeps_deterministic_delivery_urls(self) -> None:
        """When Cloudinary's Admin API cannot be reached, fallback URLs stay available."""
        with tempfile.TemporaryDirectory() as tmp_dir:
            client, _, _ = self._build_client(tmp_dir, configured=True, folder_status=500)
            assets = {
                a["local_filename"]: a for a in client.get("/api/media/assets").json()["assets"]
            }
            self.assertTrue(
                assets["ProfilePhoto_light.jpg"]["cloudinary_url"].endswith(
                    "/image/upload/profile-photo-default-light.jpg"
                )
            )
            self.assertIsNone(assets["ProfilePhoto_light.jpg"]["cloudinary_bytes"])

    def test_delete_media_asset_removes_cloud_profile_link_and_local_copy(self) -> None:
        """Deleting a managed file removes cloud + local copies and clears ProfilePhoto link."""
        with tempfile.TemporaryDirectory() as tmp_dir:
            client, fake_db, _ = self._build_client(tmp_dir, configured=True)
            local_photo = Path(tmp_dir, "ProfilePhoto.jpg")
            local_photo.write_bytes(b"\xff\xd8\xff\xe0local-photo")

            resp = client.delete("/api/media/assets/ProfilePhoto.jpg")
            self.assertEqual(resp.status_code, 200, resp.text)
            body = resp.json()
            self.assertEqual(body["filename"], "ProfilePhoto.jpg")
            self.assertTrue(body["deleted_local"])
            self.assertTrue(body["deleted_cloud"])
            self.assertFalse(local_photo.exists())
            fake_db.db["professionals"].update_one.assert_called_once_with(
                {"_id": "prof-1"},
                {"$set": {"metadata.profilePicturePath": ""}},
            )
            by_name = {a["local_filename"]: a for a in body["assets"]}
            self.assertFalse(by_name["ProfilePhoto.jpg"]["cached_locally"])
            self.assertEqual(by_name["ProfilePhoto.jpg"]["cloudinary_url"], "")
            self.assertIsNone(by_name["ProfilePhoto.jpg"]["cloudinary_bytes"])

            # Deleting a cloud-only signature removes it online without touching profilePicturePath
            fake_db.db["professionals"].update_one.reset_mock()
            sig_del = client.delete("/api/media/assets/Signature.pdf")
            self.assertEqual(sig_del.status_code, 200, sig_del.text)
            self.assertEqual(
                (sig_del.json()["deleted_local"], sig_del.json()["deleted_cloud"]),
                (False, True),
            )
            fake_db.db["professionals"].update_one.assert_not_called()

            # Deleting again when already gone returns 404
            already_gone = client.delete("/api/media/assets/Signature.pdf")
            self.assertEqual(already_gone.status_code, 404)
            self.assertEqual(
                already_gone.json()["detail"],
                "Signature.pdf is not on this computer or in the cloud.",
            )

            # Unknown and path-traversal names are rejected with 404
            self.assertEqual(client.delete("/api/media/assets/../../.env").status_code, 404)
            self.assertEqual(client.delete("/api/media/assets/other.png").status_code, 404)

    def test_delete_media_asset_resolves_custom_cloudinary_public_id_and_local_only(self) -> None:
        """Handles Dynamic Folder assets with custom public_ids and local-only mode."""
        with tempfile.TemporaryDirectory() as tmp_dir:
            custom_entries: list[dict[str, object]] = [
                {
                    "public_id": "profile-photo-default_xyz123",
                    "display_name": "profile-photo-default",
                    "resource_type": "video",
                    "bytes": 4200,
                    "secure_url": (
                        "https://res.cloudinary.com/demo/image/upload/v1/"
                        "profile-photo-default_xyz123.jpg"
                    ),
                }
            ]
            client, _, _ = self._build_client(
                tmp_dir, configured=True, cloud_entries=custom_entries
            )
            resp = client.delete("/api/media/assets/ProfilePhoto.jpg")
            self.assertEqual(resp.status_code, 200, resp.text)
            self.assertTrue(resp.json()["deleted_cloud"])

        with tempfile.TemporaryDirectory() as tmp_dir:
            local_client, _, _ = self._build_client(tmp_dir, configured=False)
            local_sig = Path(tmp_dir, "Signature.pdf")
            local_sig.write_bytes(b"%PDF-1.4\n%%EOF\n")
            resp = local_client.delete("/api/media/assets/Signature.pdf")
            self.assertEqual(resp.status_code, 200, resp.text)
            self.assertEqual(
                (resp.json()["deleted_local"], resp.json()["deleted_cloud"]),
                (True, False),
            )
            self.assertFalse(local_sig.exists())

    def test_delete_media_asset_keeps_local_copy_when_cloud_fails_and_retries_cleanly(self) -> None:
        """Cloud errors keep the local copy; retrying after a cut finishes deletion."""
        with tempfile.TemporaryDirectory() as tmp_dir:
            client, fake_db, _ = self._build_client(tmp_dir, configured=True)
            local_photo = Path(tmp_dir, "ProfilePhoto.jpg")
            local_photo.write_bytes(b"\xff\xd8\xff\xe0keep-me")

            with patch.object(
                CloudinaryClient, "delete_profile_asset", side_effect=httpx.ConnectError("offline")
            ):
                failed = client.delete("/api/media/assets/ProfilePhoto.jpg")
            self.assertEqual(failed.status_code, 502)
            self.assertIn("so the copy on this computer was kept", failed.json()["detail"])
            self.assertTrue(local_photo.exists())
            fake_db.db["professionals"].update_one.assert_not_called()

            # Simulate interruption after cloud delete (cloud gone, local copy still present)
            with (
                patch("src.api.media_routes._remove_local_media_file", side_effect=OSError("cut")),
                self.assertRaises(OSError),
            ):
                client.delete("/api/media/assets/ProfilePhoto.jpg")
            self.assertTrue(local_photo.exists())

            # Retrying finishes removing the remaining local copy after cloud deletion
            retried = client.delete("/api/media/assets/ProfilePhoto.jpg")
            self.assertEqual(retried.status_code, 200, retried.text)
            self.assertEqual(
                (retried.json()["deleted_local"], retried.json()["deleted_cloud"]),
                (True, False),
            )
            self.assertFalse(local_photo.exists())


if __name__ == "__main__":
    unittest.main()
