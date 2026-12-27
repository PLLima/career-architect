"""
Unit tests for live and static backend component health probes.
"""

import os
import re
import tempfile
import unittest
from contextlib import ExitStack
from pathlib import Path
from typing import Any
from unittest.mock import MagicMock, patch

import httpx
import httpx2

from src.config import (
    SETTINGS_FILE_ENV,
    Config,
    load_project_env,
    switched_off_settings,
)
from src.utils.cloudinary_client import CloudinaryClient, CloudinaryCredentials
from src.utils.github_deploy import GitHubDeployClient
from src.utils.health_probes import _probe_mongodb, run_health_probes


class TestHealthProbes(unittest.TestCase):
    """Verify real connectivity probes and failure diagnostics without leaking secrets."""

    def test_static_mode_returns_all_components_without_network_calls(self) -> None:
        """Verify live_probe=False reports local/config readiness with zero network I/O."""
        cloudinary = CloudinaryClient(
            credentials=CloudinaryCredentials("demo", "key", "secret")
        )
        github = GitHubDeployClient(
            token="ghp_test", repo="user/repo", workflow="deploy.yml", ref="main"
        )

        with patch.object(Config, "GEMINI_FREE_API_KEY", ""):
            results = run_health_probes(
                cloudinary_client=cloudinary,
                github_deploy=github,
                live_probe=False,
            )
        by_id = {item.component_id: item for item in results}
        self.assertEqual(
            list(by_id.keys()),
            [
                "mongodb",
                "gemini",
                "ollama",
                "pdflatex",
                "tesseract",
                "cloudinary",
                "github_deploy",
            ],
        )
        self.assertEqual(by_id["cloudinary"].status, "ok")
        self.assertEqual(by_id["github_deploy"].status, "ok")

    @patch("src.utils.health_probes.is_tesseract_available", return_value=False)
    @patch("src.utils.health_probes.shutil.which", return_value="/usr/bin/pdflatex")
    @patch("src.utils.health_probes.httpx.Client")
    @patch("src.utils.health_probes.genai.Client")
    @patch("src.utils.health_probes.MongoClient")
    def test_live_probe_executes_real_checks_and_reports_exact_failures(
        self,
        mock_mongo_cls: MagicMock,
        mock_genai_cls: MagicMock,
        mock_httpx_cls: MagicMock,
        _mock_which: MagicMock,
        _mock_tess: MagicMock,
    ) -> None:
        """Verify live_probe=True pings MongoDB, Gemini, Ollama, Cloudinary, and GitHub."""
        mock_mongo = MagicMock()
        mock_mongo.admin.command.return_value = {"ok": 1}
        mock_mongo_cls.return_value = mock_mongo

        mock_genai = MagicMock()
        mock_genai.models.get.side_effect = RuntimeError("401 invalid key")
        mock_genai_cls.return_value = mock_genai

        mock_ollama_resp = MagicMock()
        mock_ollama_resp.status_code = 200
        mock_ollama_resp.json.return_value = {"models": [{"name": "other:7b"}]}
        mock_http_ctx = MagicMock()
        mock_http_ctx.__enter__.return_value.get.return_value = mock_ollama_resp
        mock_httpx_cls.return_value = mock_http_ctx

        cloud_http = MagicMock()
        cloud_http.get.return_value = MagicMock(status_code=200)
        cloudinary = CloudinaryClient(
            credentials=CloudinaryCredentials("demo", "key", "secret"),
            http_client=cloud_http,
        )

        gh_http = MagicMock()
        gh_http.get.return_value = MagicMock(status_code=403)
        github = GitHubDeployClient(
            token="ghp_secret_value",
            repo="user/repo",
            workflow="deploy.yml",
            ref="main",
            http_client=gh_http,
        )

        with (
            patch.object(Config, "GEMINI_API_KEY", "secret-gemini-key"),
            patch.object(Config, "GEMINI_FREE_API_KEY", ""),
            patch.object(Config, "REASONER_MODEL", "qwen3.5:4b"),
            patch.object(Config, "CODER_MODEL", "qwen3.5:4b"),
        ):
            results = run_health_probes(
                cloudinary_client=cloudinary,
                github_deploy=github,
                live_probe=True,
            )

        by_id = {item.component_id: item for item in results}
        self.assertEqual(by_id["mongodb"].status, "ok")
        mock_mongo.admin.command.assert_called_once_with("ping")
        mock_mongo.close.assert_called_once()

        self.assertEqual(by_id["gemini"].status, "error")
        self.assertNotIn("secret-gemini-key", by_id["gemini"].detail)
        mock_genai.close.assert_called_once()

        self.assertEqual(by_id["ollama"].name, "Local Ollama")
        self.assertEqual(by_id["ollama"].status, "degraded")
        self.assertIn("qwen3.5:4b", by_id["ollama"].detail)
        self.assertNotIn("Local 4B", by_id["ollama"].name)

        self.assertEqual(by_id["pdflatex"].status, "ok")
        self.assertEqual(by_id["tesseract"].status, "degraded")
        self.assertNotIn("Local 4B", by_id["tesseract"].detail)

        self.assertEqual(by_id["cloudinary"].status, "ok")
        self.assertEqual(by_id["github_deploy"].status, "error")
        self.assertIn("HTTP 403", by_id["github_deploy"].detail)
        self.assertNotIn("ghp_secret_value", by_id["github_deploy"].detail)

    @patch("src.utils.health_probes.time.sleep")
    @patch("src.utils.health_probes.is_tesseract_available", return_value=True)
    @patch("src.utils.health_probes.shutil.which", return_value="/usr/bin/pdflatex")
    @patch("src.utils.health_probes.httpx.Client")
    @patch("src.utils.health_probes.genai.Client")
    @patch("src.utils.health_probes.MongoClient")
    def test_live_probe_retries_transient_gemini_connect_error_and_checks_both_ollama_models(
        self,
        mock_mongo_cls: MagicMock,
        mock_genai_cls: MagicMock,
        mock_httpx_cls: MagicMock,
        _mock_which: MagicMock,
        _mock_tess: MagicMock,
        mock_sleep: MagicMock,
    ) -> None:
        """Verify Gemini retries transient ConnectError and Ollama verifies both models."""
        mock_mongo = MagicMock()
        mock_mongo.admin.command.return_value = {"ok": 1}
        mock_mongo_cls.return_value = mock_mongo

        first_client = MagicMock()
        first_client.models.get.side_effect = httpx2.ConnectError("transient dns blip")
        second_client = MagicMock()
        second_client.models.get.return_value = MagicMock()
        mock_genai_cls.side_effect = [first_client, second_client]

        mock_ollama_resp = MagicMock()
        mock_ollama_resp.status_code = 200
        mock_ollama_resp.json.return_value = {"models": [{"name": "qwen3.5:4b"}]}
        mock_http_ctx = MagicMock()
        mock_http_ctx.__enter__.return_value.get.return_value = mock_ollama_resp
        mock_httpx_cls.return_value = mock_http_ctx

        cloud = CloudinaryClient(credentials=None)
        gh = GitHubDeployClient(token="", repo="", workflow="deploy.yml", ref="main")

        with (
            patch.object(Config, "GEMINI_API_KEY", "test-key"),
            patch.object(Config, "GEMINI_FREE_API_KEY", ""),
            patch.object(Config, "REASONER_MODEL", "qwen3.5:4b"),
            patch.object(Config, "CODER_MODEL", "qwen2.5-coder:7b"),
        ):
            results = run_health_probes(
                cloudinary_client=cloud,
                github_deploy=gh,
                live_probe=True,
            )

        by_id = {item.component_id: item for item in results}
        self.assertEqual(by_id["gemini"].status, "ok")
        mock_sleep.assert_called_once()
        first_client.close.assert_called_once()
        second_client.close.assert_called_once()

        self.assertEqual(by_id["ollama"].status, "degraded")
        self.assertIn("qwen2.5-coder:7b", by_id["ollama"].detail)
        self.assertNotIn("qwen3.5:4b", by_id["ollama"].detail)

    def test_load_project_env_overrides_stale_shell_exports(self) -> None:
        """Verify repository .env overrides stale inherited terminal env vars."""
        with tempfile.TemporaryDirectory() as tmpdir:
            env_file = Path(tmpdir) / ".env"
            env_file.write_text(
                'REASONER_MODEL="qwen3.5:4b"\nOLLAMA_NUM_CTX=4096\n',
                encoding="utf-8",
            )
            with patch.dict(
                os.environ,
                {
                    "REASONER_MODEL": "qwen3.5:9b",
                    "OLLAMA_NUM_CTX": "8192",
                    "UNRELATED_SHELL_VAR": "keep-me",
                },
                clear=False,
            ):
                loaded = load_project_env(env_file)
                self.assertTrue(loaded)
                self.assertEqual(os.environ["REASONER_MODEL"], "qwen3.5:4b")
                self.assertEqual(os.environ["OLLAMA_NUM_CTX"], "4096")
                self.assertEqual(os.environ["UNRELATED_SHELL_VAR"], "keep-me")

    def test_cloudinary_and_github_ping_handle_unconfigured_and_errors(self) -> None:
        """Verify ping helpers report clean messages when unconfigured or unreachable."""
        with (
            patch.object(Config, "CLOUDINARY_URL", ""),
            patch.object(Config, "CLOUDINARY_CLOUD_NAME", ""),
            patch.object(Config, "CLOUDINARY_API_KEY", ""),
            patch.object(Config, "CLOUDINARY_API_SECRET", ""),
        ):
            unconfigured_cloud = CloudinaryClient(credentials=None)
            ok, detail = unconfigured_cloud.ping()
            self.assertFalse(ok)
            self.assertIn("not set up", detail)

        failing_http = MagicMock(spec=httpx.Client)
        failing_http.get.side_effect = httpx.ConnectError("offline")
        cloud = CloudinaryClient(
            credentials=CloudinaryCredentials("demo", "key", "secret"),
            http_client=failing_http,
        )
        ok_c, detail_c = cloud.ping()
        self.assertFalse(ok_c)
        self.assertEqual(
            detail_c, "Cloudinary could not be reached. Check your internet connection."
        )

        gh = GitHubDeployClient(
            token="tok",
            repo="org/repo",
            workflow="deploy.yml",
            ref="main",
            http_client=failing_http,
        )
        ok_g, detail_g = gh.ping()
        self.assertFalse(ok_g)
        self.assertEqual(
            detail_g, "GitHub could not be reached. Check your internet connection."
        )

    @patch("src.utils.health_probes.genai.Client")
    def test_optional_gemini_free_probe_included_only_when_configured(
        self, mock_genai_cls: MagicMock
    ) -> None:
        """Verify gemini_free health probe appears only when GEMINI_FREE_API_KEY is set."""
        mock_client = MagicMock()
        mock_client.models.get.return_value = MagicMock()
        mock_genai_cls.return_value = mock_client

        cloud = CloudinaryClient(credentials=None)
        gh = GitHubDeployClient(token="", repo="", workflow="deploy.yml", ref="main")

        with patch.object(Config, "GEMINI_FREE_API_KEY", "free-tier-secret"):
            static_results = run_health_probes(
                cloudinary_client=cloud,
                github_deploy=gh,
                live_probe=False,
            )
            by_id = {item.component_id: item for item in static_results}
            self.assertIn("gemini_free", by_id)
            self.assertEqual(by_id["gemini_free"].status, "ok")
            self.assertNotIn("free-tier-secret", by_id["gemini_free"].detail)

            with (
                patch("src.utils.health_probes.MongoClient"),
                patch("src.utils.health_probes.httpx.Client"),
                patch("src.utils.health_probes.shutil.which", return_value="/usr/bin/pdflatex"),
                patch("src.utils.health_probes.is_tesseract_available", return_value=True),
                patch.object(Config, "GEMINI_API_KEY", "paid-key"),
            ):
                live_results = run_health_probes(
                    cloudinary_client=cloud,
                    github_deploy=gh,
                    live_probe=True,
                )
            live_by_id = {item.component_id: item for item in live_results}
            self.assertEqual(live_by_id["gemini_free"].status, "ok")
            self.assertNotIn("free-tier-secret", live_by_id["gemini_free"].detail)

    @patch("src.utils.health_probes.time.sleep")
    @patch("src.utils.health_probes.is_tesseract_available", return_value=True)
    @patch("src.utils.health_probes.shutil.which", return_value="/usr/bin/pdflatex")
    @patch("src.utils.health_probes.httpx.Client")
    @patch("src.utils.health_probes.genai.Client")
    @patch("src.utils.health_probes.MongoClient")
    def test_live_probe_error_branches_and_ollama_ok_and_free_retry(
        self,
        mock_mongo_cls: MagicMock,
        mock_genai_cls: MagicMock,
        mock_httpx_cls: MagicMock,
        _mock_which: MagicMock,
        _mock_tess: MagicMock,
        mock_sleep: MagicMock,
    ) -> None:
        """Verify Mongo failure, unconfigured Gemini/Cloudinary, Ollama ok/error, and Free retry."""
        # 1. Mongo error + unconfigured paid Gemini + Free Gemini retry->error + Ollama HTTP 500
        mock_mongo = MagicMock()
        mock_mongo.admin.command.side_effect = RuntimeError("mongo timeout")
        mock_mongo_cls.return_value = mock_mongo

        free_first = MagicMock()
        free_first.models.get.side_effect = httpx.ConnectError("blip")
        free_second = MagicMock()
        free_second.models.get.side_effect = RuntimeError("403 forbidden")
        mock_genai_cls.side_effect = [free_first, free_second]

        mock_ollama_500 = MagicMock(status_code=500)
        mock_http_ctx = MagicMock()
        mock_http_ctx.__enter__.return_value.get.return_value = mock_ollama_500
        mock_httpx_cls.return_value = mock_http_ctx

        cloud_none = CloudinaryClient(credentials=None)
        gh_none = GitHubDeployClient(token="", repo="", workflow="deploy.yml", ref="main")

        with (
            patch.object(Config, "GEMINI_API_KEY", ""),
            patch.object(Config, "GEMINI_FREE_API_KEY", "free-key"),
            patch.object(Config, "CLOUDINARY_URL", ""),
            patch.object(Config, "CLOUDINARY_CLOUD_NAME", ""),
            patch.object(Config, "CLOUDINARY_API_KEY", ""),
            patch.object(Config, "CLOUDINARY_API_SECRET", ""),
        ):
            unconfigured_cloud = CloudinaryClient(credentials=None)
            res1 = run_health_probes(
                cloudinary_client=unconfigured_cloud,
                github_deploy=gh_none,
                live_probe=True,
            )
        by_id1 = {item.component_id: item for item in res1}
        self.assertEqual(by_id1["mongodb"].status, "error")
        self.assertEqual(by_id1["gemini"].status, "unconfigured")
        self.assertEqual(by_id1["gemini_free"].status, "degraded")
        self.assertEqual(by_id1["ollama"].status, "error")
        self.assertEqual(by_id1["cloudinary"].status, "unconfigured")
        mock_sleep.assert_called_once()

        # 2. Ollama both models installed -> ok; Ollama connect error -> error
        mock_mongo.admin.command.side_effect = None
        mock_mongo.admin.command.return_value = {"ok": 1}
        mock_ollama_ok = MagicMock(status_code=200)
        mock_ollama_ok.json.return_value = {
            "models": [{"name": "qwen3.5:4b"}, {"name": "qwen2.5-coder:7b"}]
        }
        mock_http_ctx.__enter__.return_value.get.return_value = mock_ollama_ok
        with (
            patch.object(Config, "GEMINI_API_KEY", ""),
            patch.object(Config, "GEMINI_FREE_API_KEY", ""),
            patch.object(Config, "REASONER_MODEL", "qwen3.5:4b"),
            patch.object(Config, "CODER_MODEL", "qwen2.5-coder:7b"),
        ):
            res2 = run_health_probes(
                cloudinary_client=cloud_none,
                github_deploy=gh_none,
                live_probe=True,
            )
        self.assertEqual({i.component_id: i for i in res2}["ollama"].status, "ok")

        mock_http_ctx.__enter__.return_value.get.side_effect = httpx.ConnectError("down")
        with (
            patch.object(Config, "GEMINI_API_KEY", ""),
            patch.object(Config, "GEMINI_FREE_API_KEY", ""),
        ):
            res3 = run_health_probes(
                cloudinary_client=cloud_none,
                github_deploy=gh_none,
                live_probe=True,
            )
        self.assertEqual({i.component_id: i for i in res3}["ollama"].status, "error")

    def test_what_is_wrong_is_said_without_settings_addresses_or_error_names(self) -> None:
        """
        System Diagnostics showed "MongoDB ping failed (ServerSelectionTimeoutError)" and
        "Ollama daemon unreachable at http://127.0.0.1:9" to people.
        """
        settings = {
            "MONGODB_URI": "mongodb+srv://ada:my-password@cluster.example/ada",
            "DB_NAME": "ada-database",
            "GEMINI_API_KEY": "paid-key",
            "GEMINI_FREE_API_KEY": "free-key",
            "GEMINI_REASONER_MODEL": "gemini-paid",
            "GEMINI_FREE_REASONER_MODEL": "gemini-free",
            "OLLAMA_HOST": "http://127.0.0.1:9",
        }
        values = "|".join(map(re.escape, settings.values()))
        not_for_people = re.compile(
            rf"{values}|\w+(?:Error|Exception|Timeout)\b|https?:|PATH|ada-cloud|ada/website"
        )

        def details(live: bool, failure: Exception | None, status: int) -> dict[str, str]:
            """What each service says when `failure` or an HTTP `status` answers."""
            http = MagicMock()
            http.get.side_effect = failure
            http.get.return_value = MagicMock(status_code=status)
            http.get.return_value.json.return_value = {"models": []}
            with (
                ExitStack() as during,
                patch("src.utils.health_probes.MongoClient") as mongo,
                patch("src.utils.health_probes.genai.Client") as google,
                patch("src.utils.health_probes.httpx.Client") as ollama,
                patch("src.utils.health_probes.time.sleep"),
            ):
                for name, value in settings.items():
                    during.enter_context(patch.object(Config, name, value))
                mongo.return_value.admin.command.side_effect = failure
                google.return_value.models.get.side_effect = failure
                ollama.return_value.__enter__.return_value = http
                results = run_health_probes(
                    cloudinary_client=CloudinaryClient(
                        credentials=CloudinaryCredentials("ada-cloud", "key", "secret"),
                        http_client=http,
                    ),
                    github_deploy=GitHubDeployClient(
                        token="token", repo="ada/website", workflow="w.yml", ref="main",
                        http_client=http,
                    ),
                    live_probe=live,
                )
            return {item.component_id: item.detail for item in results}

        offline = details(True, httpx.ConnectError("[Errno -2] Name not known"), 200)
        self.assertIn("Your Career Database could not be reached.", offline["mongodb"])
        for service in ("gemini", "gemini_free"):
            self.assertEqual(
                offline[service], "Gemini could not be reached. Check your internet connection."
            )
        self.assertIn("could not be reached", offline["ollama"])
        slow = details(True, httpx2.ReadTimeout("too slow"), 200)
        self.assertEqual(slow["gemini"], offline["gemini"])
        refused = details(True, RuntimeError("401 API key not valid: paid-key"), 401)
        self.assertIn("Gemini refused the request. Check the API key", refused["gemini"])
        answers = (
            offline, slow, refused,
            details(True, None, 200), details(True, None, 500), details(False, None, 200),
        )
        for said in answers:
            for service, detail in said.items():
                with self.subTest(service, detail=detail):
                    self.assertIsNone(not_for_people.search(detail))

    def test_load_project_env_falls_back_when_file_missing(self) -> None:
        """Verify load_project_env falls back cleanly when explicit path does not exist."""
        with (
            patch("src.config.load_dotenv", return_value=False) as mock_load,
            tempfile.TemporaryDirectory() as tmp,
        ):
            self.assertFalse(load_project_env(Path(tmp) / "nope.env"))
            mock_load.assert_called_once_with()


