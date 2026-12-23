"""
Compact, target-language-isolated prompt builders for both Local (Ollama)
models (`qwen3.5:4b`, `qwen2.5-coder:7b`) and cost-optimized Cloud Gemini runs
(`COMPACT_CLOUD_PROMPTS=True`).

Full canonical prompts in `reasoner_prompts.py`, `coder_prompts.py`, and
`strategy_rules.py` remain intact and selectable via `COMPACT_CLOUD_PROMPTS=false`.
Compact single-language prompts cut template overhead by ~80-90% and eliminate
multi-language example mixing, reducing Cloud API input tokens and keeping local
4B-8B models comfortably inside `OLLAMA_NUM_CTX=8192`.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from typing import Any

from src.prompts.strategy_rules import (
    COVER_LETTER_FOCUS_RULES,
    POSTING_IS_NOT_PROOF,
    RESULTS_COME_FIRST,
    START_DATE_IS_NOT_A_PERIOD,
)
from src.utils.latex_formatting import get_locale_bundle
from src.utils.skill_sorter import format_target_language, normalize_language_code


@dataclass(frozen=True)
class _LocaleProfile:
    summary_title: str
    education_title: str
    skills_title: str
    master_skills_title: str
    soft_skills_label: str
    projects_title: str
    master_projects_title: str
    experience_title: str
    volunteering_title: str
    achievements_title: str
    interests_title: str
    month_abbrs: str
    edu_expected: str
    edu_completed: str
    style_directive: str
    github_footnote: str


# The GitHub profile the footnote under Projects links to.
_GITHUB_PROFILE_URL = "https://github.com/PLLima/"


def _profile(language: str, **own: str) -> _LocaleProfile:
    """
    A language's prompt wording: titles, months and the footnote come from the
    one table the Master CV uses, so every document says them the same way.
    """
    bundle = get_locale_bundle(language)
    prefix, link = bundle.footnote
    return _LocaleProfile(
        summary_title=bundle.sections["summary"],
        education_title=bundle.sections["education"],
        skills_title=bundle.sections["skills"],
        soft_skills_label=bundle.skill_labels["Soft Skills"],
        projects_title=bundle.sections["projects"],
        experience_title=bundle.sections["experience"],
        volunteering_title=bundle.sections["volunteering"],
        achievements_title=bundle.sections["achievements"],
        interests_title=bundle.sections["interests"],
        month_abbrs=", ".join(bundle.months),
        github_footnote=rf"{prefix}\href{{{_GITHUB_PROFILE_URL}}}{{{link}}}.",
        **own,
    )


_LOCALE_PROFILES: dict[str, _LocaleProfile] = {
    "en": _profile(
        "en",
        master_skills_title=r"Skills \& Languages",
        master_projects_title="Projects",
        edu_expected="Expected: <Mon> <Year> (e.g., Expected: Jun 2027)",
        edu_completed="Completed: <Mon> <Year>",
        style_directive=(
            "Write strictly in idiomatic English. Use strong action verbs, US "
            "number formatting (e.g., 4,000+, 50%, 0.18266 — NEVER append .00 to "
            "whole integers), skill names exactly as the blueprint writes them, and zero AI filler "
            "(NEVER use 'seamlessly', 'successfully', 'robust', 'cutting-edge', 'leveraging')."
        ),
    ),
    "fr": _profile(
        "fr",
        master_skills_title="Compétences et langues",
        master_projects_title="Projets",
        edu_expected="Diplôme attendu : <Mois> <Année> (ex. Diplôme attendu : Juin 2027)",
        edu_completed="Diplôme obtenu : <Mois> <Année>",
        style_directive=(
            "Write strictly in native French. Start bullets with strong Action Nouns "
            "(Conception, Développement, Optimisation — never conjugated verbs), "
            "enforce elision (d'apprentissage), use French number formatting "
            "(e.g., 4~000+, 50~%, 0,18266 — NEVER append ,00 to whole integers), "
            "put a non-breaking space (~: / ~;) before ':' and ';', use French guillemets "
            "(« ... »), keep skill names exactly as the blueprint writes them, and use zero AI "
            "filler."
        ),
    ),
    "pt-br": _profile(
        "pt-br",
        master_skills_title="Competências e Idiomas",
        master_projects_title="Projetos",
        edu_expected="Previsão: <Mês> de <Ano> (ex.: Previsão: Jun de 2027)",
        edu_completed="Concluído: <Mês> de <Ano>",
        style_directive=(
            "Write strictly in native Brazilian Portuguese. Start bullets with "
            "1st-person past active verbs (Projetei, Desenvolvi, Implementei), "
            "use Brazilian number formatting (e.g., 4.000+, 50%, 0,18266 — NEVER append "
            ",00 to whole integers), skill names exactly as the blueprint writes them, and zero "
            "AI filler."
        ),
    ),
}


def _get_locale(target_language: str) -> _LocaleProfile:
    norm = normalize_language_code(target_language)
    return _LOCALE_PROFILES.get(norm, _LOCALE_PROFILES["en"])


def get_section_titles(target_language: str, *, master: bool = False) -> dict[str, str]:
    """The resume's section titles in one language, as Markdown text."""
    locale = _get_locale(target_language)
    titles = {
        "summary": locale.summary_title,
        "education": locale.education_title,
        "skills": locale.master_skills_title if master else locale.skills_title,
        "projects": locale.master_projects_title if master else locale.projects_title,
        "experiences": locale.experience_title,
        "volunteering": locale.volunteering_title,
        "achievements": locale.achievements_title,
        "interests": locale.interests_title,
    }
    return {section: title.replace(r"\&", "&") for section, title in titles.items()}


