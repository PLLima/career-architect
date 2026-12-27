"""Tests for the error text the API shows."""

from __future__ import annotations

import unittest
from unittest.mock import patch

import httpx
import httpx2
from fastapi import HTTPException
from pymongo.errors import ServerSelectionTimeoutError

from src.api.http_errors import call_with_upstream_error_mapping, describe_error
from src.config import Config
from src.utils.github_profile import GitHubError


class _UpstreamError(Exception):
    """A provider error with an HTTP status."""

    code = 503


class ErrorTextTest(unittest.TestCase):
    """Errors stay readable and never show a credential."""

    def test_credentials_are_blanked_out(self) -> None:
        """Connection strings, their passwords and API keys never reach the screen."""
        with (
            patch.object(Config, "MONGODB_URI", "mongodb+srv://ada:p%40ssw0rd9@cluster.example/db"),
            patch.object(Config, "GEMINI_API_KEY", "key-1234567890"),
            patch.object(Config, "CLOUDINARY_API_SECRET", "short"),
        ):
            text = describe_error(
                ValueError(
                    "mongodb+srv://ada:p%40ssw0rd9@cluster.example/db refused p@ssw0rd9 "
                    "and key-1234567890 in short"
                )
            )
            self.assertEqual(text, "ValueError: ••• refused ••• and ••• in short")

            def _fail() -> None:
                raise _UpstreamError("overloaded for key-1234567890")

            with (
                self.assertLogs("src.api.http_errors", "WARNING") as logs,
                self.assertRaises(HTTPException) as caught,
            ):
                call_with_upstream_error_mapping("POST /x", _fail)
        self.assertEqual(caught.exception.status_code, 503)
        self.assertEqual(caught.exception.detail, "_UpstreamError: overloaded for •••")
        self.assertNotIn("key-1234567890", logs.output[0])

    def test_a_lost_connection_is_said_in_plain_words(self) -> None:
        """Neither the kind of the error nor the address of a server helps the person."""
        technical = "cluster-shard-00.example.net:27017: [Errno -3] Temporary failure"
        for error, said in (
            (httpx.ConnectError(technical), "AI model or online service could not be reached"),
            (httpx.ConnectTimeout(technical), "AI model or online service could not be reached"),
            (httpx.ReadTimeout(technical), "did not answer in time"),
            # Google's client has errors of its own.
            (httpx2.ConnectError(technical), "AI model or online service could not be reached"),
            (httpx2.ConnectTimeout(technical), "AI model or online service could not be reached"),
            (httpx2.ReadTimeout(technical), "did not answer in time"),
            (ServerSelectionTimeoutError(technical), "Career Database could not be reached"),
        ):
            with self.subTest(type(error).__name__):
                text = describe_error(error)
                self.assertIn(said, text)
                self.assertNotRegex(text, r"Errno|Error|example\.net")

    def test_what_github_refused_is_said_as_it_is(self) -> None:
        """Its sentence needs no kind of error before it."""
        said = "GitHub returned HTTP 503 for the repository of the website."
        self.assertEqual(describe_error(GitHubError(said)), said)

    def test_a_local_database_address_is_not_a_secret(self) -> None:
        """Without credentials the address helps to understand the error."""
        with patch.object(Config, "MONGODB_URI", "mongodb://localhost:27017"):
            self.assertNotIn("mongodb://localhost:27017", Config.secret_values())


if __name__ == "__main__":
    unittest.main()
