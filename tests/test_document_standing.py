"""Which earlier documents new ones learn from: those that got further, and the rejected last."""

from __future__ import annotations

import unittest
from typing import Any
from unittest.mock import MagicMock

from bson.objectid import ObjectId

from src.api.pipeline_helpers import build_exemplar_for_provider, load_historical_corpus
from src.db.client import DatabaseClient
from src.utils.document_corpus import (
    ENOUGH_DOCUMENTS,
    CorpusQuery,
    HistoricalCorpus,
    used_documents,
)
from src.utils.document_standing import (
    Standing,
    judge_document,
    read_outcomes,
    read_standings,
)
from tests.fake_mongo import FakeCollection, FakeDB

QUERY = CorpusQuery(company="Acme", role="Data Platform Engineer", country="France")
PARAGRAPH = (
    r"Your team builds the engines that I studied in \textbf{Toulouse}, and I would like to make "
    r"their simulations 20\% faster, as I did for a smaller engine last year."
)


def application(*steps: str, sent: Any = ("resume",), **values: Any) -> dict[str, Any]:
    """An application with these steps, each written as "stage/state"."""
    history = [dict(zip(("stage", "state"), step.split("/"), strict=True)) for step in steps]
    return {"statusHistory": history, "sentDocuments": list(sent), **values}


def resume(number: int, **metadata: Any) -> dict[str, Any]:
    """A saved resume. The lists of the database start with the newest."""
    return {"_id": number, "metadata": {"templateUsed": "targeted_resume", **metadata}}


class JudgeDocumentTest(unittest.TestCase):
    """What happened after an employer had read a document."""

    def test_only_what_came_after_the_documents_counts(self) -> None:
        """The furthest stage decides, whatever happened there in the end."""
        prepared, sent = "preparation/to_do", "documents/waiting"
        for steps, expected in (
            ((prepared, sent, "assessment/to_do"), Standing.ASSESSMENT),
            ((prepared, sent, "assessment/rejected"), Standing.ASSESSMENT),
            ((prepared, sent, "interview/rejected"), Standing.INTERVIEW),
            ((sent, "checks/waiting", "assessment/no_answer"), Standing.INTERVIEW),
            ((sent, "interview/waiting", "offer/declined"), Standing.OFFER),
            ((sent, "documents/waitlisted"), Standing.WAITING_LIST),
            ((prepared, "documents/waitlisted", "documents/withdrawn"), Standing.WAITING_LIST),
            ((sent, "documents/waitlisted", "documents/rejected"), Standing.REJECTED),
            ((sent, "documents/rejected"), Standing.REJECTED),
            (("documents/rejected",), Standing.REJECTED),
            ((sent, "documents/no_answer"), Standing.NO_ANSWER),
            ((sent,), Standing.UNKNOWN),
            ((sent, "documents/withdrawn"), Standing.UNKNOWN),
            ((sent, "documents/canceled"), Standing.UNKNOWN),
            ((prepared,), Standing.UNKNOWN),
            ((), Standing.UNKNOWN),
            # A test or an interview that came first says nothing about the documents.
            (("assessment/waiting", prepared, sent), Standing.UNKNOWN),
            (("interview/waiting", sent, "documents/rejected"), Standing.REJECTED),
            (("assessment/to_do", prepared), Standing.UNKNOWN),
        ):
            with self.subTest(steps):
                self.assertEqual(judge_document(application(*steps), "resume"), expected)

    def test_a_document_that_was_not_sent_says_nothing(self) -> None:
        """Also not when the other one was, or when nobody knows what was sent."""
        steps = ("documents/waiting", "interview/to_do")
        self.assertEqual(judge_document(None, "resume"), Standing.UNKNOWN)
        self.assertEqual(judge_document(application(*steps), "cover_letter"), Standing.UNKNOWN)
        for sent in ((), None, "resume"):
            with self.subTest(sent):
                record = application(*steps) | {"sentDocuments": sent}
                self.assertEqual(judge_document(record, "resume"), Standing.UNKNOWN)

    def test_an_older_record_is_read_like_a_new_one(self) -> None:
        """Up to v2.5.0, where an application stood could be outside of its steps."""
        older = {
            "sentDocuments": ["resume"],
            "appliedAt": "2026-10-01",
            "status": {"stage": "documents", "state": "rejected"},
        }
        self.assertEqual(judge_document(older, "resume"), Standing.REJECTED)

    def test_a_document_sent_more_than_once_has_its_best_result_or_its_worst(self) -> None:
        """A single invitation proves more than a refusal; an unsent copy proves nothing."""
        refused = application("documents/rejected", resumeId=1)
        invited = application("documents/waiting", "interview/to_do", resumeId=1)
        unsent = application("preparation/to_do", sent=(), resumeId=1, coverLetterId=2)
        self.assertEqual(read_standings([refused, invited, unsent])["1"], Standing.INTERVIEW)
        self.assertEqual(
            read_standings([unsent, refused]), {"1": Standing.REJECTED, "2": Standing.UNKNOWN}
        )
        self.assertEqual(read_standings([application("documents/rejected")]), {})