def get_blueprint_translation_prompt(
    blueprint: str,
    entries: dict[str, str],
    reference_summary: str,
    *,
    source_language: str,
    target_language: str,
) -> str:
    """
    Ask for the written parts of a blueprint in another language, as JSON.

    The entries and their texts come from the database, so the model translates
    the summary and the reasons and chooses nothing.
    """
    return (
        "You translate the written parts of a resume blueprint. Its entries are already "
        "chosen and their texts come from a database, so you choose and add nothing.\n"
        f"From: {format_target_language(source_language)}\n"
        f"To: {format_target_language(target_language)}\n"
        f"Language Rule: {_get_locale(target_language).style_directive} NEVER mix languages.\n\n"
        "Return ONLY this JSON object:\n"
        '{"summary": "...", "reasons": {"<ref>": "..."}, "target_matches": ["<ref>"]}\n'
        "- `summary`: the blueprint's summary with the same message, length, `**bold**` spans "
        "and facts. Take the vocabulary of the reference summary, which describes the same "
        "person in the target language.\n"
        "- `reasons`: for every ref below, the entry's `[Why?]` text, as 1 concise sentence.\n"
        "- `target_matches`: the refs of the entries tagged `[TARGET MATCH]`.\n"
        "- NEVER add a number, date, name or claim that the blueprint does not state.\n\n"
        f"Entries by ref:\n{json.dumps(entries, ensure_ascii=False)}\n\n"
        f"Reference summary:\n{reference_summary}\n\n"
        f"Blueprint:\n{blueprint}"
    )


def get_summary_update_prompt(
    summary: str, blueprint: str, about: str, *, target_language: str
) -> str:
    """Ask for a saved resume's summary, corrected where the Career Database changed, as JSON."""
    return (
        "You update the summary of a resume whose entries stay the same. Keep its wording, "
        "length and `**bold**` spans, and change ONLY what the current entries and About text "
        "below no longer support or say differently.\n"
        f"Write it in: {format_target_language(target_language)}\n"
        f"Language Rule: {_get_locale(target_language).style_directive} NEVER mix languages.\n\n"
        'Return ONLY this JSON object:\n{"summary": "..."}\n'
        "- NEVER add a number, date, name or claim that is not stated below.\n\n"
        f"Summary to update:\n{summary}\n\n"
        f"Current About text:\n{about}\n\n"
        f"Current entries:\n{blueprint}"
    )


