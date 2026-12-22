"""
Live and lightweight component health probes for the Document Studio backend.

Verifies real connectivity and tool readiness for MongoDB, Gemini API, Local
Ollama, `pdflatex`, Tesseract OCR, Cloudinary, and GitHub Auto-Deploy without
incurring billable LLM tokens or exposing secret credentials in error text.
"""

from __future__ import annotations

import shutil
import time
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from typing import Literal

import httpx
from google import genai
from google.genai import types
from pymongo import MongoClient

from src.config import Config, switched_off_settings
from src.utils.cloudinary_client import CloudinaryClient
from src.utils.github_deploy import GitHubDeployClient
from src.utils.jd_image_extractor import is_tesseract_available

ComponentStatus = Literal["ok", "degraded", "error", "unconfigured"]

_SWITCHED_OFF = (
    ' A value for it in the settings file is on a line that starts with "#", which the '
    'app ignores: delete the "#", save the file, and restart Career Architect.'
)


def _unset_detail(detail: str, *keys: str) -> str:
    """`detail`, and what to do when the setting is filled in behind a "#"."""
    return f"{detail}{_SWITCHED_OFF}" if switched_off_settings(*keys) else detail


@dataclass(frozen=True)
class ComponentProbeResult:
    """Single backend dependency diagnostic result."""

    component_id: str
    name: str
    status: ComponentStatus
    detail: str
    required: bool = True


def _probe_mongodb(live_probe: bool, timeout_ms: int = 2500) -> ComponentProbeResult:
    configured = bool(Config.MONGODB_URI.strip())
    if not live_probe or not configured:
        return ComponentProbeResult(
            component_id="mongodb",
            name="MongoDB",
            status="ok" if configured else "error",
            detail=(
                f"Configured for database '{Config.DB_NAME}' (live ping not requested)."
                if configured
                else _unset_detail("The database connection is not set up.", "MONGODB_URI")
            ),
            required=True,
        )

    client: MongoClient[dict[str, object]] | None = None
    try:
        client = MongoClient(
            Config.MONGODB_URI,
            serverSelectionTimeoutMS=timeout_ms,
            connectTimeoutMS=timeout_ms,
        )
        client.admin.command("ping")
        return ComponentProbeResult(
            component_id="mongodb",
            name="MongoDB",
            status="ok",
            detail=f"Connected to MongoDB database '{Config.DB_NAME}'.",
            required=True,
        )
    except Exception as exc:  # noqa: BLE001  # pylint: disable=broad-exception-caught
        return ComponentProbeResult(
            component_id="mongodb",
            name="MongoDB",
            status="error",
            detail=f"MongoDB ping failed ({type(exc).__name__}). Check network/URI/IP allowlist.",
            required=True,
        )
    finally:
        if client is not None:
            client.close()


def _probe_gemini(live_probe: bool) -> ComponentProbeResult:
    if not Config.is_gemini_configured():
        return ComponentProbeResult(
            component_id="gemini",
            name="Gemini API",
            status="unconfigured",
            detail=_unset_detail("Not set up (Cloud Mode needs it).", "GEMINI_API_KEY"),
            required=False,
        )
    if not live_probe:
        return ComponentProbeResult(
            component_id="gemini",
            name="Gemini API",
            status="ok",
            detail=f"API key configured for {Config.GEMINI_REASONER_MODEL}.",
            required=False,
        )

    last_exc: Exception | None = None
    for attempt in range(2):
        client = genai.Client(
            api_key=Config.GEMINI_API_KEY,
            http_options=types.HttpOptions(timeout=5_000),
        )
        try:
            client.models.get(model=Config.GEMINI_REASONER_MODEL)
            return ComponentProbeResult(
                component_id="gemini",
                name="Gemini API",
                status="ok",
                detail=f"Verified access to {Config.GEMINI_REASONER_MODEL}.",
                required=False,
            )
        except Exception as exc:  # noqa: BLE001  # pylint: disable=broad-exception-caught
            last_exc = exc
            if isinstance(exc, httpx.ConnectError) and attempt == 0:
                time.sleep(0.15)
                continue
            break
        finally:
            if hasattr(client, "close"):
                client.close()

    return ComponentProbeResult(
        component_id="gemini",
        name="Gemini API",
        status="error",
        detail=(
            f"Gemini API check failed for {Config.GEMINI_REASONER_MODEL} "
            f"({type(last_exc).__name__ if last_exc is not None else 'Error'}). "
            "Verify the API key and network access."
        ),
        required=False,
    )


