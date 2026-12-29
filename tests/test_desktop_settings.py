"""Where the settings come from, in a source checkout and in the installed desktop app."""

import os
import re
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from src.config import (
    DOTENV_PATH,
    SETTINGS_FILE_ENV,
    load_project_env,
    settings_file_path,
)

ROOT = Path(__file__).resolve().parent.parent
TEMPLATE = ROOT / ".env.example"
_TEMPLATE_KEY = re.compile(r"^#?\s*([A-Z][A-Z0-9_]+)=(.*)$", re.MULTILINE)
_CONFIG_KEY = re.compile(r"(?:getenv|_parse_bool_env)\(\s*\"([A-Z][A-Z0-9_]+)\"")
_CONFIG_DEFAULT = re.compile(r"getenv\(\s*\"([A-Z][A-Z0-9_]+)\",\s*\"([^\"]*)\"")


def _config_defaults() -> dict[str, str]:
    """The value the app uses for each setting the settings file leaves out."""
    return dict(_CONFIG_DEFAULT.findall((ROOT / "src" / "config.py").read_text(encoding="utf-8")))


class SettingsFileTest(unittest.TestCase):
    """The desktop app names the user's settings file; a checkout uses its own `.env`."""

    def test_a_checkout_reads_the_repository_file(self) -> None:
        """Without a named file, the `.env` next to the code is used, as before."""
        with patch.dict(os.environ, {SETTINGS_FILE_ENV: ""}):
            self.assertEqual(settings_file_path(), DOTENV_PATH)

    def test_the_installed_app_reads_the_file_it_names(self) -> None:
        """Values come from the named file."""
        with tempfile.TemporaryDirectory() as tmp:
            named = Path(tmp) / ".env"
            named.write_text("DESKTOP_SETTINGS_PROBE=from-settings\n", encoding="utf-8")
            with patch.dict(os.environ, {SETTINGS_FILE_ENV: str(named)}):
                self.assertEqual(settings_file_path(), named)
                self.assertTrue(load_project_env())
                self.assertEqual(os.environ["DESKTOP_SETTINGS_PROBE"], "from-settings")

    def test_a_missing_named_file_is_never_replaced_by_a_search(self) -> None:
        """A `.env` in whatever folder the app started from must not be read instead."""
        with (
            tempfile.TemporaryDirectory() as tmp,
            patch("src.config.load_dotenv") as search,
            patch.dict(os.environ, {SETTINGS_FILE_ENV: str(Path(tmp) / ".env")}),
        ):
            self.assertFalse(load_project_env())
        search.assert_not_called()


class SettingsTemplateTest(unittest.TestCase):
    """`.env.example` is the template the installed app writes on first run."""

    def setUp(self) -> None:
        self.text = TEMPLATE.read_text(encoding="utf-8")
        self.keys = dict(_TEMPLATE_KEY.findall(self.text))

    def test_every_setting_it_names_is_one_the_app_reads(self) -> None:
        """A misspelled or retired name would be ignored without a word."""
        read = set(_CONFIG_KEY.findall((ROOT / "src" / "config.py").read_text(encoding="utf-8")))
        self.assertEqual(set(self.keys) - read, set())

    def test_it_names_the_required_settings(self) -> None:
        """The database and Cloud Mode settings are there to fill in."""
        for key in ("MONGODB_URI", "DB_NAME", "LLM_PROVIDER", "GEMINI_API_KEY"):
            self.assertIn(key, self.keys)

    def test_it_holds_no_credential(self) -> None:
        """Every address, key and token is left empty."""
        for key, value in self.keys.items():
            if key.endswith(("_URI", "_KEY", "_TOKEN", "_SECRET")):
                self.assertEqual(value, "", key)

    def test_it_says_where_the_photo_and_signature_come_from(self) -> None:
        """
        An installed app with only the required settings had no signature to
        download, and its letters lost it; the file must say what Cloudinary does.
        """
        cloudinary = self.text.split("# --- Cloudinary", 1)[1].split("# ---", 1)[0]
        self.assertIn("photo and signature", cloudinary)
        self.assertIn("Visual Media", cloudinary)

    def test_a_value_pasted_after_its_equals_sign_is_used(self) -> None:
        """
        The owner pasted a Cloudinary address after `# CLOUDINARY_URL=` and the app
        ignored it: every setting to fill in is an active line, empty means unset.
        """
        defaults = _config_defaults()
        active = dict(re.findall(r"^([A-Z][A-Z0-9_]+)=(.*)$", self.text, re.MULTILINE))
        optional = (
            "GEMINI_FREE_API_KEY",
            "CLOUDINARY_URL",
            "GITHUB_DEPLOY_TOKEN",
            "GITHUB_PORTFOLIO_REPO",
            "GITHUB_USERNAME",
            "GITHUB_PROFILE_TOKEN",
        )
        for key in optional:
            self.assertEqual((active.get(key), defaults.get(key)), ("", ""), key)

    def test_a_note_with_a_value_shows_the_default(self) -> None:
        """Leaving a note as it is changes nothing."""
        defaults = _config_defaults()
        notes = re.findall(r"^#\s*([A-Z][A-Z0-9_]+)=(.*)$", self.text, re.MULTILINE)
        self.assertTrue(notes)
        for key, value in notes:
            self.assertEqual(value, defaults.get(key), key)

    def test_the_setup_steps_explain_every_setting(self) -> None:
        """Whoever fills in the file finds each of its settings in the guide."""
        guide = (ROOT / "docs" / "install.md").read_text(encoding="utf-8")
        self.assertIn(".env.example", guide)
        self.assertEqual([key for key in self.keys if f"`{key}`" not in guide], [])


if __name__ == "__main__":
    unittest.main()
