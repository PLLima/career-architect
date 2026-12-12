"""
Unit tests for deterministic pre-generation gap detection (`clarification_detector.py`).
"""

import unittest

from src.utils.clarification_detector import detect_clarification_questions


class TestClarificationDetector(unittest.TestCase):
    """Test cases for identifying missing high-impact application details."""

    def setUp(self) -> None:
        self.sample_profile = {
            "_id": "prof-1",
            "education": [
                {
                    "institution": {"en": "CentraleSupélec"},
                    "metadata": {"ongoing": True},
                    "timeline": {
                        "courseworkEndDate": "2027-06",
                        "endDate": "2028-06",
                    },
                }
            ],
            "experiences": [
                {
                    "company": {"en": "Existing Lab", "fr": "Existing Lab"},
                }
            ],
        }

    def test_baseline_tiers_never_prompt_clarifications(self) -> None:
        """Verify master_cv and generalist_online_resume never return questions."""
        for strategy in ("master_cv", "generalist_online_resume"):
            questions = detect_clarification_questions(
                role="",
                company="none",
                country="France",
                job_description="",
                strategy=strategy,
                professional_data=self.sample_profile,
            )
            self.assertEqual(questions, [])

    def test_complete_internship_resume_jd_returns_zero_questions(self) -> None:
        """Verify postings that already specify start date and duration ask nothing."""
        questions = detect_clarification_questions(
            role="Quantitative Research Intern",
            company="JPMorganChase",
            country="France",
            job_description=(
                "6-month off-cycle internship starting July 2027 in Paris. "
                "Work on stochastic modeling and Python pricing libraries."
            ),
            document_type="resume",
            document_mode="resume",
            strategy="targeted_resume",
            professional_data=self.sample_profile,
        )
        self.assertEqual(questions, [])

    def test_incomplete_internship_both_prompts_start_duration_and_motivation(
        self,
    ) -> None:
        """
        Verify an internship Resume + Cover Letter posting lacking start date,
        duration, and motivation surfaces all three questions with coursework hint.
        """
        questions = detect_clarification_questions(
            role="Software Engineering Intern",
            company="Datadog",
            country="France",
            job_description=(
                "Join our distributed tracing engineering team in Paris working on "
                "high-throughput Go and C++ telemetry collectors."
            ),
            document_type="resume",
            document_mode="both",
            strategy="targeted_resume",
            professional_data=self.sample_profile,
        )
        ids = [q.id for q in questions]
        self.assertEqual(
            ids,
            ["preferred_start_date", "preferred_duration", "role_motivation"],
        )
        self.assertEqual(questions[0].suggested_default, "Jul/Aug 2027")
        self.assertTrue(questions[2].multiline)

    def test_foreign_country_with_visa_mention_triggers_logistics_question(
        self,
    ) -> None:
        """Verify relocation/visa mention for non-home country triggers logistics prompt."""
        questions = detect_clarification_questions(
            role="Backend Engineer",
            company="Stripe",
            country="Ireland",
            job_description=(
                "Full-time role in Dublin starting Q3 2027. Candidates should state "
                "their work authorization and relocation timeline."
            ),
            document_type="resume",
            document_mode="resume",
            strategy="targeted_resume",
            professional_data=self.sample_profile,
        )
        self.assertEqual([q.id for q in questions], ["relocation_or_authorization"])

    def test_direct_company_tie_skips_motivation_question(self) -> None:
        """Verify returning to an employer already in experiences skips motivation prompt."""
        questions = detect_clarification_questions(
            role="Research Engineer",
            company="Existing Lab",
            country="France",
            job_description="Full-time role starting September 2027.",
            document_type="cover_letter",
            document_mode="cover_letter",
            strategy="targeted_resume",
            professional_data=self.sample_profile,
        )
        self.assertEqual(questions, [])

    def test_existing_clarifications_block_is_not_reprompted(self) -> None:
        """Verify postings already containing [Candidate Clarifications] skip re-prompting."""
        questions = detect_clarification_questions(
            role="Quant Intern",
            company="Citadel",
            country="UK",
            job_description=(
                "Quantitative research internship.\n\n"
                "[Candidate Clarifications]\n- Preferred Start Date: Jul 2027"
            ),
            document_type="resume",
            document_mode="both",
            strategy="targeted_resume",
            professional_data=self.sample_profile,
        )
        self.assertEqual(questions, [])


if __name__ == "__main__":
    unittest.main()
