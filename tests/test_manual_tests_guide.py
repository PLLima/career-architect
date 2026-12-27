"""The guide for testing the installed app by hand names what is really on the screen."""

import html
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
GUIDE = (ROOT / "MANUAL_TESTS.md").read_text(encoding="utf-8")

# Bold words of the tests that belong to the operating system.
_SYSTEM_WORDS = {
    "Linux:",
    "Windows:",
    "macOS:",
    "System Monitor",
    "Task Manager",
    "End task",
    "Activity Monitor",
    "Force Quit",
}
# Labels put together from parts, with what the interface's source holds for them.
_COMPOSED = {
    "Add Project": ("Add {activeSectionConfig.singular}", "singular: 'Project'"),
    "Apply & Generate": ("Apply & {actionLabel}", 'actionLabel="Generate"'),
    "Skip & Generate": ("Skip & {actionLabel}", 'actionLabel="Generate"'),
    "Open Resume": ("`Open ${DOCUMENT_NAMES[name]}`", "resume: 'Resume'"),
    "Open Cover Letter": ("`Open ${DOCUMENT_NAMES[name]}`", "cover_letter: 'Cover Letter'"),
    "Open Applications": ("Open {place}", "Applications: 'unsaved-applications'"),
    "Write a Cover Letter": ("Write a {DOCUMENT_NAMES[name]}", "cover_letter: 'Cover Letter'"),
    "Export PDF": ("Export{activeName} PDF",),
    "Continue (2 left)": ("`Continue (${documentsLeft} left)`",),
    "Write with AI in all languages": ("'Write with AI'", "in all languages"),
}


def _interface_source() -> str:
    """The interface's source on one line, as its texts are read on the screen."""
    files = sorted((ROOT / "frontend" / "src").rglob("*.ts*"))
    texts = (path.read_text(encoding="utf-8") for path in files if ".test." not in path.name)
    return re.sub(r"\s+", " ", html.unescape("\n".join(texts)))


def _named_in(cell: str) -> list[str]:
    """The tests that a cell such as "INT-4, INT-8 to INT-16" names."""
    found: list[str] = []
    for part in cell.split(", "):
        first, _, last = part.strip().partition(" to ")
        area, number = first.split("-")
        until = int((last or first).split("-")[1])
        found += [f"{area}-{n}" for n in range(int(number), until + 1)]
    return found


def _tests() -> list[tuple[str, str]]:
    """The number and the row of every test, without the quick check, which repeats some."""
    full_check = GUIDE.split("\n## Full check\n")[1]
    return re.findall(r"^\| ☐ \| ([A-Z]{3}-\d+)[^|]*(\|.+)$", full_check, re.MULTILINE)


class TestManualTestsGuide(unittest.TestCase):
    """A renamed button or a removed feature is changed in the guide too."""

    def test_every_label_is_in_the_interface(self) -> None:
        """Bold words with a capital letter are what the tester looks for."""
        source = _interface_source()
        labels = {
            label
            for _, row in _tests()
            for label in re.findall(r"\*\*([A-Z0-9][^*]+)\*\*", row)
            if label not in _SYSTEM_WORDS
        }
        self.assertGreater(len(labels), 60)
        missing = [
            label
            for label in sorted(labels)
            if not all(part in source for part in _COMPOSED.get(label, (label,)))
        ]
        self.assertEqual(missing, [])

    def test_the_tests_are_numbered_in_order(self) -> None:
        """A failure is reported by its number, so each one stands for one test."""
        numbers: dict[str, list[int]] = {}
        for test, _ in _tests():
            area, number = test.split("-")
            numbers.setdefault(area, []).append(int(number))
        self.assertGreater(len(numbers), 15)
        for area, found in numbers.items():
            self.assertEqual(found, list(range(1, len(found) + 1)), area)

    def test_the_marked_tests_are_those_a_program_does(self) -> None:
        """Whoever skips a test with a robot relies on `npm run check:app` doing it."""
        scripts = (ROOT / "frontend" / "scripts" / "app").glob("*.mjs")
        done = [
            number
            for script in scripts
            for number in re.findall(
                r"^  '([A-Z]{3}-\d+)': async", script.read_text(encoding="utf-8"), re.MULTILINE
            )
        ]
        marked = re.findall(r"^\| ☐ \| ([A-Z]{3}-\d+) 🤖", GUIDE, re.MULTILINE)
        self.assertGreater(len(marked), 170)
        self.assertEqual(sorted(marked), sorted(done))

    def test_what_a_program_does_not_see_is_said(self) -> None:
        """A test of a program with another mark names what is left for a person."""
        marks = {
            test: set(found.split())
            for test, found in re.findall(
                r"^\| ☐ \| ([A-Z]{3}-\d+) 🤖 ([€🌐💻 ]+) \|", GUIDE, re.MULTILINE
            )
        }
        table = GUIDE.split("\n### What is left for you\n")[1].split("\n**Cost.**")[0]
        rows = re.findall(r"^\| ([€🌐💻 ]+) \| .+ \| (.+) \|$", table, re.MULTILINE)
        self.assertGreater(len(rows), 10)
        named: set[str] = set()
        for row_marks, cell in rows:
            for test in _named_in(cell):
                with self.subTest(test, row=row_marks):
                    self.assertTrue(marks.get(test, set()) & set(row_marks.split()))
                named.add(test)
        self.assertEqual(sorted(named), sorted(marks))

    def test_the_tests_it_refers_to_exist(self) -> None:
        """The quick check and the hints point at tests of the full check."""
        known = {test for test, _ in _tests()}
        named = set(re.findall(r"\b[A-Z]{3}-\d+\b", GUIDE))
        self.assertEqual(named - known, set())

    def test_its_links_lead_to_a_heading(self) -> None:
        """GitHub makes the address of a heading from its words."""
        headings = {
            re.sub(r"[^\w -]", "", title.lower()).strip().replace(" ", "-")
            for title in re.findall(r"^#+ (.+)$", GUIDE, re.MULTILINE)
        }
        links = set(re.findall(r"\]\(#([^)]+)\)", GUIDE))
        self.assertEqual(links - headings, set())


if __name__ == "__main__":
    unittest.main()