class OutcomesTest(unittest.TestCase):
    """What people read about an earlier resume."""

    def test_what_nobody_can_judge_says_why(self) -> None:
        """A resume that taught nothing is still waiting, was not sent, or was given up."""
        sent = "documents/waiting"
        for steps, expected in (
            (("preparation/to_do", sent, "offer/declined"), "offer"),
            ((sent, "checks/waiting"), "interview"),
            ((sent, "assessment/rejected"), "assessment"),
            ((sent, "documents/waitlisted"), "waiting_list"),
            ((sent, "documents/rejected"), "rejected"),
            ((sent, "documents/no_answer"), "no_answer"),
            ((sent,), "waiting"),
            ((sent, "documents/to_do"), "waiting"),
            ((sent, "documents/withdrawn"), "withdrawn"),
            ((sent, "documents/canceled"), "canceled"),
            (("preparation/to_do",), "not_sent"),
            (("preparation/withdrawn",), "not_sent"),
            (("interview/waiting", "preparation/to_do"), "not_sent"),
            ((), "not_sent"),
        ):
            with self.subTest(steps):
                found = read_outcomes([application(*steps, resumeId="1", coverLetterId="2")])
                self.assertEqual(found, {"1": expected})

    def test_a_record_without_what_was_sent_says_nothing(self) -> None:
        """Unless it says that only the letter went out."""
        steps = ("documents/waiting", "interview/to_do")
        for sent, expected in ((("cover_letter",), "not_sent"), ((), "unknown")):
            found = read_outcomes([application(*steps, sent=sent, resumeId="1")])
            self.assertEqual(found, {"1": expected})
        older = application(*steps, resumeId="1") | {"sentDocuments": None}
        self.assertEqual(read_outcomes([older, application(*steps)]), {"1": "unknown"})

    def test_a_resume_sent_more_than_once_says_the_best_or_the_worst(self) -> None:
        """As it counts for what a run learns from."""
        invited, refused, waiting, unsent = (
            application(*steps, resumeId="1")
            for steps in (
                ("documents/waiting", "interview/to_do"),
                ("documents/rejected",),
                ("documents/waiting",),
                ("preparation/to_do",),
            )
        )
        for sent, expected in (
            ((refused, invited, waiting), "interview"),
            ((waiting, refused, unsent), "rejected"),
            ((unsent, waiting), "waiting"),
        ):
            self.assertEqual(read_outcomes(sent), {"1": expected})


class UsedDocumentsTest(unittest.TestCase):
    """The best documents are used first, and the others only while there are few."""

    def used(self, *standings: Standing, **options: Any) -> list[Any]:
        """The IDs of the used resumes among some with these standings, numbered from 1."""
        corpus = HistoricalCorpus(
            resumes=tuple(resume(number) for number in range(1, len(standings) + 1)),
            standings={str(number): found for number, found in enumerate(standings, 1)},
        )
        found = used_documents(corpus, "targeted_resume", QUERY, **options)
        return [document.record["_id"] for document in found]

    def test_with_few_documents_every_one_is_used(self) -> None:
        """The rejected ones come last."""
        self.assertEqual(
            self.used(
                Standing.REJECTED, Standing.UNKNOWN, Standing.NO_ANSWER, Standing.OFFER,
            ),
            [4, 2, 3, 1],
        )  # fmt: skip
        self.assertEqual(self.used(), [])

    def test_the_worst_are_left_out_once_there_are_enough(self) -> None:
        """A group is used as a whole, so there can be more than enough."""
        further = [Standing.WAITING_LIST, Standing.ASSESSMENT, Standing.INTERVIEW]
        unknown = [Standing.UNKNOWN] * 3
        others = [Standing.NO_ANSWER, Standing.REJECTED]
        self.assertEqual(self.used(*further, *unknown, *others), [3, 2, 1, 4, 5, 6])
        self.assertEqual(self.used(*others, *further, Standing.UNKNOWN), [5, 4, 3, 6, 1])
        enough = [Standing.ASSESSMENT] * ENOUGH_DOCUMENTS
        self.assertEqual(self.used(*unknown, *enough, *others), [4, 5, 6, 7, 8])

    def test_among_equals_the_most_alike_comes_first(self) -> None:
        """The company, the words of the role, the country, and then the newest."""
        resumes = (
            resume(1),
            resume(2, targetCountry="France"),
            resume(3, targetRole="Data Scientist"),
            resume(4, targetRole="Data Platform Intern", targetCountry="Germany"),
            resume(5, targetCompany="Acme"),
            resume(6),
        )
        corpus = HistoricalCorpus(resumes=resumes, standings={"6": Standing.ASSESSMENT})
        found = used_documents(corpus, "targeted_resume", QUERY)
        self.assertEqual([document.record["_id"] for document in found], [6, 5, 4, 3, 2, 1])
        self.assertEqual([document.standing for document in found][:2], [2, 0])
        self.assertTrue(found[0].standing.got_further)
        self.assertFalse(found[1].standing.got_further)

    def test_only_documents_of_one_kind_are_compared(self) -> None:
        """Handouts, resumes and letters are apart, and a baseline is none of them."""
        corpus = HistoricalCorpus(
            resumes=(
                resume(1),
                resume(2, templateUsed="networking_resume"),
                resume(3, templateUsed="french_in-person_2026"),
                resume(4, templateUsed="master_cv"),
                resume(5, templateUsed="", targetRole="Generalist Online Resume"),
                resume(6, templateUsed="tech_financial_2026"),
                resume(7, templateUsed=None),
                {"_id": 8, "metadata": "?"},
            ),
            cover_letters=(resume(9, targetLanguage="fr"), resume(10, targetLanguage="en")),
        )

        def ids(kind: Any, **options: Any) -> list[int]:
            found = used_documents(corpus, kind, QUERY, **options)
            return [document.record["_id"] for document in found]

        self.assertEqual(ids("targeted_resume"), [1, 6, 7])
        self.assertEqual(ids("networking_resume"), [2, 3])
        self.assertEqual(ids("cover_letter"), [9, 10])
        self.assertEqual(ids("cover_letter", language="en"), [10])


