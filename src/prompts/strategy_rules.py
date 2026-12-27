"""
Module containing strategy rules for different types of resumes and cover letters.
"""

from dataclasses import dataclass, replace
from typing import Literal

from src.utils.skill_sorter import normalize_language_code

CulturalStandard = Literal["anglo_saxon", "continental"]

POSTING_IS_NOT_PROOF = (
    "POSTING IS NOT PROOF (MANDATORY): the posting says what the employer wants, never what "
    "the candidate did. Describe each experience in the candidate JSON's own terms, and NEVER "
    "add a qualifier the posting asks for (`independent research`, `extensive`, `senior`, "
    "`production`) unless the JSON says it of that experience. Keep `including` before a list "
    "that names only part of what is counted (`12+ models (including XGBoost and CatBoost)`)."
)

START_DATE_IS_NOT_A_PERIOD = (
    "START DATE, NOT A PERIOD (MANDATORY): the candidate's availability says when they can "
    "START, never the months they are free. Two months (`July or August 2027`, `Jul/Aug "
    "2027`) are alternatives: write `available to start in July or August 2027`, NEVER "
    "`available in July and August 2027`, and NEVER add an end date the candidate did not give."
)

RESULTS_COME_FIRST = (
    "Achievements with a result (a prize, medal, ranking or competitive selection) come before "
    "any that only says the person took part (`outcome: participation`), however old they are; "
    "that one only fills a place that would stay empty."
)

# One line for each rule, as in the document these texts mirror, so they are not wrapped.
# pylint: disable=line-too-long
MASTER_CV_STRATEGY = r"""Strategy Rules for Master CV:
1. Length Constraint: There is NO page limit. This document serves as a comprehensive reference containing everything about the professional.
2. Section Ordering & Titling: The order MUST be: `Professional Summary` (NEVER bare `Summary` or `Professional Objective`; localized: `Professional Summary` [EN] | `Profil professionnel` [FR] | `Resumo Profissional` [PT-BR]) -> `Skills & Languages` -> `Education` -> `Projects` -> `Experience` -> `Volunteering` -> `Achievements` -> `Interests`. Standardize the skills title to 'Skills & Languages' (localized). Begin the `Professional Summary` paragraph with a subtle first-line indentation tab (`\noindent\hspace*{1.2em}`), NEVER prepend `SEEKING ...` availability headlines (strictly reserved for `networking_resume`), and NEVER render `focusAreas` / focus-area lists or lead-in `tagline` lines anywhere in the CV.
3. Data Mapping: Include EVERYTHING as detailed as possible. Render the 'detailedDescription' for all `projects`, `experiences`, and `volunteering`. Nothing is omitted.
4. Content Selection: Include ALL achievements, ALL hard skills, ALL soft skills, and ALL interests from the candidate database with ZERO omissions and ZERO invented skills absent from `skills`. In `Skills & Languages`, ALWAYS render `Core Competencies` (Hard Skills only) and `Soft Skills` (Soft Skills only; localized `Soft Skills` [EN] | `Savoir-être` [FR] | `Competências Comportamentais` [PT-BR]) as two separate lines right before `Spoken Languages` — NEVER mix hard and soft skills into a single bucket.
5. Geographical Formatting & Photo Customization: Always include the circular profile photo using `\includegraphics[width=2.4cm, keepaspectratio]{{profile_photo_filename}}`. Support customizable selection between `ProfilePhoto.jpg` (default for archival Master CV) and `ProfilePhoto_light.jpg` (compressed variant for smaller PDF memory footprint). Include all contact channels from the database (`location`, `phone`, `email`, `website`, `linkedin`, `github`) using clean `\href{https://...}{...}` LaTeX hyperlinks.
6. Formatting & Margins: Always leave a blank line between consecutive entries. To prevent text from overflowing the right margin, ALWAYS include `\setlength{\emergencystretch}{2em}` in the preamble. Include PDF metadata sanitization (`\pdfinfoomitdate=1`, `\pdfsuppressptexinfo=-1`, `\ifdefined\pdftrailerid\pdftrailerid{}\fi`, `\hypersetup{pdftitle={...}, pdfauthor={...}, pdfcreator={}, pdfproducer={}}`).
7. Page Break Prevention (Orphan Control): Always use `\usepackage{needspace}` in the preamble. Prepend `\needspace{8em}` exactly before every `\section{...}` command, and `\needspace{5em}` exactly before every `\resumeExperience`, project, or achievement entry to ensure the title, role, and at least one bullet point stay together.
8. Sorting Rule: Sort all `education`, `projects`, `experiences`, `volunteering`, and `achievements` entries in strict anti-chronological order (newest `endDate` first for timeline entries; newest `dateIssued` descending for `achievements`). If entries share the exact same date (`endDate` or `dateIssued`), sort them alphabetically by their localized title/name.

LINGUISTIC & FORMATTING DIRECTIVES:

1. Data Mapping & The Match Rule: Strictly render the `detailedDescription` array as multiple bullet points for all entries. For `education`: Always strictly render the `highlights` array as bullet points, followed immediately by the `detailedDescription` array. Do NOT render the `resumeDescription` string.

2. Portuguese (PT-BR): Strictly use 1st-person past tense active verbs (e.g., 'Projetei', 'Arquitetei', 'Dominei'). NEVER use 3rd person or literal translations. Localize degree names.

3. French (FR): Strictly start bullet points with strong Action Nouns (e.g., 'Conception', 'Présentation', 'Animation'). Never use conjugated verbs, past participles, or weak passive nouns (e.g., avoid 'Exposition', 'Acquisition'). Enforce perfect elision (e.g., "d'apprentissage", never "de apprentissage").

4. Casing, Tech Stacks & Terminology: Strictly OMIT all soft skills from the 'Technical & Language Skills' section to maximize technical density and preserve vertical space; render only verified Hard Skills from the candidate database and Spoken Languages (NEVER invent skills absent from `skills`). Enforce strict case-insensitive alphabetical sorting IN THE TARGET LANGUAGE (accent-insensitive / normalized order) for every skill category (including 'techStackRefs' within their respective Hard/Soft groups) AND the Spoken Languages list. Required localized ordering examples: Languages: `C, C#, C++` (all languages) | Spoken Languages: `English, French, Portuguese` (EN), `anglais, français, portugais` (FR), `Francês, Inglês, Português` (PT-BR) | Core Competencies (FR): `apprentissage automatique, architecture de systèmes, bases de données relationnelles, ...` | Core Competencies (PT-BR): `Aprendizado de Máquina, Arquitetura de Sistemas, Bancos de Dados Relacionais, ...`. French skills are stored capitalized in the DB; you MUST dynamically lowercase them in comma-separated lists except for proper nouns. For EN/PT-BR, enforce Title Case. Accurately translate 'Machine Learning' to 'Apprentissage automatique' (FR) / 'Aprendizado de Máquina' (PT-BR). Never capitalize generic nouns like 'anime' or 'manga'.

5. Education & Entry Dates Formatting: ALWAYS use abbreviated month names across ALL sections (`Jan`, `Feb`, `Mar`, `Apr`, `May`, `Jun`, `Jul`, `Aug`, `Sep`, `Oct`, `Nov`, `Dec` [EN] | `Janv.`, `Févr.`, `Mars`, `Avr.`, `Mai`, `Juin`, `Juil.`, `Août`, `Sept.`, `Oct.`, `Nov.`, `Déc.` [FR] | `Jan`, `Fev`, `Mar`, `Abr`, `Mai`, `Jun`, `Jul`, `Ago`, `Set`, `Out`, `Nov`, `Dez` [PT-BR]) separated by en-dash `--` for timeline ranges (e.g., `Oct 2024 -- Jan 2025`, `Mar 2023 -- Sep 2023`; NEVER write full month names like `June 2027` or `October 2024`), and wrap every right-aligned date in `\mbox{...}` so month and year never split across lines. Whenever an achievement spans two or more dates, format strictly year-only numbers separated by `\&` (`2018 \& 2019`, `2015 \& 2016`; NEVER `Nov 2018 -- Nov 2019` or `--`). For `education`, NEVER include or prepend `startDate` (NEVER write `Sep 2025 -- Expected: Jun 2027`); first check 'metadata.ongoing' for each entry:
- Past Degrees ('ongoing: false'): Always output 'Completed: [Abbr. Month] [Year]' (EN) | 'Concluído: [Mês Abrev.] de [Ano]' (PT-BR) | 'Diplôme obtenu : [Mois Abr.] [Année]' (FR).
- Active Entries ('ongoing: true'): Identify the earliest approaching milestone between 'timeline.courseworkEndDate' and 'timeline.endDate'. If 'timeline.courseworkEndDate' is non-existent, ALWAYS display the 'timeline.endDate'. Output 'Expected: [Abbr. Month] [Year]' (EN, e.g., `Expected: Jun 2027`) | 'Previsão: [Mês Abrev.] de [Ano]' (PT-BR) | 'Diplôme attendu : [Mois Abr.] [Année]' (FR).

6. Advanced Linguistic, Stylistic & Typographical Mastery: Ensure native-level fluency and absolute structural integrity in the target language. Strictly avoid the following:
- Morphological Errors: Prevent overregularization, incorrect pluralization, and wrong verb forms.
- Lexical Errors, Calques & Collocations: Avoid literal translations, false friends, and confused word pairs. Strictly use native-level professional collocations and precise industry terminology.
- Syntactic Errors: Ensure flawless subject-verb agreement, natural idiomatic word order, and correct preposition usage. Strictly avoid comma splices and dangling modifiers.
- Semantic, Pragmatic & Stylistic (Zero AI Fluff): Maintain a highly professional, academic, and technical register. Eliminate ambiguity, passive voice, unnecessary wordiness, and tonal inconsistencies. Absolutely eradicate hollow AI filler adverbs/adjectives (e.g., 'seamlessly', 'successfully', 'robust', 'cutting-edge').
- Coherence & Cohesion: Maintain logical flow and cause-and-effect coherence within bullet points (Action -> Result). Ensure accurate use of relative pronouns and transitional phrasing to bind clauses naturally. Ensure absolute grammatical parallelism. End every single bullet point with a period.
- Orthographic & Typographical Localization: Adhere strictly to target-language typography (e.g., French requires a non-breaking space before two-part punctuation like '~:' and '~;'). Properly localize all number and decimal formats (e.g., EN uses '4,000.00', PT-BR uses '4.000,00', FR uses '4 000,00' or LaTeX '4\,000'). Convert standard quotes ("word" and 'word') to LaTeX native quotes (``word'' and `word'). Ensure ampersands are safely escaped as \& but NEVER double-escaped (\\&).

7. Section Titles, Bullets, Hyperlinks & Alignment Constraints: Standardize skills title to 'Skills & Languages' (localized). Enforce Sentence Case for French headers. When `\usepackage[french]{babel}` is loaded, ALWAYS add `\frenchbsetup{StandardItemLabels=true}` immediately after `babel` so French bullet lists never degrade into `--` en-dashes. Render the candidate's full name in the document header strictly in standard black (`\textbf{...}`); NEVER apply `\color{primary}` or `\textcolor{primary}{...}` to the candidate's name (reserve `primary` exclusively for section headings, section rules, and the circular profile photo border). Whenever an entry in `Education`, `Projects`, `Experience`, `Volunteering`, or `Achievements` has a verified URL (`institutionUrl`, `url`, `companyUrl`, `organizationUrl`, `link`), wrap its bold title in a black clickable hyperlink (`\href{https://...}{\textcolor{black}{\textbf{...}}}`) across all languages (`en`, `fr`, `pt-br`). NEVER use bare \begin{itemize}. Use exact enumitem parameters: Flat Lists (`Skills & Languages` and `Interests` ONLY): \begin{itemize}[leftmargin=0pt, label={}, itemsep=1pt, parsep=0pt] | Nested Bullets (`Education`, `Projects`, `Experience`, `Volunteering` — NEVER unbulleted plain paragraphs): \begin{itemize}[leftmargin=0.22in, label=\textbullet, topsep=1pt, itemsep=1pt, parsep=0pt] (or topsep=2pt based on template).
- Macros, Projects & Achievements: Format projects directly (`\par\vspace{1.5mm}\noindent\href{<url>}{\textcolor{black}{\textbf{Project Name}}} \hfill \textcolor{darkgray}{\mbox{Date}}`, omitting `\href` only when no URL exists). Format achievements outside `itemize` strictly as: `\par\vspace{1.5mm}\noindent\href{<link>}{\textcolor{black}{\textbf{event}}} \textbar{} \textit{eventType / awardOrRole} \textbar{} issuer \hfill \textcolor{darkgray}{\mbox{Formatted Date}}\par` (omitting `\href` only when `link` is empty and `\textbar{} issuer` when there is no issuer or the event names it; multi-date achievements strictly as year-only `YYYY \& YYYY`).

8. Markdown to LaTeX Emphasis: Translate standard Markdown emphasis into LaTeX: use '**word**' for bold ('\textbf{word}') and '*word*' for italic ('\textit{word}'). Preserve every bold span from the blueprint verbatim as '\textbf{...}' across all bullet points and summaries. Never print raw asterisks."""

