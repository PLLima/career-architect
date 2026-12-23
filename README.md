# Career Architect

[![CI](https://github.com/PLLima/career-architect/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/PLLima/career-architect/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/PLLima/career-architect?label=release)](https://github.com/PLLima/career-architect/releases)
[![Tests](https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2FPLLima%2Fcareer-architect%2Fbadges%2Ftests.json)](https://github.com/PLLima/career-architect/actions/workflows/ci.yml)
[![Coverage](https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2FPLLima%2Fcareer-architect%2Fbadges%2Fcoverage.json)](https://github.com/PLLima/career-architect/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Cross-platform, privacy-first **Career Document Studio** and modular career-operations platform built with **Tauri 2**, **React 19**, **FastAPI**, **MongoDB**, and **LaTeX**.

Instead of editing static documents by hand, **Career Architect** treats your professional history as a structured multilingual MongoDB database (`en`, `fr`, `pt-br`) and orchestrates a two-stage hybrid LLM pipeline (**Cloud Gemini with reversible local PII masking** or **Local Ollama**) to produce ATS-compliant PDF resumes and cover letters, export them locally, publish them to Cloudinary, and trigger static portfolio rebuilds on [pllima.com](https://pllima.com).

---

## Contents

- [Architecture at a Glance](#architecture-at-a-glance)
- [5-Tier Document Ecosystem](#5-tier-document-ecosystem)
- [Features & Engineering Details](#features--engineering-details)
- [Tech Stack](#tech-stack)
- [Install from a Release](#install-from-a-release)
- [Quick Start](#quick-start)
- [Automated Testing & CI Monitoring](#automated-testing--ci-monitoring)
- [Project Map](#project-map)
- [Versioning & Releases](#versioning--releases)
- [Roadmap & Backlog](#roadmap--backlog)

---

## Architecture at a Glance

```mermaid
flowchart LR
    UI["Tauri 2 + React 19 Studio<br/>CodeMirror 6 • Poppler/pdf.js"] <-->|"REST + SSE<br/>(127.0.0.1:8000)"| API["FastAPI Sidecar<br/>src/api/"]
    DB["MongoDB (portfolio)<br/>professionals • resumes • coverLetters"] --> API
    Web["Web Research + Corpus<br/>Gemini Search / DDG • Past Docs"] --> API
    API --> San["Sanitizer + Reversible PII Shield<br/>NFKD Sort • Locale Prune • Token Mask"]
    San --> S1["Stage 1: Reasoner (Think ON)<br/>Tagged Blueprint + ? Why Tooltips"]
    S1 --> S2["Stage 2: Coder (Think OFF)<br/>LaTeX Source + Auto-Repair Loop"]
    S2 --> PDF["pdflatex + Poppler<br/>Metadata Hygiene • Page-Cap Guard"]
    PDF --> Local["Local Folder Export<br/>Single / Batch PDFs"]
    PDF --> CDN["Cloudinary Raw PDFs + MongoDB<br/>Singleton Cleanup • pllima.com Deploy"]
```

1. **Stage 1 — Reasoner (`think=True`):** Analyzes the job description (or networking event context) and employer brief against your target-language-pruned MongoDB record. Emits a structured Markdown blueprint with `[TARGET MATCH]` / `[SECONDARY ENTRY]` tags (for resumes) or a paragraph-by-paragraph narrative thesis (for cover letters) plus inline `[Why?](#why "...")` hover-tooltip rationales.
2. **Stage 2 — Coder (`think=False`):** Converts the approved blueprint, dynamic strategy rules, and verified candidate header metadata into compilable LaTeX enforcing the canonical crimson visual identity (`RGB 165, 39, 51`), black candidate full name (`\textbf{...}`), vector fonts (`lmodern`), and PDF metadata sanitization.
3. **Compile, Auto-Repair & Publish:** Runs local `pdflatex` + `pdfinfo` + Poppler `pdftoppm`, fits a document that runs slightly past its last page by tightening its margins and spacing without a model call, automatically repairs compilation errors and text that is still too long (up to 2 bounded passes; a profile photo or signature that is not on the computer is left out instead of failing the compile), previews interactive pages with aligned hyperlinks, exports single or batch PDFs to a chosen local folder, or publishes to Cloudinary + MongoDB with automatic `pllima.com` redeployment.

---

## 5-Tier Document Ecosystem

| Tier | Strategy Key | Page Limit | Profile Photo | MongoDB Retention | Primary Use Case |
| :--- | :--- | :---: | :--- | :--- | :--- |
| **Master CV** | `master_cv` | Unbounded | `ProfilePhoto.jpg` | Singleton / language (`en`, `fr`, `pt-br`) | Complete archival record; anti-chronological; `\needspace` pagination |
| **Targeted Resume** | `targeted_resume` | 1 page (`2` at ≥ 8 years of full-time experience) | `ProfilePhoto_light.jpg` (Continental) / None (Anglo-Saxon) | Append-only (`resumes`) | Online ATS job applications tailored to a posting |
| **Networking Handout** | `networking_resume` | Strict 1 page | `ProfilePhoto.jpg` (Continental) / None (Anglo-Saxon) | Append-only (`resumes`) | In-person career fairs & forums; resume-only; open-role web discovery |
| **Generalist Online** | `generalist_online_resume` | Strict 1 page | `ProfilePhoto_light.jpg` (Continental) / None (Anglo-Saxon) | Singleton / language (`en`, `fr`, `pt-br`) | Privacy-hardened public CV (phone stripped); auto-deploys `pllima.com` |
| **Cover Letter** | `cover_letter` | Strict 1 page | Never (`Signature.pdf` only) | Append-only (`coverLetters`) | Narrative 5-paragraph letter grounded in company hooks & verified metrics: 350–450 words in short sentences, at most 4 projects or experiences, each role worded as stored, nothing claimed that only the posting says, motivation drawn from the posting's own work rather than the firm's size and told as an interest, never as experience, availability always given as a start date and never as a period, and a start date the posting does not allow said plainly once, with a question about a later start. It never says what the resume contains, and its address names the company once. Each opening phrase belongs to the person who acts, results are full phrases, spelling follows the dictionary and not the posting, and a paragraph has at most 3 bold phrases. In Cloud Mode, one short extra call then corrects the wording of the finished letter, and free checks refuse any change to its facts |

---

## Features & Engineering Details

### Hybrid Cloud / Local Pipeline, Opt-in Free Tier Retry & Privacy Shield
- **Cloud Default (`gemini-helium`) + Local Fallback (`qwen3.5:4b` / `qwen2.5-coder:7b`):** Switch live between **Cloud** and **Local** execution modes in the Studio header (kept strictly 2-mode: `Cloud | Local`).
- **Opt-in Gemini Free Tier Retry (`GEMINI_FREE_API_KEY`):** When Paid Cloud hits a spending cap, exhausted credits, or quota/429 limit, `ErrorAlertBanner` proposes a one-click **`Retry with Gemini Free Tier`** (replaying the exact failed request with a separate unbilled AI Studio key and a Free Tier privacy disclosure). Once activated in a workspace, follow-up Stage 2 and **`Fix with AI & Recompile`** actions stay on Gemini Free Tier automatically (until a fresh generation or mode switch), escalating directly to **`Retry in Local Mode`** / **`Switch to Local Mode`** if the Free Tier retry also fails.
- **Compact Prompt Profile, Deterministic LaTeX Scaffold & Cloud Cost Optimization (`src/prompts/local_prompts.py` & `src/utils/latex_scaffold.py`):** Enabled by default for both Local Ollama and Cloud Gemini (`COMPACT_CLOUD_PROMPTS=true`, `USE_LATEX_SCAFFOLD=true`). Cuts Stage 1 & Stage 2 prompt template overhead by 77–87% (auto-repair by 95.7%), isolates target-language directives (`en`, `fr`, `pt-br`), generates the gold-standard LaTeX preamble and verified candidate header deterministically in Python (offloading ~380–590 expensive Stage 2 output tokens per document), puts back a cover letter's signature when the model leaves it out, removes a second date when it writes one, and scales Cloud Stage 1 thinking depth by strategy (`low` for `master_cv`, `medium` for `generalist_online_resume`, `high` for targeted applications). In Local Mode, runs with `OLLAMA_NUM_CTX=8192`, `OLLAMA_NUM_THREADS=6`, and `OLLAMA_REASONER_THINK=false`, and auto-recovers when non-thinking local models (such as `qwen2.5-coder:7b`) reject the `think` flag.
- **Reversible PII Shield (`src/utils/pii_shield.py`):** Masks `contact.phone` (formatted and `tel:` forms), `contact.email`, and optional `contact.address` into pure alphanumeric LaTeX-safe tokens before every Cloud API call, then restores real values locally prior to `pdflatex` compilation and MongoDB persistence.
- **Defense-in-Depth Pre-LLM Sanitization (`src/utils/data_sanitizer.py` & `src/utils/skill_sorter.py`):** Prunes non-target locales, normalizes MongoDB `*bold*` markers to standard Markdown `**bold**`, applies target-language accent-aware (NFKD) alphabetical sorting to skills, `techStackRefs`, and spoken languages, separates `Soft Skills` on `master_cv` while omitting them on 1-page resumes/cover letters, strips `contact.phone` and French communes on `generalist_online_resume`, and injects verified contact metadata directly into Stage 2.

### Provider-Aware Research, Corpus Calibration & Pre-Generation Clarifications
- **Employer Profiling (`src/utils/gemini_research.py` & `src/utils/company_research.py`):** Classifies 9 employer archetypes (`startup`, `scaleup`, `midsize`, `multinational`, `quant_ib`, `consulting`, `research_lab`, `public_institution`, `local_corporate`), infers target language (`en` / `fr` / `pt-br`) and cultural standard (Anglo-Saxon vs. Continental), and discovers open roles for Networking Handouts via Gemini Google Search Grounding (Cloud) or Wikipedia/DuckDuckGo (Local).
- **Post-Web Historical Corpus Calibration (`src/utils/document_corpus.py`):** Cross-checks MongoDB resume history (excluding photo-less cover letters from CV standard votes) and injects a token-budgeted style exemplar in the resolved language.
- **Zero-Token Pre-Generation Clarifications (`src/utils/clarification_detector.py`):** Detects missing start dates, flexible contract durations, subjective motivations, or relocation/work-authorization gaps on job postings, skipping fixed-date/permanent postings and Baseline CVs, while silently normalizing typos (e.g., `"5-6 monghts"` → `"5-6 months"`). Two possible start months are always a choice: the app suggests "July or August 2027", and sends "Jul/Aug 2027" as "Jul or Aug 2027".

### Gold-Standard Visual Identity, Deterministic Hygiene & Self-Repair
- **Uniform Formatting Rules:** Enforces the crimson palette (`primary = RGB(165, 39, 51)`), black candidate name (`\textbf{...}`), `Professional Summary` titling with `\hspace*{1.2em}` first-line tab (flush-left `SEEKING ...` isolated to `networking_resume`), `\quad \textbar \quad` header separators, clickable black topic hyperlinks across all tiers/languages, unbreakable `\mbox{}` dates, year-only `YYYY \& YYYY` multi-date achievements, French `\frenchbsetup{StandardItemLabels=true}` round bullets, TikZ circular clipped photos on Continental/Master CVs, and one table of section titles, skill labels, months and the GitHub footnote (`LocaleBundle` in `latex_formatting.py`) that the Master CV, the blueprints and the prompts all read, with French titles in sentence case joined by "et" and skill names kept exactly as the Career Database writes them.
- **Letter Editing (`src/utils/letter_editing.py` & `src/utils/fact_checks.py`):** After Stage 2, Cloud Gemini corrects the wording of a cover letter's paragraphs in one call that sees those paragraphs and the stored projects, jobs and volunteering they may tell of, with contact details masked. When the letter ties two facts together that the database keeps apart (one told as the purpose of the other), the call separates them. A paragraph's edit is used only when every number, date, name, role and team is unchanged and its LaTeX is safe; otherwise the paragraph stays as written. Local Ollama skips the call and still gets the free fixes: no sentence about what the resume contains, "the" before a university's name, the company once in the address, few bold phrases, and years joined.
- **PDF Hygiene & Bounded Self-Repair (`src/utils/pdf_compiler.py`):** Injects deterministic PDF metadata-stripping primitives before `\begin{document}`, auto-enforces `\usepackage{lmodern}` with T1 `fontenc`, decodes `pdflatex`/`pdfinfo` logs with UTF-8 replacement, renders crisp single-page preview PNGs via Poppler `pdftoppm`, enforces experience-aware page ceilings, and automatically repairs compile errors, or text too long even for the tightest readable layout (`src/utils/layout_fit.py`), in up to 2 passes during Stage 2.

### Native Desktop Studio & Career Database (Tauri 2 + React 19)
- **App Shell & Main Menu (`Main Menu` | `Document Studio` | `Career Database` | `Career Intake`):** Launches into the **Main Menu**, which has one way into each part of the app, under the same names as in the navigation: **Document Studio** and **Career Intake** to start working; Profile Core and the nine career sections with their record counts; and Saved Documents, Visual Media, GitHub and LinkedIn. Switching views keeps in-progress Document Studio drafts, LaTeX edits, PDF previews, and Career Intake notes, attachments, and reviews preserved in memory; the `Cloud | Local` execution-mode toggle appears strictly in AI-driven views (`Document Studio` and `Career Intake`).
- **Career Database & Portfolio Manager (`GET/PUT /api/profile*`, `POST/PUT/DELETE /api/profile/sections/{section}`, `POST /api/profile/sections/{section}/similar`, `GET /api/profile/documents/{col}/{id}/preview.png`, `.../pages`, `.../pages/{n}.png`, `.../open`):** Full schema-validated CRUD across locked-by-default **Profile Core** (explicit edit/cancel toggle preventing accidental edits) and all **9 embedded MongoDB collections** (`focusAreas`, `skills`, `languages`, `experiences`, `education`, `projects`, `volunteering`, `achievements`, `interests`). Features `EN`/`FR`/`PT-BR` localized WYSIWYG editors (`*bold*` / `**italic**` auto-formatting plus floating selection toolbar), human-readable enum labels (`Language Course`, `Hard Skill`, `Master CV`, etc.), `pllima.com`-matched Hard vs. Soft skill pill colors, linked-only skill creation from Experience/Project modals (preventing unlinked orphan skills, with cascading unlink on deletion), localized Language `Native` + framework/proficiency presets, searchable Lucide icon gallery for Focus Areas, retractable website metadata panels, a cap on the projects shown on the portfolio website (`metadata.websiteMaxProjects`, default 6, set in Profile Core; showing one more project, from the database or Career Intake, asks which shown project to hide or keeps the new one off the website, and the API refuses with `409` unless `hide_on_website` names them), a **duplicate check** before adding an entry from the database or Career Intake: an identical entry (ignoring display settings) is explained and not saved, and a similar one can be reviewed and updated with the new values merged in, or added anyway. The check compares the entry's *name fields* (accent- and case-insensitive, in any language) and its link, so it is dependable for repositories imported from GitHub but only a hint elsewhere: entries drafted from CVs, certificates or reports under a different title are often missed, so look before adding them, tabbed **Saved Documents Archive** (`Resumes & CVs` | `Cover Letters`) with List vs. cached PDF Page-1 preview Cards plus multi-criteria filtering & asc/desc sorting (**Open PDF** leads to the published Cloudinary copy, or to the local one when nothing is published or Cloudinary is out of reach), and one-click `pllima.com` portfolio deployment.
  - **Editing comfort on every desktop:** `Ctrl+Z` / `Cmd+Z` undo and `Ctrl+Shift+Z` / `Ctrl+Y` / `Cmd+Shift+Z` redo in rich-text fields (typing coalesced into words, formatting steps kept) and in the chat-style boxes (Career Intake notes, the Studio's job context, clarification answers), where changes made by the app, such as an inserted STAR template or a dropped link, are undo steps too; `Ctrl+Enter` / `Cmd+Enter` sends those boxes (Draft Entry, Generate, Apply & Generate); copy/cut/paste that keeps the exact bold/italic runs (also from browsers, Google Docs and office suites), and LinkedIn-style **translation references** showing the profile's default-language text under each localized field and bullet while you translate.
  - **Next steps after every change:** Adding, editing or deleting an entry, here or through the Career Intake, opens one **saved changes** notice that lists what changed, each kind of change once with its count ("Updated 34 entries in Skills"), and offers each next step once for all of them: **Recreate Generalist Resume** / **Recreate Master CV** for the documents those changes reach (with one sentence on why), **Open LinkedIn export** when the LinkedIn export shows them (experiences, education, projects, volunteering, awards, skills, languages, focus areas, tagline and about), and **Open GitHub section** for projects. A rebuild already asked for leaves the notice until another change, and a deletion reminds you that LinkedIn keeps the entry until you remove it there.
  - **Browse every section:** Each of the 9 sections has its own filters (e.g. status, website visibility, company, linked skill, education type, skill category/usage, language standard, event type, year) and sort orders (most recent, priority, display order, name, proficiency, ...), shown only when they can narrow the list, kept per section, and paged like the archive.
  - **Copy from an enlarged document:** The text of an enlarged resume or cover letter can be selected and copied, page by page: `pdf.js` lays the page's text, invisible, over its picture and keeps it in place as the window resizes. Dragging a selection past the page leaves the document open.
  - **Download what you see:** Each saved resume, cover letter and media file has a **Download** button, and **Download all shown (N)** saves every document or media file that the current tab, search and filters show, on every page (`POST /api/profile/documents/save-local`, `POST /api/media/save-local`). The desktop app asks for a folder with the system picker and offers **Open Folder** afterwards; the browser uses its folder picker where it has one and its download bar otherwise. Files keep readable names (`data-engineer_en_resume.pdf`) and are never written over: a name already in the folder gets ` (2)`, ` (3)`, and so on.
  - **Scales with the database:** The archive lists documents without loading LaTeX bodies and pages them (`12` / `24` / `48` / `96` per page); **Visual Media** shows the real Cloudinary size next to the local LaTeX cache size (SI `kB`/`MB`).
- **Multimodal Career Intake (`POST /api/intake/draft`, `POST /api/intake/commit`):** Turn notes plus pasted, dropped, or picked screenshots, PDFs, Markdown, text, and source-code files into trilingual (`en`, `fr`, `pt-br`) Career Database entries. Pick one or more **Target sections** (one entry each) or leave **Auto-detect** on, which can also split one record across sections (up to 6 entries per draft); each entry is reviewed and committed in its own card, or all together with **Commit All to Database** (deletions are listed for confirmation and run last; it stops at the first entry that fails or needs an answer). The assistant also takes **initiative**, marked **Suggested**: a prize, medal, ranking, scholarship or other official recognition in any record drafts the achievement too (unless it is already stored), and a fact that would clearly strengthen or outdate the tagline or about drafts their update. **Review questions** ("are these sections up to date with my whole career profile?") are measured against a digest of every stored record and always get a reply, even when nothing needs changing. Notes can also ask to **change or remove stored entries** ("update my Acme internship's end date", "delete my chess interest"): the assistant sees each stored entry's id and label, plus the full content of the few entries the notes name (masked like the notes), and drafts an update, reviewed in the same form and saved to that entry, or a delete that removes nothing until confirmed. The **Tagline & About** target (also reachable from auto-detect) rewrites the profile's tagline and about/summary seed for impact, results-first when the notes give results; the card edits both in every language and saves them to Profile Core. Attachments appear at once as AI-chat-style chips (image thumbnails; PDF, Markdown, code, and text cards; up to 5 images and 5 documents per draft) and are only read when **Draft Entry** is clicked, so attaching large Markdown or code files is instant. A file that fails to attach or to read keeps a red chip with **Retry** and **Dismiss**. Cloud Gemini masks personal details with PIIShield and receives images natively; Local Ollama reads images with CPU-only Tesseract OCR (`keep_alive=0`, no vision-projector RAM spike). Drafts follow the **STAR method** where it fits (required for project, experience, education, and volunteering bullets; optional for achievements; not used for languages, interests, or focus areas) without inventing numbers: when a result is missing, the review lists follow-up questions that **Answer in notes** turns into a Q/A template for the next draft. The review uses the same editor as the Career Database (one rich-text box per bullet, timeline, links, skill picker, translation references) before one-click commit. Committing with `item_id` updates that entry instead of adding one, which is how a draft resembling a stored entry is saved when the user chooses to update it.
- **GitHub Repository Import (`GET /api/github/status`, `GET /api/github/repos`, `GET /api/github/repos/{owner}/{repo}/brief`):** **Import from GitHub** in Career Intake lists the user's public repositories (official REST API; the account comes from `GITHUB_USERNAME` or the profile's GitHub link), most recently pushed first, with search, a **Show forks** toggle, stars, language, and an **In Career Database** badge for repositories already linked to a project (by repository or website URL). Each chosen repository is attached to the notes as a Markdown file (description, website, languages, topics, dates, and the README trimmed to 3,000 characters so five fit one draft), then drafted like any other attachment: PII-masked for Cloud Gemini, STAR rules, duplicate check (reliable here, as repositories share a link), and per-entry review. Selection is capped by the free document slots; a repository that cannot be read stays selected with its error while the others attach.
- **GitHub Profile Export (`GET/PUT /api/github/profile-readme`, `PATCH /api/github/repos/{owner}/{repo}`, `POST .../suggestions`):** The Career Database's **External Profiles → GitHub** panel generates a profile README from the Career Database in `EN`/`FR`/`PT-BR`: a centered greeting with headline, tagline and contact badges (website, LinkedIn, email), an **About Me** list (studies, core focus, latest highlights, location and languages), a **Technical Arsenal** of shields.io badges with brand colors and logos, one for each tool of a combined skill (`utils/techBadges.ts`), a **Featured Projects** table with the main technologies of each project, optional experience, and a closing line. The layout's preferences live in one place (`README_STYLE` in `utils/githubReadme.ts`), ready for a later setup wizard. The eight highest-priority projects are featured until you pick others. Each part can be toggled, and three tabs compare the versions: **Suggested** (editable before publishing), **Current on GitHub**, and **Side by side** (stacked in a narrow window), where scrolling one scrolls the other to the same place. Each one can be read as **Markdown** or as a **Preview** rendered roughly as GitHub will (cleaned of scripts, styles, forms and frames; badges stay text until **Load badges** fetches them from img.shields.io, and images from other sites are never fetched). **Copy Markdown** always works. The generated part sits between `<!-- career-architect:start/end -->` markers: republishing replaces only that block and keeps the rest of the README, a README without markers is replaced whole after a warning (its current text is one tab away), and a missing one is created. **Repository Details** lists every public repository with search, filters (suggestion status, missing details, language, topic, linked project, forks, archived), sorting and pagination. Opening one shows its description, topics, website and name; **Suggest improvements** (`POST /api/github/repos/{owner}/{repo}/suggestions`) asks the model in use for product-level values written from the repository's README, languages and linked project, never a copy of the project's career entry. Suggested websites must already appear in the repository or the project, and a number the repository does not mention is flagged. Every value can be edited, and **Update on GitHub** sends only the picked ones. A new name is never picked by default; after a rename the linked project's link follows, and the profile repository and the website's repository cannot be renamed from the app. Releases, Deployments and Packages have no public API, so those stay advice with a link to GitHub. Every write is confirmed in a dialog first and needs `GITHUB_PROFILE_TOKEN`; writes are limited to the configured account's repositories, and the profile repository (`<user>/<user>`) must exist.
- **LinkedIn Export Assistant (policy-safe, copy only):** **External Profiles → LinkedIn** turns the Career Database into plain-text blocks for each LinkedIn field, in `EN`/`FR`/`PT-BR`: a headline (role, schools or company, focus areas) and a sectioned about (introduction, selected projects, experience, tech stack, contact links) that drops the last entries until every language fits, so that the three languages always name the same focus areas, projects and positions; each experience, education entry (with **Activities and societies**, coursework and projects), project, volunteering role and honor/award, with one `–` line per bullet; the skills list; and languages with the matching LinkedIn proficiency option. Skills are their own field of pills, since LinkedIn takes them one by one: pressing one copies it, and **Copy all** copies the list. Each entry also suggests links and media to add. The layout's preferences live in one place (`LINKEDIN_STYLE` in `utils/linkedinStyle.ts`), ready for a later setup wizard. Dates are shown for LinkedIn's month/year pickers. Every field has a character counter against LinkedIn's limits (headline 220, about 2,600, position title 100, descriptions 2,000, education 1,000, skills 100, posts 10,000 in total including mentions and hashtags, so a post in three languages keeps each under about 3,333) and a one-click **Copy**. The last copied text of each field is kept on this computer, so fields are marked **Not copied yet** or **Changed since last copy** with a word-level **Show changes** diff. Two tabs split the view: **Profile sections** lists every block in one list with search, filters (section, copy status, organization, skill, year, length), sorting and pagination, and **Announcement post** holds the post. The section chosen decides the rest: only the filters and sort orders that can change its list are shown, and a choice that no longer applies is dropped. **Write with AI** (the model chosen in the header, contact data masked) writes the headline and about, tells a project as context, actions and results, or describes an award; the app lays the answer out in the same style, flags numbers the Career Database does not mention, keeps the draft on this computer and says when the entry changed since. **Announcement post** holds up to three language blocks with a bold opening line, the story, highlights, then the links and hashtags once, in a "we" voice that reads well on every collaborator's timeline. It starts from the stored entry, can be written by the model from the entry, its awards and your notes, and is edited in a rich text box whose copy keeps the bold and italics when pasted into LinkedIn. It also suggests what to attach. Career Architect never signs in to LinkedIn, automates it, or posts for the user.
- **4 Isolated Category Workspaces:** Separate in-memory workspaces for **Targeted ATS**, **Networking Handout**, **Generalist Online**, and **Master Reference CV** preserved until app exit with zero cross-category leakage and no empty editor/preview boxes prior to generation.
- **Streamlined Workflows:**
  - **Job Application:** Multi-select `Resume` / `Cover Letter` toggles for targeted applications; resume-only **Networking Handout (In-Person)** mode hiding Cover Letter with 5 aligned fields (`Event / Occasion`, mandatory `Company *`, mandatory `Event Location / Country *`, optional `Target Role Focus`, and one unified optional `Context, Links & Notes` box supporting embedded career/event URLs, `.pdf`/`.txt`/`.md`/source-code files, drag-and-drop, and clipboard screenshots). Attached files appear as chips, the same way as in Career Intake: nothing is copied into the text box, and there is no character counter. When **Generate** is clicked, new attachments are read one request at a time (screenshots in batches of up to 5, PDFs and text files one by one). Screenshots also fill an empty Job Title, Company, or Country, and the text goes to the pipeline with the typed context. Results are kept on each chip, so later runs only read what is new. A failed read stops the run and its chip offers **Retry** (or **Retry with Gemini Free Tier** from the error banner). Files can be dropped anywhere on the window: a full-window overlay shows where they will go (the Studio's job context or the Career Intake notes) and every file drop is intercepted, so the app never navigates to a dropped file.
  - **Skills that match the page:** A generalist, targeted or networking resume lists only the hard skills its own projects and experiences prove: those linked to the entry in the Career Database, or named in its texts. Its summary counts too: a stored skill the summary names is listed, so the page never names a skill that its skills section leaves out. A targeted or networking resume also keeps the stored skills the job description names. The rule is applied by the app after the model answers (`utils/shown_skills.py`), so no model can pad the list. The Master CV shows every entry and therefore lists every skill. If a skill is missing from a resume, link it to the entry that uses it.
  - **Achievements told once:** A one-page resume leaves out an achievement whose full event name another section already gives, such as the hackathon a project was built for or a scholarship its degree names, and drops the Achievements section when none is left. Case, accents, emphasis and years are ignored when names are compared, so "2026 Airbus & IBM Hackathon" names the "Airbus & IBM Hackathon 2026", but part of a name ("BRAFITEC" alone) does not count. The first language decides, so every language leaves out the same achievements (`without_told_achievements` in `utils/blueprint_composer.py`). The Master CV keeps every achievement.
  - **Baseline CVs:** Minimal selector for `Generalist Online Resume` or `Master Reference CV` across multi-select `EN` / `FR` / `PT-BR` (all 3 selected by default). Every language of a run shows the same entries: the model chooses them once, in the first language, then only translates the summary and the reasons, while titles, dates, links, bullets and skills of the same entries come from the Career Database (`utils/shared_selection.py`, `utils/blueprint_composer.py`). Achievements read the same way in every language, the first one included: event, award, issuer (unless the event names it) and date. Entries with the same dates, in every document, follow the alphabetical order of their English titles, so each language lists them in the same order (`order_dated_entries` in `utils/latex_formatting.py`, applied before the other translations are set aside). This also saves the full selection call of the other languages. The skills are those the chosen projects and experiences prove (see **Skills that match the page** below). The Master CV always holds every entry, without the model. Languages generated in separate runs still choose separately, so pick them together.
- **Progress of a Run (`src/api/run_progress.py`, `GenerationProgress.tsx`):** While documents are written, the Studio says what is being done in plain words, with one sentence on what that means, and how far the run is ("Step 6 of 9"), how long this step and the whole run have taken, and how long each finished step took. A targeted pair in Cloud Mode has 9 steps: the company research, the Career Database, then plan, text and PDF for each document, plus the proofreading of the letter. Fitting a document on its pages and correcting it are named too, inside the step of its PDF. Once a document is on screen, the bar above it keeps showing the step and its sentence.
- **Document Tabs & Actions:** After a run of several documents, one row of tabs in the app's tab style switches between them: each shows whether it is ready or failed and its page count, and a document still being written is shown but cannot be opened. Switching keeps the open stage (**1. Blueprint** or **2. LaTeX & PDF**), and each action names the document it acts on (`Export FR PDF`, `Save & Publish FR`, `Save & Publish All (3)`). A plain line under the bar says what the open document is (kind, language, format, employer) and why that format was chosen.
- **Rich Inspection & Error Recovery:** Interactive Stage 1 Markdown renderer (`Formatted` / `Edit Raw`) with nested bold links and `? Why` hover tooltips, CodeMirror 6 LaTeX editor with inline diagnostics, hybrid Poppler PNG + `pdf.js` preview with `viewport.transform`-aligned clickable links routed natively via Tauri and text that can be selected and copied at any zoom, structured `ErrorAlertBanner` cards proposing **`Retry with Gemini Free Tier`** on Paid Cloud spend-cap/429 failures (with privacy notice) and escalating to **`Retry in Local Mode`** / **`Switch to Local Mode`** if the Free Tier retry fails, and quiet-when-healthy live diagnostics (`StudioHeader.tsx`).
- **Local Export & Cloud Publishing:** Save single PDFs (`Export PDF`) or full batches (`Export Both PDFs` / `Export All PDFs (N)`) to any local folder via native OS dialogs (`zenity`/`kdialog` on Linux, `osascript` on macOS, PowerShell on Windows) with an **Open Folder** shortcut (a file already in the folder is kept: the copy gets ` (2)`), or publish to Cloudinary (`resource_type="raw"`) + MongoDB with idempotent deduplication, baseline singleton sweeps, and automatic `pllima.com` GitHub Actions deployment for the Generalist Online Resume, the only resume the website shows. The Generalist Online Resume and the Master CV keep one fixed address per language (`portfolio/resumes/en/generalist-online-resume_en_resume.pdf`, `portfolio/resumes/en/master-cv_en_resume.pdf`), replaced at each publish: a link the website or anyone else kept opens the newest PDF instead of a deleted file, and the saved link names the new version so browsers do not show a cached older one. The first publish of each after updating replaces the dated file saved before, record included. Every other document keeps a dated name and a link without a version. Once saved, the notice names the documents and opens the Career Database's **Saved Documents** at **Resumes & CVs** or **Cover Letters**.

> [!NOTE]
> **Security & Release Isolation:** GitHub Releases bundle the React UI, the Rust Tauri shell and the FastAPI backend frozen into a standalone program, all built on clean GitHub Actions runners with zero embedded credentials. Access to Gemini, MongoDB, Cloudinary, and GitHub Deploy always requires your own settings file (see [Install from a Release](#install-from-a-release)), and the backend listens on this computer only.
> **Free Tier Privacy Notice:** Unlike Paid Tier 1, Google's Gemini API Free Tier Terms of Service allow Google to use prompts and outputs to improve Google models. `GEMINI_FREE_API_KEY` must come from a separate unbilled Google AI Studio project and is only used when you explicitly click **`Retry with Gemini Free Tier`**.

### Accessibility & Keyboard Navigation
The Studio is built to **WCAG 2.1 AA** and works without a mouse.

| Keys | Action |
| :--- | :--- |
| `Alt`+`1` … `Alt`+`4` | Open Main Menu, Document Studio, Career Database or Career Intake |
| `/` | Go to the search box of the open view |
| `?` | List every shortcut (also in the header); the two single-key shortcuts can be turned off there |
| `←` `→` `Home` `End` | Move between tabs, or between the pages of an enlarged document |
| `Esc` | Close the topmost dialog or list |

- **Focus:** a "Skip to main content" button, one visible focus ring, and dialogs that keep the keyboard inside and give it back when they close.
- **Color:** text reaches 4.5:1 and field borders 3:1 in both themes, which follow the system; `prefers-reduced-motion` is respected.
- **Window size:** every view fits from a small window (480 × 480, or 320 pixels wide when zoomed in) to a very large one. As the window narrows, header labels become icons, the Career Database's sections fold into a menu, and the PDF preview keeps fitting its pane. In a wide window, the Studio's split view puts the LaTeX beside the PDF: the PDF shows one page at a time with page buttons below it, and the LaTeX scrolls within that height. Narrower, or in **Editor only** and **Preview only**, the code and every page show whole, one under the other.
- **Checked in the test suite:** [axe-core](https://github.com/dequelabs/axe-core) runs on every view, Career Database section and entry form, and the contrast of both themes is computed from the stylesheet.

### Security & Privacy
- **Only this computer:** the backend listens on `127.0.0.1` and refuses requests that name another host or come from another website.
- **Untrusted input:** generated LaTeX is compiled without shell access, inside its own folder, and cannot read your other files (only that folder, the managed images and the TeX installation); event pages are fetched from public addresses only, checked at every redirect; attachments are limited to known file types.
- **Desktop window:** a strict content policy and a minimal set of permissions; links open in the system browser.
- **Credentials** stay in the gitignored `.env` (in the installed app, a settings file only you can read) and are blanked out of error messages. A test scans every tracked file for credentials.
- **Nothing is published silently:** every write to GitHub, Cloudinary or the website follows a click.
- **Downloads stay where you put them:** files are saved only to the folder you pick, which must exist and be writable; names are cleaned of path parts and characters Windows refuses, and an existing file is never replaced or followed through a link.
- **Nothing is fetched silently:** the README preview turns Markdown into cleaned HTML and loads badge images only after **Load badges**, from img.shields.io only (the one image host the desktop window allows besides your own media); no address of the app is sent with them.

### Safe to Close, Stop or Lose Power
- **Database changes are whole or absent:** a change to the career profile is one write, whatever it touches: an entry goes in with its new skills and with the projects hidden to make room on the website, and a deleted skill leaves with every reference to it. A change made elsewhere at the same moment is never undone (`_change_sections` in `db/professional_crud.py`).
- **Replacements come first:** a new Master CV or Generalist Resume is stored before the record and the PDF it replaces are removed. Interrupted in between, an extra copy stays until the next save of that resume, never a gap.
- **No half files:** documents, copies saved to your folders, the photo and signature, and cached previews are written under a temporary name, confirmed on the disk, and only then take their name (`utils/safe_files.py`). A new photo or signature reaches Cloudinary before it replaces the one on this computer.
- **Closing asks first:** while something is being written or saved, closing the window shows what is running and offers to keep the app open, to close when everything is finished, or to stop and close (`components/CloseGuard.tsx`, `closing.rs`). A window that hangs still closes, after three seconds. In a browser tab, the browser asks. **Cmd+Q** on macOS and a system shutdown do not wait for an answer, but saves are finished all the same.
- **A save is always finished:** when the app closes, the service takes no new work, finishes what is being saved (for up to 70 seconds) and ends everything else at once. Every endpoint that changes something counts as a save unless `api/safe_to_stop.py` lists it as work that can end anywhere, and a test names the kind of each one.
- **Nothing runs on its own:** the service also stops when the app is killed or crashes, because the system then closes the input that the app holds open (`desktop_backend.py`, `backend.rs`). TeX and Poppler have a time limit and end with the service (`utils/external_tools.py`). A service that stopped while the app is open is started again on the next check.
- **Stop means stop:** a run ends before its next question to a model once you press **Stop** or close the page, so it costs nothing more than the answer being written (`utils/running_work.py`). A cloud answer that never comes is given up after ten minutes.
- **Confirmed means kept:** MongoDB confirms a write once it would survive a power cut, and an operation gives up after a minute instead of waiting forever for a lost network.

---

## Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Desktop Shell** | Tauri 2 (Rust), native OS WebViews (WebKitGTK / WKWebView / WebView2), managed FastAPI sidecar |
| **Frontend UI** | React 19, TypeScript, Vite 6, Tailwind CSS v4, Lucide Icons, CodeMirror 6, `pdfjs-dist` v6, `marked` + `DOMPurify` (README preview) |
| **Backend API** | Python 3.11+, FastAPI, Uvicorn, Pydantic v2, Server-Sent Events (SSE), `httpx` |
| **AI & OCR** | Google GenAI SDK (`gemini-helium` Paid + opt-in `gemini-3.5-flash-lite` Free Tier fallback + Google Search Grounding), Ollama (`qwen3.5:4b` / `qwen2.5-coder:7b`), Tesseract OCR |
| **Document Engine** | TeX Live (`pdflatex`), Poppler (`pdfinfo`, `pdftoppm`, `pdftotext`), Pillow |
| **Data, Media & Deploy** | MongoDB (PyMongo), Cloudinary Signed HTTP API, GitHub Actions `workflow_dispatch` |
| **Testing & Quality** | Python `unittest` + `coverage`, Vitest + V8 Coverage, `cargo test` + `clippy`, `ruff`, `flake8`, `pylint`, `mypy`, `pyright`, ESLint |

---

## Install from a Release

The installers on the [Releases page](https://github.com/PLLima/career-architect/releases) contain the whole app, the backend included: no Python, Node.js or source code is needed.

1. **Install TeX Live and Poppler** (they build the PDFs):
   - **Linux:** nothing to do. The `.deb` requires `texlive-latex-base`, `texlive-latex-extra`, `texlive-fonts-recommended`, `lmodern` and `poppler-utils`, and the `.rpm` their Fedora equivalents, so App Center, `sudo apt install ./<downloaded file>.deb` or `dnf` installs them with the app. The `.AppImage` cannot: install them yourself.
   - **Windows:** install [MiKTeX](https://miktex.org/download) (allow it to install missing packages) and [Poppler for Windows](https://github.com/oschwartz10612/poppler-windows/releases), and add Poppler's `bin` folder to `PATH`.
   - **macOS:** install [MacTeX](https://www.tug.org/mactex/) (or BasicTeX) and `brew install poppler`.
   - **Optional:** [Ollama](https://ollama.com/) for Local Mode and `tesseract` for offline text recognition.
2. **Install the app:** the `.deb` (App Center or `apt`), `.rpm`, `.AppImage`, `.msi` or `.exe` (Windows), or the `.dmg` (macOS). The builds are not signed yet: Windows SmartScreen asks you to confirm (**More info** → **Run anyway**), and macOS asks you to open the app from **System Settings → Privacy & Security** the first time.
3. **Start Career Architect once.** It creates your settings file from [`.env.example`](.env.example), readable only by you, at every start where the file is missing. The installer does not: it installs the app for every account on the computer (and a `.dmg` runs nothing at all), while each account keeps its own settings in its own folder:

   | System | Settings file | Documents and cached images |
   | :--- | :--- | :--- |
   | Linux | `~/.config/com.pllima.career-architect/.env` | `~/.local/share/com.pllima.career-architect/` |
   | Windows | `%APPDATA%\com.pllima.career-architect\.env` | `%LOCALAPPDATA%\com.pllima.career-architect\` |
   | macOS | `~/Library/Application Support/com.pllima.career-architect/.env` | the same folder |

4. **Fill in the settings file** (at least `MONGODB_URI` and `GEMINI_API_KEY`; [Configure `.env`](#2-configure-env) explains each setting), save it, and restart Career Architect. Until then the header shows what is missing: its **System Diagnostics** offer **Open settings folder**, which shows the file in your file manager, and say why the background service is not running if it could not start.
5. **Add your photo and signature:** with Cloudinary set up, documents use the ones stored there; without it, upload them in **Visual Media**, or documents are made without them.

Updating the app keeps the settings file and your documents. If a backend from a source checkout is already running on port 8000, the installed app still creates its settings file but uses that backend, with that backend's settings, instead of starting its own: stop it before trying new settings.

## Quick Start

### Prerequisites
- **Python 3.11+**, **Node.js 20+**, **Rust (`rustup`/`cargo`)**, and **TeX Live (`pdflatex`, `lmodern`) + Poppler (`poppler-utils`)**
- **Linux Tauri system libraries:** `libwebkit2gtk-4.1-dev`, `libayatana-appindicator3-dev`, `librsvg2-dev`, `patchelf`, `libfuse2t64`, `xdg-utils`
- **LLM credentials:** Google Gemini API key (`GEMINI_API_KEY`, recommended Paid default), optional unbilled Free Tier fallback key (`GEMINI_FREE_API_KEY`), and/or local [Ollama](https://ollama.com/) (`ollama pull qwen3.5:4b` and recommended Stage 2 coder `ollama pull qwen2.5-coder:7b`)
- **Optional offline OCR (Local mode):** `tesseract-ocr` (`tesseract-ocr-fra`, `tesseract-ocr-por`)
- **MongoDB** instance + optional **Cloudinary** and **GitHub PAT** credentials in `.env`

### 1. Install Dependencies

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt -r requirements-dev.txt
npm install --prefix frontend
```

### 2. Configure `.env`

Copy `.env.example` to `.env` and fill it in: it lists the settings below with a comment for each. Paste each value right after its `=`; a setting left empty is not used. A line that starts with `#` is a note that the app ignores, so a value pasted on such a line does nothing (System Diagnostics then say so and what to do). A note with a value shows a default: to change it, delete the `#` first. The installed app writes the same template to your settings folder on first run (see [Install from a Release](#install-from-a-release)), and never replaces a file you already have: one written by an earlier version keeps its optional settings behind `#`.

| Variable Group | Keys | Required |
| :--- | :--- | :---: |
| **Database** | `MONGODB_URI`, `DB_NAME=portfolio` | Yes |
| **Cloud AI (Default)** | `LLM_PROVIDER=gemini`, `GEMINI_API_KEY`, `GEMINI_REASONER_MODEL=gemini-helium`, `GEMINI_CODER_MODEL=gemini-helium`, `GEMINI_RESEARCH_MODEL=gemini-helium`, `GEMINI_USE_GOOGLE_SEARCH=true`, `USE_LATEX_SCAFFOLD=true`, `COMPACT_CLOUD_PROMPTS=true`, `GEMINI_REASONER_THINKING_LEVEL=high` | Cloud mode |
| **Gemini Free Fallback** | `GEMINI_FREE_API_KEY` *(separate unbilled AI Studio project)*, `GEMINI_FREE_REASONER_MODEL=gemini-3.5-flash-lite`, `GEMINI_FREE_CODER_MODEL=gemini-3.5-flash-lite`, `GEMINI_FREE_RESEARCH_MODEL=gemini-3.5-flash-lite` | Optional |
| **Local AI (Offline)** | `REASONER_MODEL=qwen3.5:4b`, `CODER_MODEL=qwen2.5-coder:7b` *(or `qwen3.5:4b`)*, `REASONER_THINK=true`, `OLLAMA_REASONER_THINK=false`, `CODER_THINK=false`, `OLLAMA_KEEP_ALIVE=0`, `OLLAMA_NUM_CTX=8192`, `OLLAMA_NUM_THREADS=6` | Local mode |
| **Cloudinary CDN** | `CLOUDINARY_URL` (or `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`) | Optional |
| **Portfolio Redeploy** | `GITHUB_DEPLOY_TOKEN`, `GITHUB_PORTFOLIO_REPO`, `GITHUB_PORTFOLIO_WORKFLOW=deploy.yml` | Optional |
| **GitHub Profile Sync** | `GITHUB_USERNAME` (defaults to the profile's GitHub link), `GITHUB_PROFILE_TOKEN` (optional for import, which it only rate-limits; required to publish: fine-grained with Contents + Administration write, or classic `public_repo`) | Optional |

### 3. Run the Application

```bash
# Desktop Studio (launches Tauri 2 + Vite + managed FastAPI sidecar with hot-reload)
npm --prefix frontend run tauri:dev

# Production Desktop Installers (.deb, .rpm, .AppImage / .dmg / .msi)
npm --prefix frontend run tauri:build
```

<details>
<summary><strong>CLI & Standalone Web Dev Commands</strong></summary>

```bash
# Standalone FastAPI server (Swagger UI at http://127.0.0.1:8000/docs)
.venv/bin/python -m src.desktop_backend --reload

# Standalone React UI (http://127.0.0.1:5173)
npm --prefix frontend run dev

# CLI pipeline examples
.venv/bin/python -m src.main resume en --role software-engineer --company stripe --country france --strategy targeted_resume --jd-file posting.txt
.venv/bin/python -m src.main resume fr --strategy generalist_online_resume --profile-photo ProfilePhoto_light.jpg
.venv/bin/python -m src.main cover_letter en --role quant-analyst --company jpmorganchase --country france --jd-file posting.txt
```

</details>

### Developer Verification Commands

| Stack | Command |
| :--- | :--- |
| **Python (Tests + Coverage)** | `.venv/bin/python -W error -m coverage run --source=src,scripts -m scripts.run_python_tests` |
| **Python (Linters & Types)** | `.venv/bin/python -m ruff check src tests scripts && .venv/bin/python -m flake8 src tests scripts && .venv/bin/python -m pylint src tests scripts && .venv/bin/python -m mypy src tests scripts && .venv/bin/python -m pyright src tests scripts` |
| **Frontend (Full Check)** | `npm --prefix frontend run check` (`lint` + `typecheck` + `test:coverage` + `build` + `verify:bundle`) |
| **Frontend (Window Sizes)** | `npm --prefix frontend run check:layout` (every view in Chrome or Chromium at 10 window sizes, with invented data and no network; `-- result,repositories` checks only those views, `-- all shots` also saves pictures) |
| **Rust / Tauri** | `cargo test --manifest-path src-tauri/Cargo.toml && cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings` |

---

## Automated Testing & CI Monitoring

The badges at the top of this README mirror the automated monitoring architecture used in `PLL-Portfolio`:

- **CI (`.github/workflows/ci.yml`):** Runs on pushes to `main`, pull requests targeting `main`, and manual `workflow_dispatch`. Executes the complete **Python** (`unittest` with `-W error`, `coverage --fail-under=95`, `ruff`, `flake8`, `pylint`, `mypy`, `pyright`), **Frontend** (`eslint --max-warnings=0`, `tsc --noEmit`, Vitest + V8 coverage with `thresholds.lines: 95`, `vite build`, and `verify-bundle.mjs` circular chunk guard), and **Rust/Tauri** (`cargo test`, `cargo clippy -D warnings`) suites. CI and the release build install their Ubuntu packages through `.github/scripts/apt-install.sh`, which stops a stalled download after 3 minutes and tries it again, up to 3 times; the step itself ends after 15 minutes.
- **≥ 95% Coverage Benchmark & Persistent Badges (orphan `badges` branch):** `scripts/generate_badges.py --min-coverage 95` enforces a mandatory **≥ 95% combined line coverage floor** (alongside per-stack 95% floors in `pyproject.toml` and `frontend/vite.config.ts`) and publishes Shields.io endpoint JSON (`tests.json`, `coverage.json`). On `main` pushes and manual runs, a scoped `publish-badges` job force-pushes a single-commit orphan `badges` branch only when metrics change—keeping exact metrics live indefinitely without adding commits to `main`.
- **Job Summary & 90-Day Artifacts:** Every CI run writes a formatted **CI Quality & Test Report** (via `scripts/ci_summary.py`) straight to the GitHub Actions Job Summary with per-stack tables and collapsible per-file coverage breakdowns, and uploads HTML + JSON reports as a `ci-test-reports` artifact (90-day retention).

### Test Suite Coverage

| Stack | Suites & Scope |
| :--- | :--- |
| **Python (`tests/`, 50 modules)** | `test_api`, `test_api_repair`, `test_layout_fit` (the free one-page fit), `test_target_context` (role and company names as written in documents), `test_letter_editing` (the wording of a finished letter, and the facts it must keep), `test_run_progress` (the numbered steps of a run and their texts), `test_archive_open` (the published copy of a saved document, or the local one), `test_local_time` (file names and months in the computer's time zone), `test_shared_selection` (same entries in every language, achievements told once), `test_dated_entry_order` (one order for the same dates in every language), `test_shown_skills` (one-page resumes list only proven skills), `test_local_export`, `test_local_downloads` (folder checks, cleaned names, never replacing a file), `test_local_scaffold_and_prompts`, `test_agents`, `test_prompts` (prompt-doc sync & formatting rules), `test_sanitizer`, `test_compiler`, `test_pii_shield`, `test_db_client`, `test_cloudinary`, `test_github_deploy`, `test_health_probes`, `test_company_research`, `test_gemini_research`, `test_document_corpus`, `test_clarification`, `test_jd_image_extractor`, `test_networking_context`, `test_ci_scripts`, `test_profile_crud`, `test_website_slots` (website project cap), `test_entry_similarity` (name- and link-based duplicate check), `test_media_manager`, `test_career_intake` (STAR rules, follow-up questions, PII masking, OCR vs. vision, multi-entry drafts), `test_intake_changes` (updates and deletes of stored entries), `test_github_profile` (repository import client and routes), `test_repository_suggestions`, `test_linkedin_drafts`, `test_fact_checks` (numbers a draft may not invent), `test_structured_llm` (masked model requests), `test_local_access` (who may call the API), `test_http_errors` (no credentials in messages), `test_tauri_config` (window policy), `test_repository_privacy` (no credentials in tracked files), `test_desktop_settings` (the installed app's settings file and its template), `test_desktop_backend` (the bundled backend, its build and the installers' dependencies), `test_user_facing_texts` (no setup details and no common English slips in what users read), `test_latex_renderer`, `test_end_to_end_system` |
| **Frontend (`frontend/src/`, 81 files)** | `App.test.tsx` (end-to-end Studio workflows, category isolation, error recovery, Free Tier retry, deferred attachment reads, local export, batch publish), `accessibility.test.tsx` (axe-core on every view, section and form), `MainMenuHome.test.tsx` (every destination once), `theme.test.ts` (contrast), `useAppNavigation.test.tsx` and `useDialog.test.tsx` (keyboard), Career Database suites (`CareerDatabaseView`, `ProfileCoreEditor`, `LocalizedFields`, `SectionModalForms`, `sectionBrowse`, `RichTextEditor`, `ArchivedDocumentsView`, `MediaManagerView`, `DuplicateEntryDialog`, `savedChanges` next-steps notice), `Lightbox.test.tsx` (selectable PDF text), `SelectMenu.test.tsx`, `MultimodalIntakeView.test.tsx`, `GitHubImportDialog.test.tsx`, `GitHubSyncView.test.tsx`, `LinkedInExportView.test.tsx`, `AttachmentChips.test.tsx`, `useAttachmentList.test.ts`, `useTextHistory.test.tsx`, `jobContextAttachments.test.ts`, `StudioComponents.test.tsx`, `PdfPreview.test.tsx`, `client.test.ts`, and pure-utility suites (`editHistory`, `richClipboard`, `localAttachments`, `pagination`, `translationReference`, `websiteSlots`, `similarEntries`, `githubReadme`, `readmePreview` (sanitized Markdown, badges on request), `repositoryDetails`, `linkedinDrafts`, `linkedinPosts`, `profileExport`, `linkedinExport`, `linkedinSnapshot`, `wordDiff`, `byteSize`, `starFollowUps`, `careerRichText`, `fileEncoding`, `formValidation`, and more) |
| **Rust (`src-tauri/src/`)** | `backend.rs` (bundled or source backend choice, settings template written once with owner-only access at every start, even when another backend answers, per-user folders, macOS tool `PATH`, start problems in plain words, `.venv` discovery, port probe, Unix process-group tree termination) and `lib.rs` (external URL scheme validation, native dialog title sanitization, local folder validation, local attachment path validation) |

---

## Project Map

| Path | Responsibility |
| :--- | :--- |
| `src/api/` | FastAPI app factory (`app.py`), orchestration service (`service.py`), Pydantic contracts (`schemas.py`), Stage 1 blueprints (`blueprint_stage.py`), Stage 2 LaTeX, PDF and repair (`latex_stage.py`), the steps of a run and their texts (`run_progress.py`), the event stream of a run (`sse.py`), context and export helpers (`pipeline_helpers.py`), and the guard that answers only this computer (`local_access.py`) |
| `src/agents/` | Multi-provider LLM base (`base.py` — `GeminiAgent`, `OllamaAgent`, `AgentFactory`), Stage 1 `ReasonerAgent`, Stage 2 `CoderAgent` |
| `src/prompts/` | Full canonical prompt templates (`reasoner_prompts.py`, `coder_prompts.py`), 5-tier strategy directives (`strategy_rules.py`), and compact target-language-isolated prompts (`local_prompts.py`, default for Local & cost-optimized Cloud) |
| `src/utils/` | Sanitizer & skill sorter, PII shield, deterministic LaTeX scaffold (`latex_scaffold.py`), one choice of entries for every language (`shared_selection.py`, `blueprint_composer.py`), the skills a one-page resume can prove (`shown_skills.py`), `pdflatex`/Poppler compiler, Gemini & DDG company research, historical corpus advisor, clarification detector, image OCR, networking context extractor, LinkedIn and repository drafting with fact checks, Cloudinary & GitHub deploy clients, health probes |
| `src/db/` | PyMongo client (`client.py`) enforcing baseline singleton replacement, `ObjectId` normalization, and idempotent saves |
| `frontend/src/` | React 19 Studio UI (`App.tsx`, `StudioHeader`, `JobConfigSidebar`, `WorkspaceToolbar`, `WorkspaceBanners`, `WorkspaceContent`, `StrategyBanner`, `BlueprintViewer`, `LatexEditor`, `PdfPreview`, `DiagnosticsDrawer`, `ErrorAlertBanner`, `ClarificationDialog`), Career Database (`components/database/`), Career Intake (`components/intake/`) and external profile (`components/sync/`) views, shared `AttachmentChips`, reusable hooks (`hooks/useStudioHealth.ts`, `hooks/useSystemTheme.ts`, `hooks/useAttachmentList.ts`, `hooks/useTextHistory.ts`, `hooks/useDialog.ts`, `hooks/useAppNavigation.ts`, `hooks/useCopyFeedback.ts`), and pure utilities (`utils/studioRequests.ts`, `utils/workspaceState.ts`, `utils/editHistory.ts`, `utils/richClipboard.ts`, `utils/localAttachments.ts`, `utils/jobContextAttachments.ts`, etc.) |
| `frontend/scripts/` | Tauri CLI launcher (`run-tauri.mjs`), backend freezer for `tauri:build` (`build-backend.mjs`) and post-build static chunk cycle guard (`verify-bundle.mjs`) |
| `src-tauri/src/` | Native Tauri 2 bootstrap (`lib.rs` — external URL opener, cross-platform native folder picker/opener, `read_local_attachment` for files pasted or dropped from a file manager), native clipboard reads for pastes WebKitGTK hides from the page (`clipboard.rs` — PrintScreen images and copied files on Linux) and backend manager (`backend.rs` — starts the bundled backend with the user's settings file and data folder, or a checkout's Python sources in development) |
| `scripts/` | CI test runner (`run_python_tests.py`), Rust log parser (`parse_rust_tests.py`), Shields.io badge generator (`generate_badges.py`), Markdown Job Summary formatter (`ci_summary.py`), backend freezer for the installers (`build_desktop_backend.py`) and its startup check (`smoke_desktop_backend.py`) |
| `.github/workflows/` | Automated multi-stack CI & badge publishing (`ci.yml`) and tag-driven desktop releases (`release.yml`) |
| `.github/scripts/` | Package installation for both workflows, with a time limit and retries (`apt-install.sh`) |

<details>
<summary><strong>Deep Dive: Local Architecture & Shared Ecosystem Docs</strong></summary>

Shared ecosystem schemas and prompt definitions live alongside the repo (local symlinks to your canonical documentation store, gitignored for privacy):
- `def-database-structure.md` — MongoDB schemas for `professionals`, `resumes`, and `coverLetters`.
- `def-cloudinary-structure.md` — Dynamic Folder Mode layout (`portfolio/{resumes|cover-letters}/{lang}/` and `portfolio/images/profile`).
- `agent-system-prompts.md` — Single source of truth mirrored verbatim by `src/prompts/` (guarded by `tests/test_prompts.py`).
- `ai_context.md` — Detailed AI architecture context synchronized with every code modification.

</details>

---

## Versioning & Releases

**Career Architect** follows [Semantic Versioning](https://semver.org) (`vMAJOR.MINOR.PATCH`). The header shows the version, so an issue can always be tied to an exact build. Releases are small and frequent: each finished batch of work gets its own, once the owner has tested it.

| Part | Goes up when | Commits since the last tag |
| :---: | :--- | :--- |
| **MAJOR** | People must act after updating, or lose something: saved data that needs a migration, a removed feature, or a setup or `.env` change that stops an existing installation from working | Any with `!` after the type, or a `BREAKING CHANGE:` footer |
| **MINOR** | There is something new, and everything that worked still works | `feat` |
| **PATCH** | Something that already existed works better: bugs, security, privacy, accessibility, speed | `fix`, `perf` |
| *No release* | Nothing changes for the people who use the app | `docs`, `test`, `refactor`, `chore` |

The highest part that applies goes up by one, and the parts after it return to 0: after `v2.0.0` come `v2.0.1` for fixes, `v2.1.0` for a feature and `v3.0.0` for a breaking change.

To release a version:

1. Change the version in `frontend/package.json`, `frontend/package-lock.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock` and `src/api/app.py`, update the docs that name it, and commit it alone as `chore(release): vX.Y.Z`. `tests/test_tauri_config.py` fails if any of them differs.
2. Merge into `main` and wait for CI to pass. To check that the three installers still build before tagging, run **Release Desktop App** by hand (`workflow_dispatch`) with **draft** on, then delete the draft release.
3. Tag that commit on `main` and push the tag: `git tag -a vX.Y.Z && git push origin vX.Y.Z`. The tag's message starts with `Release vX.Y.Z` and lists what changed.

A pushed tag is never moved, deleted or reused: a faulty release is fixed by the next PATCH.

- **Automated Multi-OS Releases (`.github/workflows/release.yml`):** Pushing a version tag prepares a single draft GitHub Release, builds native installers on Linux (`ubuntu-24.04`), macOS (`macos-latest`), and Windows (`windows-latest`), and automatically publishes the release once all 3 platform builds succeed (leaving it in draft if any OS build fails).
- **Bundled Backend:** Each installer carries the backend frozen by PyInstaller in folder mode (`scripts/build_desktop_backend.py`), shipped as the resource folder `career-architect-backend/` through `src-tauri/tauri.bundle.conf.json`. Folder mode unpacks nothing at each start, so the backend answers in about 2 seconds and leaves no temporary files behind when stopped. The release workflow builds it on each system and starts it once (`scripts/smoke_desktop_backend.py`) before building the installers. The desktop shell starts it with the user's settings file and data folder; a development build keeps running the checkout's Python sources.
- **Local Release Builds:** `pip install -r requirements-build.txt`, then `npm --prefix frontend run tauri:build` freezes the backend and outputs ready-to-install platform packages under `src-tauri/target/release/bundle/` (add `-- --bundles deb` for one format).

---

## Roadmap & Backlog

| Phase | Milestone | Status | Summary |
| :---: | :--- | :---: | :--- |
| **1** | Visual Document Studio & Full Asset Pipeline (`v1.0.0` → `v1.1.0`) | ✅ Shipped | Cross-platform Tauri 2 Studio, hybrid Cloud/Local pipeline, opt-in Gemini Free Tier sticky fallback, compact prompts & deterministic scaffold, LaTeX/PDF preview & auto-repair, local folder export, Cloudinary + MongoDB persistence, `pllima.com` auto-deploy |
| **2** | App Shell, Career Knowledge Base CMS & Deterministic JSON-to-LaTeX Engine (`v2.0.0` → `v2.x`) | 🚧 In Progress | **In `v2.0.0` (released December 22, 2026):** Main Menu + Career Database CRUD across Profile Core, all 9 MongoDB collections (`focusAreas`, `skills`, `languages`, `experiences`, `education`, `projects`, `volunteering`, `achievements`, `interests`), and saved archives; Visual Media Manager; Multimodal Career Intake (STAR drafting, attachments read at draft time, multi-section drafts, updates/deletes, tagline & about); GitHub repository import, profile README and reviewed repository details; policy-safe LinkedIn export assistant with AI-written texts and multilingual posts; Studio document tabs with each document's state and pages, one PDF page beside its code, and saved documents opened in the app; the same section titles, dates and achievements in every language of every document; keyboard and screen-reader access (WCAG 2.1 AA) and a security audit. **In `v2.0.1` (released December 22, 2026):** entries with the same dates in one order in every language, and one-page resumes that list the skills their summary names. **In `v2.1.0` (released December 22, 2026):** installers that carry the backend and need only a settings file, small page overflows fitted without the model, one fixed public link per language for the generalist resume and the Master CV, shorter and more faithful cover letters, and diagnostics that say how to fix a setting. **In `v2.2.0` (released December 23, 2026):** cover letters proofread before the PDF is made and checked against the Career Database, an availability written as a start date, each step of a run in plain words, saved documents under the right day that open their published copy, and LinkedIn texts that say the same in every language. **Next:** Deterministic JSON-to-LaTeX renderer, User Settings with first-run working-language setup |
| **3** | Daily Matched-Role Digest, Progressive Onboarding & Tracker | 🗓️ Planned | Official ATS Daily Digest, IDE-style per-module first-run onboarding wizards (visual layout/style/voice, LinkedIn export, job search criteria), visible Playwright form assistant, CRM tracker, multi-machine auth & sync |
| **4** | Multi-User Career Platform | 🗓️ Planned | Multi-tenant MongoDB/Cloudinary isolation, per-user persisted onboarding & preference settings (`userSettings`), self-service resume import, 4–6 deterministic LaTeX layout presets (`templateProfiles`) |

See [ROADMAP.md](ROADMAP.md) for the full 4-phase architecture and [BACKLOG_FIXES.md](BACKLOG_FIXES.md) for open post-`v2.2.0` backlog items and the permanent QA regression ledger.
