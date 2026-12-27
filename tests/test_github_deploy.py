"""
Unit tests for GitHub Actions workflow_dispatch portfolio redeploy client.
"""

import json
import unittest
from unittest.mock import MagicMock, patch

import httpx

from src.utils.github_deploy import GitHubDeployClient
from src.utils.github_profile import GitHubError


class TestGitHubDeployClient(unittest.TestCase):
    """Test cases for GitHubDeployClient configuration and dispatch behavior."""

    def test_is_configured_validates_required_fields(self) -> None:
        """Verify client reports configured only when token, owner/repo, workflow, ref exist."""
        configured = GitHubDeployClient(
            token="ghp_test",
            repo="PLLima/PLL-Portfolio",
            workflow="deploy.yml",
            ref="main",
        )
        self.assertTrue(configured.is_configured())

        missing_token = GitHubDeployClient(
            token="",
            repo="PLLima/PLL-Portfolio",
            workflow="deploy.yml",
            ref="main",
        )
        self.assertFalse(missing_token.is_configured())

        invalid_repo = GitHubDeployClient(
            token="ghp_test",
            repo="PLL-Portfolio",
            workflow="deploy.yml",
            ref="main",
        )
        self.assertFalse(invalid_repo.is_configured())

    def test_trigger_portfolio_deploy_posts_workflow_dispatch(self) -> None:
        """Verify trigger_portfolio_deploy calls GitHub workflow_dispatch with Bearer auth."""
        captured: dict[str, object] = {}

        def _handler(request: httpx.Request) -> httpx.Response:
            captured["url"] = str(request.url)
            captured["method"] = request.method
            captured["auth"] = request.headers.get("authorization")
            captured["body"] = json.loads(request.content.decode())
            return httpx.Response(204)

        transport = httpx.MockTransport(_handler)
        with httpx.Client(transport=transport) as mock_http:
            client = GitHubDeployClient(
                token="pat_secret_123",
                repo="PLLima/PLL-Portfolio",
                workflow="deploy.yml",
                ref="main",
                http_client=mock_http,
            )
            client.trigger_portfolio_deploy()

        self.assertEqual(
            captured["url"],
            "https://api.github.com/repos/PLLima/PLL-Portfolio/"
            "actions/workflows/deploy.yml/dispatches",
        )
        self.assertEqual(captured["method"], "POST")
        self.assertEqual(captured["auth"], "Bearer pat_secret_123")
        self.assertEqual(captured["body"], {"ref": "main"})

    def test_trigger_raises_when_unconfigured(self) -> None:
        """Verify unconfigured client fails explicitly if invoked directly."""
        client = GitHubDeployClient(token="", repo="", workflow="", ref="")
        with self.assertRaises(RuntimeError):
            client.trigger_portfolio_deploy()

        ok, detail = client.ping()
        self.assertFalse(ok)
        self.assertIn("not set up", detail)

    @patch("src.utils.github_deploy.httpx.Client")
    def test_ping_and_trigger_use_default_httpx_client_when_none_injected(
        self, mock_client_cls: MagicMock
    ) -> None:
        """Verify default httpx.Client path succeeds on HTTP 200 ping and 204 dispatch."""
        mock_ctx = MagicMock()
        mock_ctx.__enter__.return_value.get.return_value = MagicMock(status_code=200)
        post_resp = MagicMock(status_code=204)
        mock_ctx.__enter__.return_value.post.return_value = post_resp
        mock_client_cls.return_value = mock_ctx

        client = GitHubDeployClient(
            token="ghp_test",
            repo="PLLima/PLL-Portfolio",
            workflow="deploy.yml",
            ref="main",
        )
        ok, detail = client.ping()
        self.assertTrue(ok)
        self.assertEqual(detail, "The website can be updated.")
        client.trigger_portfolio_deploy()
        mock_ctx.__enter__.return_value.post.assert_called_once()

    def test_a_refused_update_is_said_in_plain_words(self) -> None:
        """What GitHub answered, without its address or the kind of the error."""
        for status, said in ((401, "access token is valid"), (503, "GitHub returned HTTP 503")):
            transport = httpx.MockTransport(lambda _request, code=status: httpx.Response(code))
            with self.subTest(status), httpx.Client(transport=transport) as mock_http:
                client = GitHubDeployClient(
                    token="pat", repo="ada/website", workflow="w.yml", ref="main",
                    http_client=mock_http,
                )
                with self.assertRaisesRegex(GitHubError, said) as caught:
                    client.trigger_portfolio_deploy()
                self.assertNotIn("api.github.com", str(caught.exception))


if __name__ == "__main__":
    unittest.main()