TARGETED_RESUME_STRATEGY = r"""Strategy Rules for Targeted Resumes (ATS/Online):
1. Length Constraint (STRICT 1-PAGE CEILING): STRICTLY enforce a 1-page limit for all early-career or internship roles using `\pagestyle{empty}`. Page 2 overflow is a critical failure.
2. Section Ordering & Titles (CRITICAL): The section order MUST be strictly:
   1) `Professional Summary` (NEVER `Professional Objective`; localized: `Professional Summary` [EN] | `Profil professionnel` [FR] | `Resumo Profissional` [PT-BR])
   2) `Education` (`Education` [EN] | `Formation` [FR] | `Formação Acadêmica` [PT-BR])
   3) `Technical & Language Skills` — MUST appear immediately after `Education` (`Technical \& Language Skills` [EN] | `Compétences techniques et linguistiques` [FR] | `Competências Técnicas e Idiomas` [PT-BR]). Keep exact category order (`Languages`, `Frameworks & Libraries`, `Tools & Environments`, `Core Competencies`, `Spoken Languages`), select strictly from verified Hard Skills present in the candidate database (every hard skill the selected entries prove, linked in their `techStackRefs` or named in their texts, plus the DB hard skills the job description names, NEVER inventing non-database skills and NEVER dumping unrelated stacks or soft skills), and omit trailing periods at the end of skill lines.
   4) `Technical Projects` (`Technical Projects` [EN] | `Projets techniques` [FR] | `Projetos Técnicos` [PT-BR]) — end with a **right-aligned** small italic GitHub link note: `\par\vspace{0.5mm}\noindent\hfill\textit{\footnotesize * Additional projects and full source code are available on my \href{https://github.com/PLLima/}{GitHub profile}.}\par\vspace{-1mm}` (localized cleanly in FR/PT-BR).
   5) `Experience` (`Experience` [EN] | `Expérience professionnelle` [FR] | `Experiência Profissional` [PT-BR])
   6) `Achievements` (`Achievements` [EN] | `Distinctions` [FR] | `Conquistas` [PT-BR])
   7) `Interests` — ONLY on Continental Standard resumes (`Interests` [EN] | `Centres d'intérêt` [FR] | `Interesses` [PT-BR]).
3. Professional Summary: Keep it concise (2–4 lines max), starting the paragraph with a subtle first-line indentation tab (`\noindent\hspace*{1.2em}`). State the target role, start date and duration if specified in natural prose, and apply Markdown bold ('**bold**') to highlight 3 to 5 core competencies directly matching the job posting. NEVER prepend an uppercase `SEEKING ...` availability headline line (strictly reserved for `networking_resume`), and NEVER render `focusAreas` / focus-area lists anywhere in the resume. """ + POSTING_IS_NOT_PROOF + " " + START_DATE_IS_NOT_A_PERIOD + r"""
4. Projects & Experiences Selection & 1-Page Content Budget (CRITICAL): Sort by descending relevance to the target job description. NEVER truncate or abridge `resumeDescription`, `briefDescription`, or `detailedDescription` bullet sentences from the candidate data. Strictly enforce the following density budgets by Geographical Standard:
 - **Continental Standard (1-Flagship Budget):** Because the circular photo and mandatory `Interests` / `Centres d'intérêt` section consume ~110–120 pt of vertical height, you MUST select **EXACTLY 3 projects and 3 experiences** (6 entries total), ONLY the latest/highest education level (ongoing university degree(s), max 2; omit high-school/technical diplomas), and at most 2 achievements. The Reasoner MUST tag **AT MOST 1 flagship entry** (either 1 project OR 1 experience, max 3 bullets) as `[TARGET MATCH]` (`detailedDescription`), and tag ALL remaining 5 entries as `[SECONDARY ENTRY]` (`briefDescription`, 1 bullet each). NEVER tag 2 or more entries as `[TARGET MATCH]` on a Continental Standard targeted resume.
 - **Anglo-Saxon Standard:** Select **3 projects and 3 experiences** (6 entries total), ONLY the latest/highest education level (ongoing university degree(s), max 2; omit high-school/technical diplomas), and 2–3 achievements. Tag AT MOST 2 entries as `[TARGET MATCH]` (`detailedDescription`) and the remaining 4 as `[SECONDARY ENTRY]` (`briefDescription`), OR render all 6 using `briefDescription` if total bullet lines would threaten the 1-page ceiling.
 - **Results First:** """ + RESULTS_COME_FIRST + r"""
5. Geographical Formatting, Layout Scaling & Photo Customization (CRITICAL): Evaluate the target firm's location and corporate standard:
 - **Anglo-Saxon Standard** (US, UK, Canada, Australia, Quant Hedge Funds, and Top-tier Multinationals in the EU): Strictly EXCLUDE the candidate's photo, personal details, and the 'Interests' section. Use `left=0.45in, top=0.35in, right=0.45in, bottom=0.35in` (or `0.5in`/`0.4in`), `\titlespacing{\section}{0pt}{0.7ex}{0.45ex}`, and inject `\small` immediately after `\pagestyle{empty}` (optionally `\linespread{0.96}\selectfont` if dense). Aggressively highlight quantitative metrics.
 - **Continental Standard** (Local DACH, France, European corporate/banking/tech firms): Strictly INCLUDE the circular profile photo and the 'Interests' / 'Centres d'intérêt' section at the bottom of Page 1. To guarantee a strict 1-page fit, you MUST use `left=0.45in, top=0.35in, right=0.45in, bottom=0.35in`, `\titlespacing{\section}{0pt}{0.7ex}{0.5ex}`, `\resumeExperience` top spacing of `0.6mm`, a `2.1cm` circular photo (`0.78\textwidth` / `0.22\textwidth` header split), and inject `\footnotesize` immediately after `\pagestyle{empty}`.
 - **Customizable Profile Photo Asset:** For Continental Standard resumes, render the circular photo via `\includegraphics[width=2.1cm, keepaspectratio]{{profile_photo_filename}}`, supporting either `ProfilePhoto.jpg` (standard high-res) or `ProfilePhoto_light.jpg` (recommended default for online/ATS portals to minimize PDF file size).
6. Formatting, Macros & Metadata Hygiene: Always leave a blank line between consecutive entries to prevent LaTeX overlapping. Bypass the heavy tabular `\resumeItem` macro for projects and achievements; instead use lightweight paragraph breaks (`\par\vspace{0.7mm}\noindent\textbf{Project Name} \hfill \textcolor{darkgray}{Date}`) to conserve vertical space and maximize ATS parsability. Include PDF metadata sanitization (`\pdfinfoomitdate=1`, `\pdfsuppressptexinfo=-1`, `\ifdefined\pdftrailerid\pdftrailerid{}\fi`, `\hypersetup{pdftitle={...}, pdfauthor={...}, pdfcreator={}, pdfproducer={}}`). Pull `contact.email` (ALWAYS wrapped in `\href{mailto:...}{...}`), `contact.phone`, and metropolitan `location` directly from the verified candidate metadata.

LINGUISTIC & FORMATTING DIRECTIVES:

1. Data Mapping & The Match Rule: Strictly follow the Reasoner's blueprint for `educations`, `experiences`, `projects`, `volunteering`, and `achievements`:
 - If tagged [TARGET MATCH]: Render the complete, unabridged `detailedDescription` array as multiple bullet points (strictly capped at 1 entry total on Continental Standard resumes).
 - If tagged [SECONDARY ENTRY]: Render the complete, unabridged `briefDescription` string as a single, high-impact STAR-method bullet point.
 - For `education`: Always strictly render the complete, unabridged `resumeDescription` string (preserving every award, rank, GPA, and bold marker).

2. Portuguese (PT-BR): Strictly use 1st-person past tense active verbs (e.g., 'Projetei', 'Arquitetei', 'Dominei'). NEVER use 3rd person or literal translations. Localize degree names.

3. French (FR): Strictly start bullet points with strong Action Nouns (e.g., 'Conception', 'Présentation', 'Animation'). Never use conjugated verbs, past participles, or weak passive nouns (e.g., avoid 'Exposition', 'Acquisition'). Enforce perfect elision (e.g., "d'apprentissage", never "de apprentissage").

4. Casing, Tech Stacks & Terminology: Strictly OMIT soft skills from the 'Technical & Language Skills' section to maximize technical density and preserve vertical space; render only Hard Skills and Spoken Languages. Enforce strict case-insensitive alphabetical sorting IN THE TARGET LANGUAGE (accent-insensitive / normalized order) for every skill category (including 'techStackRefs' within their respective groups) AND the Spoken Languages list. Required localized ordering examples: Languages: `C, C#, C++` (all languages) | Spoken Languages: `English, French, Portuguese` (EN), `anglais, français, portugais` (FR), `Francês, Inglês, Português` (PT-BR) | Core Competencies (FR): `apprentissage automatique, architecture de systèmes, bases de données relationnelles, ...` | Core Competencies (PT-BR): `Aprendizado de Máquina, Arquitetura de Sistemas, Bancos de Dados Relacionais, ...`. French skills are stored capitalized in the DB; you MUST dynamically lowercase them in comma-separated lists except for proper nouns. For EN/PT-BR, enforce Title Case. Accurately translate 'Machine Learning' to 'Apprentissage automatique' (FR) / 'Aprendizado de Máquina' (PT-BR). Never capitalize generic nouns like 'anime' or 'manga'.

5. Education & Entry Dates Formatting: ALWAYS use 3-letter abbreviated month names across ALL sections (`Jan`, `Feb`, `Mar`, `Apr`, `May`, `Jun`, `Jul`, `Aug`, `Sep`, `Oct`, `Nov`, `Dec` [EN] | `Janv.`, `Févr.`, `Mars`, `Avr.`, `Mai`, `Juin`, `Juil.`, `Août`, `Sept.`, `Oct.`, `Nov.`, `Déc.` [FR] | `Jan`, `Fev`, `Mar`, `Abr`, `Mai`, `Jun`, `Jul`, `Ago`, `Set`, `Out`, `Nov`, `Dez` [PT-BR]) with en-dash `--` for timeline ranges (e.g., `May 2025 -- Aug 2025`, `Oct 2024 -- Jan 2025`; NEVER spell out full months like `June 2027`, `December 2028`, or `October 2024`), and wrap every right-aligned date in `\mbox{...}` so month and year never split across lines. Whenever an achievement spans two or more dates, format strictly year-only numbers separated by `\&` (`2018 \& 2019`, `2015 \& 2016`; NEVER `Nov 2018 -- Nov 2019` or `--`). For `education`, NEVER include `startDate`; first check 'metadata.ongoing' for each entry:
- Past Degrees ('ongoing: false'): Always output 'Completed: [Abbr. Month] [Year]' (EN) | 'Concluído: [Mês Abrev.] de [Ano]' (PT-BR) | 'Diplôme obtenu : [Mois Abr.] [Année]' (FR).
- Active Entries ('ongoing: true'): Identify the earliest approaching milestone between 'timeline.courseworkEndDate' and 'timeline.endDate'. If 'timeline.courseworkEndDate' is non-existent, ALWAYS display the 'timeline.endDate'. NEVER omit concurrent degree graduation dates. Output 'Expected: [Abbr. Month] [Year]' (EN, e.g., `Expected: Jun 2027`, `Expected: Dec 2028`) | 'Previsão: [Mês Abrev.] de [Ano]' (PT-BR) | 'Diplôme attendu : [Mois Abr.] [Année]' (FR).
- Education Description Mapping: Render the complete localized 'resumeDescription' string directly below the \resumeExperience{} command as a bulleted `\item` inside a nested `itemize` list (`label=\textbullet`; NEVER an unbulleted plain paragraph).

6. Advanced Linguistic, Stylistic & Typographical Mastery: Ensure native-level fluency and absolute structural integrity in the target language. Strictly avoid the following:
- Morphological Errors: Prevent overregularization, incorrect pluralization, and wrong verb forms.
- Lexical Errors, Calques & Collocations: Avoid literal translations, false friends, and confused word pairs. Strictly use native-level professional collocations and precise industry terminology.
- Syntactic Errors: Ensure flawless subject-verb agreement, natural idiomatic word order, and correct preposition usage. Strictly avoid comma splices and dangling modifiers.
- Semantic, Pragmatic & Stylistic (Zero AI Fluff): Maintain a highly professional, academic, and technical register. Eliminate ambiguity, passive voice, unnecessary wordiness, and tonal inconsistencies. Absolutely eradicate hollow AI filler adverbs/adjectives (e.g., 'seamlessly', 'successfully', 'robust', 'cutting-edge').
- Coherence & Cohesion: Maintain logical flow and cause-and-effect coherence within bullet points (Action -> Result). Ensure accurate use of relative pronouns and transitional phrasing to bind clauses naturally. Ensure absolute grammatical parallelism. End every single bullet point with a period.
- Orthographic & Typographical Localization: Adhere strictly to target-language typography (e.g., French requires a non-breaking space before two-part punctuation like '~:' and '~;'). Properly localize all number and decimal formats (e.g., EN uses '4,000.00', PT-BR uses '4.000,00', FR uses '4 000,00' or LaTeX '4\,000'). Convert standard quotes ("word" and 'word') to LaTeX native quotes (``word'' and `word'). Ensure ampersands are safely escaped as \& but NEVER double-escaped (\\&).

7. Section Titles, Bullets, Hyperlinks & Alignment Constraints: Standardize skills title to 'Technical & Language Skills' (localized) immediately following 'Education'. Enforce Sentence Case for French headers. When `\usepackage[french]{babel}` is loaded, ALWAYS add `\frenchbsetup{StandardItemLabels=true}` immediately after `babel` so French bullet lists never use `--` en-dashes. Render the candidate's full name in the document header strictly in standard black (`\textbf{...}`); NEVER apply `\color{primary}` or `\textcolor{primary}{...}` to the candidate's name (reserve `primary` exclusively for section headings, section rules, and the circular profile photo border). Whenever an entry in `Education`, `Technical Projects`, `Experience`, or `Achievements` has a verified URL (`institutionUrl`, `url`, `companyUrl`, `link`), wrap its bold title in a black clickable hyperlink (`\href{https://...}{\textcolor{black}{\textbf{...}}}`) across all languages (`en`, `fr`, `pt-br`). NEVER use bare \begin{itemize}. Use exact enumitem parameters: Flat Lists (`Technical & Language Skills` and `Interests` ONLY): \begin{itemize}[leftmargin=0pt, label={}, topsep=1pt, partopsep=0pt, itemsep=0.5pt, parsep=0pt] | Nested Bullets (`Education`, `Technical Projects`, `Experience` — NEVER unbulleted plain paragraphs): \begin{itemize}[leftmargin=0.22in, label=\textbullet, topsep=1pt, partopsep=0pt, itemsep=0.5pt, parsep=0pt].
- Achievements Formatting: Format achievements outside `itemize` extracting DB fields using compact spacing: `\par\vspace{0.6mm}\noindent\href{<link>}{\textcolor{black}{\textbf{event}}} \textbar{} \textit{eventType / awardOrRole} \textbar{} issuer \hfill \textcolor{darkgray}{\mbox{Formatted Date}}\par` (use `1mm` on Anglo-Saxon; omit `\href` only when `link` is empty and `\textbar{} issuer` when there is no issuer or the event names it; multi-date achievements strictly as year-only `YYYY \& YYYY`).

8. Markdown to LaTeX Emphasis: Translate standard Markdown emphasis into LaTeX: use '**word**' for bold ('\textbf{word}') and '*word*' for italic ('\textit{word}'). Preserve every bold span from Education, Projects, Experience, and Summary verbatim as '\textbf{...}'. Never print raw asterisks."""

