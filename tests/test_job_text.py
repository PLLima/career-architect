"""What the text of a job says, and that stored answers follow the words of the app."""

from __future__ import annotations

import hashlib
import re
import unittest

from src.utils import job_levels, job_text, job_tools
from src.utils.job_fields import CLEAR_HITS, FIELDS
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
_WORDS_OF_THIS_VERSION = "f1e1312b2535d9c6"


def _words_of_the_app() -> str:
    """Everything that decides what is found in a text."""
    # pylint: disable=protected-access,no-member
    constants = [
        (name, value.pattern if isinstance(value, re.Pattern) else value)
        for name, value in sorted(vars(job_text).items())
        if isinstance(value, (re.Pattern, tuple, int)) and name.startswith("_")
    ]
    parts = (
        constants,
        sorted((name, sorted(words)) for name, words in job_text._WORDS_OF.items()),
        sorted((name, form.pattern) for name, form in job_text._ASKED.items()),
        job_tools._KNOWN,
        [(key, known.clear.pattern) for key, known in FIELDS.items()],
        CLEAR_HITS,
        job_levels._IN_TEXT.pattern,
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

    def test_new_words_need_a_new_version(self) -> None:
        """What was found with the old ones is stored, and only read again by a new version."""
        self.assertEqual(
            _words_of_the_app(),
            _WORDS_OF_THIS_VERSION,
            "The words that texts are read with changed. Raise FIT_VERSION, and note this value.",
        )


if __name__ == "__main__":
    unittest.main()
