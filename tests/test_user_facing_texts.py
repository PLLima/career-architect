"""Guards for the texts shown in the app: no setup details, no common English slips."""

import ast
import re
import unittest
from pathlib import Path

from src.utils.count_of import count_of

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
# Slips a pattern can find; CONTRIBUTING.md lists what a reader has to check.
_SLIPS = {
    "a count with its noun, not `(s)`": re.compile(r"[a-z]\((?:s|es)\)"),
    "a word written twice": re.compile(r"(?<![\w-])(?!strong|em\b)([a-z]{2,}) \1(?![\w-])"),
    "`an` before a vowel sound": re.compile(
        r"\ba (?!one\b|once\b|eu|uni|use|usual|url|utf)[aeiou][a-z]+", re.IGNORECASE
    ),
    "`a` before a consonant sound": re.compile(
        r"\ban (?!hour|honou?r|honest|heir)[bcdfghjklmnpqrstvwxyz][a-z]+", re.IGNORECASE
    ),
    "American spelling": re.compile(
        r"\b(?:cancell|labell|colour|behaviour|favour|organis|customis|summaris|catalogue)"
    ),
    "a missing or misplaced apostrophe": re.compile(
        r"\b(?:dont|doesnt|didnt|cant|wont|isnt|arent|youre|its'|PDF's|CV's)\b"
    ),
    "an uncountable noun in the plural": re.compile(
        r"\b(?:source codes|feedbacks|informations|advices|softwares|equipments|knowledges)\b",
        re.IGNORECASE,
    ),
}
_QUOTED_RE = re.compile(r"'([^'\n]* [^'\n]*)'|\"([^\"\n]* [^\"\n]*)\"|`([^`\n]* [^`\n]*)`")
_JSX_TEXT_RE = re.compile(r"^\s*[A-Za-z“][\w“”’',.:;!?()/&{}\- …—]*(?<![{(;,])$")


def _docstrings(tree: ast.AST) -> set[int]:
    """Ids of the constants that stand alone as statements (docstrings)."""
    return {id(node.value) for node in ast.walk(tree) if isinstance(node, ast.Expr)}


def _patterns(tree: ast.AST) -> set[int]:
    """Ids of the constants that search a text: nobody reads them, and many are not English."""
    return {
        id(part)
        for node in ast.walk(tree)
        if isinstance(node, ast.Call) and ast.unparse(node.func) == "re.compile"
        for part in ast.walk(node)
    }


def _messages(path: Path) -> list[tuple[int, str]]:
    """Line and text of every sentence in a module, docstrings and search patterns aside."""
    tree = ast.parse(path.read_text(encoding="utf-8"))
    skipped = _docstrings(tree) | _patterns(tree)
    return [
        (node.lineno, node.value)
        for node in ast.walk(tree)
        if isinstance(node, ast.Constant) and id(node) not in skipped
        if isinstance(node.value, str) and " " in node.value
    ]


def _interface_texts() -> list[tuple[str, str]]:
    """Where and what: quoted sentences and lines of text in the interface's source."""
    texts = []
    for path in sorted((ROOT / "frontend" / "src").rglob("*.ts*")):
        if ".test." in path.name or path.parent.name == "test":
            continue
        for number, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
            if _COMMENT_RE.match(line):
                continue
            found = ["".join(groups) for groups in _QUOTED_RE.findall(line)]
            if _JSX_TEXT_RE.match(line):
                found.append(line.strip())
            texts += [(f"{path.name}:{number}", text) for text in found]
    return texts


def _server_texts() -> list[tuple[str, str]]:
    """Where and what: sentences of the API and its helpers, model prompts aside."""
    return [
        (f"{path.name}:{line}", text)
        for path in sorted((ROOT / "src").rglob("*.py"))
        if "prompt" not in path.stem and path.parent.name != "prompts"
        for line, text in _messages(path)
    ]


class TestUserFacingTexts(unittest.TestCase):
    """What users read is plain, correct English, and setup details stay in the documents."""

    def test_counts_agree_with_their_noun(self) -> None:
        """One is singular; anything else, zero included, takes the plural."""
        self.assertEqual(count_of(1, "error"), "1 error")
        self.assertEqual(count_of(0, "error"), "0 errors")
        self.assertEqual(count_of(2, "entry", "entries"), "2 entries")
        self.assertEqual(count_of(1_000, "job"), "1,000 jobs")
        self.assertEqual(count_of(13_600, "page"), "13,600 pages")

    def test_texts_have_no_common_english_slips(self) -> None:
        """Plurals, articles, doubled words, spelling and apostrophes a pattern can check."""
        texts = _interface_texts() + _server_texts()
        self.assertGreater(len(texts), 1000)
        found = [
            f"{where}: {rule}: {text}"
            for where, text in texts
            for rule, pattern in _SLIPS.items()
            if pattern.search(text)
        ]
        self.assertEqual(found, [])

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