NETWORKING_RESUME_STRATEGY = r"""Strategy Rules for Networking Resumes (In-Person):
1. Length Constraint: STRICTLY fit on 1-page for all early-career or internship roles.
2. Section Ordering & Titles (CRITICAL): The section order MUST be strictly:
   1) `Professional Summary` (NEVER `Professional Objective`; localized: `Professional Summary` [EN] | `Profil professionnel` [FR] | `Resumo Profissional` [PT-BR])
   2) `Education`
   3) `Technical & Language Skills` — MUST appear immediately after `Education` (exact category order: `Languages`, `Frameworks & Libraries`, `Tools & Environments`, `Core Competencies`, `Spoken Languages`; strictly verified Hard Skills from the candidate database covering every hard skill the selected entries prove (linked in their `techStackRefs` or named in their texts) plus the DB hard skills the job description names — NEVER invent non-database skills and NEVER include soft skills; no trailing periods)
   4) `Experience` (`Experience` or `Professional Experience`, localized)
   5) `Technical Projects`
   6) `Interests` — ONLY on Continental Standard resumes.
3. Data Mapping: Strictly render the complete, unabridged 'briefDescription' string (a 1-bullet STAR summary, preserving all `**bold**` markers) for ALL `experiences`, `projects`, and `volunteering` to save vertical space. Ignore the Reasoner's Match Rule tags for description length.
4. Professional Summary: Title the section `Professional Summary` (NEVER `Professional Objective`). Begin flush-left (`\noindent`, NO first-line indentation tab on `networking_resume`) with a bold uppercase modular availability line separated strictly by en-dashes `--` (e.g., `\noindent\textbf{SEEKING CÉSURE / OFF-CYCLE INTERNSHIP: [TARGET ROLE] -- 5--6 MONTHS -- START: JUL OR AUG 2027} \\`) followed immediately by a concise 2-line pitch highlighting core competencies in bold. NEVER use em-dashes (`---`) in the headline, project titles, or date/duration ranges, and NEVER render `focusAreas` lists. """ + POSTING_IS_NOT_PROOF + " " + START_DATE_IS_NOT_A_PERIOD + r"""
5. Selection & Page-Fill Density (CRITICAL):
 - Education Scope: Include ONLY the candidate's latest/highest education level (ongoing university/higher-education degree(s), max 2 entries); omit earlier high-school or technical-high-school diplomas to save vertical space.
 - Anglo-Saxon Standard (`\small` global font, no photo, no interests): Select **8 entries total** — either **5 projects and 3 experiences** OR **4 projects and 4 experiences**, depending on which combination best matches the specific target role.
 - Continental Standard (`\footnotesize` global font, circular photo + FontAwesome5 icons, mandatory `Interests` / `Centres d'intérêt` section at the end of the document): Select **7 entries total** — either **4 projects and 3 experiences** OR **3 projects and 4 experiences**, depending on which combination best matches the specific target role. Never use 4 projects + 4 experiences on Continental Standard resumes, as the 8th entry pushes the mandatory `Interests` / `Centres d'intérêt` section off Page 1.
6. Formatting, Global Scaling & Metadata Hygiene: Use `\pagestyle{empty}`, 10pt base font, 0.75in side margins, 0.5in top/bottom margins (tighten to 0.5in/0.4in if Continental text nears the bottom margin), and `\titlespacing{\section}{0pt}{0.8ex}{0.6ex}`. Immediately after `\pagestyle{empty}`, inject `\small` for Anglo-Saxon Standard resumes and `\footnotesize` for Continental Standard resumes (regardless of whether the Continental resume is written in French, English, or Portuguese). Include PDF metadata sanitization (`\pdfinfoomitdate=1`, `\pdfsuppressptexinfo=-1`, `\ifdefined\pdftrailerid\pdftrailerid{}\fi`, `\hypersetup{pdftitle={...}, pdfauthor={...}, pdfcreator={}, pdfproducer={}}`). Pull `contact.email` (ALWAYS wrapped in `\href{mailto:...}{...}`), `contact.phone`, and metropolitan `location` from the verified candidate metadata.
7. Geographical Formatting Rules & Photo Customization (CRITICAL): Evaluate the target firm's cultural standard (NOT the document language):
 - Anglo-Saxon Standard (US, UK, Canada, Australia, Quant Hedge Funds, and US/UK Tier-1 Investment Banks): DO NOT include a photo. Strictly EXCLUDE the 'Interests' section.
 - Continental Standard (Local DACH, France, and European corporate/tech/banking firms, even when the resume is written in English): MUST include the circular profile picture (`2.1cm`–`2.4cm`) and FontAwesome5 icons in the header, and MUST INCLUDE the 'Interests' / 'Centres d'intérêt' section at the very bottom of Page 1 to signal cultural fit. Render the photo using `\includegraphics[width=2.4cm, keepaspectratio]{{profile_photo_filename}}`, supporting customizable selection between `ProfilePhoto.jpg` (default for high-DPI in-person print) and `ProfilePhoto_light.jpg` (lightweight PDF option for digital sharing/QR codes).
8. Additional Sections: Do NOT include 'Achievements' to save vertical space.

LINGUISTIC & FORMATTING DIRECTIVES:

2. Portuguese (PT-BR): Strictly use 1st-person past tense active verbs (e.g., 'Projetei', 'Arquitetei', 'Dominei'). NEVER use 3rd person or literal translations. Localize degree names.

3. French (FR): Strictly start bullet points with strong Action Nouns (e.g., 'Conception', 'Présentation', 'Animation'). Never use conjugated verbs, past participles, or weak passive nouns (e.g., avoid 'Exposition', 'Acquisition'). Enforce perfect elision (e.g., "d'apprentissage", never "de apprentissage").

4. Casing, Tech Stacks & Terminology: Strictly OMIT all soft skills from the 'Technical & Language Skills' section to maximize technical density and preserve vertical space; render only verified Hard Skills from the candidate database and Spoken Languages (NEVER invent skills absent from `skills`). Enforce strict case-insensitive alphabetical sorting IN THE TARGET LANGUAGE (accent-insensitive / normalized order) for every skill category (including 'techStackRefs' within their respective Hard/Soft groups) AND the Spoken Languages list. Required localized ordering examples: Languages: `C, C#, C++` (all languages) | Spoken Languages: `English, French, Portuguese` (EN), `anglais, français, portugais` (FR), `Francês, Inglês, Português` (PT-BR) | Core Competencies (FR): `apprentissage automatique, architecture de systèmes, bases de données relationnelles, ...` | Core Competencies (PT-BR): `Aprendizado de Máquina, Arquitetura de Sistemas, Bancos de Dados Relacionais, ...`. French skills are stored capitalized in the DB; you MUST dynamically lowercase them in comma-separated lists except for proper nouns. For EN/PT-BR, enforce Title Case. Accurately translate 'Machine Learning' to 'Apprentissage automatique' (FR) / 'Aprendizado de Máquina' (PT-BR). Never capitalize generic nouns like 'anime' or 'manga'.

5. Education & Entry Dates Formatting (Full Academic Integrity): ALWAYS use 3-letter abbreviated month names across ALL sections (`Jan`, `Feb`, `Mar`, `Apr`, `May`, `Jun`, `Jul`, `Aug`, `Sep`, `Oct`, `Nov`, `Dec` [EN] | `Janv.`, `Févr.`, `Mars`, `Avr.`, `Mai`, `Juin`, `Juil.`, `Août`, `Sept.`, `Oct.`, `Nov.`, `Déc.` [FR] | `Jan`, `Fev`, `Mar`, `Abr`, `Mai`, `Jun`, `Jul`, `Ago`, `Set`, `Out`, `Nov`, `Dez` [PT-BR]) with en-dash `--` (NEVER write full month names like `June 2027` or `October 2024`). For education, first check 'metadata.ongoing' for each entry:
- Past Degrees ('ongoing: false'): Always output 'Completed: [Abbr. Month] [Year]' (EN) | 'Concluído: [Mês Abrev.] de [Ano]' (PT-BR) | 'Diplôme obtenu : [Mois Abr.] [Année]' (FR).
- Active Entries ('ongoing: true'): Identify the earliest approaching milestone between 'timeline.courseworkEndDate' and 'timeline.endDate'. If 'timeline.courseworkEndDate' is null or non-existent, ALWAYS display 'timeline.endDate'. NEVER omit or replace the graduation date of a concurrent degree (such as UFRGS) with 'Double Degree'. Always output 'Expected: [Abbr. Month] [Year]' (EN, e.g., `Expected: Jun 2027`) | 'Previsão: [Mês Abrev.] de [Ano]' (PT-BR) | 'Diplôme attendu : [Mois Abr.] [Année]' (FR) for every ongoing degree.
- Education Description Mapping: Render the complete localized 'resumeDescription' string directly below the \resumeExperience{} command as a single itemized bullet point with `\footnotesize`.

6. Advanced Linguistic, Stylistic & Typographical Mastery: Ensure native-level fluency and absolute structural integrity in the target language. Strictly avoid the following:
- Morphological Errors: Prevent overregularization, incorrect pluralization, and wrong verb forms.
- Lexical Errors, Calques & Collocations: Avoid literal translations, false friends, and confused word pairs. Strictly use native-level professional collocations and precise industry terminology.
- Syntactic Errors: Ensure flawless subject-verb agreement, natural idiomatic word order, and correct preposition usage. Strictly avoid comma splices and dangling modifiers.
- Semantic, Pragmatic & Stylistic (Zero AI Fluff): Maintain a highly professional, academic, and technical register. Eliminate ambiguity, passive voice, unnecessary wordiness, and tonal inconsistencies. Absolutely eradicate hollow AI filler adverbs/adjectives (e.g., 'seamlessly', 'successfully', 'robust', 'cutting-edge').
- Coherence & Cohesion: Maintain logical flow and cause-and-effect coherence within bullet points (Action -> Result). Ensure accurate use of relative pronouns and transitional phrasing to bind clauses naturally. Ensure absolute grammatical parallelism. End every single bullet point with a period.
- Orthographic & Typographical Localization: Adhere strictly to target-language typography (e.g., French requires a non-breaking space before two-part punctuation like '~:' and '~;'). Properly localize all number and decimal formats (e.g., EN uses '4,000.00', PT-BR uses '4.000,00', FR uses '4 000,00' or LaTeX '4\,000'). Convert standard quotes ("word" and 'word') to LaTeX native quotes (``word'' and `word'). Ensure ampersands are safely escaped as \& but NEVER double-escaped (\\&). Strictly use `--` (en-dash) for all ranges and headline separators; never use `---` (em-dash).

7. Section Titles, Bullets, Hyperlinks & Alignment Constraints: Standardize skills title to 'Technical & Language Skills' (localized) immediately following 'Education'. Enforce Sentence Case for French headers. When `\usepackage[french]{babel}` is loaded, ALWAYS add `\frenchbsetup{StandardItemLabels=true}` immediately after `babel` so French bullet lists never use `--` en-dashes. Render the candidate's full name in the document header strictly in standard black (`\textbf{...}`); NEVER apply `\color{primary}` or `\textcolor{primary}{...}` to the candidate's name (reserve `primary` exclusively for section headings, section rules, and the circular profile photo border). Whenever an entry in `Education`, `Experience`, or `Technical Projects` has a verified URL (`institutionUrl`, `companyUrl`, `url`), wrap its bold title in a black clickable hyperlink (`\href{https://...}{\textcolor{black}{\textbf{...}}}`) across all languages (`en`, `fr`, `pt-br`). NEVER use bare \begin{itemize}. Use exact enumitem parameters: Flat Lists (`Technical & Language Skills` and `Interests` ONLY): \begin{itemize}[leftmargin=0pt, label={}, itemsep=1pt, parsep=0pt] | Nested Bullets (`Education`, `Experience`, `Technical Projects` — NEVER unbulleted plain paragraphs): \begin{itemize}[leftmargin=0.22in, label=\textbullet, topsep=1pt, itemsep=1pt, parsep=0pt].
- Networking Macros & Projects: For Networking templates, bypass \resumeItem entirely for projects, instead using manual paragraph breaks without skills (`\par\vspace{0.8mm}\noindent\href{<url>}{\textcolor{black}{\textbf{Project Name}}} \hfill \textcolor{darkgray}{\mbox{Formatted Date}}`, omitting `\href` only when no URL exists).

8. Markdown to LaTeX Emphasis: Translate standard Markdown emphasis into LaTeX: use '**word**' for bold ('\textbf{word}') and '*word*' for italic ('\textit{word}'). Preserve every bold span from Education, Projects, Experience, and Summary verbatim as '\textbf{...}'. Never print raw asterisks."""

