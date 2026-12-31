"""The words with which job sites are searched."""

from __future__ import annotations

import unittest
from typing import Final

from src.utils.job_fields import FIELDS, fields_in
from src.utils.job_levels import CHOSEN_LEVELS
from src.utils.search_words import (
    FALLBACK_LANGUAGE,
    LEVELS_WITH_WORDS,
    WORDS_FILE,
    search_languages,
    search_words,
)

# Fields that are so close to each other that the title of a job in one can count as the other.
_CLOSE: Final = (
    {"software", "games", "low_level", "mechanical"},
    {"architecture", "security", "administration", "public_service"},
    {"architecture", "architecture_urban", "civil", "trades", "electrical"},
    # The operator of a machine can be somebody who drives one.
    {"manufacturing", "driving"},
)


class SearchWordsTest(unittest.TestCase):
    """A few words for each field and each kind of job."""

    def test_every_field_and_kind_in_every_language(self) -> None:
        """No site is asked for less than what is looked for."""
        self.assertLessEqual(set(LEVELS_WITH_WORDS), set(CHOSEN_LEVELS))
        self.assertGreater(len(search_languages()), 30)
        for language in sorted(search_languages()):
            for key in (*FIELDS, *LEVELS_WITH_WORDS):
                with self.subTest(key=key, language=language):
                    words = search_words(key, language)
                    self.assertIn(len(words), range(1, 4))
                    self.assertEqual(len(set(words)), len(words))

    def test_the_file(self) -> None:
        """Each line has a known key, and nothing is there twice."""
        lines = [
            line.split("\t")
            for line in WORDS_FILE.read_text(encoding="utf-8").splitlines()
            if not line.startswith("#")
        ]
        self.assertEqual({len(line) for line in lines}, {3})
        self.assertEqual({key for key, *_ in lines}, {*FIELDS, *LEVELS_WITH_WORDS})
        self.assertEqual(len({(key, language) for key, language, _ in lines}), len(lines))
        for _, _, words in lines:
            self.assertRegex(words, r"^[^|\s](?:[^|]*[^|\s])?(?:\|[^|\s](?:[^|]*[^|\s])?)*$")

    def test_words_mean_the_field_for_the_app_too(self) -> None:
        """Whoever searches for nurses would not see jobs that the app counts as something else."""
        for key in FIELDS:
            for language in sorted(search_languages()):
                for word in search_words(key, language):
                    fields = set(fields_in(word).fields)
                    close = {key}.union(*(group for group in _CLOSE if key in group))
                    with self.subTest(word=word, language=language):
                        self.assertTrue(not fields or close & fields, f"{key}: {fields}")

    def test_the_app_knows_nearly_every_word_itself(self) -> None:
        """Else the jobs that a site finds with them would only fit by luck."""
        for language in sorted(search_languages()):
            words = [(key, word) for key in FIELDS for word in search_words(key, language)]
            unknown = [word for _, word in words if fields_in(word).says_nothing]
            with self.subTest(language=language):
                self.assertLess(len(unknown) / len(words), 0.1, unknown)

    def test_words_of_a_language(self) -> None:
        """A language without words is asked for in English."""
        self.assertIn("infirmier", search_words("health_care", "fr")[0])
        self.assertEqual(
            search_words("health_care", "ka"), search_words("health_care", FALLBACK_LANGUAGE)
        )
        self.assertEqual(search_words("senior", "en"), ())


if __name__ == "__main__":
    unittest.main()
