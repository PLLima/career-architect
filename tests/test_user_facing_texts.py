"""Guard: texts shown in the app never name configuration files or keys."""

import ast
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
# `.env` as a file (not `import.meta.env`) and configuration keys.
_ENV_FILE = r"(?<![\w.])\.env\b"
_KEY_PREFIX = r"\b(?:GEMINI|GITHUB|MONGODB|CLOUDINARY|OLLAMA|REASONER|CODER)_"
_BACKEND_RE = re.compile(rf"{_ENV_FILE}|{_KEY_PREFIX}[A-Z_]+\b")
# TypeScript is searched line by line, so its own constants must not match.
_FRONTEND_RE = re.compile(
    rf"{_ENV_FILE}|{_KEY_PREFIX}[A-Z_]*(?:KEY|TOKEN|USERNAME|URI|URL|CTX)\b"
)
_COMMENT_RE = re.compile(r"^\s*(?://|/?\*)")


def _docstrings(tree: ast.AST) -> set[int]:
    """Ids of the constants that stand alone as statements (docstrings)."""
    return {id(node.value) for node in ast.walk(tree) if isinstance(node, ast.Expr)}


def _messages(path: Path) -> list[tuple[int, str]]:
    """Line and text of every sentence-like string in a module, docstrings aside."""
    tree = ast.parse(path.read_text(encoding="utf-8"))
    skipped = _docstrings(tree)
    return [
        (node.lineno, node.value)
        for node in ast.walk(tree)
        if isinstance(node, ast.Constant) and id(node) not in skipped
        if isinstance(node.value, str) and " " in node.value
    ]


class TestUserFacingTexts(unittest.TestCase):
    """Setup details belong in the README, not in the app."""

    def test_frontend_texts_name_no_setup_details(self) -> None:
        """No `.env` or configuration key in the interface's source outside comments."""
        found = [
            f"{path.name}:{number}: {line.strip()}"
            for path in (ROOT / "frontend" / "src").rglob("*.ts*")
            if ".test." not in path.name and path.name != "vite-env.d.ts"
            for number, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1)
            if _FRONTEND_RE.search(line) and not _COMMENT_RE.match(line)
        ]
        self.assertEqual(found, [])

    def test_backend_messages_name_no_setup_details(self) -> None:
        """No sentence of the API or its helpers sends the user to `.env`."""
        found = [
            f"{path.name}:{line}: {text}"
            for path in (ROOT / "src").rglob("*.py")
            if path.name not in {"config.py", "main.py"}
            for line, text in _messages(path)
            if _BACKEND_RE.search(text)
        ]
        self.assertEqual(found, [])


if __name__ == "__main__":
    unittest.main()