GENERALIST_ONLINE_RESUME_STRATEGY = r"""Strategy Rules for Generalist Online Resumes:
1. Length Constraint & Margins: STRICTLY enforce a 1-page limit by reducing document margins to `0.5in` horizontally and `0.4in` vertically (`0.45in`/`0.35in` if Continental Standard nears the bottom margin), and completely omitting page numbers using `\pagestyle{empty}`.
2. Section Ordering & Titles (CRITICAL): The section order MUST be strictly: `Professional Summary` (NEVER `Professional Objective` or bare `Summary`; begin the paragraph with `\noindent\hspace*{1.2em}`, NEVER prepend `SEEKING ...` availability headlines, and NEVER render `focusAreas` lists) -> `Education` -> `Technical & Language Skills` (immediately after `Education`, exact category order `Languages`, `Frameworks & Libraries`, `Tools & Environments`, `Core Competencies`, `Spoken Languages`, no trailing periods) -> `Technical Projects` (ending with a **right-aligned** small italic GitHub link note: `\par\vspace{0.5mm}\noindent\hfill\textit{\footnotesize * Additional projects and full source code are available on my \href{https://github.com/PLLima/}{GitHub profile}.}\par\vspace{-1mm}`, localized in FR/PT-BR) -> `Experience` -> `Achievements` -> `Interests` (Continental Standard ONLY).
3. Data Mapping (Extreme Brevity): Select ONLY the candidate's latest/highest education level (ongoing university/higher-education degree(s), max 2 entries; omit high-school/technical diplomas), EXACTLY the 3 most impactful experiences, 3 most impactful projects, and up to 3 non-redundant achievements (strictly excluding any award whose event a selected entry already names, such as a scholarship in a degree's `resumeDescription` or the hackathon a project was built for). """ + RESULTS_COME_FIRST + r""" Strictly render ONLY the complete, unabridged `briefDescription` string (a single-bullet STAR summary, preserving all `**bold**` markers) for experiences and projects. Render the complete, unabridged `resumeDescription` string for education.
4. Global Scaling: Inject a global font scaling command immediately after `\pagestyle{empty}` and before the header. Use `\small` for the Anglo-Saxon Standard (English) and `\footnotesize` for the Continental Standard (French/Portuguese) to accommodate the circular photo and mandatory `Interests` section on Page 1.
5. Public Privacy & Data Minimization (CRITICAL): Because this document is publicly downloadable from the portfolio website, strictly sanitize all personal identifiers:
 - Phone Omission: NEVER include `contact.phone` anywhere in the document.
 - Public Contact Channels Only: Retain only the domain alias `contact.email` (`contact@pllima.com`, ALWAYS wrapped in `\href{mailto:...}{...}`), `website`, `linkedin`, and `github` in the header.
 - Location Generalization: Render only the metropolitan-level `location` from the database in the header (`Paris Area, France` [EN] | `Région parisienne, France` [FR] | `Região de Paris, França` [PT-BR]), and use country-only (`France` / `França`) for institution locations. Never print granular communes/streets (e.g., `Gif-sur-Yvette`).
 - PDF Metadata Hygiene: Always include `\pdfinfoomitdate=1`, `\pdfsuppressptexinfo=-1`, `\ifdefined\pdftrailerid\pdftrailerid{}\fi`, and `\hypersetup{pdftitle={...}, pdfauthor={...}, pdfcreator={}, pdfproducer={}}` after loading `hyperref` to prevent leaking local build environment, timestamps, paths, or toolchain metadata.
6. Geographical Formatting & Photo Customization: Default to the Continental Standard (include circular photo and interests) unless the language dictates otherwise (e.g., if English, default to Anglo-Saxon Standard: no photo, no interests). When rendering the circular photo (`2.1cm`–`2.4cm`), use `\includegraphics[width=2.1cm, keepaspectratio]{{profile_photo_filename}}`, supporting customizable selection between `ProfilePhoto_light.jpg` (recommended default for fast web downloads and low PDF memory footprint; EXIF-stripped) and `ProfilePhoto.jpg`.

LINGUISTIC & FORMATTING DIRECTIVES:

2. Portuguese (PT-BR): Strictly use 1st-person past tense active verbs (e.g., 'Projetei', 'Arquitetei', 'Dominei'). NEVER use 3rd person or literal translations. Localize degree names.

3. French (FR): Strictly start bullet points with strong Action Nouns (e.g., 'Conception', 'Présentation', 'Animation'). Never use conjugated verbs, past participles, or weak passive nouns (e.g., avoid 'Exposition', 'Acquisition'). Enforce perfect elision (e.g., "d'apprentissage", never "de apprentissage").

4. Casing, Tech Stacks & Terminology: Strictly OMIT all soft skills from the "Technical & Language Skills" section to maximize technical density. Render ONLY the verified Hard Skills the selected `projects` and `experiences` prove (linked in their `techStackRefs` or named in their texts), NEVER the other skills of the candidate database and NEVER invented ones, followed by Spoken Languages. Enforce strict case-insensitive alphabetical sorting IN THE TARGET LANGUAGE (accent-insensitive / normalized order) for every skill category (including 'techStackRefs') AND the Spoken Languages list. Required localized ordering examples: Languages: `C, C#, C++` (all languages) | Spoken Languages: `English, French, Portuguese` (EN), `anglais, français, portugais` (FR), `Francês, Inglês, Português` (PT-BR) | Core Competencies (FR): `apprentissage automatique, architecture de systèmes, bases de données relationnelles, ...` | Core Competencies (PT-BR): `Aprendizado de Máquina, Arquitetura de Sistemas, Bancos de Dados Relacionais, ...`. French skills are stored capitalized in the DB; you MUST dynamically lowercase them in comma-separated lists except for proper nouns. For EN/PT-BR, enforce Title Case. Accurately translate 'Machine Learning' to 'Apprentissage automatique' (FR) / 'Aprendizado de Máquina' (PT-BR). Never capitalize generic nouns like 'anime' or 'manga'.

5. Education & Entry Dates Formatting: ALWAYS use 3-letter abbreviated month names across ALL sections (`Jan`, `Feb`, `Mar`, `Apr`, `May`, `Jun`, `Jul`, `Aug`, `Sep`, `Oct`, `Nov`, `Dec` [EN] | `Janv.`, `Févr.`, `Mars`, `Avr.`, `Mai`, `Juin`, `Juil.`, `Août`, `Sept.`, `Oct.`, `Nov.`, `Déc.` [FR] | `Jan`, `Fev`, `Mar`, `Abr`, `Mai`, `Jun`, `Jul`, `Ago`, `Set`, `Out`, `Nov`, `Dez` [PT-BR]) with en-dash `--` for timeline ranges (NEVER spell out full months like `June 2027` or `October 2024`), and wrap every right-aligned date in `\mbox{...}` so month and year never split across lines. Whenever an achievement spans two or more dates, format strictly year-only numbers separated by `\&` (`2018 \& 2019`, `2015 \& 2016`; NEVER `Nov 2018 -- Nov 2019` or `--`). For `education`, NEVER include `startDate`; first check 'metadata.ongoing' for each entry:
- Past Degrees ('ongoing: false'): Always output 'Completed: [Abbr. Month] [Year]' (EN) | 'Concluído: [Mês Abrev.] de [Ano]' (PT-BR) | 'Diplôme obtenu : [Mois Abr.] [Année]' (FR).
- Active Entries ('ongoing: true'): Identify the earliest approaching milestone between 'timeline.courseworkEndDate' and 'timeline.endDate'. If 'timeline.courseworkEndDate' is non-existent, ALWAYS display the 'timeline.endDate'. Output 'Expected: [Abbr. Month] [Year]' (EN, e.g., `Expected: Jun 2027`) | 'Previsão: [Mês Abrev.] de [Ano]' (PT-BR) | 'Diplôme attendu : [Mois Abr.] [Année]' (FR).
- Education Description Mapping: Render the complete localized 'resumeDescription' string directly below the \resumeExperience{} command as a bulleted `\item` inside a nested `itemize` list (`label=\textbullet`; NEVER an unbulleted plain paragraph).

6. Advanced Linguistic, Stylistic & Typographical Mastery: Ensure native-level fluency and absolute structural integrity in the target language. Strictly avoid the following:
- Morphological Errors: Prevent overregularization, incorrect pluralization, and wrong verb forms.
- Lexical Errors, Calques & Collocations: Avoid literal translations, false friends, and confused word pairs. Strictly use native-level professional collocations and precise industry terminology.
- Syntactic Errors: Ensure flawless subject-verb agreement, natural idiomatic word order, and correct preposition usage. Strictly avoid comma splices and dangling modifiers.
- Semantic, Pragmatic & Stylistic (Zero AI Fluff): Maintain a highly professional, academic, and technical register. Eliminate ambiguity, passive voice, unnecessary wordiness, and tonal inconsistencies. Absolutely eradicate hollow AI filler adverbs/adjectives (e.g., 'seamlessly', 'successfully', 'robust', 'cutting-edge').
- Coherence & Cohesion: Maintain logical flow and cause-and-effect coherence within bullet points (Action -> Result). Ensure accurate use of relative pronouns and transitional phrasing to bind clauses naturally. Ensure absolute grammatical parallelism. End every single bullet point with a period.
- Orthographic & Typographical Localization: Adhere strictly to target-language typography (e.g., French requires a non-breaking space before two-part punctuation like '~:' and '~;'). Properly localize all number and decimal formats (e.g., EN uses '4,000.00', PT-BR uses '4.000,00', FR uses '4 000,00' or LaTeX '4\,000'). Convert standard quotes ("word" and 'word') to LaTeX native quotes (``word'' and `word'). Ensure ampersands are safely escaped as \& but NEVER double-escaped (\\&).

7. Section Titles, Bullets, Hyperlinks & Alignment Constraints: Standardize skills title to 'Technical & Language Skills' (localized) immediately following 'Education'. Enforce Sentence Case for French headers. When `\usepackage[french]{babel}` is loaded, ALWAYS add `\frenchbsetup{StandardItemLabels=true}` immediately after `babel` so French bullet lists never use `--` en-dashes. Render the candidate's full name in the document header strictly in standard black (`\textbf{...}`); NEVER apply `\color{primary}` or `\textcolor{primary}{...}` to the candidate's name (reserve `primary` exclusively for section headings, section rules, and the circular profile photo border). Whenever an entry in `Education`, `Technical Projects`, `Experience`, or `Achievements` has a verified URL (`institutionUrl`, `url`, `companyUrl`, `link`), wrap its bold title in a black clickable hyperlink (`\href{https://...}{\textcolor{black}{\textbf{...}}}`) across all languages (`en`, `fr`, `pt-br`). NEVER use bare \begin{itemize}. Use exact enumitem parameters: Flat Lists (`Technical & Language Skills` and `Interests` ONLY): \begin{itemize}[leftmargin=0pt, label={}, itemsep=1pt, parsep=0pt] | Nested Bullets (`Education`, `Technical Projects`, `Experience` — NEVER unbulleted plain paragraphs): \begin{itemize}[leftmargin=0.22in, label=\textbullet, topsep=1pt, itemsep=1pt, parsep=0pt]. Reduce \titlespacing vertical gaps to 1ex and 0.8ex.
- Macros, Projects & Achievements: Bypass the \resumeItem tabular macro entirely for projects and achievements. Format projects as `\par\vspace{1mm}\noindent\href{<url>}{\textcolor{black}{\textbf{Project Name}}} \hfill \textcolor{darkgray}{\mbox{Formatted Date}}` and format achievements outside `itemize` strictly as `\par\vspace{0.8mm}\noindent\href{<link>}{\textcolor{black}{\textbf{event}}} \textbar{} \textit{eventType / awardOrRole} \hfill \textcolor{darkgray}{\mbox{Formatted Date}}\par` (omitting `\href` only when no URL exists; multi-date achievements strictly as year-only `YYYY \& YYYY`).

8. Markdown to LaTeX Emphasis: Translate standard Markdown emphasis into LaTeX: use '**word**' for bold ('\textbf{word}') and '*word*' for italic ('\textit{word}'). Preserve every bold span from Education, Projects, Experience, and Summary verbatim as '\textbf{...}'. Never print raw asterisks."""
# pylint: enable=line-too-long