def get_same_entries_rule(blueprint: str) -> str:
    """Tie a blueprint to the entries another language's blueprint already chose."""
    return (
        "SAME ENTRIES (MANDATORY): this resume already exists in another language. Include "
        "EXACTLY the education, projects, experiences, achievements and skills of the "
        "blueprint below, no more and no fewer, and write them in the target language.\n"
        f"Existing blueprint:\n{blueprint}"
    )


def _compact_strategy_brief(
    strategy: str,
    document_type: str,
    locale: _LocaleProfile,
    cultural_standard: str | None = None,
) -> str:
    if document_type == "cover_letter":
        return (
            "- Strict 1-page narrative business letter (5 concise paragraphs).\n"
            "- NEVER include resume sections, bullet lists, [TARGET MATCH] tags, "
            "profile photos, or Interests.\n"
            "- Ground every claim strictly in verified facts/metrics from the candidate JSON.\n"
            f"{COVER_LETTER_FOCUS_RULES.rstrip()}"
        )

    is_continental = cultural_standard == "continental"
    if strategy == "master_cv":
        return (
            f"- Unbounded archival CV. Section order: {locale.summary_title} -> "
            f"{locale.master_skills_title} -> {locale.education_title} -> "
            f"{locale.master_projects_title} -> {locale.experience_title} -> "
            f"{locale.volunteering_title} -> {locale.achievements_title} -> "
            f"{locale.interests_title}.\n"
            "- Include ALL entries sorted anti-chronologically (newest endDate/dateIssued first).\n"
            f"- Separate hard skills from '{locale.soft_skills_label}' right before Spoken Languages.\n"
            "- Render detailedDescription for projects/experiences/volunteering, and highlights + detailedDescription for education."
        )

    interests_suffix = f" -> {locale.interests_title}." if is_continental else "."
    if strategy == "networking_resume":
        budget = (
            "7 entries total (4 projects + 3 experiences OR 3 projects + 4 experiences) + Interests"
            if is_continental
            else "8 entries total (5 projects + 3 experiences OR 4 projects + 4 experiences), NO Interests"
        )
        return (
            f"- Strict 1-page in-person handout. Section order: {locale.summary_title} -> "
            f"{locale.education_title} -> {locale.skills_title} -> "
            f"{locale.experience_title} -> {locale.projects_title}{interests_suffix}\n"
            "- Begin summary flush-left with uppercase bold headline: SEEKING ... -- <DURATION> -- START: <DATE>, followed by a 2-line pitch.\n"
            f"- Budget: latest university education only (max 2), {budget}, NO Achievements, NO soft skills.\n"
            "- Render complete briefDescription (1 bullet per entry)."
            f"{_PROVEN_SKILLS_RULE.format(extra=_ASKED_SKILLS)}\n"
            f"- {POSTING_IS_NOT_PROOF}\n"
            f"- {START_DATE_IS_NOT_A_PERIOD}"
        )

    if strategy == "generalist_online_resume":
        return (
            f"- Strict 1-page public online CV (NO phone number anywhere). Section order: "
            f"{locale.summary_title} -> {locale.education_title} -> {locale.skills_title} -> "
            f"{locale.projects_title} -> {locale.experience_title} -> "
            f"{locale.achievements_title}{interests_suffix}\n"
            "- Budget: latest university education only (max 2), 3 projects + 3 experiences (briefDescription, 1 bullet each), up to 3 non-redundant achievements, NO soft skills."
            f"{_PROVEN_SKILLS_RULE.format(extra='')}{_NON_REDUNDANT_RULE}"
        )

    # Default: targeted_resume
    if is_continental:
        budget = (
            "Continental 1-page budget: latest university education only (max 2), "
            "up to 3 projects + up to 3 experiences (NEVER invent entries if fewer exist), "
            "at most 2 achievements, and include Interests. "
            "Tag AT MOST 1 entry as [TARGET MATCH] (detailedDescription, max 3 bullets) and "
            "the remaining entries as [SECONDARY ENTRY] (briefDescription, 1 bullet each)."
        )
    else:
        budget = (
            "1-page budget: latest university education only (max 2), "
            "up to 3 projects + up to 3 experiences (NEVER invent entries if fewer exist), "
            "2-3 achievements, NO Interests. "
            "Tag AT MOST 2 entries as [TARGET MATCH] (detailedDescription) and "
            "the remaining entries as [SECONDARY ENTRY] (briefDescription, 1 bullet each)."
        )
    return (
        f"- Strict 1-page ATS resume. Section order: {locale.summary_title} -> "
        f"{locale.education_title} -> {locale.skills_title} -> {locale.projects_title} -> "
        f"{locale.experience_title} -> {locale.achievements_title}{interests_suffix}\n"
        f"- {budget}\n"
        "- NEVER prepend a 'SEEKING ...' line, render focusAreas or list soft skills."
        f"{_PROVEN_SKILLS_RULE.format(extra=_ASKED_SKILLS)}{_NON_REDUNDANT_RULE}\n"
        f"- {POSTING_IS_NOT_PROOF}\n"
        f"- {START_DATE_IS_NOT_A_PERIOD}"
    )


