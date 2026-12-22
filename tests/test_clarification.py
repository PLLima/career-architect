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
        self.assertEqual(questions[0].suggested_default, "July or August 2027")
        self.assertTrue(questions[2].multiline)

    def test_the_suggested_start_date_is_a_choice_of_two_months(self) -> None:
        """'Jul/Aug 2027' became "available in July and August 2027" in a letter."""
        for coursework_end, suggestion in (
            ("2027-06", "July or August 2027"),
            ("2027-10", "November or December 2027"),
            ("2027-11", "December 2027 or January 2028"),
            ("2027-12", "January or February 2028"),
        ):
            with self.subTest(coursework_end=coursework_end):
                degree = {
                    "metadata": {"ongoing": True},
                    "timeline": {"courseworkEndDate": coursework_end},
                }
                questions = detect_clarification_questions(
                    role="Software Engineering Intern",
                    company="Datadog",
                    country="France",
                    job_description="Join our tracing team in Paris.",
                    professional_data={"education": [degree]},
                )
                self.assertEqual(questions[0].id, "preferred_start_date")
                self.assertEqual(questions[0].suggested_default, suggestion)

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

    def test_fixed_date_ranges_and_numeric_start_dates_suppress_timing_prompts(
        self,
    ) -> None:
        """
        Verify explicit start-to-end date ranges and numeric start dates across
        EN and FR suppress both preferred_start_date and preferred_duration.
        """
        cases = (
            (
                "Software Engineering Intern",
                "Join our team from July 2027 to December 2027 in Paris.",
            ),
            (
                "Stage Ingénieur IA (H/F)",
                "Stage de fin d'études de juillet à décembre 2027 à Paris.",
            ),
            (
                "Stage Data Engineer",
                "Stage de 6 mois. Date de début : 01/09/2027.",
            ),
            (
                "Estágio em Engenharia de Software",
                "Início: setembro de 2027, duração de 6 meses em São Paulo.",
            ),
        )
        for role, jd in cases:
            with self.subTest(role=role):
                questions = detect_clarification_questions(
                    role=role,
                    company="Datadog",
                    country="France",
                    job_description=jd,
                    document_type="resume",
                    document_mode="resume",
                    strategy="targeted_resume",
                    professional_data=self.sample_profile,
                )
                self.assertEqual(questions, [])

    def test_permanent_indeterminate_contracts_never_prompt_for_duration(
        self,
    ) -> None:
        """
        Verify CDI, permanent, full-time, and CLT roles omit preferred_duration
        even when the JD mentions 'early-stage', 'at this stage', 'mentor interns',
        or '3 to 5 years of experience'.
        """
        cases = (
            (
                "Software Engineer",
                (
                    "Permanent full-time role at an early-stage startup where you will "
                    "mentor interns and build C++ systems (3 to 5 years of experience)."
                ),
                "resume",
            ),
            (
                "Ingénieur Logiciel (CDI)",
                (
                    "Contrat à durée indéterminée à temps plein. À ce stage de croissance, "
                    "vous encadrerez des stagiaires."
                ),
                "both",
            ),
            (
                "Engenheiro de Software Pleno",
                "Vaga efetiva CLT por tempo indeterminado com início em outubro de 2027.",
                "resume",
            ),
        )
        for role, jd, mode in cases:
            with self.subTest(role=role):
                questions = detect_clarification_questions(
                    role=role,
                    company="Mistral",
                    country="France",
                    job_description=jd,
                    document_type="resume",
                    document_mode=mode,
                    strategy="targeted_resume",
                    professional_data=self.sample_profile,
                )
                ids = [q.id for q in questions]
                self.assertNotIn("preferred_duration", ids)

    def test_flexible_start_and_flexible_or_range_duration_prompt_both(
        self,
    ) -> None:
        """
        Verify total freedom (flexible start + flexible/range duration) asks BOTH
        preferred_start_date AND preferred_duration across EN, FR, and PT-BR.
        """
        cases = (
            (
                "Software Engineering Intern",
                (
                    "Off-cycle internship with flexible start date (starting anytime in 2027) "
                    "and flexible duration (4 to 6 months)."
                ),
            ),
            (
                "Stage Ingénieur Systèmes",
                "Date de début flexible (à convenir) pour une durée de 4 à 6 mois.",
            ),
            (
                "Estágio em Engenharia",
                "Início flexível (a combinar) e duração flexível.",
            ),
            (
                "Software Engineer",
                (
                    "Full-time internship with flexible dates and minimum 4 months duration. "
                    "2+ years of Python experience preferred."
                ),
            ),
        )
        for role, jd in cases:
            with self.subTest(role=role):
                questions = detect_clarification_questions(
                    role=role,
                    company="Stripe",
                    country="France",
                    job_description=jd,
                    document_type="resume",
                    document_mode="resume",
                    strategy="targeted_resume",
                    professional_data=self.sample_profile,
                )
                ids = [q.id for q in questions]
                self.assertEqual(ids, ["preferred_start_date", "preferred_duration"])

    def test_edge_profile_structures_december_window_and_direct_company_ties(
        self,
    ) -> None:
        """Verify non-dict profiles, November coursework -> Dec window, and string company ties."""
        q_none = detect_clarification_questions(
            role="Researcher",
            company="AB",
            country="France",
            job_description="Build robotics algorithms with flexible start date.",
            document_type="cover_letter",
            document_mode="cover_letter",
            strategy="targeted_resume",
            professional_data=None,
        )
        self.assertTrue(any(q.id == "preferred_start_date" for q in q_none))

        profile_dec = {
            "education": [
                "not-a-dict",
                {"metadata": {"ongoing": False}},
                {"metadata": {"ongoing": True}, "timeline": "bad"},
                {
                    "metadata": {"ongoing": True},
                    "timeline": {"courseworkEndDate": "2027-11"},
                },
            ],
            "experiences": ["bad", {"company": "Safran Electronics"}],
            "volunteering": "not-a-list",
        }
        q_dec = detect_clarification_questions(
            role="Robotics Intern",
            company="Safran",
            country="France",
            job_description="Flexible start date for 6-month internship.",
            document_type="cover_letter",
            document_mode="cover_letter",
            strategy="targeted_resume",
            professional_data=profile_dec,
        )
        by_id = {q.id: q for q in q_dec}
        self.assertEqual(
            by_id["preferred_start_date"].suggested_default, "December 2027 or January 2028"
        )
        self.assertNotIn("company_connection", by_id)

        q_bad_edu = detect_clarification_questions(
            role="Intern",
            company="NewCo",
            country="France",
            job_description="Flexible start date.",
            document_type="resume",
            strategy="targeted_resume",
            professional_data={"education": "none"},
        )
        self.assertEqual(
            {q.id: q for q in q_bad_edu}["preferred_start_date"].suggested_default, ""
        )


if __name__ == "__main__":
    unittest.main()