def _probe_gemini_free(live_probe: bool) -> ComponentProbeResult:
    if not Config.is_gemini_free_configured():
        return ComponentProbeResult(
            component_id="gemini_free",
            name="Gemini Free Fallback",
            status="unconfigured",
            detail="Not set up (optional retry fallback).",
            required=False,
        )
    if not live_probe:
        return ComponentProbeResult(
            component_id="gemini_free",
            name="Gemini Free Fallback",
            status="ok",
            detail=(
                f"Free-tier fallback configured for "
                f"{Config.GEMINI_FREE_REASONER_MODEL}."
            ),
            required=False,
        )

    last_exc: Exception | None = None
    for attempt in range(2):
        client = genai.Client(
            api_key=Config.GEMINI_FREE_API_KEY,
            http_options=types.HttpOptions(timeout=5_000),
        )
        try:
            client.models.get(model=Config.GEMINI_FREE_REASONER_MODEL)
            return ComponentProbeResult(
                component_id="gemini_free",
                name="Gemini Free Fallback",
                status="ok",
                detail=(
                    f"Verified Free Tier fallback access to "
                    f"{Config.GEMINI_FREE_REASONER_MODEL}."
                ),
                required=False,
            )
        except Exception as exc:  # noqa: BLE001  # pylint: disable=broad-exception-caught
            last_exc = exc
            if isinstance(exc, httpx.ConnectError) and attempt == 0:
                time.sleep(0.15)
                continue
            break
        finally:
            if hasattr(client, "close"):
                client.close()

    return ComponentProbeResult(
        component_id="gemini_free",
        name="Gemini Free Fallback",
        status="degraded",
        detail=(
            f"Free Tier fallback check failed for {Config.GEMINI_FREE_REASONER_MODEL} "
            f"({type(last_exc).__name__ if last_exc is not None else 'Error'}). "
            "Verify the Free Tier API key."
        ),
        required=False,
    )


def _matches_ollama_model(installed_names: set[str], target_model: str) -> bool:
    cleaned = target_model.strip().lower()
    return cleaned in installed_names or (
        ":" not in cleaned and f"{cleaned}:latest" in installed_names
    )


def _probe_ollama(live_probe: bool, timeout: float = 2.0) -> ComponentProbeResult:
    required_models = list(
        dict.fromkeys(
            model.strip()
            for model in (Config.REASONER_MODEL, Config.CODER_MODEL)
            if model.strip()
        )
    )
    model_summary = ", ".join(required_models) if required_models else Config.REASONER_MODEL
    if not live_probe:
        return ComponentProbeResult(
            component_id="ollama",
            name="Local Ollama",
            status="ok",
            detail=f"Configured for {model_summary} at {Config.OLLAMA_HOST}.",
            required=False,
        )

    url = f"{Config.OLLAMA_HOST.rstrip('/')}/api/tags"
    try:
        with httpx.Client(
            timeout=timeout,
            transport=httpx.HTTPTransport(retries=1),
        ) as client:
            response = client.get(url)
        if response.status_code != 200:
            return ComponentProbeResult(
                component_id="ollama",
                name="Local Ollama",
                status="error",
                detail=f"Ollama returned HTTP {response.status_code} at {Config.OLLAMA_HOST}.",
                required=False,
            )
        payload = response.json()
        raw_models = payload.get("models", []) if isinstance(payload, dict) else []
        installed = {
            str(item.get("name", "")).strip().lower()
            for item in raw_models
            if isinstance(item, dict) and item.get("name")
        }
        missing = [
            model
            for model in required_models
            if not _matches_ollama_model(installed, model)
        ]
        if not missing:
            installed_label = ", ".join(f"'{model}'" for model in required_models)
            return ComponentProbeResult(
                component_id="ollama",
                name="Local Ollama",
                status="ok",
                detail=f"Ollama running with {installed_label} installed.",
                required=False,
            )
        missing_label = ", ".join(f"'{model}'" for model in missing)
        pull_commands = "; ".join(f"ollama pull {model}" for model in missing)
        return ComponentProbeResult(
            component_id="ollama",
            name="Local Ollama",
            status="degraded",
            detail=(
                f"Ollama is running, but {missing_label} is not pulled "
                f"(run: {pull_commands})."
            ),
            required=False,
        )
    except Exception:  # noqa: BLE001  # pylint: disable=broad-exception-caught
        return ComponentProbeResult(
            component_id="ollama",
            name="Local Ollama",
            status="error",
            detail=f"Ollama daemon unreachable at {Config.OLLAMA_HOST}.",
            required=False,
        )