_PROVEN_SKILLS_RULE = (
    "\n- Skills: ONLY the database's hard skills that the selected projects and experiences "
    "prove (in their `techStackRefs` or texts){extra}. NEVER list the others, NEVER invent any."
)

_ASKED_SKILLS = ", plus those the job description names"

_NON_REDUNDANT_RULE = (
    "\n- Achievements: NEVER one whose event a selected entry already names (the hackathon a "
    "project was built for, a scholarship in a degree's text): choose another or leave it out. "
    f"{RESULTS_COME_FIRST}"
)

_CLOUD_LINGUISTIC_RIGOR = (
    "- Linguistic & Stylistic Mastery: Ensure native-level fluency with zero morphological, "
    "lexical, or syntactic errors (no calques, false friends, passive voice, comma splices, "
    "or hollow filler like 'seamlessly'/'successfully'/'robust'/'cutting-edge'/'leveraging'). "
    "Enforce Action -> Result coherence, grammatical parallelism, trailing periods on bullets, "
    "native LaTeX quotes (``...'' and `...'), exact source numbers (NEVER append .00/,00 to "
    "whole integers), and alphabetical skill/spoken-language sorting in the target language.\n"
)

_FREE_TIER_ANGLO_REASONER_FLOOR = (
    "- FREE-TIER ANGLO-SAXON COMPLETENESS FLOOR (MANDATORY): ALWAYS include all 6 sections "
    "in exact order (Summary -> Education -> Technical & Language Skills -> Technical "
    "Projects -> Experience -> Achievements) so the 1-page resume fills ~88-95% of Page 1 "
    "without large blank space at the bottom. Keep 3 Projects (2-3 bullets on the top 2 "
    "[TARGET MATCH] projects, 1-2 bullets on the 3rd), 3 Experiences (prioritize active or "
    "most recent roles, 1-2 concrete bullets each), and 3 Achievements preserving full "
    "verified rankings/metrics from the JSON (NEVER replace verified metrics with generic "
    "labels). Copy EVERY Month+Year date (`Mon YYYY` or `Mon YYYY -- Mon YYYY`) and verified "
    "URL (`institutionUrl`, `companyUrl`, `url`, `link`) verbatim from the JSON — NEVER "
    "output year-only project dates or alter any year.\n"
)

