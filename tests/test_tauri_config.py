"""Guards for the desktop window configuration of each platform."""

import json
import unittest
from pathlib import Path
from typing import Any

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


if __name__ == "__main__":
    unittest.main()