def _probe_pdflatex() -> ComponentProbeResult:
    available = shutil.which("pdflatex") is not None
    return ComponentProbeResult(
        component_id="pdflatex",
        name="pdflatex",
        status="ok" if available else "error",
        detail=(
            "pdflatex compiler found on PATH."
            if available
            else "pdflatex binary not found on PATH. Install TeX Live or MacTeX."
        ),
        required=True,
    )


def _probe_tesseract() -> ComponentProbeResult:
    available = is_tesseract_available()
    return ComponentProbeResult(
        component_id="tesseract",
        name="Tesseract OCR",
        status="ok" if available else "degraded",
        detail=(
            "Tesseract OCR binary found on PATH."
            if available
            else "Tesseract OCR not installed (needed for offline local screenshot import)."
        ),
        required=False,
    )


def _probe_cloudinary(
    cloudinary_client: CloudinaryClient,
    live_probe: bool,
) -> ComponentProbeResult:
    if not cloudinary_client.is_configured():
        return ComponentProbeResult(
            component_id="cloudinary",
            name="Cloudinary",
            status="unconfigured",
            detail=_unset_detail(
                "Cloudinary not configured; compiled PDFs remain local.",
                "CLOUDINARY_URL",
                "CLOUDINARY_CLOUD_NAME",
                "CLOUDINARY_API_KEY",
                "CLOUDINARY_API_SECRET",
            ),
            required=False,
        )
    if not live_probe:
        return ComponentProbeResult(
            component_id="cloudinary",
            name="Cloudinary",
            status="ok",
            detail="Cloudinary credentials configured.",
            required=False,
        )
    ok, detail = cloudinary_client.ping()
    return ComponentProbeResult(
        component_id="cloudinary",
        name="Cloudinary",
        status="ok" if ok else "error",
        detail=detail,
        required=False,
    )


def _probe_github_deploy(
    github_deploy: GitHubDeployClient,
    live_probe: bool,
) -> ComponentProbeResult:
    if not github_deploy.is_configured():
        return ComponentProbeResult(
            component_id="github_deploy",
            name="pllima.com Auto-Deploy",
            status="unconfigured",
            detail=_unset_detail(
                "GitHub Actions auto-deploy token/repo not configured.",
                "GITHUB_DEPLOY_TOKEN",
                "GITHUB_PORTFOLIO_REPO",
            ),
            required=False,
        )
    if not live_probe:
        return ComponentProbeResult(
            component_id="github_deploy",
            name="pllima.com Auto-Deploy",
            status="ok",
            detail="GitHub Actions auto-deploy configured.",
            required=False,
        )
    ok, detail = github_deploy.ping()
    return ComponentProbeResult(
        component_id="github_deploy",
        name="pllima.com Auto-Deploy",
        status="ok" if ok else "error",
        detail=detail,
        required=False,
    )


def run_health_probes(
    *,
    cloudinary_client: CloudinaryClient,
    github_deploy: GitHubDeployClient,
    live_probe: bool = False,
) -> list[ComponentProbeResult]:
    """
    Run backend component health checks in deterministic display order.

    When `live_probe=True`, network probes execute concurrently so the entire
    diagnostic check finishes within ~2.5 seconds.
    """
    include_free = Config.is_gemini_free_configured()
    if not live_probe:
        results = [
            _probe_mongodb(live_probe=False),
            _probe_gemini(live_probe=False),
            _probe_ollama(live_probe=False),
            _probe_pdflatex(),
            _probe_tesseract(),
            _probe_cloudinary(cloudinary_client, live_probe=False),
            _probe_github_deploy(github_deploy, live_probe=False),
        ]
        if include_free:
            results.insert(2, _probe_gemini_free(live_probe=False))
        return results

    with ThreadPoolExecutor(max_workers=7) as executor:
        fut_mongo = executor.submit(_probe_mongodb, True)
        fut_gemini = executor.submit(_probe_gemini, True)
        fut_gemini_free = (
            executor.submit(_probe_gemini_free, True) if include_free else None
        )
        fut_ollama = executor.submit(_probe_ollama, True)
        fut_cloud = executor.submit(_probe_cloudinary, cloudinary_client, True)
        fut_github = executor.submit(_probe_github_deploy, github_deploy, True)

        local_pdflatex = _probe_pdflatex()
        local_tesseract = _probe_tesseract()

        results = [
            fut_mongo.result(),
            fut_gemini.result(),
            fut_ollama.result(),
            local_pdflatex,
            local_tesseract,
            fut_cloud.result(),
            fut_github.result(),
        ]
        if fut_gemini_free is not None:
            results.insert(2, fut_gemini_free.result())
        return results