_KEYS = (
    "MONGODB_URI",
    "GEMINI_API_KEY",
    "GEMINI_FREE_API_KEY",
    "CLOUDINARY_URL",
    "GITHUB_DEPLOY_TOKEN",
    "GITHUB_PORTFOLIO_REPO",
)
# What the app read at start, emptied so every service reads as unset.
_CONFIG_ATTRIBUTES = (
    "MONGODB_URI",
    "GEMINI_API_KEY",
    "GEMINI_FREE_API_KEY",
    "CLOUDINARY_URL",
    "CLOUDINARY_CLOUD_NAME",
    "CLOUDINARY_API_KEY",
    "CLOUDINARY_API_SECRET",
)


class TestSwitchedOffSettings(unittest.TestCase):
    """
    The owner pasted their Cloudinary address after `# CLOUDINARY_URL=`: the app
    ignored it and only said that Cloudinary was not configured.
    """

    def _settings(self, text: str, **values: str) -> Any:
        """A settings file holding `text`, with every key unset unless `values` sets it."""
        folder = tempfile.TemporaryDirectory()  # pylint: disable=consider-using-with
        self.addCleanup(folder.cleanup)
        path = Path(folder.name) / ".env"
        path.write_text(text, encoding="utf-8")
        env = {key: values.get(key, "") for key in _KEYS}
        return patch.dict(os.environ, {SETTINGS_FILE_ENV: str(path), **env})

    def test_a_filled_in_note_is_found_and_a_template_example_is_not(self) -> None:
        """A value behind "#" counts unless it is empty, an old example or set elsewhere."""
        text = (
            "# --- Cloudinary ---\n"
            "# CLOUDINARY_URL=cloudinary://key:secret@demo\n"
            "# GITHUB_PORTFOLIO_REPO=owner/repository\n"
            "# GITHUB_DEPLOY_TOKEN=\n"
            '#GEMINI_API_KEY="abc"\n'
            "# MONGODB_URI=mongodb+srv://elsewhere\n"
        )
        with self._settings(text, MONGODB_URI="mongodb+srv://set"):
            self.assertEqual(
                switched_off_settings(*_KEYS), frozenset({"CLOUDINARY_URL", "GEMINI_API_KEY"})
            )
            self.assertEqual(switched_off_settings("GITHUB_DEPLOY_TOKEN"), frozenset())

    def test_a_missing_or_unreadable_file_finds_nothing(self) -> None:
        """The diagnostics never fail because of the file."""
        with self._settings(""), patch("src.config.settings_file_path") as where:
            folder = tempfile.TemporaryDirectory()  # pylint: disable=consider-using-with
            self.addCleanup(folder.cleanup)
            where.return_value = Path(folder.name) / "missing.env"
            self.assertEqual(switched_off_settings(*_KEYS), frozenset())
            garbled = Path(folder.name) / "garbled.env"
            garbled.write_bytes(b"# CLOUDINARY_URL=\xff\xfe")
            where.return_value = garbled
            self.assertEqual(switched_off_settings(*_KEYS), frozenset())

    @patch("src.utils.health_probes.MongoClient")
    def test_each_unset_service_says_what_to_do(self, mongo: MagicMock) -> None:
        """The detail names the "#" for each setting behind one, and nothing else."""
        text = "".join(f"# {key}=value-{key.lower()}\n" for key in _KEYS)
        with ExitStack() as unset:
            unset.enter_context(self._settings(text))
            for attribute in _CONFIG_ATTRIBUTES:
                unset.enter_context(patch.object(Config, attribute, ""))
            results = run_health_probes(
                cloudinary_client=CloudinaryClient(credentials=None),
                github_deploy=GitHubDeployClient(
                    token="", repo="", workflow="deploy.yml", ref="main"
                ),
                live_probe=False,
            )
            live_database = _probe_mongodb(live_probe=True)
        details = {item.component_id: item.detail for item in results}
        for component in ("mongodb", "gemini", "cloudinary", "github_deploy"):
            self.assertIn('starts with "#", which the app ignores', details[component])
        self.assertEqual(live_database.detail, details["mongodb"])
        mongo.assert_not_called()

        with self._settings(""), patch.object(Config, "MONGODB_URI", ""):
            plain = _probe_mongodb(live_probe=False).detail
        self.assertEqual(plain, "The database connection is not set up.")


if __name__ == "__main__":
    unittest.main()