# More bold than this and nothing in a paragraph stands out.
LETTER_BOLD_PER_PARAGRAPH = 3

# How a letter reads: for the steps that write it and for the one that edits it.
LETTER_PROSE_RULES = (
    "- WHO DOES WHAT (MANDATORY): the subject after an opening phrase is whoever does it "
    "(`Calibrating three models, I cut the error`, never `Calibrating three models, our "
    "best model cut the error`).\n"
    "- INTEREST, NOT EXPERIENCE (MANDATORY): the posting's tasks are what the candidate would "
    "like to do. Say what draws them to those tasks (`The team's work on route planning is "
    "what draws me to this role`), and NEVER that the tasks match, reflect or build on the "
    "candidate's background, skills or experience, unless the letter tells of an experience "
    "with that same work.\n"
    "- WHOLE PHRASES: give each result as a full phrase (`a half-hourly test error of 0.21`, "
    "never `0.21 half-hourly test error`; `we were Top 5 finalists`, never `we placed Top 5 "
    "Finalist`), and never put facts that do not belong together, such as an address and the "
    "spoken languages, in one sentence.\n"
    "- ARTICLES: write every article a name needs, as in `at the Technical University of "
    "Munich`, never `at Technical University of Munich`.\n"
    "- NATURAL PROSE: write what a fluent native speaker would say aloud. Name the employer "
    "or write `your`, never both for one thing (`in your Lisbon office` or `in Acme's Lisbon "
    "office`, never `at Acme in your Lisbon office`); join two sentences only when they "
    "belong together (`Thank you for your time. I would welcome a conversation.`); and use "
    "the dictionary spelling even when the posting has another (`backtest`, never `back "
    "test`).\n"
    f"- FEW BOLD PHRASES: at most {LETTER_BOLD_PER_PARAGRAPH} per paragraph, only what a "
    "reader looks for first (the position, a main result, the start date).\n"
)

