"""Tests that only the app on this computer can use the local API."""

from __future__ import annotations

import unittest

from fastapi import FastAPI

from src.api.app import create_app
from src.api.local_access import LOCAL_ALLOWED_ORIGINS
from src.api.service import DocumentStudioService
from src.db.client import DatabaseClient
from tests.fake_mongo import FakeDB
from tests.shared_fixtures import LocalClient, python_skill


def _app() -> FastAPI:
    profile = {"_id": "p", "name": "Ada Lovelace", "skills": [python_skill("s1")]}
    db_client = DatabaseClient(db=FakeDB(professionals=[profile]))
    return create_app(DocumentStudioService(db_factory=lambda: db_client))


class LocalAccessTest(unittest.TestCase):
    """Other hosts and origins are refused before any route runs."""

    def setUp(self) -> None:
        self.client = LocalClient(_app())

    def test_a_domain_pointed_at_this_computer_reads_nothing(self) -> None:
        """DNS rebinding: the request arrives, but its Host is the attacker's."""
        for host in ("evil.example", "evil.example:8000", "127.0.0.1.evil.example", ""):
            with self.subTest(host=host), self.assertLogs("src.api.local_access", "WARNING"):
                response = self.client.get("/api/health", headers={"host": host})
                self.assertEqual(response.status_code, 403)
                self.assertNotIn("services", response.text)

    def test_this_computer_is_answered_under_each_of_its_names(self) -> None:
        """With or without a port, in IPv4, IPv6 or by name."""
        for host in ("127.0.0.1:8000", "localhost", "LOCALHOST:8000", "[::1]:8000", "[::1]"):
            with self.subTest(host=host):
                response = self.client.get("/api/health", headers={"host": host})
                self.assertEqual(response.status_code, 200)

    def test_other_sites_cannot_trigger_actions(self) -> None:
        """A cross-site request, even one without a body or preflight, is refused."""
        for origin in ("https://evil.example", "null", "http://localhost:3000"):
            with self.subTest(origin=origin), self.assertLogs("src.api.local_access", "WARNING"):
                response = self.client.post(
                    "/api/profile/deploy-portfolio", headers={"origin": origin}
                )
                self.assertEqual(response.status_code, 403)
                self.assertNotIn("access-control-allow-origin", response.headers)

    def test_the_app_is_answered_on_every_platform(self) -> None:
        """The development server and the Linux, macOS and Windows windows."""
        for origin in LOCAL_ALLOWED_ORIGINS:
            with self.subTest(origin=origin):
                response = self.client.get("/api/health", headers={"origin": origin})
                self.assertEqual(response.status_code, 200)
                self.assertEqual(response.headers["access-control-allow-origin"], origin)
                self.assertNotIn("access-control-allow-credentials", response.headers)


if __name__ == "__main__":
    unittest.main()
