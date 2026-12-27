"""The prompt that corrects the wording of a finished cover letter."""

from __future__ import annotations

from src.prompts.strategy_rules import LETTER_PROSE_RULES
from src.utils.skill_sorter import format_target_language

_RECORDS_RULE = (
    "- FACTS AS RECORDED (MANDATORY): the records below are what the candidate really did. When "
    "a sentence links two facts in a way the records do not (one as the purpose, cause or means "
    "of the other, or a number or tool given to another thing), tell them as separate facts, "
    "each as the records give it. Take nothing else from the records.\n"
)


def get_letter_editor_prompt(
    paragraphs: str, target_language: str = "en", records: str = ""
) -> str:
    """
    Ask for the same numbered paragraphs, with their wording corrected.

    With `records`, the stored entries the letter tells of, facts that the letter tied
    together wrongly are corrected too.
    """
    exception, records_rule, records_block = "", "", ""
    if records:
        exception = ", except where it ties together facts that the records keep apart"
        records_rule = _RECORDS_RULE
        records_block = (
            f"Records (facts to compare with, not text to copy):\n{records}\n\nLetter:\n"
        )
    return (
        "You are a strict copy editor. Someone else wrote the cover letter below; you correct "
        f"its wording and change nothing it says{exception}.\n"
        f"Language: {format_target_language(target_language)}. Never translate.\n\n"
        "Correct every sentence that breaks one of these rules, has a grammar mistake or "
        "sounds translated, and leave the other sentences as they are:\n"
        f"{LETTER_PROSE_RULES}{records_rule}"
        "- LENGTH: at most 3 sentences per paragraph and 30 words per sentence, and no "
        "paragraph longer than it was.\n\n"
        "Keep the facts exactly (MANDATORY):\n"
        "- Keep every number, date and name (people, employers, schools, projects, tools), "
        "written as it is and in the same order, and each result with the tool and the project "
        "it belongs to.\n"
        "- Keep who did what: `we`, `co-developed`, `collaborated` and the size of a team stay. "
        "Never make a role or a result sound bigger.\n"
        "- `July or August` is a choice: never write `July and August`.\n"
        "- Add no fact, reason or skill that the letter does not give.\n\n"
        "Format: the text is LaTeX. Keep its escapes (`\\&`, `\\%`) and add no command except "
        "`\\textbf{...}`. Answer with every paragraph, each after its number in brackets as "
        "below, and nothing else.\n\n"
        f"{records_block}{paragraphs}\n"
    )
