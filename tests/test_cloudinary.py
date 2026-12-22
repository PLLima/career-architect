"""
Unit tests for Cloudinary raw PDF uploads, versionless URL normalization, and cleanup.
"""

import io
import tempfile
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

import httpx
from PIL import Image

from src.config import Config
from src.utils.cloudinary_client import (
    CloudinaryClient,
    CloudinaryCredentials,
    build_baseline_filename,
    build_cloudinary_asset_folder,
    build_cloudinary_public_id,
    extract_asset_info_from_url,
    extract_public_id_from_url,
    optimize_cached_profile_photo,
    optimize_cached_profile_photo_file,
    parse_cloudinary_url,
    published_pdf_addresses,
    sign_cloudinary_params,
    strip_cloudinary_version,
)
from tests.shared_fixtures import cloudinary_folder_response


class TestCloudinaryClient(unittest.TestCase):
    """Test cases for Cloudinary asset paths, signatures, uploads, and deletions."""

    def test_parse_cloudinary_url_valid_and_invalid(self):
        """Verify CLOUDINARY_URL parsing supports valid URIs and rejects invalid ones."""
        creds = parse_cloudinary_url("cloudinary://mykey:mysecret@mycloud")
        self.assertEqual(
            creds,
            CloudinaryCredentials(
                cloud_name="mycloud",
                api_key="mykey",
                api_secret="mysecret",
            ),
        )
        self.assertIsNone(parse_cloudinary_url(""))
        self.assertIsNone(parse_cloudinary_url("https://example.com"))
        self.assertIsNone(parse_cloudinary_url("cloudinary://onlycloud"))

    def test_public_id_and_version_stripping_follow_spec(self):
        """Verify paths match def-cloudinary-structure.md and strip version numbers."""
        resume_id = build_cloudinary_public_id(
            "output/resumes/pt-br/2026-12-09_22-00-00_swe_acme_france_pt-br_resume.pdf",
            document_type="resume",
            language="pt-br",
        )
        self.assertEqual(
            resume_id,
            "portfolio/resumes/pt-br/2026-12-09_22-00-00_swe_acme_france_pt-br_resume.pdf",
        )

        cl_id = build_cloudinary_public_id(
            "/tmp/2026-12-09_22-00-00_swe_acme_france_fr_cover-letter.pdf",
            document_type="cover_letter",
            language="FR",
        )
        self.assertEqual(
            cl_id,
            "portfolio/cover-letters/fr/2026-12-09_22-00-00_swe_acme_france_fr_cover-letter.pdf",
        )

        versioned = (
            "https://res.cloudinary.com/demo/raw/upload/v1730001234/"
            "portfolio/resumes/en/test_resume.pdf"
        )
        versionless = (
            "https://res.cloudinary.com/demo/raw/upload/"
            "portfolio/resumes/en/test_resume.pdf"
        )
        self.assertEqual(strip_cloudinary_version(versioned), versionless)
        self.assertEqual(strip_cloudinary_version(versionless), versionless)
        self.assertEqual(
            extract_public_id_from_url(versioned),
            "portfolio/resumes/en/test_resume.pdf",
        )
        self.assertEqual(
            extract_public_id_from_url(versionless),
            "portfolio/resumes/en/test_resume.pdf",
        )
        self.assertEqual(
            build_cloudinary_asset_folder("resume", "pt-br"),
            "portfolio/resumes/pt-br",
        )
        self.assertEqual(
            build_cloudinary_asset_folder("cover_letter", "FR"),
            "portfolio/cover-letters/fr",
        )
        self.assertEqual(
            extract_asset_info_from_url(versioned),
            ("raw", "portfolio/resumes/en/test_resume.pdf"),
        )
        legacy_image_pdf = (
            "https://res.cloudinary.com/demo/image/upload/v1730001234/"
            "2026-12-07_19-49-03_generalist-online-resume_none_none_en_resume.pdf"
        )
        self.assertEqual(
            strip_cloudinary_version(legacy_image_pdf),
            "https://res.cloudinary.com/demo/image/upload/"
            "2026-12-07_19-49-03_generalist-online-resume_none_none_en_resume.pdf",
        )
        self.assertEqual(
            extract_asset_info_from_url(legacy_image_pdf),
            (
                "image",
                "2026-12-07_19-49-03_generalist-online-resume_none_none_en_resume",
            ),
        )
        self.assertIsNone(extract_public_id_from_url("output/resumes/en/local.pdf"))

    def test_sign_cloudinary_params_is_deterministic(self):
        """Verify SHA-1 signature sorts parameters alphabetically and ignores empties."""
        sig_a = sign_cloudinary_params(
            {"timestamp": "1700000000", "public_id": "portfolio/resumes/en/a.pdf", "empty": ""},
            "secret123",
        )
        sig_b = sign_cloudinary_params(
            {"public_id": "portfolio/resumes/en/a.pdf", "timestamp": "1700000000"},
            "secret123",
        )
        self.assertEqual(sig_a, sig_b)
        self.assertEqual(len(sig_a), 40)

    def test_upload_document_uses_raw_endpoint_and_strips_version(self) -> None:
        """Verify upload_document posts to /raw/upload and returns a versionless URL."""
        captured: dict[str, object] = {}

        def _handler(request: httpx.Request) -> httpx.Response:
            captured["url"] = str(request.url)
            captured["method"] = request.method
            return httpx.Response(
                200,
                json={
                    "public_id": "portfolio/resumes/en/sample_resume.pdf",
                    "secure_url": (
                        "https://res.cloudinary.com/demo/raw/upload/v999999999/"
                        "portfolio/resumes/en/sample_resume.pdf"
                    ),
                    "bytes": 42000,
                },
            )

        transport = httpx.MockTransport(_handler)
        creds = CloudinaryCredentials("demo", "key123", "secret456")

        with (
            tempfile.TemporaryDirectory() as tmp_dir,
            httpx.Client(transport=transport) as mock_http,
        ):
            pdf_file = Path(tmp_dir) / "sample_resume.pdf"
            pdf_file.write_bytes(b"%PDF-1.4 mock")

            client = CloudinaryClient(credentials=creds, http_client=mock_http)
            self.assertTrue(client.is_configured())
            result = client.upload_document(
                str(pdf_file), document_type="resume", language="en"
            )

        self.assertEqual(
            captured["url"], "https://api.cloudinary.com/v1_1/demo/raw/upload"
        )
        self.assertEqual(
            result.secure_url,
            "https://res.cloudinary.com/demo/raw/upload/portfolio/resumes/en/sample_resume.pdf",
        )
        self.assertEqual(result.bytes_uploaded, 42000)

    def test_resumes_kept_once_per_language_get_one_fixed_name(self) -> None:
        """Every publish of the generalist resume or the Master CV replaces one file."""
        self.assertEqual(
            build_baseline_filename("generalist_online_resume", "en"),
            "generalist-online-resume_en_resume.pdf",
        )
        self.assertEqual(
            build_baseline_filename("master_cv", "pt_BR"), "master-cv_pt-br_resume.pdf"
        )
        for strategy in ("targeted_resume", "networking_resume", "cover_letter"):
            self.assertIsNone(build_baseline_filename(strategy, "en"))
        self.assertIsNone(build_baseline_filename("generalist_online_resume", "en", "cover_letter"))

    def test_a_fixed_name_overwrites_invalidates_and_keeps_the_version(self) -> None:
        """
        Links the website or anyone else kept still open the newest PDF, and the
        new version in the link keeps a browser from showing a cached older one.
        """
        captured: dict[str, bytes] = {}
        stored_url = (
            "https://res.cloudinary.com/demo/raw/upload/v1766400000/"
            "portfolio/resumes/en/generalist-online-resume_en_resume.pdf"
        )

        def _handler(request: httpx.Request) -> httpx.Response:
            captured["body"] = request.read()
            return httpx.Response(
                200,
                json={
                    "public_id": "portfolio/resumes/en/generalist-online-resume_en_resume.pdf",
                    "secure_url": stored_url,
                },
            )

        creds = CloudinaryCredentials("demo", "key123", "secret456")
        with (
            tempfile.TemporaryDirectory() as tmp_dir,
            httpx.Client(transport=httpx.MockTransport(_handler)) as mock_http,
        ):
            pdf_file = Path(tmp_dir) / "2026-12-22_04-04-45_generalist_en_resume.pdf"
            pdf_file.write_bytes(b"%PDF-1.4 mock")
            client = CloudinaryClient(credentials=creds, http_client=mock_http)
            with patch("src.utils.cloudinary_client.time.time", return_value=1766400000):
                result = client.upload_document(
                    str(pdf_file),
                    document_type="resume",
                    language="en",
                    public_filename="generalist-online-resume_en_resume.pdf",
                )

        body = captured["body"].decode("utf-8", errors="replace")
        self.assertIn("portfolio/resumes/en/generalist-online-resume_en_resume.pdf", body)
        self.assertNotIn("2026-12-22_04-04-45", body.split('name="file"')[0])
        self.assertIn('name="invalidate"\r\n\r\ntrue', body)
        self.assertIn('name="overwrite"\r\n\r\ntrue', body)
        expected_signature = sign_cloudinary_params(
            {
                "asset_folder": "portfolio/resumes/en",
                "invalidate": "true",
                "overwrite": "true",
                "public_id": "portfolio/resumes/en/generalist-online-resume_en_resume.pdf",
                "timestamp": "1766400000",
            },
            "secret456",
        )
        self.assertIn(expected_signature, body)
        self.assertEqual(result.secure_url, stored_url)

    def test_delete_document_by_url_handles_cloudinary_and_local_paths(self):
        """Verify delete_document_by_url destroys Cloudinary URLs and ignores local paths."""
        mock_http = MagicMock(spec=httpx.Client)
        mock_response = MagicMock()
        mock_response.json.return_value = {"result": "ok"}
        mock_http.post.return_value = mock_response

        creds = CloudinaryCredentials("demo", "key123", "secret456")
        client = CloudinaryClient(credentials=creds, http_client=mock_http)

        # Local path must not trigger network calls
        self.assertFalse(client.delete_document_by_url("output/resumes/en/doc.pdf"))
        mock_http.post.assert_not_called()

        # Cloudinary raw URL triggers signed /raw/destroy with invalidate=true
        deleted = client.delete_document_by_url(
            "https://res.cloudinary.com/demo/raw/upload/portfolio/resumes/en/old.pdf"
        )
        self.assertTrue(deleted)
        call_args = mock_http.post.call_args
        self.assertEqual(
            call_args.args[0], "https://api.cloudinary.com/v1_1/demo/raw/destroy"
        )
        self.assertEqual(
            call_args.kwargs["data"]["public_id"],
            "portfolio/resumes/en/old.pdf",
        )
        self.assertEqual(call_args.kwargs["data"]["invalidate"], "true")

        # Legacy Cloudinary image-typed PDF triggers /image/destroy without .pdf extension
        deleted_legacy = client.delete_document_by_url(
            "https://res.cloudinary.com/demo/image/upload/2026-12-07_old_resume.pdf"
        )
        self.assertTrue(deleted_legacy)
        legacy_call = mock_http.post.call_args
        self.assertEqual(
            legacy_call.args[0], "https://api.cloudinary.com/v1_1/demo/image/destroy"
        )
        self.assertEqual(
            legacy_call.kwargs["data"]["public_id"],
            "2026-12-07_old_resume",
        )
        self.assertEqual(legacy_call.kwargs["data"]["invalidate"], "true")

    def test_a_pdf_is_found_and_deleted_where_older_uploads_put_it(self):
        """A record can name a folder that the public ID of an image upload does not have."""
        cloud = "https://res.cloudinary.com/demo"
        name = "2026-11-18_21-25-00_analyst_acme_france_en_resume"
        stored = f"{cloud}/raw/upload/v17/portfolio/resumes/en/{name}.pdf"
        self.assertEqual(
            published_pdf_addresses(stored),
            [
                stored,
                f"{cloud}/image/upload/v17/portfolio/resumes/en/{name}.pdf",
                f"{cloud}/image/upload/{name}.pdf",
            ],
        )
        self.assertEqual(
            published_pdf_addresses(f"{cloud}/image/upload/{name}.pdf"),
            [f"{cloud}/image/upload/{name}.pdf", f"{cloud}/raw/upload/{name}.pdf"],
        )
        # Only a resume or a letter is looked for without its folder, never an image.
        self.assertEqual(
            len(published_pdf_addresses(f"{cloud}/raw/upload/portfolio/images/signature.pdf")), 2
        )
        self.assertEqual(published_pdf_addresses("output/a.pdf"), ["output/a.pdf"])

        http = MagicMock(spec=httpx.Client)
        http.post.return_value.json.side_effect = [
            {"result": "not found"}, {"result": "not found"}, {"result": "ok"}
        ]
        credentials = CloudinaryCredentials("demo", "key123", "secret456")
        client = CloudinaryClient(credentials=credentials, http_client=http)
        self.assertTrue(client.delete_document_by_url(stored))
        last = http.post.call_args
        self.assertTrue(last.args[0].endswith("/demo/image/destroy"))
        self.assertEqual(last.kwargs["data"]["public_id"], name)

    def test_sync_latex_assets_downloads_and_caches_profile_and_signature_files(
        self,
    ) -> None:
        """
        Verify sync_latex_assets resolves URLs from Cloudinary `portfolio/images/profile`,
        validates JPEG/PDF magic bytes, writes locally, and skips already-cached assets.
        """
        calls: list[str] = []

        def _handler(request: httpx.Request) -> httpx.Response:
            url = str(request.url)
            calls.append(url)
            if "/resources/by_asset_folder" in url:
                return cloudinary_folder_response(
                    [
                        {
                            "display_name": "profile-photo-default-light",
                            "public_id": "profile-photo-default-light",
                            "secure_url": (
                                "https://res.cloudinary.com/demo/image/upload/"
                                "v100/profile-photo-default-light.jpg"
                            ),
                        },
                        {
                            "display_name": "signature",
                            "public_id": "signature",
                            "secure_url": (
                                "https://res.cloudinary.com/demo/image/upload/"
                                "v100/signature.pdf"
                            ),
                        },
                    ]
                )
            if url.endswith("profile-photo-default-light.jpg"):
                return httpx.Response(200, content=b"\xff\xd8\xff\xe0MOCKJPEG")
            if url.endswith("signature.pdf"):
                return httpx.Response(200, content=b"%PDF-1.4\n%MOCKSIGNATURE\n")
            return httpx.Response(404)

        creds = CloudinaryCredentials("demo", "key123", "secret456")
        with (
            tempfile.TemporaryDirectory() as tmp_dir,
            httpx.Client(transport=httpx.MockTransport(_handler)) as mock_http,
        ):
            client = CloudinaryClient(credentials=creds, http_client=mock_http)
            synced = client.sync_latex_assets(
                tmp_dir, filenames=("ProfilePhoto_light.jpg", "Signature.pdf")
            )
            self.assertIn("ProfilePhoto_light.jpg", synced)
            self.assertIn("Signature.pdf", synced)
            self.assertTrue(
                (Path(tmp_dir) / "ProfilePhoto_light.jpg").read_bytes().startswith(b"\xff\xd8\xff")
            )
            self.assertTrue(
                (Path(tmp_dir) / "Signature.pdf").read_bytes().startswith(b"%PDF-")
            )

            # Second sync skips already-cached files without any HTTP calls
            calls.clear()
            cached = client.sync_latex_assets(
                tmp_dir, filenames=("ProfilePhoto_light.jpg", "Signature.pdf")
            )
            self.assertEqual(set(cached.keys()), {"ProfilePhoto_light.jpg", "Signature.pdf"})
            self.assertEqual(calls, [])

    def test_optimize_cached_profile_photo_downscales_oversized_progressive_jpeg(
        self,
    ) -> None:
        """Verify oversized/progressive cached photos are downscaled to baseline RGB JPEG."""
        buf = io.BytesIO()
        Image.new("RGB", (2400, 2400), color=(165, 39, 51)).save(
            buf, format="JPEG", quality=95, progressive=True
        )
        raw_bytes = buf.getvalue()

        optimized_light = optimize_cached_profile_photo(
            raw_bytes, "ProfilePhoto_light.jpg"
        )
        with Image.open(io.BytesIO(optimized_light)) as img:
            self.assertLessEqual(max(img.size), 600)
            self.assertEqual(img.mode, "RGB")
            self.assertFalse(bool(img.info.get("progressive")))

        optimized_archival = optimize_cached_profile_photo(
            raw_bytes, "ProfilePhoto.jpg"
        )
        with Image.open(io.BytesIO(optimized_archival)) as img:
            self.assertLessEqual(max(img.size), 1000)
            self.assertFalse(bool(img.info.get("progressive")))

        fake_pdf = b"%PDF-1.7 fake"
        self.assertEqual(
            optimize_cached_profile_photo(fake_pdf, "Signature.pdf"), fake_pdf
        )
        fake_jpg = b"\xff\xd8\xff\xe0not-a-real-jpeg"
        self.assertEqual(
            optimize_cached_profile_photo(fake_jpg, "ProfilePhoto_light.jpg"),
            fake_jpg,
        )

    def test_optimize_cached_profile_photo_file_updates_existing_cache_in_place(
        self,
    ) -> None:
        """Verify existing oversized local cache files are rewritten cleanly in place."""
        with tempfile.TemporaryDirectory() as tmp_dir:
            photo_path = Path(tmp_dir) / "ProfilePhoto_light.jpg"
            Image.new("RGB", (1800, 1800), color=(20, 40, 80)).save(
                photo_path, format="JPEG", quality=95, progressive=True
            )
            self.assertTrue(
                optimize_cached_profile_photo_file(
                    str(photo_path), "ProfilePhoto_light.jpg"
                )
            )
            with Image.open(photo_path) as img:
                self.assertLessEqual(max(img.size), 600)
                self.assertFalse(bool(img.info.get("progressive")))
            self.assertFalse(
                optimize_cached_profile_photo_file(
                    str(photo_path), "ProfilePhoto_light.jpg"
                )
            )

    def test_cleanup_superseded_baseline_assets_removes_raw_and_legacy_image_only_for_tier(
        self,
    ) -> None:
        """
        Verify folder cleanup deletes older raw and legacy image-type baselines for the
        active tier while keeping the newly uploaded asset, other tier, and targeted resumes.
        """
        destroyed: list[tuple[str, str]] = []
        new_gen_id = (
            "portfolio/resumes/en/"
            "2026-12-13_generalist-online-resume_none_none_en_resume.pdf"
        )
        old_gen_raw_id = (
            "portfolio/resumes/en/"
            "2026-12-13_17-11-14_generalist-software-engineer_none_france_en_resume.pdf"
        )
        old_gen_img_id = "2026-12-07_19-49-03_generalist-online-resume_none_none_en_resume"
        master_img_id = "2026-12-07_19-49-00_master-cv_none_none_en_resume"
        targeted_id = (
            "portfolio/resumes/en/"
            "2026-12-13_quant-analyst_jpmorganchase_france_en_resume.pdf"
        )

        def _handler(request: httpx.Request) -> httpx.Response:
            url = str(request.url)
            if "/resources/by_asset_folder" in url:
                return cloudinary_folder_response(
                    [
                        {
                            "public_id": new_gen_id,
                            "display_name": "new-generalist-en",
                            "resource_type": "raw",
                        },
                        {
                            "public_id": old_gen_raw_id,
                            "display_name": "old-generalist-software-engineer",
                            "resource_type": "raw",
                        },
                        {
                            "public_id": old_gen_img_id,
                            "display_name": old_gen_img_id,
                            "resource_type": "image",
                        },
                        {
                            "public_id": master_img_id,
                            "display_name": master_img_id,
                            "resource_type": "image",
                        },
                        {
                            "public_id": targeted_id,
                            "display_name": "quant-analyst-jpm",
                            "resource_type": "raw",
                        },
                    ]
                )
            if url.endswith(("/raw/destroy", "/image/destroy")):
                res_type = "image" if "/image/destroy" in url else "raw"
                body_text = request.content.decode("utf-8", errors="replace")
                pub_id = ""
                for part in body_text.split("&"):
                    if part.startswith("public_id="):
                        pub_id = httpx.URL(f"http://x?{part}").params["public_id"]
                destroyed.append((res_type, pub_id))
                return httpx.Response(200, json={"result": "ok"})
            return httpx.Response(404)

        creds = CloudinaryCredentials("demo", "key123", "secret456")
        with httpx.Client(transport=httpx.MockTransport(_handler)) as mock_http:
            client = CloudinaryClient(credentials=creds, http_client=mock_http)
            deleted = client.cleanup_superseded_baseline_assets(
                language="en",
                strategy="generalist_online_resume",
                keep_public_id=new_gen_id,
            )

        self.assertEqual(
            destroyed,
            [
                ("raw", old_gen_raw_id),
                ("image", old_gen_img_id),
            ],
        )
        self.assertEqual(len(deleted), 2)
        # Non-baseline strategies must be no-ops
        with httpx.Client(transport=httpx.MockTransport(_handler)) as mock_http:
            client = CloudinaryClient(credentials=creds, http_client=mock_http)
            self.assertEqual(
                client.cleanup_superseded_baseline_assets(
                    language="en",
                    strategy="targeted_resume",
                    keep_public_id="portfolio/resumes/en/any.pdf",
                ),
                [],
            )

    def test_cloudinary_edge_errors_and_default_http_paths(self) -> None:
        """Verify credential resolution, HTTP/JSON errors, and missing-file guards."""
        self.assertIsNone(
            extract_asset_info_from_url("https://res.cloudinary.com/demo/no-upload/file.pdf")
        )

        with (
            patch.object(Config, "CLOUDINARY_URL", "cloudinary://k:s@cloud-from-url"),
            patch.object(Config, "CLOUDINARY_CLOUD_NAME", ""),
        ):
            client_url = CloudinaryClient()
            self.assertIsNotNone(client_url.credentials)
            assert client_url.credentials is not None
            self.assertEqual(client_url.credentials.cloud_name, "cloud-from-url")

        with patch.multiple(
            Config,
            CLOUDINARY_URL="",
            CLOUDINARY_CLOUD_NAME="",
            CLOUDINARY_API_KEY="",
            CLOUDINARY_API_SECRET="",
        ):
            unconfigured = CloudinaryClient()
            with self.assertRaises(RuntimeError):
                unconfigured.upload_document("x.pdf", document_type="resume", language="en")

        creds = CloudinaryCredentials("demo", "key", "secret")
        with self.assertRaises(FileNotFoundError):
            CloudinaryClient(credentials=creds).upload_document(
                "/nonexistent/missing.pdf", document_type="resume", language="en"
            )

        mock_ctx = MagicMock()
        mock_resp = MagicMock(status_code=200)
        mock_resp.json.return_value = ["not-a-dict"]
        mock_ctx.__enter__.return_value.post.return_value = mock_resp
        mock_ctx.__enter__.return_value.get.return_value = MagicMock(status_code=500)
        with (
            patch("src.utils.cloudinary_client.httpx.Client", return_value=mock_ctx),
            tempfile.TemporaryDirectory() as tmp,
        ):
            pdf_file = Path(tmp) / "doc.pdf"
            pdf_file.write_bytes(b"%PDF-1.4\n")
            client = CloudinaryClient(credentials=creds)
            with self.assertRaises(TypeError):
                client.upload_document(str(pdf_file), document_type="resume", language="en")
            self.assertEqual(
                client.cleanup_superseded_baseline_assets(
                    language="en",
                    strategy="master_cv",
                    keep_public_id="keep",
                ),
                [],
            )

    def test_cloudinary_cleanup_sync_and_photo_io_error_branches(self) -> None:
        """Verify cleanup type guards, sync magic-byte failures, and photo IO errors."""
        creds = CloudinaryCredentials("demo", "key", "secret")

        def _cleanup_handler(request: httpx.Request) -> httpx.Response:
            if request.method == "GET":
                return cloudinary_folder_response(
                    [
                        "not-a-dict",
                        {
                            "public_id": "portfolio/resumes/en/old_master-cv_en.pdf",
                            "resource_type": "video",
                        },
                    ]
                )
            return httpx.Response(200, json={"result": "ok"})

        with httpx.Client(transport=httpx.MockTransport(_cleanup_handler)) as mock_http:
            c = CloudinaryClient(credentials=creds, http_client=mock_http)
            deleted = c.cleanup_superseded_baseline_assets(
                language="en", strategy="master_cv", keep_public_id="keep"
            )
        self.assertEqual(deleted, ["portfolio/resumes/en/old_master-cv_en.pdf"])

        with httpx.Client(
            transport=httpx.MockTransport(
                lambda _r: httpx.Response(200, json={"resources": "bad"})
            )
        ) as bad_list_http:
            c_bad = CloudinaryClient(credentials=creds, http_client=bad_list_http)
            self.assertEqual(
                c_bad.cleanup_superseded_baseline_assets(
                    language="en", strategy="master_cv", keep_public_id="keep"
                ),
                [],
            )

        def _sync_handler(request: httpx.Request) -> httpx.Response:
            if "by_asset_folder" in str(request.url):
                return cloudinary_folder_response(
                    [
                        "skip-me",
                        {"public_id": "no-url-item"},
                        {
                            "public_id": "ProfilePhoto",
                            "secure_url": "https://cdn.example/bad.jpg",
                        },
                    ]
                )
            return httpx.Response(200, content=b"NOT_A_VALID_JPEG")

        with (
            httpx.Client(transport=httpx.MockTransport(_sync_handler)) as sync_http,
            tempfile.TemporaryDirectory() as tmp,
            self.assertLogs("src.utils.cloudinary_client", level="WARNING"),
        ):
            c_sync = CloudinaryClient(credentials=creds, http_client=sync_http)
            synced = c_sync.sync_latex_assets(
                tmp, filenames=["Unknown.png", "ProfilePhoto.jpg"]
            )
            self.assertEqual(synced, {})

        for resp_fn in (
            lambda _r: httpx.Response(500),
            lambda _r: httpx.Response(200, json={"resources": None}),
            lambda _r: (_ for _ in ()).throw(httpx.ConnectError("down")),
        ):
            with (
                httpx.Client(transport=httpx.MockTransport(resp_fn)) as err_http,
                tempfile.TemporaryDirectory() as tmp,
                self.assertLogs("src.utils.cloudinary_client", level="WARNING"),
            ):
                c_err = CloudinaryClient(credentials=creds, http_client=err_http)
                c_err.sync_latex_assets(tmp, filenames=["Signature.pdf"])

        with tempfile.TemporaryDirectory() as tmp:
            photo = Path(tmp) / "ProfilePhoto.jpg"
            img = Image.new("RGB", (900, 900), color=(10, 20, 30))
            buf = io.BytesIO()
            img.save(buf, format="JPEG", quality=95)
            photo.write_bytes(buf.getvalue())

            with patch("builtins.open", side_effect=OSError("perm denied")):
                self.assertFalse(
                    optimize_cached_profile_photo_file(str(photo), "ProfilePhoto.jpg")
                )
            with patch(
                "src.utils.cloudinary_client.os.replace", side_effect=OSError("disk full")
            ):
                self.assertFalse(
                    optimize_cached_profile_photo_file(str(photo), "ProfilePhoto.jpg")
                )
            self.assertFalse(Path(f"{photo}.opt.tmp").exists())


if __name__ == "__main__":
    unittest.main()
