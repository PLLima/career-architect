"""
Stage 1 of a one-page resume: one short prompt for every model, cloud or local.

The model chooses the entries and writes a summary. Titles, dates, links, texts, skills and
the page itself come from the Career Database, so its answer is a few hundred tokens of JSON.
"""

from __future__ import annotations

import json
from collections.abc import Collection, Mapping
from typing import Any

from src.prompts.local_prompts import get_prose_rule
from src.prompts.strategy_rules import (
    POSTING_IS_NOT_PROOF,
    RESULTS_COME_FIRST,
    START_DATE_IS_NOT_A_PERIOD,
    CulturalStandard,
    page_budget,
)
from src.utils.entry_refs import REF_PREFIXES, entries_by_ref
from src.utils.skill_sorter import format_target_language

# What nobody needs to choose an entry: contact data and links stay in the database.
_NOT_ASKED = frozenset({"name", "contact", "metadata"})
_LINKS = frozenset({"url", "link", "institutionUrl", "companyUrl"})

_THE_REST = (
    "The app writes the rest from its database: titles, dates, links, descriptions and skills."
)
ASK_AGAIN_RULE = (
    "YOUR LAST ANSWER NAMED NO `ref`. Answer with the JSON object only, and copy each `ref` "
    "from the Candidate JSON."
)
_SUMMARY_RULES = {
    "networking_resume": (
        "- `headline`: what the candidate looks for, in the target language and in capitals, in "
        "parts joined by ` -- `, such as `SEEKING OFF-CYCLE INTERNSHIP: <ROLE> -- 5--6 MONTHS -- "
        "START: JUL OR AUG 2027`. Leave out a part that nothing states.\n"
        "- `summary`: a pitch of 2 lines below it, with the strongest skills in `**bold**`."
    ),
    "generalist_online_resume": (
        "- `summary`: 2 to 4 lines on who the candidate is and what they do best, with 3 to 5 "
        "core skills of the JSON in `**bold**`. NEVER a `SEEKING ...` line."
    ),
    "targeted_resume": (
        "- `summary`: 2 to 4 lines on who the candidate is, the target role, and the start date "
        "and duration when they are given, in natural prose, with 3 to 5 core skills of the JSON "
        "that match the job in `**bold**`. NEVER a `SEEKING ...` line."
    ),
}
_REASON_RULE = "- `why`: for each entry, one short sentence on why it was chosen.\n"
_WRITING_RULES = (
    "- What the candidate is and did: ONLY facts, names and numbers of the Candidate JSON. NEVER "
    "invent or round any: a text with a claim that is not in it is thrown away.\n"
    "- Native-level prose: no calques, false friends, passive voice, comma splices or empty words "
    "(`successfully`, `robust`, `cutting-edge`, `leveraging`).\n"
    "- Plain text: NEVER LaTeX, and no Markdown but `**bold**`."
)
_POSTING_RULES = (
    f"\n- {POSTING_IS_NOT_PROOF}\n"
    f"- {START_DATE_IS_NOT_A_PERIOD}\n"
    "- Correct the typos of `[Candidate Clarifications]` without a word about them."
)


def get_same_entries_rule(plan: str) -> str:
    """Tie the choice to the entries of a plan that already exists in another language."""
    return (
        "SAME ENTRIES (MANDATORY): this resume already exists in another language. Choose "
        "EXACTLY the education, projects, experiences and achievements of the plan below, no "
        f"more and no fewer.\nExisting plan:\n{plan}"
    )


def get_track_record_rule(resumes: int, shown: Mapping[str, int]) -> str:
    """
    On how many earlier resumes that got further each entry was, by `ref`; empty when that
    says nothing. It only settles a tie (see `track_record.py`).
    """
    counts = [f"{ref} ({n})" for ref, n in sorted(shown.items(), key=lambda x: -x[1]) if n]
    if not counts:
        return ""
    return (
        f"TRACK RECORD: {resumes} earlier resumes for similar positions got further with the "
        f"employer. How many of them showed each entry: {', '.join(counts)}. An entry without a "
        "number may be newer than they are. Use this ONLY to decide between entries that fit the "
        "posting equally well, NEVER against the posting."
    )


def _for_choosing(data: Mapping[str, Any]) -> dict[str, Any]:
    """The candidate without what the page takes from the database and no choice depends on."""

    def without_links(entries: Any) -> Any:
        if not isinstance(entries, list):
            return entries
        return [
            {key: value for key, value in entry.items() if key not in _LINKS}
            if isinstance(entry, Mapping)
            else entry
            for entry in entries
        ]

    return {key: without_links(value) for key, value in data.items() if key not in _NOT_ASKED}


def _work_rule(strategy: str, cultural_standard: CulturalStandard) -> str:
    budget = page_budget(strategy, cultural_standard)
    if strategy != "networking_resume":
        return f"{budget.projects} projects and {budget.experiences} experiences"
    fewer = budget.work - budget.projects
    return (
        f"{budget.work} projects and experiences together: {budget.projects} projects and {fewer} "
        f"experiences, or {budget.projects - 1} and {fewer + 1}"
    )