class LoadStandingsTest(unittest.TestCase):
    """The documents of a person come with how well each one did."""

    def setUp(self) -> None:
        self.owner = ObjectId()
        self.good, self.bad = ObjectId(), ObjectId()
        self.db = FakeDB(
            professionals=[{"_id": self.owner}],
            cover_letters=[
                self.letter(self.good, "2026-10-01"), self.letter(self.bad, "2026-12-01"),
            ],
        )
        steps = ("documents/waiting", "assessment/to_do")
        ada = {"professionalId": self.owner, "sent": ("cover_letter",)}
        self.db.applications = FakeCollection(
            [
                application(*steps, coverLetterId=self.good, **ada),
                application("documents/rejected", coverLetterId=self.bad, **ada),
                application(*steps, coverLetterId=self.bad, sent=("cover_letter",)),
            ]
        )

    def letter(self, document_id: ObjectId, saved: str) -> dict[str, Any]:
        """A letter with its address, one paragraph that names it, and its sign-off."""
        name = "best" if document_id == self.good else "newest"
        latex = (
            "\\documentclass{article}\n\\begin{document}\n\\textbf{Ada Lovelace} \\\\\n"
            "\\href{mailto:ada@example.com}{ada@example.com}\n\n% The body\nDear Acme team,\n\n"
            f"This is the {name} letter. {PARAGRAPH}\n\nSincerely,\n\n\\end{{document}}\n"
        )
        metadata = {"generatedAt": saved, "targetLanguage": "en", "targetCompany": "Acme"}
        return {
            "_id": document_id, "professionalId": self.owner,
            "metadata": metadata, "finalOutput": {"rawLatexCode": latex},
        }  # fmt: skip

    def test_they_are_read_from_the_applications_of_the_person(self) -> None:
        """What another person's application says does not count."""
        corpus = load_historical_corpus(DatabaseClient(db=self.db), self.owner)
        self.assertEqual(
            corpus.standings,
            {str(self.good): Standing.ASSESSMENT, str(self.bad): Standing.REJECTED},
        )

    def test_the_example_is_the_prose_of_the_letter_that_did_best(self) -> None:
        """The newer one was rejected. The address, the greeting and the layout stay out."""
        corpus = load_historical_corpus(DatabaseClient(db=self.db), self.owner)
        example = build_exemplar_for_provider("gemini", "cover_letter", "en", QUERY, corpus)
        self.assertIn("This is the best letter. Your team builds", example)
        self.assertIn("studied in Toulouse, and", example)
        self.assertIn("20% faster", example)
        for left_out in ("newest", "\\", "ada@example.com", "Dear", "Sincerely", "The body"):
            self.assertNotIn(left_out, example)

    def test_only_a_letter_by_a_paid_cloud_model_gets_an_example(self) -> None:
        """Python writes the LaTeX of a resume, and a small model copies an example."""
        corpus = load_historical_corpus(DatabaseClient(db=self.db), self.owner)
        for provider, kind, tier in (
            ("gemini", "resume", "paid"), ("gemini", "cover_letter", "free"),
            ("ollama", "cover_letter", None),
        ):  # fmt: skip
            with self.subTest((provider, kind, tier)):
                self.assertEqual(
                    build_exemplar_for_provider(
                        provider, kind, "en", QUERY, corpus, gemini_tier=tier  # type: ignore[arg-type]
                    ),
                    "",
                )

    def test_a_database_that_fails_does_not_stop_a_run(self) -> None:
        """The run learns nothing then, instead of taking a rejected document for a good one."""
        broken = MagicMock()
        broken.get_historical_documents.return_value = [self.letter(self.bad, "2026-12-01")]
        broken.get_application_outcomes.side_effect = RuntimeError("no connection")
        self.assertEqual(load_historical_corpus(broken, self.owner), HistoricalCorpus())


if __name__ == "__main__":
    unittest.main()