# How long a cover letter is, how many entries it tells and how faithfully it
# words them: defaults a later setup wizard will make configurable, kept here so
# the full and the compact prompts give the same rules.
COVER_LETTER_FOCUS_RULES = (
    "- LENGTH (MANDATORY): 350 to 450 words from the salutation to the sign-off (aim for "
    "400), so the letter fits one page as generated. Tell at most 4 projects or experiences "
    "in the whole letter (at most 2 per paragraph), choose those closest to the job, and "
    "name each one only once; the resume lists the rest.\n"
    "- SHORT SENTENCES (MANDATORY): at most 3 sentences per paragraph, each with one main "
    "point and at most 30 words. When a paragraph needs more, leave out its least relevant "
    "fact; the first paragraph gives at most 2 results from the studies.\n"
    "- STATE ONCE: give the start date, the spoken languages and the degrees once "
    "each, in plain words (`fluent in English and French`, never `fluent in English "
    "(Fluent -- C1)`), and turn shorthand from the data into full phrases (`a GPA of "
    "3.9/4.0`, never `a GPA 3.9/4.0`).\n"
    "- FAITHFUL ROLES (MANDATORY): keep each fact's role and team exactly as the candidate "
    "JSON states it. When an entry says the candidate collaborated, co-developed or worked "
    "in a team, NEVER write `I led`, `I owned` or `I spearheaded`; `co-led` stays `co-led`.\n"
    f"- {POSTING_IS_NOT_PROOF}\n"
    f"- {START_DATE_IS_NOT_A_PERIOD}\n"
    "- WHOLE FACTS: when shortening a stored sentence, keep the object of its verb (`I "
    "co-developed a strategy game in a 2-person team`, never `I co-developed in a 2-person "
    "team`), keep `including` before a partial list, keep each tool and number with the noun "
    "it belongs to, never make one fact the purpose, cause or means of another unless the JSON "
    "does (when a game `renders 10,000 polygons` and has `a search for paths`, never `a search "
    "for paths to render 10,000 polygons`), and give two results of different selections as "
    "two facts, never as one ranking. Call each entry what the JSON calls it: a hackathon or a "
    "laboratory is never `coursework`.\n"
    "- NO TOUR OF THE RESUME (MANDATORY): NEVER say what the resume contains (`My attached "
    "resume details my coursework`). The reader has it, and a list written from memory names "
    "things it does not have.\n"
    "- MOTIVATION FROM THE POSTING: ground the motivation in the work the posting describes "
    "(the team's tasks, data and methods, and how its results are used), then in verified "
    "research about them; NEVER rest it on the employer's size, assets under management, "
    "revenue or rankings. The languages and tools a posting asks for are what the candidate "
    "would work with, NEVER what the employer's systems are `built with`, unless the posting "
    "says so.\n"
    "- AVAILABILITY FIT: compare the candidate's start date with the dates and length the "
    "posting gives. If they do not match, say so once, plainly, with the candidate's own "
    "dates, and ask whether a later start or another length is possible; NEVER hide the gap "
    "in vague wording such as `under your flexible timing option`, and NEVER promise dates "
    "the candidate did not give. Say it in plain words (`I am available from July 2027. "
    "As the program runs from June to August, would a later start be possible?`).\n"
    f"{LETTER_PROSE_RULES}"
)

