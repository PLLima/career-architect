"""
GitHub Actions workflow_dispatch client for triggering PLL-Portfolio rebuilds
whenever a new public `generalist_online_resume` PDF is published.
"""

import logging

import httpx

from src.config import Config
from src.utils.github_profile import github_api_headers, github_error

logger = logging.getLogger(__name__)


class GitHubDeployClient:
    """Minimal, strongly-typed GitHub Actions workflow_dispatch trigger client."""

    def __init__(
        self,
        *,
        token: str | None = None,
        repo: str | None = None,
        workflow: str | None = None,
        ref: str | None = None,
        timeout: float = Config.GITHUB_API_TIMEOUT,
        http_client: httpx.Client | None = None,
    ):
        self.token = (token if token is not None else Config.GITHUB_DEPLOY_TOKEN).strip()
        self.repo = (repo if repo is not None else Config.GITHUB_PORTFOLIO_REPO).strip()
        self.workflow = (
            workflow if workflow is not None else Config.GITHUB_PORTFOLIO_WORKFLOW
        ).strip()
        self.ref = (ref if ref is not None else Config.GITHUB_PORTFOLIO_REF).strip()
        self.timeout = timeout
        self._http_client = http_client

    def is_configured(self) -> bool:
        """Return True when token, owner/repo, workflow filename, and ref are all set."""
        return all((self.token, self.repo, self.workflow, self.ref)) and "/" in self.repo

    def ping(self, *, timeout: float = 3.0) -> tuple[bool, str]:
        """Verify the GitHub PAT and target Actions workflow are accessible."""
        if not self.is_configured():
            return (False, "GitHub auto-deploy is not configured.")

        endpoint = (
            f"https://api.github.com/repos/{self.repo}/actions/workflows/{self.workflow}"
        )
        headers = github_api_headers(self.token)
        try:
            if self._http_client is not None:
                response = self._http_client.get(endpoint, headers=headers)
            else:
                with httpx.Client(
                    timeout=timeout,
                    transport=httpx.HTTPTransport(retries=1),
                ) as client:
                    response = client.get(endpoint, headers=headers)
            if response.status_code == 200:
                return (True, f"Verified workflow '{self.workflow}' on {self.repo}.")
            return (
                False,
                (
                    f"GitHub workflow check failed (HTTP {response.status_code}). "
                    "Check PAT/permissions."
                ),
            )
        except Exception as exc:  # noqa: BLE001  # pylint: disable=broad-exception-caught
            return (False, f"GitHub API unreachable: {type(exc).__name__}.")

    def trigger_portfolio_deploy(self) -> None:
        """
        Fire a `workflow_dispatch` request to rebuild and redeploy PLL-Portfolio.
        A `GitHubError` says in plain words why GitHub did not start it.
        """
        if not self.is_configured():
            raise RuntimeError(
                "Website updates are not set up. Follow the setup steps in the README."
            )

        endpoint = (
            f"https://api.github.com/repos/{self.repo}/actions/workflows/"
            f"{self.workflow}/dispatches"
        )
        headers = github_api_headers(self.token)
        payload = {"ref": self.ref}

        if self._http_client is not None:
            response = self._http_client.post(endpoint, headers=headers, json=payload)
        else:
            with httpx.Client(timeout=self.timeout) as client:
                response = client.post(endpoint, headers=headers, json=payload)

        if response.status_code >= 400:
            raise github_error(response, "the repository of the website")
        logger.info(
            "Triggered GitHub Actions workflow '%s' on %s (ref=%s).",
            self.workflow,
            self.repo,
            self.ref,
        )
