"""The documents lead to each other, and the README stays a page that is read in minutes."""

import re
import subprocess
import unittest
from functools import cache
from pathlib import Path
from posixpath import dirname, join, normpath

ROOT = Path(__file__).resolve().parent.parent
_CODE = re.compile(r"^```.*?^```$|`[^`\n]*`", re.MULTILINE | re.DOTALL)
_LINK = re.compile(r"\]\(<?([^)\s>]+)>?\)|(?:href|src)=\"([^\"]+)\"")
_HEADING = re.compile(r"^#{1,6} (.+)$", re.MULTILINE)
# A README that outgrows this is no front page any more: the details belong in `docs/`.
README_LINES = 250
README_BYTES = 16_000


@cache
def _files() -> frozenset[str]:
    """Every file that is, or is about to be, in Git: others are missing on GitHub."""
    listed = subprocess.run(
        ["git", "ls-files", "--cached", "--others", "--exclude-standard"],
        cwd=ROOT, capture_output=True, text=True, encoding="utf-8", check=True,
    ).stdout.splitlines()  # fmt: skip
    return frozenset(name for name in listed if (ROOT / name).exists())


def _documents() -> list[str]:
    front = ("README.md", "CHANGELOG.md", "CONTRIBUTING.md")
    pages = (name for name in _files() if name.startswith("docs/") and name.endswith(".md"))
    return [*front, *sorted(pages)]


@cache
def _text(name: str) -> str:
    return (ROOT / name).read_text(encoding="utf-8")


@cache
def _anchors(name: str) -> frozenset[str]:
    """The addresses that GitHub makes from the words of the headings."""
    found: list[str] = []
    text = re.sub(r"^```.*?^```$", "", _text(name), flags=re.MULTILINE | re.DOTALL)
    for title in _HEADING.findall(text):
        words = re.sub(r"\[([^\]]*)\]\([^)]*\)", r"\1", title)
        anchor = re.sub(r"[^\w -]", "", words.lower()).strip().replace(" ", "-")
        again = found.count(anchor)
        found += [anchor, f"{anchor}-{again}"] if again else [anchor]
    return frozenset(found)


def _links(text: str) -> list[str]:
    """Where a document leads to, without what stands in code."""
    return [one or other for one, other in _LINK.findall(_CODE.sub("", text))]


def _problem(name: str, link: str) -> str:
    """Why a link leads nowhere, or an empty text."""
    path, _, anchor = link.partition("#")
    target = normpath(join(dirname(name), path)) if path else name
    if target not in _files() and not any(file.startswith(f"{target}/") for file in _files()):
        return f"{name}: {link} (no such file)"
    if anchor and target.endswith(".md") and anchor not in _anchors(target):
        return f"{name}: {link} (no such heading)"
    return ""


@unittest.skipUnless((ROOT / ".git").exists(), "needs the Git repository")
class DocumentationTest(unittest.TestCase):
    """A document that is moved, or a heading that is reworded, once broke links without a word."""

    def test_every_link_leads_to_something(self) -> None:
        """Files and headings of this repository; other sites are not asked."""
        links = [(name, link) for name in _documents() for link in _links(_text(name))]
        inside = [(name, link) for name, link in links if not re.match(r"[a-z]+:", link)]
        self.assertGreater(len(inside), 150)
        self.assertEqual([found for pair in inside if (found := _problem(*pair))], [])

    def test_what_leads_nowhere_is_found(self) -> None:
        """The check itself: a missing file, a missing heading, and links that are right."""
        self.assertIn("no such file", _problem("docs/install.md", "missing.md"))
        self.assertIn("no such file", _problem("README.md", "docs/Install.md"))
        self.assertIn("no such heading", _problem("docs/install.md", "#missing"))
        self.assertIn("no such heading", _problem("README.md", "docs/install.md#missing"))
        self.assertEqual(_problem("docs/install.md", "../README.md#install"), "")
        self.assertEqual(_problem("docs/guide/documents.md", "../images/studio.png"), "")
        self.assertEqual(_links("`[a](b)` [c](d.md) <img src=\"e.png\">"), ["d.md", "e.png"])

    def test_the_readme_stays_short(self) -> None:
        """It had grown to 440 lines and 109 kB, which nobody read any more."""
        readme = _text("README.md")
        self.assertLess(readme.count("\n"), README_LINES)
        self.assertLess(len(readme.encode("utf-8")), README_BYTES)

    def test_the_readme_leads_to_every_document(self) -> None:
        """A page that no table names is not found."""
        links = {normpath(link.partition("#")[0]) for link in _links(_text("README.md"))}
        self.assertEqual([name for name in _documents()[1:] if name not in links], [])


if __name__ == "__main__":
    unittest.main()