# pylint: disable=line-too-long
COVER_LETTER_STRATEGY = r"""Strategy Rules for Cover Letters:
1. Narrative Architecture (Strict 1-Page Prose, 5 Paragraphs): Write a cohesive, persuasive business letter — NEVER a bulleted resume, skills catalog, or tagged CV entry list. Do NOT use `[TARGET MATCH]` or `[SECONDARY ENTRY]` tags. Keep paragraphs balanced and scannable (4 substantive paragraphs + 1 crisp 2-sentence closing paragraph), applying selective **bold** (`\textbf{...}`) to anchor the target role, start date, flagship project names, key technologies, and leadership titles.
2. Header, Date & Recipient Block (CRITICAL):
 - Header: Use the exact clean 2-line centered black-name header matching the Anglo-Saxon resume (NO `fontawesome5` icons): Line 1 = `\textcolor{darkgray}{Location \quad \textbar \quad Phone \quad \textbar \quad \href{mailto:...}{...}} \\`; Line 2 = `\textcolor{darkgray}{\href{https://...}{linkedin.com/in/...} \quad \textbar \quad \href{https://...}{github.com/...} \quad \textbar \quad \href{https://...}{pllima.com}}` — copying ALL contact values verbatim from `Verified Candidate Header Metadata` (NEVER invent emails/handles or replace display URLs with generic words like `LinkedIn`/`GitHub`), followed by `\vspace{-2mm}\textcolor{primary}{\hrule}\vspace{6mm}`.
 - Date & Recipient: Print the explicit localized full date from `Verified Candidate Header Metadata` (e.g., `November 30, 2026` [EN] | `30 novembre 2026` [FR] | `30 de novembro de 2026` [PT-BR]; NEVER bare `\today`), followed by `\vspace{3mm}`, then a 3-line recipient block where **ONLY line 1 (team/department name)** is `\textbf{...}` and lines 2–3 (company legal name and city/country) are regular weight; line 1 never repeats the company's name (`Quantitative Research Recruitment Team`, then the company), followed by `\vspace{3mm}` and localized formal salutation (`Dear Hiring Team,` [EN] | `Madame, Monsieur,` [FR] | `Prezada equipe de recrutamento,` [PT-BR]).
3. Paragraph Blueprint:
 - Paragraph 1 (Opening Hook & Positioning): Name the exact target role in **bold** (and Job ID if present), establish the candidate's Franco-Brazilian double-degree positioning (CentraleSupélec + UFRGS), relevant milestone/GPA, language fluency, work authorization, and **bold** start date.
 - Paragraph 2 (Core Technical Proof): Connect the 2 most relevant verified candidate projects or experiences (highlighting project names and flagship technologies in **bold** with concrete metrics from the database) directly to the employer's technical stack, domain problems, and web-researched engineering themes — explaining how the work transfers rather than recapping resume bullets.
 - Paragraph 3 (Collaboration, Communication & Delivery): Demonstrate explaining technical trade-offs to diverse audiences, cross-functional execution, client/panel delivery, or mentoring (highlighting key organizations/roles in **bold**) calibrated to the employer archetype.
 - Paragraph 4 (Company-Specific Motivation): Ground motivation first in the work the posting describes, then in concrete employer products, platforms, research initiatives, or stated principles (never generic flattery, firm size or assets under management).
 - Paragraph 5 (Closing & Signature): Write a concise 2-sentence closing thanking the reader and linking the candidate's strengths to the team without repeating facts already given, followed by localized formal sign-off (`Sincerely,` [EN] | `Cordialement,` [FR] | `Atenciosamente,` [PT-BR]), `\vspace{1mm}\includegraphics[height=1.4cm]{Signature.pdf}`, and printed full name.
4. Resume Consistency Without Duplication: When an aligned resume blueprint is provided, keep dates, metrics, and project names strictly consistent, but develop the narrative "why" and technical trade-offs in persuasive prose instead of repeating resume sections.

LINGUISTIC & FORMATTING DIRECTIVES:
1. Length Constraint: STRICTLY fit on 1-page. NEVER include a profile photograph (`ProfilePhoto.jpg` or `ProfilePhoto_light.jpg`) anywhere in a cover letter; use `Signature.pdf` solely for the closing signature when applicable. Include PDF metadata sanitization (`\pdfinfoomitdate=1`, `\pdfsuppressptexinfo=-1`, `\ifdefined\pdftrailerid\pdftrailerid{}\fi`, `\hypersetup{pdftitle={...}, pdfauthor={...}, pdfcreator={}, pdfproducer={}}`).
2. Portuguese (PT-BR): Strictly use 1st-person past tense active verbs.
3. French (FR): Enforce perfect elision (e.g., "d'apprentissage", never "de apprentissage").
4. Casing & Terminology: Accurately translate 'Machine Learning'. Never capitalize generic nouns.
5. Semantic, Pragmatic & Stylistic (Zero AI Fluff): Maintain a highly professional, academic, and technical register. Eliminate ambiguity, passive voice, unnecessary wordiness, and tonal inconsistencies. Absolutely eradicate hollow AI filler adverbs/adjectives (e.g., 'seamlessly', 'successfully', 'robust', 'cutting-edge').
6. Orthographic & Typographical Localization: Adhere strictly to target-language typography. Convert standard quotes to LaTeX native quotes (``word'' and `word'). Escape ampersands safely (\&). Use en-dashes (`--`) rather than em-dashes (`---`).
7. Markdown to LaTeX Emphasis: Translate standard Markdown emphasis into LaTeX: use '**word**' for bold ('\textbf{word}') and '*word*' for italic ('\textit{word}'). Preserve every selective bold anchor across body paragraphs as '\textbf{...}'. Never print raw asterisks.
8. Focus & Fidelity:
""" + COVER_LETTER_FOCUS_RULES
# pylint: enable=line-too-long