_FREE_TIER_ANGLO_CODER_FLOOR = (
    "- FREE-TIER ANGLO-SAXON RENDERING FLOOR: ALWAYS emit the Summary `\\section{...}` first "
    "(NEVER omit Summary), wrap EVERY institution, project, company, and achievement that has "
    "a URL in the blueprint with `\\href{<url>}{\\textcolor{black}{\\textbf{...}}}`, keep "
    "exact `Mon YYYY` dates verbatim from the blueprint (NEVER strip months to year-only), "
    "and preserve every verified metric and technical term without truncation.\n"
)


def get_local_reasoner_prompt(
    job_description: str,
    professional_data: dict[str, Any],
    strategy: str = "targeted_resume",
    document_type: str = "resume",
    target_language: str = "en",
    *,
    cloud_quality: bool = False,
    free_tier_guardrails: bool = False,
) -> str:
    """
    Return a compact, single-language Stage 1 Reasoner prompt.

    Used by Local Ollama (to stay comfortably inside 8K context) and by Cloud
    Gemini when `COMPACT_CLOUD_PROMPTS=True` (cutting Stage 1 input tokens by
    ~80% while preserving full linguistic and content rules).
    """
    target_language_label = format_target_language(target_language)
    locale = _get_locale(target_language)
    serialized_data = json.dumps(
        professional_data, ensure_ascii=False, separators=(",", ":"), default=str
    )
    jd_lower = job_description.lower()
    inferred_standard = (
        "continental"
        if "cultural standard: continental" in jd_lower or strategy == "master_cv"
        else "anglo_saxon"
    )
    rules_brief = _compact_strategy_brief(
        strategy, document_type, locale, inferred_standard
    )
    rigor_block = _CLOUD_LINGUISTIC_RIGOR if cloud_quality else ""
    use_free_anglo_floor = all(
        (
            free_tier_guardrails,
            document_type == "resume",
            strategy == "targeted_resume",
            inferred_standard != "continental",
        )
    )
    free_floor_block = _FREE_TIER_ANGLO_REASONER_FLOOR if use_free_anglo_floor else ""

    if document_type == "cover_letter":
        return (
            "You are a Career Strategist drafting a structured Cover Letter Blueprint.\n"
            f"Target Language: {target_language_label}\n"
            f"Language Rule: {locale.style_directive} NEVER mix languages.\n"
            "OUTPUT FORMAT (MANDATORY): Output STRICTLY clean Markdown (headings, **bold**, bullet points). "
            "NEVER output LaTeX commands (`\\documentclass`, `\\usepackage`, `\\section`, `\\textbf`, `\\begin{itemize}`, `\\href`, `\\end{document}`).\n\n"
            "Constraints:\n"
            f"{rules_brief}\n"
            f"{rigor_block}"
            "- Output clean Markdown with:\n"
            "  1. **Letter Framing & Recipient Block**: Exact target role, team, real company name and city from Target Context (NEVER write internal archetypes like 'quant_ib'), localized salutation, start date.\n"
            "  2. **Employer Hooks**: 2-3 specific hooks from the job description + `[Why?](#why \"1 concise sentence\")`.\n"
            "  3. **Paragraph Plan (Paragraphs 1 to 5)**: Core angle, 1-2 verified projects/experiences (at most 4 across the letter) with exact metrics from the JSON (NEVER add .00 to integers), bold anchor phrases (`**phrase**`), and `[Why?](#why \"1 concise sentence\")` after each heading.\n"
            "- Silently fix typos in `[Candidate Clarifications]` (e.g. '5-6 monghts' -> '5-6 months').\n"
            "- NEVER invent employers, dates, metrics, or skills absent from the JSON.\n\n"
            f"Job Description & Context:\n{job_description}\n\n"
            f"Candidate JSON:\n{serialized_data}"
        )

    return (
        "You are an HR Specialist drafting a structured Resume Blueprint.\n"
        f"Target Language: {target_language_label}\n"
        f"Language Rule: {locale.style_directive} NEVER mix languages.\n"
        "OUTPUT FORMAT (MANDATORY): Output STRICTLY clean Markdown (headings, **bold**, bullet points). "
        "NEVER output LaTeX commands (`\\documentclass`, `\\usepackage`, `\\section`, `\\textbf`, `\\begin{itemize}`, `\\href`, `\\end{document}`).\n\n"
        "Strategy Rules:\n"
        f"{rules_brief}\n"
        f"{rigor_block}"
        f"{free_floor_block}"
        "- STRICT GROUNDING: Use ONLY facts, dates, URLs, skills, and metrics present in the Candidate JSON. NEVER invent employers, awards, dates, or percentages, and NEVER append .00/,00 to whole integers.\n"
        "- ORDERING & SKILLS: Sort Projects, Experience, and Achievements strictly reverse-chronologically (most recent endDate/dateIssued first; 'Present' first). Keep all relevant technical skill subcategories (`Languages`, `Frameworks & Libraries`, `Tools & Environments`, `Core Competencies`) plus `Spoken Languages` on separate labeled lines — NEVER merge all technical skills into one line.\n"
        "- Preserve complete wording, `**bold**` spans, and verified URLs (`institutionUrl`, `companyUrl`, `url`, `link`) verbatim.\n"
        f"- Dates: Use abbreviated months ({locale.month_abbrs}) with `--` ranges; if an entry has only `endDate` (single-month project/event), output ONE month (e.g., `Jun 2026` / `Dez de 2026`) — NEVER repeat the same month as a range; for ongoing Education (`ongoing: true`), ALWAYS pick the earliest approaching milestone between `timeline.courseworkEndDate` and `timeline.endDate` and format as `{locale.edu_expected}` (or `{locale.edu_completed}` if finished; NEVER include `startDate`); multi-date achievements use year-only `YYYY & YYYY`.\n"
        "- Tag every selected project/experience with `[TARGET MATCH]` or `[SECONDARY ENTRY]`.\n"
        "- After each entry title, add a valid hover rationale: `[Why?](#why \"1 concise sentence\")`.\n"
        "- Silently fix any typos in `[Candidate Clarifications]`.\n\n"
        f"Job Description & Context:\n{job_description}\n\n"
        f"Candidate JSON:\n{serialized_data}"
    )


