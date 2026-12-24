"""Guards for the desktop window configuration of each platform."""

import json
import tomllib
import unittest
from pathlib import Path
from typing import Any

from src.api.app import create_app

TAURI_DIR = Path(__file__).resolve().parent.parent / "src-tauri"


def _main_window(filename: str) -> dict[str, Any]:
    config = json.loads((TAURI_DIR / filename).read_text(encoding="utf-8"))
    (window,) = config["app"]["windows"]
    return dict(window)


class TestTauriWindowConfig(unittest.TestCase):
    """File drops reach the app differently on each desktop."""

    def test_linux_reads_drops_natively_and_other_settings_match(self) -> None:
        """
        The Linux file replaces the whole window list, so it must repeat every
        other setting; only the drag-and-drop handler differs.
        """
        base = _main_window("tauri.conf.json")
        linux = _main_window("tauri.linux.conf.json")
        self.assertFalse(base.pop("dragDropEnabled"))
        self.assertTrue(linux.pop("dragDropEnabled"))
        self.assertEqual(base, linux)

    def test_the_window_stops_shrinking_where_every_view_still_fits(self) -> None:
        """`npm run check:layout` measures the views down to this size and below."""
        window = _main_window("tauri.conf.json")
        smallest = [window["minWidth"], window["minHeight"]]
        script = TAURI_DIR.parent / "frontend" / "scripts" / "check-layout.mjs"
        self.assertIn(f"  {smallest},\n", script.read_text(encoding="utf-8"))

    def test_every_part_states_the_same_version(self) -> None:
        """The header, the installers and the API name one release."""
        frontend = TAURI_DIR.parent / "frontend"
        lock = json.loads((frontend / "package-lock.json").read_text(encoding="utf-8"))
        crate = tomllib.loads((TAURI_DIR / "Cargo.toml").read_text(encoding="utf-8"))["package"]
        crates = tomllib.loads((TAURI_DIR / "Cargo.lock").read_text(encoding="utf-8"))["package"]
        versions = {
            json.loads((TAURI_DIR / "tauri.conf.json").read_text(encoding="utf-8"))["version"],
            json.loads((frontend / "package.json").read_text(encoding="utf-8"))["version"],
            lock["version"],
            lock["packages"][""]["version"],
            crate["version"],
            *(item["version"] for item in crates if item["name"] == crate["name"]),
            create_app().version,
        }
        self.assertEqual(len(versions), 1, versions)

    def test_the_program_has_the_name_of_the_app(self) -> None:
        """The installed program and its icons are named after the package."""
        crate = tomllib.loads((TAURI_DIR / "Cargo.toml").read_text(encoding="utf-8"))
        config = json.loads((TAURI_DIR / "tauri.conf.json").read_text(encoding="utf-8"))
        name = config["productName"].lower().replace(" ", "-")
        self.assertEqual(crate["package"]["name"], name)
        self.assertEqual(crate["lib"]["name"], f"{name.replace('-', '_')}_lib")
        self.assertTrue(config["identifier"].endswith(f".{name}"))

    def test_the_window_loads_and_sends_nothing_unexpected(self) -> None:
        """Only the app's own scripts run, and pages cannot embed or redirect it."""
        config = json.loads((TAURI_DIR / "tauri.conf.json").read_text(encoding="utf-8"))
        policy = {
            name: values
            for name, *values in (
                rule.split() for rule in config["app"]["security"]["csp"].split(";")
            )
        }
        self.assertEqual(policy["default-src"], ["'self'"])
        self.assertEqual(policy["script-src"], ["'self'"])
        for name in ("object-src", "base-uri", "form-action", "frame-ancestors"):
            self.assertEqual(policy[name], ["'none'"], name)
        remote = {v for values in policy.values() for v in values if v.startswith("https:")}
        self.assertEqual(remote, {"https://res.cloudinary.com", "https://img.shields.io"})
        # README badges are images only, loaded after the user asks: never fetched or run.
        for name, values in policy.items():
            if name != "img-src":
                self.assertNotIn("https://img.shields.io", values, name)


if __name__ == "__main__":
    unittest.main()