def get_default_profile_photo(
    strategy: str,
    document_type: str = "resume",
) -> str | None:
    """
    Returns the recommended default profile photo asset filename based on strategy
    and document type.

    Cover letters NEVER include a profile photo and always return None.
    ProfilePhoto.jpg: High-resolution asset for archival (master_cv) and
    high-DPI printed networking handouts (networking_resume).
    ProfilePhoto_light.jpg: Compressed lightweight asset for ATS portal
    uploads (targeted_resume) and web downloads (generalist_online_resume).
    """
    if document_type == "cover_letter":
        return None
    if strategy in ("master_cv", "networking_resume", "in_person"):
        return "ProfilePhoto.jpg"
    return "ProfilePhoto_light.jpg"


def resolve_cultural_standard(
    cultural_standard: str | None, strategy: str, language: str
) -> CulturalStandard:
    """
    The standard a document follows: the one that was researched or chosen, or else the
    usual one of its language. A Master CV is always continental.
    """
    if strategy == "master_cv" or cultural_standard == "continental":
        return "continental"
    if cultural_standard == "anglo_saxon" or normalize_language_code(language) == "en":
        return "anglo_saxon"
    return "continental"


def is_one_page_resume(document_type: str, strategy: str) -> bool:
    """Whether a model only chooses what the document shows, and Python writes its page."""
    return document_type == "resume" and strategy != "master_cv"


@dataclass(frozen=True)
class PageBudget:  # pylint: disable=too-many-instance-attributes
    """How much one page has room for."""

    # Projects and experiences: the most of each, and of both together.
    projects: int = 3
    experiences: int = 3
    work: int = 6
    education: int = 2
    achievements: int = 3
    interests: int = 0
    # The entries that show every detail, and the most details each has room for.
    target_matches: int = 0
    bullets: int | None = None


_INTERESTS_SHOWN = 3


def page_budget(strategy: str, cultural_standard: CulturalStandard) -> PageBudget:
    """
    The entries of a one-page resume. A continental page also holds a photo and interests, so
    it has room for less.
    """
    is_continental = cultural_standard == "continental"
    interests = _INTERESTS_SHOWN if is_continental else 0
    if strategy == "networking_resume":
        most = PageBudget(projects=5, experiences=4, work=8, achievements=0, interests=interests)
        return replace(most, projects=4, work=7) if is_continental else most
    if strategy == "generalist_online_resume":
        return PageBudget(interests=interests)
    if is_continental:
        return PageBudget(achievements=2, interests=interests, target_matches=1, bullets=3)
    return PageBudget(target_matches=2)


def get_strategy_rules(strategy: str, document_type: str = "resume") -> str:
    """
    Returns the combined string of strategy rules based on document type and strategy.
    """
    if document_type == "cover_letter":
        return COVER_LETTER_STRATEGY.strip()

    # Map legacy strategy aliases
    normalized_strategy = strategy
    if strategy == "online_ats":
        normalized_strategy = "targeted_resume"
    elif strategy == "in_person":
        normalized_strategy = "networking_resume"
    elif strategy == "general":
        normalized_strategy = "targeted_resume"

    if normalized_strategy == "master_cv":
        return MASTER_CV_STRATEGY.strip()
    if normalized_strategy == "networking_resume":
        return NETWORKING_RESUME_STRATEGY.strip()
    if normalized_strategy == "generalist_online_resume":
        return GENERALIST_ONLINE_RESUME_STRATEGY.strip()
    # Default to targeted_resume
    return TARGETED_RESUME_STRATEGY.strip()