def _entry_rules(strategy: str, cultural_standard: CulturalStandard) -> str:
    """What to choose, and how much of it one page has room for."""
    budget = page_budget(strategy, cultural_standard)
    rules = (
        f"- {_work_rule(strategy, cultural_standard)}; fewer only when the JSON has fewer.\n"
        f"- The latest university studies only, at most {budget.education}."
    )
    if budget.achievements:
        rules += (
            f"\n- At most {budget.achievements} achievements. NEVER one whose event a chosen "
            "entry already names (the hackathon a project was built for, a scholarship in a "
            f"degree's text): choose another or leave it out. {RESULTS_COME_FIRST}"
        )
    if budget.interests:
        rules += f"\n- At most {budget.interests} interests, those that say most of the person."
    if budget.target_matches:
        most = budget.target_matches
        limit = f" At most {budget.bullets}." if budget.bullets else ""
        rules += (
            '\n- `"target": true` for the projects or experiences that answer the job most '
            f"directly, at most {most} in all: only these show their `detailedDescription`, and "
            "the others their `briefDescription`.\n"
            "- `bullets`, only for those and only when some say little for this job: the numbers "
            f'of the ones to show (the first is 1).{limit} To shorten one, give `{{"n": 2, "text": '
            '"..."}` instead of its number, with fewer of its own words and the same facts.'
        )
    return rules


def _answer_form(strategy: str, cultural_standard: CulturalStandard) -> str:
    has_targets = page_budget(strategy, cultural_standard).target_matches > 0
    first = '{"ref": "proj-2", "why": "..."' + (', "target": true}' if has_targets else "}")
    headline = '"headline": "...", ' if strategy == "networking_resume" else ""
    return f'{{"entries": [{first}, {{"ref": "edu-1", "why": "..."}}], {headline}"summary": "..."}}'


def _language_rules(target_language: str) -> str:
    return (
        f"Target Language: {format_target_language(target_language)}\n"
        f"Language Rule: {get_prose_rule(target_language)} NEVER mix languages."
    )


def _as_json(data: Mapping[str, Any]) -> str:
    return json.dumps(data, ensure_ascii=False, separators=(",", ":"), default=str)


def get_entry_choice_prompt(
    job_description: str,
    professional_data: Mapping[str, Any],
    *,
    strategy: str,
    target_language: str,
    cultural_standard: CulturalStandard,
) -> str:
    """Ask which entries a one-page resume shows, and for its summary, as JSON."""
    is_general = strategy == "generalist_online_resume"
    first = "the strongest first" if is_general else "the most relevant to the job first"
    posting_rules = "" if is_general else _POSTING_RULES
    return (
        f"You choose what a resume of strictly one page shows, and write its summary. {_THE_REST}\n"
        f"{_language_rules(target_language)}\n\n"
        f"Choose entries by their `ref`, {first}:\n{_entry_rules(strategy, cultural_standard)}\n"
        f"Write:\n{_SUMMARY_RULES[strategy]}\n{_REASON_RULE}{_WRITING_RULES}{posting_rules}\n\n"
        "Return ONLY this JSON object, with every chosen entry in `entries`:\n"
        f"{_answer_form(strategy, cultural_standard)}\n\n"
        f"Job Description & Context:\n{job_description}\n\n"
        f"Candidate JSON:\n{_as_json(_for_choosing(professional_data))}"
    )


def _of_entries(data: Mapping[str, Any], refs: Collection[str]) -> dict[str, Any]:
    """The candidate with these entries only, and with one description of each."""

    def without_brief(entry: Mapping[str, Any]) -> dict[str, Any]:
        is_told = bool(entry.get("detailedDescription"))
        return {k: v for k, v in entry.items() if k != "briefDescription" or not is_told}

    chosen = {
        section: [without_brief(entry) for ref, entry in entries.items() if ref in refs]
        for section in REF_PREFIXES
        if (entries := entries_by_ref(data, section))
    }
    return {**data, **chosen}


def get_starting_entries_prompt(
    job_description: str,
    professional_data: Mapping[str, Any],
    refs: Collection[str],
    *,
    strategy: str,
    target_language: str,
    cultural_standard: CulturalStandard,
) -> str:
    """
    Ask for the summary of a resume that shows the entries `refs` of an earlier one, and which
    of them answer the new position most directly, as JSON.
    """
    most = page_budget(strategy, cultural_standard).target_matches
    return (
        "You write the summary of a resume of strictly one page. Its entries are chosen already: "
        f"they are those of an earlier resume for another position. {_THE_REST}\n"
        f"{_language_rules(target_language)}\n\n"
        "Order its projects and experiences:\n"
        "- Name EVERY one of them by its `ref`, the most relevant to the job first.\n"
        '- `"target": true` for those that answer the job most directly, at most '
        f"{most} in all: only these show their whole text.\n"
        "- `why`: only for these, one short sentence on why.\n"
        f"Write:\n{_SUMMARY_RULES[strategy]}\n{_WRITING_RULES}{_POSTING_RULES}\n\n"
        "Return ONLY this JSON object:\n"
        '{"entries": [{"ref": "proj-2", "target": true, "why": "..."}, {"ref": "exp-1"}], '
        '"summary": "..."}\n\n'
        f"Job Description & Context:\n{job_description}\n\n"
        f"Candidate JSON:\n{_as_json(_for_choosing(_of_entries(professional_data, refs)))}"
    )