def get_local_coder_prompt(
    filtered_content: str,
    document_type: str = "resume",
    strategy: str = "targeted_resume",
    target_language: str = "en",
    cultural_standard: str | None = None,
    *,
    use_scaffold: bool = True,
    cloud_quality: bool = False,
    free_tier_guardrails: bool = False,
) -> str:
    """
    Return a compact, single-language Stage 2 Coder prompt paired with the
    deterministic LaTeX scaffold (`use_scaffold=True`) for both Local Ollama
    and cost-optimized Cloud Gemini runs.
    """
    target_language_label = format_target_language(target_language)
    locale = _get_locale(target_language)
    rules_brief = _compact_strategy_brief(
        strategy, document_type, locale, cultural_standard
    )
    rigor_block = _CLOUD_LINGUISTIC_RIGOR if cloud_quality else ""
    use_free_anglo_floor = all(
        (
            free_tier_guardrails,
            document_type == "resume",
            strategy == "targeted_resume",
            cultural_standard != "continental",
        )
    )
    free_floor_block = _FREE_TIER_ANGLO_CODER_FLOOR if use_free_anglo_floor else ""

    wrapper_instruction = (
        "SCAFFOLD ACTIVE: The LaTeX preamble (`\\documentclass`, packages, colors, "
        "`\\resumeExperience`, PDF metadata hygiene), `\\begin{document}`, verified "
        "Candidate Header, and `\\end{document}` are ALREADY prepended/appended "
        "automatically. Output ONLY the LaTeX body content. NEVER emit `\\documentclass`, "
        "`\\usepackage`, `\\begin{document}`, `\\end{document}`, or a duplicate candidate header."
        if use_scaffold
        else (
            "Output a COMPLETE, compilable LaTeX document including `\\documentclass`, "
            "preamble, `\\begin{document}`, and `\\end{document}`."
        )
    )

    if document_type == "cover_letter":
        date_note = (
            "0. NEVER write the letter's date: it is ALREADY printed under the header. "
            "Start with the recipient block.\n"
            if use_scaffold
            else ""
        )
        return (
            "You are an expert LaTeX programmer generating a 1-page Cover Letter body.\n"
            f"Target Language: {target_language_label}\n"
            f"Language Rule: {locale.style_directive} NEVER mix languages.\n"
            f"{wrapper_instruction}\n\n"
            "Body Layout Rules (in exact order):\n"
            f"{rigor_block}"
            f"{date_note}"
            "1. Recipient block: ONLY line 1 (team/hiring manager) in `\\textbf{...}`, followed by the real company name and city from Target Context in regular weight (`\\\\`), then `\\vspace{3mm}`. Line 1 never repeats the company's name.\n"
            "2. Formal localized salutation (use the real company/team name — NEVER print internal archetypes like `quant_ib`).\n"
            "3. Exactly 5 well-paced narrative paragraphs using `\\textbf{...}` on key anchors and spaced ` -- ` en-dashes for parenthetical clauses (never `---` or unspaced `word--word`). Use ONLY real facts/metrics from the blueprint (NEVER append `.00` to integers or use hollow filler like `seamlessly`/`robust`).\n"
            "4. Formal closing salutation (`Sincerely,` / `Cordialement,` / `Atenciosamente,`), followed by `\\\\[1.5mm]\\includegraphics[height=1.4cm]{Signature.pdf}\\\\` and the candidate's real full name ONCE below the signature (NEVER repeat the candidate name above the signature or write placeholders).\n"
            "5. Convert `**bold**` -> `\\textbf{...}`, `*italic*` -> `\\textit{...}`, escape `&` as `\\&`, `%` as `\\%`, `_` as `\\_`. NEVER print `[Why?]` or markdown fences.\n\n"
            f"Focus & Fidelity:\n{COVER_LETTER_FOCUS_RULES}\n"
            "Output ONLY raw LaTeX body code with no markdown fences or explanations.\n\n"
            f"Blueprint & Context:\n{filtered_content}"
        )

    summary_indent = (
        r"Begin flush-left with `\noindent\textbf{SEEKING ...} \\` (NO first-line tab)."
        if strategy == "networking_resume"
        else r"Begin summary paragraph with `\noindent\hspace*{1.2em}`."
    )
    needspace_note = (
        r"- Prepend `\needspace{10em}` before each `\section{...}` and `\needspace{7em}` before each entry so short entries never split with an orphaned single bullet."
        "\n"
        if strategy == "master_cv"
        else ""
    )
    github_note = (
        f"- End `{locale.projects_title}` with:\n"
        r"  `\par\vspace{0.5mm}\noindent\hfill\textit{\footnotesize "
        f"{locale.github_footnote}"
        r"}\par\vspace{-1mm}`"
        "\n"
        if strategy in {"targeted_resume", "generalist_online_resume"}
        else ""
    )

    return (
        "You are an expert LaTeX programmer generating a clean, compilable LaTeX resume body.\n"
        f"Target Language: {target_language_label}\n"
        f"Language Rule: {locale.style_directive} NEVER mix languages.\n"
        f"{wrapper_instruction}\n\n"
        "Strategy & Section Rules:\n"
        f"{rules_brief}\n"
        f"{rigor_block}"
        f"{free_floor_block}"
        f"- Summary: {summary_indent}\n"
        f"{needspace_note}"
        "- Use exact macros & lists:\n"
        r"  - Section headers: ALWAYS use `\section{...}` (NEVER Markdown `**Section**` or `## Section`)."
        "\n"
        r"  - Education & Experience headers: `\resumeExperience{\href{<url>}{\textcolor{black}{\textbf{Institution/Company}}}}{Location}{Degree/Role}{Date}` (omit `\href` if no URL; NEVER swap Location and Date; NEVER include Education startDate)."
        "\n"
        r"  - Project header: `\par\vspace{0.7mm}\noindent\href{<url>}{\textcolor{black}{\textbf{Project Title}}} \hfill \textcolor{darkgray}{\mbox{Date}}\par`"
        "\n"
        r"  - Nested bullets (Education, Projects, Experience, Volunteering): `\begin{itemize}[leftmargin=0.22in, label=\textbullet, topsep=1pt, partopsep=0pt, itemsep=0.5pt, parsep=0pt] \item ... \end{itemize}`"
        "\n"
        r"  - Flat list (Skills, Interests ONLY — keep each subcategory on its own `\item \textbf{Category:} ...` line): `\begin{itemize}[leftmargin=0pt, label={}, topsep=1.5pt, partopsep=0pt, itemsep=1pt, parsep=0pt] \item \textbf{Category:} ... \end{itemize}`"
        "\n"
        r"  - Achievement line (outside itemize): `\resumeAchievement{\href{<link>}{\textcolor{black}{\textbf{Event}}} \textbar{} \textit{Award/Role} \textbar{} Issuer}{Date}` (omit `\href` if no link and `\textbar{} Issuer` if the blueprint names none; keeps Date flush-right even when long lines wrap)."
        "\n"
        "- STRICT REVERSE-CHRONOLOGICAL ORDER: Keep Projects, Experience, and Achievements ordered newest-first (`Present` first) exactly as in the blueprint.\n"
        f"{github_note}"
        "- Convert `**bold**` -> `\\textbf{...}`, `*italic*` -> `\\textit{...}`, escape `&` as `\\&`, `%` as `\\%`, `#` as `\\#`, `_` as `\\_`. NEVER double-escape `\\\\&`.\n"
        "- NEVER print `[TARGET MATCH]`, `[SECONDARY ENTRY]`, `[Why?]`, raw `*`, or placeholder names/contacts. Copy ONLY facts from the blueprint.\n\n"
        "Output ONLY raw LaTeX body code with no markdown fences or explanations.\n\n"
        f"Blueprint & Context:\n{filtered_content}"
    )


