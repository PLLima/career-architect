"""
Configuration module for the AI Resume Agent.
"""

import os
import re
from pathlib import Path
from typing import Literal
from urllib.parse import unquote, urlparse

from dotenv import load_dotenv

PROJECT_ROOT = Path(__file__).resolve().parent.parent
DOTENV_PATH = PROJECT_ROOT / ".env"
# Set by the installed desktop app to the `.env` in the user's settings folder.
SETTINGS_FILE_ENV = "CAREER_ARCHITECT_SETTINGS_FILE"


def settings_file_path() -> Path:
    """The settings file the desktop app names, or else the repository's `.env`."""
    named = os.getenv(SETTINGS_FILE_ENV, "").strip()
    return Path(named) if named else DOTENV_PATH


def load_project_env(dotenv_path: Path | None = None) -> bool:
    """
    Load the settings file with `override=True` when present.

    Overriding inherited shell variables prevents stale IDE terminal sessions
    (which often snapshot `.env` at terminal startup) from shadowing updated
    `.env` model tags or RAM-safe Ollama bounds. The installed app reads only
    the file it names, never a `.env` found by searching the current folder.
    """
    target = dotenv_path if dotenv_path is not None else settings_file_path()
    if target.is_file():
        return bool(load_dotenv(dotenv_path=target, override=True))
    if os.getenv(SETTINGS_FILE_ENV, "").strip():
        return False
    return bool(load_dotenv())


# Load environment variables from the settings file
load_project_env()

# A setting written as a note, `# KEY=value`, which the settings file ignores.
_NOTE_RE = re.compile(r"^\s*#\s*([A-Z][A-Z0-9_]*)\s*=\s*(.*?)\s*$")
# The examples that earlier templates showed in such notes: never a value of the user's.
_TEMPLATE_EXAMPLES = frozenset({"cloudinary://API_KEY:API_SECRET@CLOUD_NAME", "owner/repository"})


def switched_off_settings(*keys: str) -> frozenset[str]:
    """
    Those of `keys` that are unset although the settings file gives them a value on
    a line that starts with "#", which it reads as a note.
    """
    path = settings_file_path()
    try:
        lines = path.read_text(encoding="utf-8").splitlines() if path.is_file() else []
    except (OSError, UnicodeDecodeError):
        return frozenset()
    found: set[str] = set()
    for line in lines:
        note = _NOTE_RE.match(line)
        if note is None or note[1] not in keys or os.getenv(note[1], "").strip():
            continue
        value = note[2].strip("\"'")
        if value and value not in _TEMPLATE_EXAMPLES:
            found.add(note[1])
    return frozenset(found)


LLMProviderName = Literal["gemini", "ollama"]
GeminiTierName = Literal["paid", "free"]
StageName = Literal["reasoner", "coder", "research"]

SUPPORTED_LLM_PROVIDERS: frozenset[str] = frozenset({"gemini", "ollama"})
SUPPORTED_GEMINI_TIERS: frozenset[str] = frozenset({"paid", "free"})


def _parse_bool_env(name: str, default: bool) -> bool:
    """Parse a boolean environment variable with a fallback default."""
    raw = os.getenv(name)
    if raw is None:
        return default
    normalized = raw.strip().lower()
    if normalized in {"1", "true", "yes", "on"}:
        return True
    if normalized in {"0", "false", "no", "off"}:
        return False
    return default


