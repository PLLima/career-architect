"""
Prompt for the Multimodal Career Intake assistant: the sections it may draft,
their exact item schemas, where the STAR method applies, and the stored
skills and entries it can link, update, or delete.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from typing import Any, Literal

from src.api.profile_schemas import ProfileSectionName
from src.utils.quoted_page import with_page_rule

# What a model reads of the notes, pages and documents together. The longest single text the app
# reads is 16,000 characters, so a cloud model takes several of them.
CONTEXT_CHARS = {"gemini": 60_000, "ollama": 18_000}
MAX_STAR_GAPS = 4
# Most entries one auto-detected intake request may draft.
MAX_INTAKE_DRAFTS = 6
# STAR (Situation/Task, Action, Result) is required for the record sections with
# bullets, optional for achievements, and not used for the others.
STAR_REQUIRED_SECTIONS: frozenset[str] = frozenset(
    {"projects", "experiences", "education", "volunteering"}
)
STAR_OPTIONAL_SECTIONS: frozenset[str] = frozenset({"achievements", "profileCore"})
# The profile's tagline and about/summary seed, drafted like a section.
CORE_TARGET: Literal["profileCore"] = "profileCore"
CORE_FIELDS: tuple[str, str] = ("tagline", "about")
type IntakeTargetName = ProfileSectionName | Literal["profileCore"]
# What a draft may add on its own initiative, next to the sections the user chose:
# the award a record implies, and the tagline/about that its facts improve.
IMPLIED_TARGETS: tuple[IntakeTargetName, ...] = ("achievements", CORE_TARGET)
# Sections the intake drafts entries for (skills come in as suggestions).
INTAKE_SECTIONS: tuple[ProfileSectionName, ...] = (
    "projects",
    "experiences",
    "education",
    "achievements",
    "volunteering",
    "languages",
    "interests",
    "focusAreas",
)
# What auto-detect may draft: every section plus the tagline and about.
INTAKE_TARGETS: tuple[IntakeTargetName, ...] = (*INTAKE_SECTIONS, CORE_TARGET)


_SECTION_SCHEMAS_HINT: dict[str, str] = {
    CORE_TARGET: (
        '{"tagline": {"en": "", "fr": "", "pt-br": ""}, '
        '"about": {"en": "", "fr": "", "pt-br": ""}} (the profile\'s one-line tagline, at '
        "most ~12 words, and its 2-4 sentence about/summary seed; ONLY when the input asks "
        'to write or improve them, or under rule 10: "action": "update", "item_id": null, '
        "and `item` holds only the fields to change)"
    ),
    "projects": (
        '{"url": "", "timeline": {"startDate": "YYYY-MM", "endDate": "YYYY-MM or null"}, '
        '"metadata": {"showOnWebsite": true, "priorityScore": 50}, '
        '"name": {"en": "", "fr": "", "pt-br": ""}, '
        '"briefDescription": {"en": "", "fr": "", "pt-br": ""}, '
        '"detailedDescription": {"en": [""], "fr": [""], "pt-br": [""]}, '
        '"techStackRefs": ["<existing_skill_id>"]}'
    ),
    "experiences": (
        '{"companyUrl": "", "timeline": {"startDate": "YYYY-MM", "endDate": "YYYY-MM or null"}, '
        '"metadata": {"showOnWebsite": true}, '
        '"title": {"en": "", "fr": "", "pt-br": ""}, '
        '"company": {"en": "", "fr": "", "pt-br": ""}, '
        '"location": {"en": "", "fr": "", "pt-br": ""}, '
        '"briefDescription": {"en": "", "fr": "", "pt-br": ""}, '
        '"detailedDescription": {"en": [""], "fr": [""], "pt-br": [""]}, '
        '"techStackRefs": ["<existing_skill_id>"]}'
    ),
    "education": (
        '{"institutionUrl": "", '
        '"timeline": {"startDate": "YYYY-MM", "endDate": "YYYY-MM or null", '
        '"courseworkEndDate": null}, '
        '"metadata": {"ongoing": false, "showOnWebsite": true, "type": "degree"}, '
        '"degree": {"en": "", "fr": "", "pt-br": ""}, '
        '"institution": {"en": "", "fr": "", "pt-br": ""}, '
        '"country": {"en": "", "fr": "", "pt-br": ""}, '
        '"briefDescription": {"en": "", "fr": "", "pt-br": ""}, '
        '"highlights": {"en": [""], "fr": [""], "pt-br": [""]}, '
        '"detailedDescription": {"en": [""], "fr": [""], "pt-br": [""]}, '
        '"resumeDescription": {"en": "", "fr": "", "pt-br": ""}}'
    ),
    "achievements": (
        '{"link": "", "dateIssued": ["YYYY-MM"], '
        '"metadata": {"displayTitle": {"en": "", "fr": "", "pt-br": ""}, '
        '"linkText": {"en": "", "fr": "", "pt-br": ""}, "showOnWebsite": true, '
        '"outcome": "result|participation"}, '
        '"event": {"en": "", "fr": "", "pt-br": ""}, '
        '"eventType": {"en": "", "fr": "", "pt-br": ""}, '
        '"awardOrRole": {"en": "", "fr": "", "pt-br": ""}, '
        '"issuer": {"en": "", "fr": "", "pt-br": ""}}'
    ),
    "volunteering": (
        '{"organizationUrl": "", '
        '"timeline": {"startDate": "YYYY-MM", "endDate": "YYYY-MM or null"}, '
        '"metadata": {"showOnWebsite": true}, '
        '"roleTitle": {"en": "", "fr": "", "pt-br": ""}, '
        '"organization": {"en": "", "fr": "", "pt-br": ""}, '
        '"location": {"en": "", "fr": "", "pt-br": ""}, '
        '"briefDescription": {"en": "", "fr": "", "pt-br": ""}, '
        '"detailedDescription": {"en": [""], "fr": [""], "pt-br": [""]}}'
    ),
    "languages": (
        '{"language": {"en": "", "fr": "", "pt-br": ""}, '
        '"level": {"en": "", "fr": "", "pt-br": ""}, '
        '"frameworkOrStandard": "CEFR", '
        '"metadata": {"displayOrder": 10}}'
    ),
    "interests": (
        '{"title": {"en": "", "fr": "", "pt-br": ""}, '
        '"description": {"en": "", "fr": "", "pt-br": ""}, '
        '"metadata": {"showOnWebsite": true, "displayOrder": 10}}'
    ),
    "focusAreas": (
        '{"icon": "Code", "title": {"en": "", "fr": "", "pt-br": ""}, '
        '"description": {"en": "", "fr": "", "pt-br": ""}, '
        '"metadata": {"displayOrder": 10, "isActive": true}}'
    ),
    "skills": (
        '{"category": "hard_skill", "subCategory": "Tools & Environments", '
        '"name": {"en": "", "fr": "", "pt-br": ""}, "proficiencyLevel": null, '
        '"metadata": {"displayOrder": 50}}'
    ),
}


def _format_existing_skills_catalog(skills: Sequence[Mapping[str, Any]]) -> str:
    if not skills:
        return "(none registered yet)"
    lines: list[str] = []
    for skill in skills[:80]:
        sid = str(skill.get("_id") or "").strip()
        name_map = skill.get("name")
        en_name = (
            str(name_map.get("en") or next(iter(name_map.values()), ""))
            if isinstance(name_map, Mapping)
            else str(name_map or "")
        ).strip()
        if not sid or not en_name:
            continue
        cat = str(skill.get("category") or "hard_skill").strip()
        sub = str(skill.get("subCategory") or "").strip()
        lines.append(f"- {sid} | {en_name} ({cat} / {sub})")
    return "\n".join(lines) if lines else "(none registered yet)"


def _schema_block(target_sections: Sequence[IntakeTargetName]) -> str:
    """Which sections to draft, with their exact item schemas."""
    sections = target_sections or INTAKE_TARGETS
    names = ", ".join(sections)
    described = [*sections, *(sec for sec in IMPLIED_TARGETS if sec not in sections)]
    schemas = "\n".join(f'- "{sec}": {_SECTION_SCHEMAS_HINT[sec]}' for sec in described)
    if target_sections:
        return (
            f"Target sections (FIXED): draft exactly one entry for EACH of: {names}. "
            "It may update or delete the stored entry the input refers to instead. "
            "Besides them, only the implied entries of rules 9-10 may be added; a review "
            "(rule 11) changes only what needs changing.\n"
            f"Item schemas:\n{schemas}"
        )
    return (
        f"Choose the best section for each record from: {names}.\n"
        "Draft ONE entry unless the input clearly describes several records, or one "
        "record that belongs in more than one section (e.g. an award-winning project is a "
        "`projects` entry AND an `achievements` entry). "
        f"At most {MAX_INTAKE_DRAFTS} entries.\n"
        f"Exact item schemas:\n{schemas}"
    )


def _star_rules(sections: Sequence[IntakeTargetName]) -> str:
    """Rules 6-7: STAR where it applies to the sections in play, plain text elsewhere."""
    required = [sec for sec in sections if sec in STAR_REQUIRED_SECTIONS]
    optional = [sec for sec in sections if sec in STAR_OPTIONAL_SECTIONS]
    plain = [
        sec
        for sec in sections
        if sec not in STAR_REQUIRED_SECTIONS and sec not in STAR_OPTIONAL_SECTIONS
    ]
    rules = ["6. STAR method (Situation/Task, Action, Result), only where it applies:\n"]
    if required:
        rules.append(
            f"   - REQUIRED for {', '.join(required)}: every `detailedDescription` and "
            "`highlights` bullet (2-5 bullets, one achievement each, at most ~30 words, no "
            "first-person pronoun) follows STAR:\n"
            "     - Situation/Task: a short clause with the context, problem, or goal.\n"
            "     - Action: open with a strong past-tense verb and name the concrete methods "
            "and *technologies* the candidate used.\n"
            "     - Result: end with the measurable outcome from the input (%, time or cost "
            "saved, throughput, scale, users, ranking, grade) in *bold*.\n"
            "     `briefDescription` is ONE sentence: what was built or done, the key "
            "technologies, and the headline result.\n"
        )
    if optional:
        rules.append(
            f"   - OPTIONAL for {', '.join(optional)}: when the input gives a result or "
            "ranking (e.g. *2nd of 40 teams*), state it; otherwise keep the facts plain.\n"
        )
    if "achievements" in optional:
        rules.append(
            "   - An achievement's `metadata.outcome` is \"result\" for a prize, medal, ranking, "
            "scholarship, grant or competitive selection, and \"participation\" when the input "
            "only says that the person took part.\n"
        )
    if plain:
        rules.append(
            f"   - NOT used for {', '.join(plain)}: write short, plain descriptions without "
            "metrics or results framing, and never ask follow-up questions for them.\n"
        )
    rules.append(
        "7. Results MUST come from the input; NEVER estimate or round up numbers. When a "
        "STAR bullet or result has no measurable outcome, state the strongest factual "
        "outcome instead and add a short English question to that entry's `star_gaps` "
        "asking for the missing detail (e.g. 'How much faster was the new pipeline than the "
        f"old one?'). Ask at most {MAX_STAR_GAPS} questions per entry; use [] when it is "
        "complete or STAR does not apply.\n"
    )
    return "".join(rules)


_INITIATIVE_RULES = (
    "9. IMPLIED ACHIEVEMENTS: when a project, experience, education or volunteering record "
    "in the input earned official recognition (prize, medal, ranking or finalist place, "
    "scholarship, grant, honors, selective admission, employee award, patent or "
    "publication), ALSO draft an `achievements` entry for it with \"implied\": true, even "
    "when the input never says 'achievement'. Skip it when EXISTING ENTRIES already lists "
    "that award, and never treat ordinary results (a faster pipeline, a good grade on one "
    "exam) as awards.\n"
    "10. TAGLINE & ABOUT UPKEEP: compare every added, updated or deleted fact with the "
    "current tagline and about. ONLY when it would significantly raise their impact (a "
    "stronger or more recent result, a new role, degree, award or focus area) or when they "
    "mention something now removed or outdated, ALSO draft a `profileCore` update with "
    "\"implied\": true: keep their voice, structure and length, replace the weakest point "
    "instead of appending, and say in `rationale` what changed and why it is stronger. For "
    "minor changes draft nothing here.\n"
    "11. REVIEWS: when the input asks to review, check or update stored sections instead of "
    "giving new facts (e.g. 'are these sections up to date with my whole career "
    "profile?'), compare them with CAREER PROFILE. Draft an \"update\" for every "
    "entry (or the tagline/about) that is outdated, incomplete or weaker than the profile "
    "supports, and a \"create\" for a clearly missing one, using only facts already in the "
    "profile. Draft nothing for what is already good.\n"
    "12. ANSWER: always fill the top-level `answer` with 1-4 short sentences to the user, in "
    "the language of the input: what you drafted, or what you checked and why nothing needs "
    "changing. Name sections in plain words ('Focus Areas', 'Tagline & About'), never by "
    "their JSON names. When nothing should change, return \"entries\": [].\n"
)


def build_intake_prompt(
    *,
    context_text: str,
    existing_skills: Sequence[Mapping[str, Any]],
    existing_entries: str = "",
    target_sections: Sequence[IntakeTargetName] = (),
    has_attached_images: bool = False,
) -> str:
    """
    Build the strict JSON-output Career Intake prompt with trilingual rules.
    `existing_entries` lists the stored entries it may update or delete and
    the career profile it reviews against (`intake_changes`).
    """
    schema_block = _schema_block(target_sections)

    image_note = (
        "Also read all attached image(s) carefully (certificates, award badges, "
        "project screenshots, or transcripts) and extract every verifiable metric, "
        "date, institution, and technology shown.\n"
        if has_attached_images
        else ""
    )

    skills_catalog = _format_existing_skills_catalog(existing_skills)

    return (
        "You are Career Architect's Multimodal Career Intake assistant.\n"
        "Convert the candidate's raw notes and attachments into strictly "
        "factual, trilingual (en, fr, pt-br) MongoDB Career Database records.\n\n"
        "RULES:\n"
        "1. NEVER invent metrics, employers, dates, degrees, or links not present in the input. "
        "Copy a link character by character from the input or from the stored entry; when "
        "neither holds one, leave the field \"\" instead of guessing an address.\n"
        "2. Populate ALL three locales ('en', 'fr', 'pt-br') with native phrasing:\n"
        "   - EN: crisp active resume English.\n"
        "   - FR: natural French with action nouns/infinitives and "
        "non-breaking space before ':' / ';'.\n"
        "   - PT-BR: natural Brazilian Portuguese with 1st-person past active "
        "verbs and localized decimals.\n"
        "3. Use raw database emphasis notation ONLY: *term* for bold key technologies/metrics, "
        "**term** for italic emphasis. Never nest bold and italic. Plain text otherwise: "
        "no Markdown headings, lists, links, or backticks.\n"
        "4. Dates MUST use YYYY-MM. Copy them from the input and NEVER guess one: write a year "
        "whose month is not given as YYYY, a missing date as \"\", and null as `endDate` only "
        "for something that still goes on.\n"
        "5. For experiences/projects, reuse existing skill _ids from the catalog below inside "
        "`matched_skill_ids` and `item.techStackRefs`. Put genuinely new skills NOT in the "
        "catalog inside `suggested_new_skills`, with a `proficiencyLevel` from 1 to 5 only when "
        "the input says how well the candidate knows the skill.\n"
        f"{_star_rules(target_sections or INTAKE_TARGETS)}"
        "8. To change or remove an entry that is already stored, ONLY when the input asks "
        "for it or rules 10-11 apply (e.g. 'update my Acme internship\'s end date', 'delete my "
        "chess interest'), "
        'answer with "action": "update" or "delete" and that entry\'s "item_id" from '
        "EXISTING ENTRIES. For an update, `item` holds ONLY the fields to change, each "
        "complete (all three locales); for a delete, omit `item`. Every other entry is "
        '"action": "create" with "item_id": null. Never invent ids.\n'
        f"{_INITIATIVE_RULES}"
        f"{image_note}\n"
        f"{schema_block}\n\n"
        f"EXISTING SKILLS CATALOG:\n{skills_catalog}\n\n"
        f"{existing_entries + chr(10) * 2 if existing_entries else ''}"
        "Return ONLY valid JSON with this exact top-level shape:\n"
        "{\n"
        '  "answer": "What you drafted, or what you checked and why nothing changes.",\n'
        '  "entries": [\n'
        "    {\n"
        '      "action": "create",\n'
        '      "item_id": null,\n'
        '      "implied": false,\n'
        '      "section": "<section_name>",\n'
        '      "item": { ... },\n'
        '      "matched_skill_ids": ["<existing_skill_id>"],\n'
        '      "suggested_new_skills": [\n'
        '        {"category": "hard_skill", "subCategory": "Tools & Environments", '
        '"name": {"en": "", "fr": "", "pt-br": ""}, "proficiencyLevel": null}\n'
        "      ],\n"
        '      "rationale": "1-2 sentences explaining the section and extracted facts.",\n'
        '      "star_gaps": ["Question about a missing STAR detail, usually a result"]\n'
        "    }\n"
        "  ]\n"
        "}\n\n"
        f"CANDIDATE INPUT:\n{with_page_rule(context_text)}"
    )
