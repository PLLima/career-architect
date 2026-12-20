"""Guards that no credential or private file is ever committed (the repository is public)."""

from __future__ import annotations

import re
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
# Assembled so that this file does not match itself.
_SECRET_PATTERNS = {
    "GitHub token": r"(?:gh[pousr]_[A-Za-z0-9]{30,}|github" + r"_pat_[A-Za-z0-9_]{30,})",
    "Google API key": r"\bAIza[A-Za-z0-9_-]{30,}",
    "private key": r"-----BEGIN (?:[A-Z]+ )?PRIVATE " + r"KEY-----",
    # Examples on reserved or placeholder hosts are fine.
    "database password": (
        r"mongodb(?:\+srv)?://[^\s:@/<>\"']+:(?!<)[^\s@/<>\"']+@"
        r"(?![^\s/\"']*(?:example|localhost|127\.0\.0\.1|host|cluster0?\.x))"
    ),
    "Cloudinary secret": r"cloudinary://\d{12,}:[A-Za-z0-9_-]{20,}@",
}
_PRIVATE_FILES = re.compile(
    r"(?:^|/)(?:\.env(?:\.(?!example$)[^/]+)?|id_[a-z0-9]+|[^/]+\.(?:pem|p12|key))$"
)


def _git(*args: str) -> list[str]:
    result = subprocess.run(
        ["git", *args], cwd=ROOT, capture_output=True, text=True, encoding="utf-8", check=True
    )
    return result.stdout.splitlines()


@unittest.skipUnless((ROOT / ".git").exists(), "needs the Git repository")
class RepositoryPrivacyTest(unittest.TestCase):
    """Runs on every file Git tracks."""

    def test_no_tracked_file_holds_a_credential(self) -> None:
        """Keys, tokens and passwords live only in the ignored settings file."""
        found: list[str] = []
        for name in _git("ls-files"):
            path = ROOT / name
            if not path.is_file():
                continue
            text = path.read_bytes().decode("utf-8", errors="ignore")
            found.extend(
                f"{name}: {kind}"
                for kind, pattern in _SECRET_PATTERNS.items()
                if re.search(pattern, text)
            )
        self.assertEqual(found, [])

    def test_private_files_are_not_tracked(self) -> None:
        """The settings file and generated documents stay on this computer."""
        tracked = _git("ls-files")
        self.assertEqual([name for name in tracked if _PRIVATE_FILES.search(name)], [])
        for name in (".env", "output/resume.pdf"):
            with self.subTest(name=name):
                self.assertEqual(_git("check-ignore", name), [name])


if __name__ == "__main__":
    unittest.main()