class Config:
    """
    Configuration variables for the application.
    """

    MONGODB_URI = os.getenv("MONGODB_URI", "mongodb://localhost:27017")
    DB_NAME = os.getenv("DB_NAME", "portfolio")
    # How long one database operation may take before it reports a failure.
    MONGODB_TIMEOUT_MS = 60_000

    # Local Ollama Configurations (RAM-safe defaults for 14-16 GiB CPU hosts with q8_0 KV cache)
    OLLAMA_HOST = os.getenv("OLLAMA_HOST", "http://localhost:11434")
    OLLAMA_TIMEOUT = float(os.getenv("OLLAMA_TIMEOUT", "600.0"))  # 10 minutes default
    # The longest answers take a few minutes; without a limit a lost connection waits forever.
    GEMINI_TIMEOUT_MS = 600_000
    OLLAMA_NUM_CTX = int(
        os.getenv("OLLAMA_NUM_CTX", "8192")
    )  # Full headroom for compact local prompts + LaTeX body (<1 GiB KV cache w/ q8_0)
    OLLAMA_KEEP_ALIVE = os.getenv(
        "OLLAMA_KEEP_ALIVE", "0"
    )  # Unload Stage 1 weights before loading Stage 2 so peak RAM stays bounded
    OLLAMA_NUM_THREADS = int(
        os.getenv("OLLAMA_NUM_THREADS", "6")
    )  # Reserve OS/desktop CPU cores so inference never starves the GUI

    # Cloud Gemini API Configurations (Option C hybrid cloud default — Paid Tier)
    GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "").strip()
    GEMINI_REASONER_MODEL = os.getenv("GEMINI_REASONER_MODEL", "gemini-helium")
    GEMINI_CODER_MODEL = os.getenv("GEMINI_CODER_MODEL", "gemini-helium")
    GEMINI_RESEARCH_MODEL = os.getenv("GEMINI_RESEARCH_MODEL", "gemini-helium")
    GEMINI_USE_GOOGLE_SEARCH = _parse_bool_env("GEMINI_USE_GOOGLE_SEARCH", True)

    # Opt-in Gemini Free Tier Fallback (separate unbilled AI Studio project key)
    GEMINI_FREE_API_KEY = os.getenv("GEMINI_FREE_API_KEY", "").strip()
    GEMINI_FREE_REASONER_MODEL = os.getenv(
        "GEMINI_FREE_REASONER_MODEL", "gemini-3.5-flash-lite"
    )
    GEMINI_FREE_CODER_MODEL = os.getenv(
        "GEMINI_FREE_CODER_MODEL", "gemini-3.5-flash-lite"
    )
    GEMINI_FREE_RESEARCH_MODEL = os.getenv(
        "GEMINI_FREE_RESEARCH_MODEL", "gemini-3.5-flash-lite"
    )

    # Token & Cost Optimization Flags (applies deterministic LaTeX scaffold & compact prompts)
    USE_LATEX_SCAFFOLD = _parse_bool_env("USE_LATEX_SCAFFOLD", True)
    USE_DETERMINISTIC_MASTER_CV = _parse_bool_env("USE_DETERMINISTIC_MASTER_CV", True)
    COMPACT_CLOUD_PROMPTS = _parse_bool_env("COMPACT_CLOUD_PROMPTS", True)
    GEMINI_REASONER_THINKING_LEVEL = (
        os.getenv("GEMINI_REASONER_THINKING_LEVEL", "high").strip().lower()
    )

    # Model Configurations
    LLM_PROVIDER = os.getenv("LLM_PROVIDER", "ollama").strip().lower()
    REASONER_MODEL = os.getenv("REASONER_MODEL", "qwen3.5:4b")
    CODER_MODEL = os.getenv("CODER_MODEL", "qwen2.5-coder:7b")
    REASONER_THINK = _parse_bool_env("REASONER_THINK", True)
    OLLAMA_REASONER_THINK = _parse_bool_env("OLLAMA_REASONER_THINK", False)
    CODER_THINK = _parse_bool_env("CODER_THINK", False)
    MAX_AUTO_REPAIR_ATTEMPTS = max(
        0, int(os.getenv("MAX_AUTO_REPAIR_ATTEMPTS", "2"))
    )

    # Asset Configurations
    DEFAULT_PROFILE_PHOTO = os.getenv("DEFAULT_PROFILE_PHOTO", None)
    LATEX_ASSETS_DIR = os.getenv("LATEX_ASSETS_DIR", "assets/latex")

    # Cloudinary Configurations (optional; supports CLOUDINARY_URL or split vars)
    CLOUDINARY_URL = os.getenv("CLOUDINARY_URL", "")
    CLOUDINARY_CLOUD_NAME = os.getenv("CLOUDINARY_CLOUD_NAME", "")
    CLOUDINARY_API_KEY = os.getenv("CLOUDINARY_API_KEY", "")
    CLOUDINARY_API_SECRET = os.getenv("CLOUDINARY_API_SECRET", "")
    CLOUDINARY_ROOT_FOLDER = os.getenv("CLOUDINARY_ROOT_FOLDER", "portfolio")
    CLOUDINARY_TIMEOUT = float(os.getenv("CLOUDINARY_TIMEOUT", "60.0"))

    # GitHub Actions Portfolio Redeploy Configurations (optional)
    GITHUB_DEPLOY_TOKEN = os.getenv("GITHUB_DEPLOY_TOKEN", "")
    GITHUB_PORTFOLIO_REPO = os.getenv("GITHUB_PORTFOLIO_REPO", "")
    GITHUB_PORTFOLIO_WORKFLOW = os.getenv("GITHUB_PORTFOLIO_WORKFLOW", "deploy.yml")
    GITHUB_PORTFOLIO_REF = os.getenv("GITHUB_PORTFOLIO_REF", "main")
    GITHUB_API_TIMEOUT = float(os.getenv("GITHUB_API_TIMEOUT", "30.0"))

    # GitHub profile sync (optional). The username defaults to the profile's
    # GitHub link; a token raises the API rate limit and is needed to publish
    # the profile README or repository descriptions.
    GITHUB_USERNAME = os.getenv("GITHUB_USERNAME", "")
    GITHUB_PROFILE_TOKEN = os.getenv("GITHUB_PROFILE_TOKEN", "")

    @classmethod
    def secret_values(cls) -> tuple[str, ...]:
        """Every configured credential, longest first, to keep them out of shown text."""
        values = {
            cls.MONGODB_URI if "@" in cls.MONGODB_URI else "",
            unquote(urlparse(cls.MONGODB_URI).password or ""),
            cls.GEMINI_API_KEY,
            cls.GEMINI_FREE_API_KEY,
            cls.CLOUDINARY_URL,
            cls.CLOUDINARY_API_SECRET,
            urlparse(cls.CLOUDINARY_URL).password or "",
            cls.GITHUB_DEPLOY_TOKEN,
            cls.GITHUB_PROFILE_TOKEN,
        }
        # Anything shorter would blank out ordinary words.
        secrets = (value.strip() for value in values if len(value.strip()) >= 8)
        return tuple(sorted(secrets, key=len, reverse=True))

    @classmethod
    def is_gemini_configured(cls) -> bool:
        """Return True when a non-empty GEMINI_API_KEY is available."""
        return bool(cls.GEMINI_API_KEY.strip())

    @classmethod
    def is_gemini_free_configured(cls) -> bool:
        """Return True when an opt-in unbilled GEMINI_FREE_API_KEY is configured."""
        return bool(cls.GEMINI_FREE_API_KEY.strip())

    @classmethod
    def resolve_provider(cls, provider: str | None = None) -> LLMProviderName:
        """Normalize and validate an LLM provider name (`gemini` or `ollama`)."""
        candidate = (provider or cls.LLM_PROVIDER or "ollama").strip().lower()
        if candidate == "gemini":
            return "gemini"
        if candidate == "ollama":
            return "ollama"
        raise ValueError(f"Unsupported LLM provider: {candidate}")

    @classmethod
    def resolve_gemini_tier(cls, tier: str | None = None) -> GeminiTierName:
        """Normalize and validate a Gemini billing tier (`paid` or `free`)."""
        candidate = (tier or "paid").strip().lower()
        if candidate == "paid":
            return "paid"
        if candidate == "free":
            return "free"
        raise ValueError(f"Unsupported Gemini tier: {candidate}")

    @classmethod
    def get_gemini_api_key(cls, tier: str | None = None) -> str:
        """Return the configured Gemini API key for the requested billing tier."""
        resolved_tier = cls.resolve_gemini_tier(tier)
        if resolved_tier == "free":
            return cls.GEMINI_FREE_API_KEY.strip()
        return cls.GEMINI_API_KEY.strip()

    @classmethod
    def get_stage_model(
        cls,
        provider: str | None,
        stage: StageName,
        *,
        gemini_tier: str | None = None,
    ) -> str:
        """Return the configured model name for a given provider, tier, and stage."""
        active_provider = cls.resolve_provider(provider)
        if active_provider == "gemini":
            resolved_tier = cls.resolve_gemini_tier(gemini_tier)
            gemini_map = (
                {
                    "reasoner": cls.GEMINI_FREE_REASONER_MODEL,
                    "research": cls.GEMINI_FREE_RESEARCH_MODEL,
                    "coder": cls.GEMINI_FREE_CODER_MODEL,
                }
                if resolved_tier == "free"
                else {
                    "reasoner": cls.GEMINI_REASONER_MODEL,
                    "research": cls.GEMINI_RESEARCH_MODEL,
                    "coder": cls.GEMINI_CODER_MODEL,
                }
            )
            return gemini_map[stage]

        return cls.REASONER_MODEL if stage == "reasoner" else cls.CODER_MODEL

    @classmethod
    def get_stage_think(
        cls,
        provider: str | None,
        stage: StageName,
    ) -> bool:
        """Return the default thinking mode for the active provider and stage."""
        active_provider = cls.resolve_provider(provider)
        if stage == "reasoner":
            return (
                cls.OLLAMA_REASONER_THINK
                if active_provider == "ollama"
                else cls.REASONER_THINK
            )
        if stage == "coder":
            return cls.CODER_THINK
        return False

    @classmethod
    def get_reasoner_thinking_level(cls, strategy: str) -> str:
        """
        Resolve strategy-aware Cloud Gemini Stage 1 thinking depth.

        Baseline archival runs (`master_cv`) include every entry with zero
        selection filtering, so `low` thinking cuts output/thinking token cost
        dramatically without losing fidelity; `generalist_online_resume` uses
        `medium`, while tailored applications use `GEMINI_REASONER_THINKING_LEVEL`.
        """
        if strategy == "master_cv":
            return "low"
        if strategy == "generalist_online_resume":
            return "medium"
        level = cls.GEMINI_REASONER_THINKING_LEVEL
        return level if level in {"minimal", "low", "medium", "high"} else "high"