def get_local_coder_retry_prompt(
    broken_latex: str,
    error_feedback: str,
    document_type: str = "resume",
    strategy: str = "targeted_resume",
    target_language: str = "en",
    page_count: int | None = None,
) -> str:
    """Return a compact Stage 2 repair prompt for local Ollama models."""
    doc_type_clean = document_type.replace("_", " ")
    target_language_label = format_target_language(target_language)
    page_note = (
        f"Current Compiled Page Count: {page_count} "
        "(tighten spacing or trim minor phrasing so it fits within the page cap)."
        if page_count is not None
        else "Current Compiled Page Count: unknown (compilation failed before producing a valid PDF)."
    )
    return (
        f"You are an expert LaTeX programmer repairing a LaTeX {doc_type_clean}.\n"
        f"Target Language: {target_language_label} (strategy: {strategy})\n"
        f"{page_note}\n\n"
        "Rules:\n"
        "- Fix every compiler error or page overflow reported below.\n"
        "- Preserve the existing preamble, crimson RGB colors, black candidate name, verified contact header, and all candidate facts.\n"
        "- Do NOT invent facts or placeholders. Ensure balanced braces, balanced environments, and a closing `\\end{document}`.\n"
        "- Output ONLY the complete, repaired, compilable LaTeX code without markdown fences or explanations.\n\n"
        f"Compiler Errors & Feedback:\n{error_feedback}\n\n"
        f"Current LaTeX Source:\n{broken_latex}"
    )
