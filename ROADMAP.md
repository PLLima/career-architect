# Career Architect — Product Vision, Roadmap & Long-Term Architecture

This document defines the 4-phase product vision for **Career Architect** and establishes the architectural boundaries that let Phase 1 (`v1.0.0` / `v1.1.0`) scale into a full career-operations and multi-user platform without rewrites.

---

## Contents

- [Phase Overview](#phase-overview)
- [1. Target Stack & Architectural Boundaries](#1-target-stack--architectural-boundaries)
- [2. Multi-Phase Product Roadmap](#2-multi-phase-product-roadmap)
- [3. System Topology](#3-system-topology)
- [4. Planned Database Collections](#4-planned-database-collections)
- [5. Hardware Bottleneck & Hybrid LLM Architecture](#5-hardware-bottleneck--hybrid-llm-architecture)

---

## Phase Overview

| Phase | Target Release | Status | Core Capability |
| :---: | :---: | :---: | :--- |
| **Phase 1** | `v1.0.0` → `v1.1.0` | ✅ Shipped | Cross-platform Tauri 2 Document Studio, hybrid Cloud/Local dual-stage LLM pipeline, opt-in Gemini Free Tier sticky fallback, compact prompts & deterministic scaffold, LaTeX/PDF preview & auto-repair, local export, Cloudinary + MongoDB persistence, `pllima.com` auto-deploy |
| **Phase 2** | `v2.0.0` → `v2.4.0` | ✅ Shipped | **In `v2.0.0` (released December 22, 2026):** App Shell & Main Menu (`Main Menu` + `Document Studio` + `Career Database & Portfolio Manager`), full multilingual CRUD across Profile Core + all 9 MongoDB sections + saved document archives, `pllima.com` deploy trigger, Visual Media Manager, Multimodal Career Intake (STAR drafting, attachment queue). Multi-section intake drafts, entry updates/deletes and tagline & about rewrites; GitHub sync (repository import, profile README and description export), policy-safe LinkedIn export assistant, Studio document tabs and a one-page split view, and the same section titles, dates and achievements across every document and language. **In `v2.0.1` (released December 22, 2026):** entries with the same dates in one order in every language, and one-page resumes that list the skills their summary names. **In `v2.1.0` (released December 22, 2026):** installers that carry the backend and need only a settings file, small page overflows fitted without the model, one fixed public link per language for the generalist resume and the Master CV, shorter and more faithful cover letters, and diagnostics that say how to fix a setting. **In `v2.2.0` (released December 23, 2026):** cover letters proofread before the PDF is made and checked against the Career Database, an availability written as a start date, each step of a run in plain words, saved documents under the right day that open their published copy, and LinkedIn texts that say the same in every language. **In `v2.3.0` (released December 24, 2026):** an app that can be closed, stopped or lose power at any moment without losing or half-changing anything, unfinished work that comes back, runs that go on where they ended, LinkedIn texts written in every language at once, typed text and attachments cleared once they have done their work, every input checked in the form and again when it is saved, and a guide for testing the installed app by hand. **In `v2.3.1` (released December 24, 2026):** the installed program has the name of the app. **In `v2.4.0` (released December 24, 2026):** achievements filtered, sorted and labeled by their outcome. |
| **Phase 3** | from `v2.5.0` | 🚧 In Progress (since December 24, 2026) | **In `v2.5.0` (released December 25, 2026):** the application tracker, which keeps an application with its posting, company research and answers for every position a document is saved for, with a status history that can be corrected and texts in English next to the original; saved documents by application status; sorting next to the title and one line of filters above every list; and every form that was left without saving comes back. **In `v3.0.0` (released December 28, 2026):** applications whose stages come in any order, also before any document is written; one-page resumes that Python writes from a short answer of the model; learning from the documents that got further; the match score; and links to job postings and lists of jobs that are read on request. **Next:** User Settings with first-run working-language setup, Daily Digest of profile-matched roles (official ATS job discovery), IDE-style just-in-time module onboarding wizards, visible human-in-the-loop Playwright form assistant, multi-machine auth & cloud sync |
| **Phase 4** | `v4.0` | 🗓️ Planned | Multi-tenant user isolation, per-user persisted onboarding & preference profiles (`userSettings`), zero-DB resume onboarding, 4–6 deterministic LaTeX layout presets (`templateProfiles`), BYOK/hosted compute |

The versions of future phases are targets, not promises. Each finished batch ships as its own release, numbered by [Semantic Versioning](README.md#versioning--releases), so a phase usually spans several MINOR releases, and only a breaking change starts a new MAJOR. `v3.0.0`, still in Phase 3, is one: it stores applications in a form that `v2.5.0` cannot use ([what to do before updating](README.md#before-you-update-to-v300)).

---

## 1. Target Stack & Architectural Boundaries

| Layer | Technology Choice | Architectural Role |
| :--- | :--- | :--- |
| **Desktop Shell** | Tauri 2 (Rust) | Native OS WebViews (~50–120 MB RAM), OS file/folder dialogs, sidecar lifecycle, cross-platform installers |
| **Frontend UI** | React 19 + TypeScript + Vite 6 + Tailwind CSS v4 | Studio workspace, CodeMirror 6 LaTeX editor, hybrid Poppler PNG + `pdfjs-dist` preview |
| **Backend Core** | Python 3.10+ + FastAPI + Uvicorn (REST + SSE) | Wraps `src/` domain modules behind typed OpenAPI contracts |
| **Data & Media** | MongoDB Atlas + Cloudinary (`raw` PDFs + images) | Single source of truth for career records, document history, and hosted assets |

### Six Non-Negotiable Architectural Boundaries

1. **Strict UI-to-API Separation:** The frontend never accesses MongoDB, Cloudinary, Ollama, or `pdflatex` directly. All traffic flows through typed FastAPI contracts so Phase 3 can split local compute (Ollama, `pdflatex`, Playwright) from cloud sync/auth/scheduling with zero UI rewrites.
2. **Memory-Aware Local Execution:** On 14–16 GiB CPU-only hosts, Tauri's low memory footprint prevents UI overhead from starving local LLMs. Heavy local processes (Ollama inference vs. Playwright browser sessions) remain mutually exclusive (`OLLAMA_KEEP_ALIVE=0`).
3. **Provider-Agnostic LLM Routing (`BaseAgent`):** Decouples cloud (`GeminiAgent` + local `PIIShield`) and offline (`OllamaAgent`) providers behind one interface.
4. **Platform, Security & Compliance Boundaries:**
   - **LinkedIn:** No public write API exists for profile sections; unofficial write bots risk permanent bans. Support LinkedIn strictly via policy-safe, character-limit-validated localized export blocks with one-click copy.
   - **Application Automation:** Prefer official ATS APIs (Greenhouse, Lever, Ashby) and visible, human-in-the-loop Playwright sessions where the user handles logins, MFA, CAPTCHAs, ambiguous answers, and final submission. Never bypass CAPTCHAs or anti-bot gates.
   - **Multi-Machine Auth:** Never embed raw MongoDB credentials in a distributed desktop binary. Phase 1 uses local `.env` for single-user operation; Phase 3 introduces a hosted auth/sync tier issuing short-lived OS-keychain tokens scoped by `userId`.
5. **Mandatory ≥ 95% Automated Test Coverage Floor:** Every pull request and release enforces a **≥ 95% line/statement coverage benchmark** across Python (`coverage --fail-under=95`), Frontend (`vitest` V8 `thresholds.lines: 95`), and Combined CI (`scripts/generate_badges.py --min-coverage 95`), alongside zero linter/typechecker warnings (`ruff`, `flake8`, `pylint 10.00/10`, `mypy`, `pyright`, `eslint --max-warnings=0`, `tsc --noEmit`, `cargo clippy -D warnings`).
6. **Safe to Stop at Any Moment:** Closing the app, killing it or losing power in the middle of any work (MongoDB, Cloudinary, a model, `pdflatex`) never leaves something half changed: saves are finished, replacements are stored before what they replace, files are written whole, unpublished work, unsaved forms, job details and attachments come back at the next start, and a run that ended early goes on where it was. What was typed is cleared only once it has done its work, or when the user asks. Future work that runs unattended (the Phase 3 digest, form assistant and sync) keeps the same promise. How it works today is in [README.md](README.md#safe-to-close-stop-or-lose-power).

---

## 2. Multi-Phase Product Roadmap

### Phase 1 — Visual Document Studio & Full Asset Pipeline (`v1.0.0` ✅ Shipped)

- **Multi-Input Ingestion:** Paste job descriptions, drop/upload `.pdf`/`.txt`/`.md` files or screenshots (Gemini Vision in Cloud mode; CPU-only Tesseract OCR in Local mode), and extract embedded public event/company URLs safely for Networking Handouts.
- **Two-Stage Streaming Pipeline (FastAPI SSE):** Real-time Stage 1 Reasoner (`think=True`, editable Markdown blueprint with `? Why` tooltips) → Stage 2 Coder (`think=False`) with verified header injection and automatic bounded self-repair (`MAX_AUTO_REPAIR_ATTEMPTS=2`) for compile errors and for text too long to fit; small page overflows are fitted by tightening the layout, without the model.
- **Interactive LaTeX & PDF Workspace:** Four isolated in-memory workspaces (`targeted`, `networking`, `generalist`, `master`), CodeMirror 6 editor with inline diagnostics, Poppler PNG + `pdf.js` preview with aligned clickable hyperlinks, experience-aware page caps (`1` page early-career vs. `2` pages at ≥ 8 full-time YoE), and single/batch local folder export.
- **Persistence & Auto-Deploy:** Idempotent MongoDB persistence (`resumes` / `coverLetters`), per-language baseline singleton replacement (`master_cv`, `generalist_online_resume`), each kept since December 22, 2026 under one fixed Cloudinary address per language that every publish overwrites, Cloudinary `raw` uploads & legacy asset sweeps, and automatic `PLL-Portfolio` GitHub Actions `workflow_dispatch`.

<details>
<summary><strong>Completed Phase 1 QA & Hardening Milestones (See BACKLOG_FIXES.md for full regression ledger)</strong></summary>

- **Pre-Generation Clarifications:** Zero-token deterministic gap detector (`clarification_detector.py` + `ClarificationDialog.tsx`) handling fixed ranges, permanent contracts, flexible durations, and silent typo normalization (`"5-6 monghts"` → `"5-6 months"`).
- **Safe In-Flight Inspection & Batch Controls:** One row of document tabs, in the app's tab style, says for each language (or the resume and its cover letter) whether it is waiting, being written, ready or failed, and how many pages it has; finished ones open read-only during a run. `Generate All LaTeX (N)`, `Fix All with AI (N)`, `Export EN PDF` / `Export All PDFs (N)`, and deduplicated `Save & Publish Both` / `Save & Publish All (3)` each name what they act on; a plain line under the bar describes the open document (kind, language, format, employer) and why.
- **Visual Identity & Typography Audit:** Standardized crimson palette, black candidate name, `Professional Summary` indentation, `SEEKING ...` headline isolation to `networking_resume`, `\quad \textbar \quad` separators, black topic hyperlinks across all tiers/languages, unbreakable `\mbox{}` dates, year-only `YYYY \& YYYY` achievements, and French round bullets (`\frenchbsetup{StandardItemLabels=true}`).
- **Desktop UX & CI Hardening (`v1.0.0`):** Structured `ErrorAlertBanner` with Cloud spend-cap detection & one-click `Switch to Local Mode`, app-wide selectable text & semantic cross-OS cursors, unrestricted OS window tiling, native cross-platform folder picker (`pick_local_folder` / `open_local_folder`), and multi-stack GitHub Actions CI + Shields.io `badges` branch + release workflow.

</details>

---

### Phase 2 — App Shell, Career Knowledge Base CMS, Multimodal Intake & Profile Sync (`v2.0.0` → `v2.4.0`, ✅ Shipped)

Closed with `v2.4.0` on December 24, 2026. Two parts that were planned here and not built moved to Phase 3: one-page resumes rendered without the model, and User Settings.

- **Application Shell & Main Menu Navigation (✅ Shipped in `v2.0.0`):** Top-level header switcher (`Main Menu` | `Document Studio` | `Career Database`) with AI-scoped `Cloud | Local` execution controls (visible only on AI views) plus a `Main Menu` with one way into each part of the app (record counts, Saved Documents, Visual Media, GitHub and LinkedIn included) while keeping in-memory Document Studio workspaces mounted and preserved:
  - **Document Studio:** Full Phase 1 Resume, Master CV, Networking Handout & Cover Letter generation workspace.
  - **Career Database & Portfolio Manager (✅ Shipped in `v2.0.0`):** Inspect, search, add, modify, and remove registered MongoDB records aligned verbatim with `def-database-structure.md`:
    - **Profile Core (Locked Read-Only Default):** Explicit edit/cancel toggle over `name`, `contact` (`email`, `phone`, `website`, `linkedin`, `github`), `location` (`en`/`fr`/`pt-br`), `metadata` (`profilePicturePath`, `defaultLanguage`, optional `resumeMaxPages`, `websiteMaxProjects` with a hide-which-project prompt), and `i18n_strings` (`tagline`, `about`). The email address and every link are checked before they are saved, here and in the entries, and stored in the one form that the website and the documents can open. The phone number is chosen by its country and stored in its international form. Dates, countries, numbers, choices and the names an entry needs are checked the same way, in the forms and in the service, whoever wrote them. A link written by a model is kept only when the notes, the attachments or the profile name it.
    - **All 9 Embedded Collections:** `focusAreas` (rendered Lucide icons + searchable icon picker), `skills` (Hard vs. Soft pill colors, linked-only creation from Experiences/Projects, automatic dangling `techStackRefs` cleanup on delete), `languages` (localized `Native` toggle + `Framework / Standard` → localized `Proficiency Level` presets), `experiences`, `education`, `projects`, `volunteering`, `achievements` (multi-date `dateIssued[]`), and `interests`, with live `*bold*`/`**italic**` WYSIWYG editors + floating selection toolbar, formatted enum badges, selectable pill text, and retractable website metadata panels.
    - **Saved Document Archives & Portfolio Deploy:** Tabbed `Resumes & CVs` and `Cover Letters` archive supporting List vs. cached SSRF-safe PDF Page-1 preview Cards (`/api/profile/documents/{collection}/{doc_id}/preview.png`) that enlarge inside the app with page-by-page navigation and text that can be selected and copied, search, multi-criteria filtering (language, document type, application status, company, country, date range) & asc/desc sorting, safe deletion with Cloudinary cleanup, per-document and **Download all shown** downloads (to a picked folder, never overwriting), and one-click `pllima.com` GitHub Actions rebuilds.
- **Visual Media Manager (✅ Shipped):** Manage the profile photo and signature from the Career Database (automatic EXIF stripping, light copy for resumes, signature PDF). Cards show the cloud size, pixel size and upload date, with search, filters, sorting and pagination. A click enlarges the picture inside the app; only the "Open Image" / "Open PDF" button leaves it. Each file, or all the files shown, can be downloaded to a picked folder.
- **Deterministic JSON-to-LaTeX Template Engine & Cost-Efficient Regeneration (✅ Shipped for the Master CV):**
  - *Observed Cloud Gemini (`gemini-4-hydrogen`) baseline costs (pre-`v1.1.0` optimization):* `master_cv` × 3 languages ≈ **€1.00** (~€0.33/doc); `generalist_online_resume` × 3 ≈ **€0.36** (~€0.12/doc); targeted Resume + Cover Letter pair ≈ **€0.20** (~€0.10/doc). Compact single-language Cloud prompts (`-77%` to `-87%` template overhead), deterministic LaTeX scaffolding (`~380–590` output tokens offloaded), and strategy-aware `ThinkingLevel` (`low` on `master_cv`) shipped in `v1.1.0`.
  - *Cloud model since December 20, 2026:* `gemini-helium`, Google's successor to `gemini-4-hydrogen`. It accepts thinking levels only (a thinking budget is refused), which the app already sends. Measured by the owner on December 22, 2026: `generalist_online_resume` × 3 ≈ **€0.12–0.14** (~€0.04/doc; €0.15 on December 21 and €0.22 before the languages shared one choice of entries), `master_cv` × 3 **€0** (no model), a targeted resume with its cover letter ≈ **€0.23** (€0.25–0.28 while small page overflows still called the model), and Career Intake drafts from 3 prompts, one with follow-up questions, ≈ **€0.10**, with documents of very similar quality.
  - **One choice of entries for every language (✅ Shipped):** a resume made in several languages is selected once; the other languages take the same entries from the database and the model only translates the summary and the reasons. Entries with the same dates follow their English titles, so every language lists them in one order.
  - **The same entries when a resume is made again (✅ Shipped):** the next Generalist Online Resume can keep the entries of the last one saved, so only the texts corrected in the Career Database change, and a language added later matches the ones already saved. An entry that was renamed keeps the reason for choosing it. A summary that is still true is kept as it is, so such a run needs no model to plan it.
  - **Results before participation (✅ Shipped):** achievements with a prize, medal, ranking or selection are chosen before any that only says the person took part.
  - **Skills that match the page (✅ Shipped):** generalist, targeted and networking resumes list only the skills their own projects, experiences and summary prove, plus the stored ones a job description names. The app writes that section after the model answers.
  - **Achievements told once (✅ Shipped):** a one-page resume leaves out an achievement that one of its projects, experiences or degrees already names, in every language. The Master CV keeps them all.
  - **The Master CV without a model (✅ Shipped):** Python renders the whole Master CV from the verified MongoDB fields (institutions, companies, project titles, exact localized dates, clickable links, sorted skill lines, rankings and metrics, section scaffolding), so it costs nothing and cannot invent a date, drop a link or leave a section out. The same renderer now writes the one-page resumes, too: see Phase 3.
- **Multimodal Chat-Based Career Intake (✅ Shipped):** Open-text panel accepting raw notes plus pasted, dropped, or picked screenshots, certificates, PDFs, READMEs/Markdown, and source-code files to draft localized (`en`, `fr`, `pt-br`) `briefDescription`, `detailedDescription`, and `techStackRefs` for user review and one-click MongoDB commit:
  - **Same pipeline, now queued:** Cloud Gemini with PIIShield masking + native vision inputs, or Local Ollama with CPU-only Tesseract OCR (`keep_alive=0`, no vision-projector RAM spike). Attachments show as AI-chat-style chips (image thumbnails; PDF, Markdown, code, and text cards) and are read sequentially; the Job Description sidebar uses the same queue.
  - **STAR quality bar, where it fits:** Project, experience, education, and volunteering bullets follow Situation/Task → Action → Result with *bold* technologies and measurable results taken only from the input; achievements state a result or ranking only when given; languages, interests, and focus areas stay plain. Missing results come back as follow-up questions to answer in the notes before drafting again.
  - **Several entries per draft:** Multi-select `Target section(s)` drafts one entry per chosen section; auto-detect may split one record across sections (e.g. an award-winning project → `projects` + `achievements`, at most 6). Each entry gets its own review card, saved or discarded on its own, and the saved changes notice lists every change with the next steps said once: rebuilds, the LinkedIn export and, for projects, the GitHub section (the same notice follows manual edits in the Career Database).
  - **Review like a manual edit:** The draft opens in the Career Database form (one rich-text editor per bullet, timeline, links, skill picker, default-language translation references).
  - **Initiative and reviews:** Implied achievements and significant tagline/about improvements are drafted as *Suggested* entries; questions about whether sections are up to date are checked against the whole profile and answered in words, with updates only where needed.
  - **Change or remove stored entries:** Notes such as "update my Acme internship's end date" or "delete my chess interest" draft an `update` (only the changed fields, merged into the stored entry and reviewed in the usual form) or a `delete` (confirmed in its own card) of that entry. The assistant sees stored entries by id and label, plus the full content of up to 3 entries the notes name, PII-masked like the notes.
  - **Tagline & About:** A `Tagline & About` target (`profileCore`) rewrites the profile's tagline (one line) and about/summary seed (2-4 sentences) from the notes, merged into the current texts; STAR framing is optional there. Saved through Profile Core with the usual baseline-rebuild suggestion.
  - **Duplicate check (name and link only):** Before saving, a draft identical to a stored entry is explained and not saved; one with a similar name (any language, accents and case ignored) or the same link can be merged into that entry instead. Reliable for GitHub imports; entries from other documents worded differently are often missed. Comparing content rather than names is open work.
- **External Profile Synchronization:**
  - **GitHub (Official REST API):** ✅ **Import** — Career Intake's **Import from GitHub** attaches chosen public repositories (metadata + trimmed README) as Markdown files drafted into `projects` with the usual review, masking and duplicate checks. ✅ **Export** — the Career Database's GitHub panel publishes a localized profile README in the owner's layout, compared with the current one side by side (both scroll together), as Markdown or rendered, with badges loaded only on request (only its marked block is replaced on republish) and, under **Repository Details**, suggests a product-level description, topics, website and name per repository, applied field by field. Every write is confirmed. **Later:** a setup wizard for the README layout.
  - **LinkedIn Export Assistant (Policy-Safe):** ✅ Localized, character-limit-checked copy blocks for every LinkedIn profile section in the owner's layout, with skills as pills, suggested media and links, "changed since last copy" diffs, and one list of blocks with search, sorting, pagination and filters that follow the chosen section; the announcement post has its own tab. The model writes the headline, about, projects and awards on request, and announcement posts in up to three languages (`POST /api/linkedin/texts`, `POST /api/linkedin/posts`). Copy only: nothing is sent to LinkedIn.
  - **Accessibility & Security Audit:** ✅ The whole app works with the keyboard and screen readers (WCAG 2.1 AA, checked by the test suite), and the local API, LaTeX compilation, page fetching, desktop window and dependencies were hardened. *Next:* pin third-party GitHub Actions to exact commits.
  - **Every Window Size:** ✅ Every view and dialog fits from 320 to 2560 pixels wide, measured in a real browser by `npm run check:layout`.
  - **Manual Test Guide:** ✅ [MANUAL_TESTS.md](MANUAL_TESTS.md) covers every feature of the installed app, for other operating systems and later changes. `npm run check:app` does more than nine tenths of its tests by itself, with the real service and a real browser, here and in CI, and the tests badge counts them. *Next:* the first run on Fedora, Windows and macOS.
- **Installable Releases (✅ Shipped in `v2.1.0`):** The `.deb`, `.rpm`, `.AppImage`, Windows and macOS installers carry the backend frozen into a standalone program, so installing a release needs no Python or source code. On first run the app writes a commented settings file to the user's settings folder, which System Diagnostics open with **Open settings folder**, and keeps documents in the user's data folder; the `.deb` and `.rpm` pull in TeX Live and Poppler. A photo or signature missing from the computer leaves the document without it instead of failing the compile. The settings file is written at every start where it is missing, a value pasted after its `=` is used, and System Diagnostics say when a value sits on a line switched off by `#`. *Next:* signed Windows and macOS builds, and the settings form of **User Settings** (Phase 3) writing the same file.

---

### Phase 3 — Application Tracker, Assisted Applications, Daily Matched-Role Digest & Progressive Onboarding (from `v2.5.0`, 🚧 In Progress)

Started on December 24, 2026, after Phase 2 shipped.

- **Application Tracker (✅ Released in `v2.5.0`):** every position or event you save documents for has an application with its job posting, its status, the documents that were sent, questions and answers, company research and notes. The status is changed in plain words ("I was invited to an interview"), every step is kept and can be corrected, and another document can be written from the application. Postings are kept in English in one standard form, with their original text, and the answers, notes and company texts are translated. Job titles keep their original names until the interface itself has several languages. **In `v3.0.0`:** a position can be followed before any document is written for it, its stages can come in any order, and the **match score** says line by line how much of a posting the Career Database proves. A standard form says when the text of its posting was changed since, and can be written again. *Next:* contacts with dates to remember.
- **One-Page Resumes Without Free-Form LaTeX (✅ Released in `v3.0.0`):** the model answers only with the chosen entries, the summary and shortened bullets, and Python writes the plan and the page. This removes the mistakes that only free-form LaTeX can bring (merged dates, dropped links, omitted sections) for Paid Cloud, the Gemini Free Tier and Local Ollama alike, and takes one model call less per resume and language. The model still writes cover letters, and still helps with a page that does not compile or stays too long.
- **Learning From Past Applications (✅ Released in `v3.0.0`):** what was sent and what came of it decides which earlier documents and entries a new one learns from: those that got further first, then those without an answer, and rejected ones last. What a web search found about a company is kept for 90 days and used for the next document, and a question that was answered before comes with that answer as a suggestion. A resume can also start from the entries of an earlier one, which needs only a short call for its summary.
- **Links That Are Read on Request (✅ Released in `v3.0.0`):** the page of a pasted link is read after a click on **Read This Link** and used like an attached file, in the job description of the Document Studio, in the text of a job posting under Applications, in the notes for a networking handout, and in the notes of Career Intake, where a link to a repository leads to the import from GitHub. No run opens a link by itself any more. A page that cannot be used says why, and what to do instead.
- **Lists of Jobs, and Jobs That Only a Browser Shows (✅ Released in `v3.0.0`):** the job search of a company is read to its last page, as jobs with their places and contracts and without filters, and used for a networking handout. Jobs that a page holds as data are read as well. The Daily Digest below starts from the same reader (`src/utils/job_lists.py`, `src/utils/page_data.py`).
- **User Settings & First-Run Language Setup (Planned, moved from Phase 2; details to be discussed):** A **Settings** view (Main Menu + gear icon) holding every preference, and a short, skippable set of questions shown the first time the user opens a feature (Career Database, Career Intake, or Document Studio, whichever comes first), each answer editable later in Settings with a "Re-run setup" action.
  - **Working languages instead of the fixed `EN | FR | PT-BR`:**
    - *Career record languages:* which languages career entries are kept in (any of a curated BCP-47 list, e.g. `en`, `fr`, `pt-br`, `es`, `de`, `it`, `nl`; at least one), plus the **default/reference language** shown as the translation reference under each field.
    - *Document languages:* which of those the Document Studio generates in, with a default per document type (e.g. Master CV in every language, a targeted resume in the job posting's language).
    - *Interface language:* the app's own UI language, separate from the content languages.
  - **Where the choice applies:** every locale toggle and translation reference is built from the chosen languages; the Career Intake drafts only those languages (fewer tokens, faster Local Mode); writing rules ship as per-language packs (e.g. French non-breaking spaces before `:` / `;`, Brazilian Portuguese decimals); LaTeX `babel`/`polyglossia` options and date formats follow each language; the `pllima.com` export publishes only the enabled languages.
  - **Data-model impact:** `LocalizedString` / `LocalizedArray` maps are already keyed by language code, so no migration. Adding a language leaves its fields empty and flagged ("12 fields missing in Spanish", per section) with a reviewed **Translate missing fields** action (Cloud with PIIShield, or Local); removing one hides it without deleting the stored text unless the user explicitly asks to.
  - **Other suggested settings in the same view:** default AI provider, Gemini Free Tier fallback and Ollama models/`keep_alive`; resume page limit and website project cap (today in Profile Core); date format and region; theme; PIIShield fields to mask (e.g. a street address); a JSON backup export/import of the Career Database; a keyboard-shortcut reference; and resetting the first-run questions.
  - **Storage:** Phase 3 (single user) keeps settings in a local settings file through Tauri plus `professionals.metadata` for what documents need (e.g. working languages); Phase 4 moves them to per-user `userSettings.languagePreferences`.
  - **Open questions:** the language list offered at first; whether sections may use different languages; what happens to stored text in a removed language; how much of the UI is translated in the first version.
- **Daily Digest of Profile-Matched Roles (Job Discovery Engine):** Scheduled discovery backed by official ATS/public job APIs (Greenhouse, Lever, Ashby, RSS feeds) + the job searches of companies that the user names, read as lists by the reader of pasted links (`src/utils/page_reader.py`), scored against the user's MongoDB profile with the method of the match score and against the search preferences, delivered as an in-app **Daily Digest** view with one-click handoff into Document Studio.
  - **There already:** a list is read to its end as jobs with a title, an address, a place and a contract, whatever the site looks like, and a single job with its whole posting (`job_lists.py`, `page_data.py`).
  - **Still needed:** the addresses that are known already, so that each day only new jobs are opened and scored; the official interfaces of Greenhouse, Lever, Ashby, SmartRecruiters and Workday, first of all where a page is drawn only in a browser; a pause between requests, and an end at the first site that asks for one; and lists without the limit of 16,000 characters, which is there for what a model reads.
- **IDE-Style Just-in-Time Progressive Onboarding Wizards (Per-Module, First-Run Only):**
  - Inspired by modern developer IDEs (VS Code, JetBrains, Cursor): never block startup with a single monolithic questionnaire. Instead, each module presents a short, visual, skippable customization flow **once per user upon first entering that module from the Main Menu**, with every choice editable anytime in **Settings** (plus a "Re-run setup wizard" action):
    1. **Document Studio Setup Wizard** *(first entry to Document Studio)*:
       - *Step 1 — Visual Identity & Layout Gallery:* Render **4–6 concrete layout previews** backed by deterministic, pre-tested Python `latex_scaffold.py` presets (e.g., Executive Crimson Classic, Minimalist Clean ATS, Academic Structured, Modern Compact Engineering, Continental Photo Header, Sidebar Accent) plus accent palette and font pairing selection.
       - *Step 2 — Text Formatting & Micro-Typography Samples:* Interactive side-by-side concrete snippets comparing bullet density, metric emphasis, date alignment/format, and section divider styles.
       - *Step 3 — Writing Voice & Framing Examples (Resume / CV / Cover Letter):* Concrete paired writing examples (e.g., Quantitative Engineering Impact vs. Architectural/Leadership Narrative vs. Research Precision; concise vs. formal European cover-letter openings) compiled into compact prompt directives rather than raw prose.
    2. **Portfolio & LinkedIn Export Setup Wizard** *(first entry to Career Database & Portfolio Manager)*:
       - Configures default tone, narrative structure, length, hashtag/emoji policy, and target languages for LinkedIn export blocks and announcement drafts generated after adding or modifying portfolio/career entries.
    3. **Daily Job Digest Setup Wizard** *(first entry to Daily Digest)*:
       - Captures target roles & seniority bands, preferred countries/cities & remote/hybrid/onsite policy, contract types (`CDI`, internship, `alternance`, research, freelance), industry inclusions/exclusions, compensation floor, work authorization/language constraints, and digest cadence.
- **Live Application Copilot:** Interactive Q&A side panel grounded in the user's MongoDB record and fresh company research to draft open-ended screening answers during applications.
- **Human-in-the-Loop Application Assistant (Visible Playwright):** Pre-fills deterministic form fields and attaches PDFs in a visible Chromium session (only after unloading Ollama weights), pausing for logins, MFA, CAPTCHAs, ambiguous questions, and explicit final submission confirmation.
- **Multi-Machine Auth & Cloud Sync:** Hosted FastAPI auth/sync tier with OS-keychain sessions synchronizing user records and preferences across devices.

---

### Phase 4 — Multi-User Career Platform (`v4.0`)

- **Strict Multi-Tenant Isolation & Per-User Settings Persistence:** Server-enforced `ownerUserId` scoping across all MongoDB collections (`professionals`, `resumes`, `coverLetters`, `jobPostings`, `applications`, `userSettings`), per-user Cloudinary namespaces (`users/<userId>/...`), and user-scoped historical corpus calibration. Every module's onboarding completion state (`onboardingCompleted.<module>`) and customization choices (`studioPreferences`, `portfolioExportPreferences`, `jobDigestPreferences`) are saved per user and travel automatically across devices.
- **Zero-Database Self-Service Onboarding:** Upload existing PDF/DOCX/LaTeX resumes or LinkedIn exports to bootstrap a validated multilingual `professionals` profile with guided seniority and privacy preferences.
- **Template & Compute Flexibility:** Full deterministic `templateProfiles` engine powering the 4–6 visual layout presets selected in the Document Studio wizard, local-first vs. BYOK/metered cloud compute with sandboxed `-no-shell-escape` LaTeX workers, and GDPR/LGPD self-service data export and cascading account deletion.

---

## 3. System Topology

```mermaid
flowchart TB
    Desktop["Tauri 2 Desktop Application<br/>React 19 • TypeScript • Tailwind v4 • CodeMirror 6 • Poppler/pdf.js"]
    Desktop -->|"Typed REST + SSE (OpenAPI)"| Local["Local Python FastAPI Sidecar (Phase 1–4)<br/>• Local Ollama / Cloud Gemini + PII Shield<br/>• pdflatex, Poppler & PDF Hygiene<br/>• Visible Playwright Runner (Phase 3)<br/>• Phase 1–2 Direct DB / Cloudinary"]
    Desktop -.->|"HTTPS + OS-Keychain JWT (Phase 3–4)"| Cloud["Hosted FastAPI Sync Service (Phase 3–4)<br/>• Auth / Sessions & Multi-Machine Sync<br/>• 24/7 Job Discovery Scheduler<br/>• Multi-Tenant MongoDB Atlas & Cloudinary"]
```

---

## 4. Planned Database Collections

Every new collection is specified in `def-database-structure.md` before it is built. `jobPostings` and `applications` are (Phase 3). Decided for them:

- **A posting belongs to an application.** Both are created when the first document for a position is saved and published, and deleted together. The Daily Digest keeps what it finds elsewhere until the user writes a document for it.
- **Two words for the status**, how far an application got (`stage`) and what happens there (`state`), so that "rejected after the interview" and "chose another job" are not the same as "rejected" and "withdrawn". Every step stays in a history with its day.
- **`matchScore` belongs to the application**, because it depends on the person too. It is stored with every line, its reason and proof, the version of the method, what it was made from and the date. Scores of two methods are never compared.
- **No `url` and no `location`:** postings are taken down, so their text is kept, and the country comes from the app's list.

Planned:

| Collection | Phase | Key Fields |
| :--- | :---: | :--- |
| `users` / `sessions` | 3–4 | Account identity, encrypted OAuth/credentials, roles, revocable multi-device tokens |
| `userSettings` | 3–4 | `ownerUserId`, `professionalId`, `onboardingState` (`documentStudio`, `careerDatabase`, `jobDigest`), `languagePreferences` (`recordLanguages`, `defaultLanguage`, `documentLanguages`, `uiLanguage`), `studioPreferences` (`templateProfileId`, palette, typography, writingStyle), `portfolioExportPreferences` (LinkedIn tone/format), `jobDigestPreferences` (roles, locations, remote, contracts, exclusions, cadence), encrypted BYOK references, optional deploy webhooks |
| `templateProfiles` | 3–4 | Deterministic LaTeX scaffold presets (4–6 layout templates, color palettes, typography tokens, spacing rules) rendered by `latex_scaffold.py` |

### Open Decision — Where Data and Files Live

MongoDB Atlas and Cloudinary stay for the single-user part of Phase 3. The question comes back before the first hosted service (**Multi-Machine Auth & Cloud Sync**), because moving is cheapest before other people's data is in it.

- **References are no reason to move.** An application points at its posting, resume and letter, and MongoDB reads and checks such links well enough at this size. Career entries, with their languages and nested lists, suit documents.
- **What does count is separating people.** With shared collections, every query has to name its owner, and one that forgets it shows somebody else's career. A database with row-level security, such as PostgreSQL, refuses that by itself.
- **Files have to become private.** Today, anybody with the link of a PDF can open it. That is meant for the public resume, but not for a targeted resume or a cover letter.
- **Leaning toward** one service with PostgreSQL, private file storage and sign-in, hosted in the European Union, such as Supabase. Entries can stay documents in it (`jsonb`), and Cloudinary would go. The alternative is MongoDB with another file storage and a separate sign-in.
- **To keep the move small:** database access is already inside `src/db/` and should stay there. Cloudinary is less contained, because about a dozen modules know of it, so new code should not add to them. `pllima.com` reads the same database, so it moves together with the app.
- **To check before deciding:** regions and data processing terms, cost with the expected number of people, export and deletion of one person's data, and a trial move of a copy.

---

## 5. Hardware Bottleneck & Hybrid LLM Architecture

### Hardware Constraint Solved in Phase 1 (Option C Implemented)
Running `qwen3.5:9b` (~6.4–7.5 GiB weights + `8192`-token KV cache + 456M CLIP projector) on a 14 GiB usable RAM CPU-only laptop (Ryzen 7 5700U, 2 GiB swap) caused a ~20-minute OS memory/swap thrash freeze.

**Implemented Architecture (`v1.1.0` — Hybrid Cloud, Sticky Free Tier Fallback & Local Hardening):**
1. **Cloud Default (`GeminiAgent` Paid Tier + `PIIShield`):** Zero local LLM RAM overhead, Paid Tier 1 privacy guarantees, native Google Search Grounding, and reversible local masking of phone/email/address.
2. **Opt-in Gemini Free Tier Retry (`GEMINI_FREE_API_KEY`):** Kept out of the `Cloud | Local` header toggle; proposed inside `ErrorAlertBanner` when Paid Cloud hits spend-cap/credit/quota limits (with explicit Free Tier training-terms privacy disclosure and model-aware `thinking_budget` / `thinking_level` handling). If the Free Tier retry also fails, the banner escalates directly to Local Mode.
3. **Hardened Offline Local Mode (`qwen3.5:4b` / `qwen2.5-coder:7b` + Deterministic LaTeX Scaffold + Tesseract OCR):** Replaces verbose multi-language Cloud templates with compact single-language local prompts (~85–90% smaller), renders the canonical preamble and verified contact header deterministically in Python (`latex_scaffold.py`), runs at `OLLAMA_NUM_CTX=8192` / `OLLAMA_NUM_THREADS=6` / `OLLAMA_REASONER_THINK=false` / `OLLAMA_KEEP_ALIVE=0` (with recommended Ollama `OLLAMA_FLASH_ATTENTION=1` & `OLLAMA_KV_CACHE_TYPE=q8_0`), and auto-strips unsupported `think` parameters for non-thinking models like `qwen2.5-coder:7b`. See [BACKLOG_FIXES.md](BACKLOG_FIXES.md) for benchmark results and regression guards.
