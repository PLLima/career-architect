"""Reading from the page of a saved resume which entries it shows."""

from __future__ import annotations

import unittest

from scripts.database_update.pages import (
    PageEntry,
    find_entries,
    in_words,
    is_called,
    read_page,
    section_of,
)
from src.prompts.local_prompts import get_section_titles
from src.utils.data_sanitizer import sanitize_professional_data
from src.utils.entry_checks import LANGUAGES
from src.utils.entry_refs import ENTRY_NAMES
from src.utils.latex_renderer import render_resume
from tests.shared_fixtures import rich_profile
from tests.test_resume_plan import content_of


def _page(*sections: tuple[str, str]) -> str:
    body = "\n".join(f"\\section*{{{heading}}}\n{text}" for heading, text in sections)
    return f"\\documentclass{{article}}\n\\begin{{document}}\n{body}\n\\end{{document}}"


class PagesOfTheAppTest(unittest.TestCase):
    """What the app writes itself can be read back."""

    def test_every_page_shows_the_entries_it_was_written_with(self) -> None:
        """In each language and for each type, although other entries are named in the texts."""
        profile = rich_profile()
        for language in LANGUAGES:
            for strategy in ("targeted_resume", "networking_resume", "generalist_online_resume"):
                with self.subTest(language=language, strategy=strategy):
                    content = content_of(language, strategy)
                    data = sanitize_professional_data(profile, strategy, target_language=language)
                    standard = "anglo_saxon" if language == "en" else "continental"
                    latex = render_resume(content, data, cultural_standard=standard)
                    page = read_page(latex)
                    assert page is not None
                    found, unknown = find_entries(page, profile, language)
                    self.assertEqual(unknown, [])
                    for section in content.sections:
                        if section.name in ENTRY_NAMES:
                            ids = {one for one, its in found.items() if its.section == section.name}
                            stored = {entry["_id"] for entry in profile[section.name]}
                            # The interests are one line; two of them were chosen.
                            self.assertEqual(len(ids), len(section.entries) or 2, section.name)
                            self.assertLessEqual(ids, stored)

    def test_every_heading_of_the_app_is_known(self) -> None:
        """A section without entries is one, too."""
        for language in LANGUAGES:
            for is_master in (False, True):
                for name, title in get_section_titles(language, master=is_master).items():
                    with self.subTest(title):
                        expected = name if name in ENTRY_NAMES else ""
                        self.assertEqual(section_of(title), expected)
        self.assertIsNone(section_of("Publications"))


class OldPagesTest(unittest.TestCase):
    """Pages that a model wrote, or a person changed."""

    def test_names_are_read_from_every_layout(self) -> None:
        """Bold names, macros, links and lists; never what a bullet or a comment mentions."""
        club = r"\href{https://a.example}{\textcolor{black}{\textbf{Code Club}}}"
        inner = r"\begin{enumerate}\item \textbf{Go}\end{enumerate}"
        bullets = rf"\begin{{itemize}}\item Uses \textbf{{Rust}}.{inner}\end{{itemize}}"
        job = f"% \\textbf{{Commented Out}}\n\\textbf{{R\\&D Labs}} \\hfill 2026\n{bullets}"
        won = r"\item \textbf{Hackathon} \textbar{} Finalist\item Spelling Bee"
        page = read_page(
            _page(
                ("Volunteer Experience", rf"\resumeExperience{{{club}}}{{Paris}}{{Tutor}}{{2026}}"),
                (r"Exp\'erience", job),
                ("Awards", rf"\begin{{itemize}}{won}\end{{itemize}}"),
                ("Interests", r"\textbf{Chess} \textbar{} \textbf{Rowing}: at sea"),
                ("Skills", r"\textbf{Languages}: Rust"),
            )
        )
        self.assertEqual(
            page,
            [
                PageEntry("volunteering", "Code Club", "Tutor", "2026, Paris"),
                PageEntry("experiences", "R&D Labs", "", "2026"),
                PageEntry("achievements", "Hackathon", "", "Finalist"),
                PageEntry("achievements", "Spelling Bee"),
                PageEntry("interests", "Chess"),
                PageEntry("interests", "Rowing", "", ": at sea"),
            ],
        )
        assert page is not None
        self.assertEqual(page[0].shown_as, "Code Club, Tutor, 2026, Paris")

    def test_a_page_that_could_show_anything_is_not_read(self) -> None:
        """Without sections, or with one that nobody knows, the person has to say it."""
        project = ("Projects", r"\textbf{Chess Engine}")
        for latex in (
            "", "\\begin{document}Hello\\end{document}", _page(("Skills", "Rust")),
            _page(project, ("Publications", r"\textbf{A Paper}")),
        ):  # fmt: skip
            self.assertIsNone(read_page(latex))
        self.assertEqual(read_page(_page(project)), [PageEntry("projects", "Chess Engine")])

    def test_unfinished_latex_is_read_as_far_as_it_goes(self) -> None:
        """A brace that is never closed, and a macro without all of its parts."""
        page = read_page(_page(("Projects", r"\resumeDatedLine{Chess Engine} and {Rowing")))
        self.assertEqual(page, [PageEntry("projects", "Chess Engine", "", "and Rowing")])

    def test_names_are_compared_as_words(self) -> None:
        """Accents, quotes and dashes do not matter, and a part of a word is not the word."""
        self.assertEqual(in_words("L'Été – C++ & C# (v2)"), "l ete c++ c# v2")
        job = {"company": {"en": "Acme"}, "title": {"en": "Engineer"}}
        for role, is_it in (("Engineer (Rust)", True), ("Engineering Lead", False)):
            shown = PageEntry("experiences", "Acme", role)
            self.assertEqual(is_called(job, shown, "en"), is_it)
