"""Tests for the line that tells the model which job a document is for."""

import unittest

from src.api.pipeline_helpers import build_job_description
from src.utils.target_context import describe_target, readable_name


class TestTargetContext(unittest.TestCase):
    """
    A cover letter of December 22, 2026 applied for a "Bs/Ms (Europe)" position:
    the role, the company and the country were put in title case before the model saw them.
    """

    def test_typed_names_keep_their_case_and_hyphens(self) -> None:
        """Acronyms, mixed case and hyphens reach the model as they were typed."""
        for name in (
            "Quantitative Research Analyst Intern – BS/MS (Europe)",
            "Front-End Engineer",
            "BNP Paribas",
            "IBM",
            "McKinsey & Company",
            "USA",
        ):
            with self.subTest(name=name):
                self.assertEqual(readable_name(f" {name} "), name)

    def test_lowercase_names_are_made_readable(self) -> None:
        """Default roles and command-line values are written like file names."""
        self.assertEqual(
            readable_name("software-engineer-embedded-linux"),
            "Software Engineer Embedded Linux",
        )
        self.assertEqual(readable_name("france"), "France")
        self.assertEqual(readable_name(""), "")

    def test_the_job_description_names_the_target_as_typed(self) -> None:
        """The model copies the target from the first line of its context."""
        role = "Quantitative Research Analyst Intern – BS/MS (Europe)"
        target = f"{role} at IBM in France"
        self.assertEqual(describe_target(role, "IBM", "france"), target)
        context = build_job_description(role, "IBM", "france", "The posting.")
        self.assertEqual(context, f"Target Context: {target}\n\nThe posting.")


if __name__ == "__main__":
    unittest.main()
