"""Tests for the error text the API shows."""

from __future__ import annotations

import unittest
from unittest.mock import patch

from fastapi import HTTPException

from src.api.http_errors import call_with_upstream_error_mapping, describe_error
from src.config import Config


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

    def test_a_local_database_address_is_not_a_secret(self) -> None:
        """Without credentials the address helps to understand the error."""
        with patch.object(Config, "MONGODB_URI", "mongodb://localhost:27017"):
            self.assertNotIn("mongodb://localhost:27017", Config.secret_values())


if __name__ == "__main__":
    unittest.main()
