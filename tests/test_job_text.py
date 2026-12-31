"""What the text of a job says, and that stored answers follow the words of the app."""

from __future__ import annotations

import hashlib
import re
import unittest
from collections.abc import Mapping
from typing import Any

from src.utils import job_levels, job_terms, job_text, job_tools
from src.utils.job_fields import CLEAR_POINTS, FIELDS_FILE, NAMED_POINTS
from src.utils.job_text import (
    FIT_VERSION,
    NO_TEXT,
    TextFacts,
    read_facts,
    spoken_language,
)

# Belongs to `FIT_VERSION`. When the test below fails, the words that a text is read with changed:
# raise the version by one, and put the new value here. Else the jobs that are stored already
# keep what the old words found.
_WORDS_OF_THIS_VERSION = "7f7db3af83167dfb"


def _forms_in(value: Any) -> Any:
    """The patterns and the numbers of a module, or of a part of it."""
    if isinstance(value, re.Pattern):
        return value.pattern
    if isinstance(value, Mapping):
        return [(str(key), _forms_in(part)) for key, part in value.items() if _forms_in(part)]
    return value if isinstance(value, int | tuple) else None


def _words_of_the_app() -> str:
    """Everything that decides what is found in a text."""
    # pylint: disable=protected-access,no-member
    constants = [
        (name, value.pattern if isinstance(value, re.Pattern) else value)
        for name, value in sorted(vars(job_text).items())
        if isinstance(value, (re.Pattern, tuple, int)) and name.startswith("_")
    ]
    own_of_terms = {
        name: value
        for name, value in vars(job_terms).items()
        if name.startswith("_") and not name.startswith("__")
    }
    parts = (
        constants,
        sorted((name, sorted(words)) for name, words in job_text._WORDS_OF.items()),
        sorted((name, form.pattern) for name, form in job_text._ASKED.items()),
        job_tools._KNOWN,
        job_tools._NO_TOOL.pattern,
        sorted((name, form.pattern) for name, form in job_tools._ONLY_WITH.items()),
        FIELDS_FILE.read_text(encoding="utf-8"),
        (CLEAR_POINTS, NAMED_POINTS),
        job_levels._IN_TEXT.pattern,
        _forms_in(own_of_terms),
    )
    return hashlib.sha256(repr(parts).encode()).hexdigest()[:16]


class TextFactsTest(unittest.TestCase):
    """What is stored next to a text."""

    def test_everything_that_a_text_says(self) -> None:
        """The tools in their order, the fields, and what the posting asks for."""
        says = read_facts(
            "During this internship, you write software in Java and Python. "
            "Our software team and our software partners work with one quant trader.\n"
            "You are pursuing a PhD in physics. Fluent German is required.\n"
            "We are unable to sponsor visas."
        )
        self.assertEqual(
            says,
            TextFacts(
                version=FIT_VERSION,
                tools=("Java", "Python"),
                fields=("software", "quant"),
                main_fields=("software",),
                is_internship=True,
                asks_for_phd=True,
                has_no_visa=True,
                languages=("German",),
            ),
        )

    def test_an_empty_text_says_nothing(self) -> None:
        """Which is the same as no text, except that it was read."""
        self.assertEqual(read_facts("").model_copy(update={"version": 0}), NO_TEXT)

    def test_a_language_is_the_same_under_every_name(self) -> None:
        """As the Career Database names it, and as postings ask for it."""
        for name, language in (
            ("Français", "French"),
            ("Alemão", "German"),
            ("Brazilian Portuguese", "Portuguese"),
            (" Klingon ", "Klingon"),
        ):
            self.assertEqual(spoken_language(name), language)

    def test_words_that_are_no_tool(self) -> None:
        """Seasons, products and ordinary words that are written like one."""
        for text in (
            "A degree that you finish between Spring 2028 and Fall 2028.",
            "The Spring Week is for students in Java clubs, and Spring internships follow.",
            "We hire Java developers for Fall/Spring/Summer, and in Spring '28.",
            "You will visit the assembly line, and work on context assembly.",
            "Our lakehouse comes with Unity Catalog.",
            "You settle payments through SWIFT.",
        ):
            with self.subTest(text=text):
                self.assertEqual(set(read_facts(text).tools) - {"Java"}, set())
        for text, tool in (
            ("Java, Spring and Hibernate", "Spring Boot"),
            ("Springboot, Nest JS", "Spring Boot"),
            ("A back end with Spring", "Spring Boot"),
            ("You read C and assembly", "Assembly"),
            ("x86-64 assembly", "Assembly"),
            ("Games with Unity", "Unity"),
            ("Apps in Swift", "Swift"),
        ):
            with self.subTest(text=text):
                self.assertIn(tool, read_facts(text).tools)

    def test_words_that_ask_for_nothing(self) -> None:
        """A license for goods is no visa, and what only helps is not asked for."""
        for text in (
            "You can use technology under export laws without sponsorship for an export license.",
            "We cannot offer sponsorship for an export license.",
        ):
            with self.subTest(text=text):
                self.assertFalse(read_facts(text).has_no_visa)
        self.assertTrue(read_facts("You can work here without sponsorship.").has_no_visa)
        clearance = "Active US security clearance, or willingness to obtain a US security clearance"
        for end, is_asked in (
            (", is beneficial but not required.", False),
            (" is a plus.", False),
            (" prior to the start.", True),
            (". Knowledge of Rust is a plus.", True),
        ):
            with self.subTest(end=end):
                self.assertEqual(read_facts(f"{clearance}{end}").is_for_us_only, is_asked)

    def test_new_words_need_a_new_version(self) -> None:
        """What was found with the old ones is stored, and only read again by a new version."""
        self.assertEqual(
            _words_of_the_app(),
            _WORDS_OF_THIS_VERSION,
            "The words that texts are read with changed. Raise FIT_VERSION, and note this value.",
        )


if __name__ == "__main__":
    unittest.main()
