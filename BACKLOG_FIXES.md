# Backlog & QA Fixes Tracker

This document tracks open backlog defects, observed Cloud API cost benchmarks, and the permanent QA regression ledger for **Career Architect**.

---

## 0. Open Backlog (Deferred — Scheduled for Post-`v1.0.0`)

### Local Ollama Model (`qwen3.5:4b` @ `num_ctx=4096`) Latency, Truncation & LaTeX Hallucinations
- **Status:** Open (Cloud Mode is unaffected and production-ready for `v1.0.0`; Local Mode remains an offline fallback until remediated).
- **Observed Behavior (December 13, 2026 live run on Targeted ATS Resume + Cover Letter):**
  - **Stage 1 Reasoner (~15 min):** `qwen3.5:4b` exhausted `OLLAMA_NUM_CTX=4096` with `think=True`, fell back to `think=False`, and emitted malformed blueprint syntax (e.g., `Why?](#summary-rationale) [Establishes...]` missing the opening `[`, unclosed `[https://www.centralesupelec.fr`).
  - **Stage 2 Coder — Targeted ATS Resume (~5 min + ~15 min across 2 auto-repair retries, 41 compile errors):** Omitted `\documentclass` and `\begin{document}`, mixed English/French/Portuguese text (`Master en Génie Logiciel`, `Bacharelado em Ciência da Computação`, `2021 -- Présent` in an EN resume), hallucinated unverified entries/dates (`UNICEF Humanitarian Crisis Response`, `2017 -- 2021`, `Python (&gt;99%)`), broke `\begin{tabular}` mid-row, and truncated before `\end{document}`.
  - **Stage 2 Coder — Cover Letter (2 auto-repair retries, 10 compile errors):** Ignored injected candidate header metadata and emitted placeholders (`Candidate Name`, `+33 1 23 45 67 89`, `candidate@example.com`, `[Company Legal Name]`, `123 Innovation Drive`), used invalid `\usepackage[hypersetup=...]{hyperref}`, and truncated mid-sentence (`I am drawn to \textbf{`) before `\end{document}`.
- **Root-Cause Diagnosis:**
  - `OLLAMA_NUM_CTX=4096` is smaller than the combined Stage 1/2 system prompt + candidate JSON + full LaTeX output (~5,000–7,500 tokens), causing Ollama to silently drop the prompt prefix (discarding `\documentclass`, verified header metadata, and language rules) and truncate generation mid-document.
  - At 4B parameters, instruction-following density for complex multi-constraint LaTeX generation is weak even when prompts fit cleanly.
- **Candidate Remediation Directions (to audit calmly in `v1.1.0`):**
  1. Benchmark quantized **6B–8B models in the 4–8 GB RAM tier** (e.g., `qwen2.5-coder:7b` for Stage 2 LaTeX and an 8B/7B instruct model for Stage 1) on the 14 GiB CPU host.
  2. Raise local context window to `8192–12288` while keeping memory bounded via `OLLAMA_KV_CACHE_TYPE=q8_0` (or `q4_0`) + `OLLAMA_FLASH_ATTENTION=1` + `OLLAMA_KEEP_ALIVE=0`.
  3. Introduce a compact local-only prompt profile (stripping redundant examples and injecting a fixed deterministic LaTeX preamble skeleton so the local model only fills structured sections instead of emitting the full preamble from scratch).

---

## 1. Interactive UX, Preview & In-Flight Workspace Behavior

- **Batch AI Repair Button (`Fix All with AI` / `Fix Both with AI`) — [FIXED in `DiagnosticsDrawer.tsx` + `App.tsx`]:**
  - Extended [DiagnosticsDrawer.tsx](file:///home/pllima0909/Documents/Git/ai-resume-agent/frontend/src/components/DiagnosticsDrawer.tsx) and [App.tsx](file:///home/pllima0909/Documents/Git/ai-resume-agent/frontend/src/App.tsx) so users can trigger `CoderAgent.fix_latex()` sequentially across all errored or 1-page-overflowing documents in a multi-document batch (`Fix All with AI (N)` / `Fix Both with AI` from both the Diagnostics drawer and Tab 2 toolbar) in one click, skipping already-clean documents.
- **Clear Stale Canvas in `PdfPreview` (Screenshot 1) — [FIXED in `PdfPreview.tsx`]:**
  - *Observed Bug:* `"No compiled PDF yet"` placeholder rendered above a previously rendered PDF `<canvas>` when `pdfUrl` reset to `null`.
  - *Fix ([PdfPreview.tsx](file:///home/pllima0909/Documents/Git/ai-resume-agent/frontend/src/components/PdfPreview.tsx)):* Cleared `container.innerHTML = ''` inside the `!pdfUrl` early return and hid `pdf-pages-container` whenever `!pdfUrl`.
- **Hide Empty Code/PDF/Diagnostics Boxes While Pipeline Runs (Screenshot 12) — [FIXED in `App.tsx`]:**
  - *Observed Behavior:* Running a full pipeline while on `2. LaTeX & Preview` displayed empty `CodeMirror 6`, `PDF Preview`, and `Compiler & AI Repair (0 errors)` boxes before any Stage 2 LaTeX or compile output existed for the active slot.
  - *Fix:* Mirrored Stage 1's `blueprint-processing-state` pattern on Tab 2 (`latex-processing-state`) so empty editor/preview/diagnostics boxes stay hidden while in-flight without LaTeX output, showing a single focused progressing status view until Stage 2 emits code.
- **Safe Read-Only Inspection of Finished Documents During Multi-Slot Runs — [FIXED in `App.tsx`, `StrategyBanner.tsx`, `LatexEditor.tsx`]:**
  - Completed batch pills (`ready` / `error`) in `StrategyBanner` are now clickable during multi-slot runs to safely inspect finished documents (`Blueprint` viewer, selectable read-only LaTeX source with `Mod-Enter` blocked, `PDF Preview` zoom and clickable links, plus a `Follow live` toggle) without background stream events yanking focus away.
  - All pipeline-interrupting or state-mutating actions (`Edit Raw`, editing LaTeX, `Recompile`, `Fix with AI`, `Save`, `Save All/Both`, sidebar form edits, `Clear`, `Cloud`/`Local` switch) remain strictly locked/disabled until the batch finishes or is aborted.
- **Application-Wide Mouse Cursor Audit (Screenshots 2 & 3) — [FIXED across `StrategyBanner`, `PdfPreview`, `LatexEditor`, `BlueprintViewer`, `StudioHeader`, `JobConfigSidebar`, `DiagnosticsDrawer`, `App`]:**
  - Applied `cursor-text select-text` to copyable banner prose (`rationale`, `company_summary`, `engineering_focus`, `corpus_precedent`), diagnostic error/detail text, and sidebar helper hints, `cursor-default select-none` to static metadata pills/badges, `cursor-pointer` / active `cursor-default` to completed batch pills, and `cursor-not-allowed` to unfinished/locked batch pills across Linux, macOS, and Windows.

---

## 2. Pre-Generation Interactive Clarification (`ROADMAP.md` Phase 1 Backlog) — [IMPLEMENTED]

- Implemented zero-token deterministic gap detection ([clarification_detector.py](file:///home/pllima0909/Documents/Git/ai-resume-agent/src/utils/clarification_detector.py) + `POST /api/pipeline/clarify`) and a skippable [ClarificationDialog.tsx](file:///home/pllima0909/Documents/Git/ai-resume-agent/frontend/src/components/ClarificationDialog.tsx) modal ahead of Stage 1 in `Job Application` mode (bypassed completely for Baseline CVs):
  - Detects missing preferred start date (with editable suggestion inferred from `education.timeline.courseworkEndDate`), missing internship/contract duration, subjective role/company motivation (for Cover Letters and sparse Networking Handouts without prior employer history), and foreign-country visa/relocation mentions.
  - Injects non-empty answers as a scoped `[Candidate Clarifications]` block into the outgoing run context without mutating the sidebar JD or permanent MongoDB `professionals` records, and supports one-click **Skip & Generate**.

---

## 3. Strategy Routing & Targeted vs. Networking Separation

- **Targeted ATS Summary Leaking Networking Headline (Screenshot 11) — [FIXED end-to-end in `App.tsx`, `company_research.py`, `gemini_research.py`, and prompts]:**
  - *Observed Bug:* Targeted ATS application runs occasionally prepend `SEEKING 2027 OFF-CYCLE INTERNSHIP: ... -- 5--6 MONTHS -- START: JUL/AUG 2027` at the top of `Professional Summary`, which belongs exclusively to `networking_resume`.
  - *Root Cause ([App.tsx](file:///home/pllima0909/Documents/Git/ai-resume-agent/frontend/src/App.tsx) & [company_research.py](file:///home/pllima0909/Documents/Git/ai-resume-agent/src/utils/company_research.py)):* When `Networking Handout (In-Person)` is toggled `OFF`, `buildGenerateRequest()` still sends `strategy: 'auto'` rather than `'targeted_resume'`, allowing `_resolve_tier("auto", role, jd)` to flip standard job applications into `networking_resume` whenever keywords like `"career fair"` appear inside boilerplate text.
  - *Fix:* Send explicit `'targeted_resume'` when `Networking Handout` is `OFF` (reserving `'networking_resume'` strictly for explicit user selection while still auto-resolving cultural standard and language), and strictly forbid `SEEKING ...` headlines in `targeted_resume`, `generalist_online_resume`, and `master_cv`.

---

## 4. LaTeX Generation, Sanitizer & Prompt Formatting Fixes

### Summary Section & Emphasis Rules
- **`Summary` vs. `Professional Summary` Title (Screenshot 4) — [FIXED in `strategy_rules.py`]:**
  - `MASTER_CV_STRATEGY` Rule 2 in [strategy_rules.py](file:///home/pllima0909/Documents/Git/ai-resume-agent/src/prompts/strategy_rules.py) currently specifies `Summary`, causing English Master CVs to emit `\section{Summary}` instead of `\section{Professional Summary}`. Standardize all tiers (`master_cv`, `generalist_online_resume`, `targeted_resume`, `networking_resume`) to `Professional Summary` (localized: `Profil professionnel` [FR], `Resumo Profissional` [PT-BR]).
- **MongoDB `i18n_strings.about` Rendered Italic Instead of Bold (Screenshots 4, 7, 9) — [FIXED in `data_sanitizer.py`]:**
  - *Root Cause ([data_sanitizer.py](file:///home/pllima0909/Documents/Git/ai-resume-agent/src/utils/data_sanitizer.py)):* `_PROSE_EMPHASIS_FIELDS` omitted `"about"` and `"tagline"`, leaving MongoDB's single-asterisk `*...*` bold spans inside `i18n_strings.about` unnormalized, so Stage 2 converted them into `\textit{...}` instead of `\textbf{...}`. Added `"about"` and `"tagline"` to `_PROSE_EMPHASIS_FIELDS`.
- **Professional Summary Paragraph Indentation Tab (Screenshots 7 & 9) — [FIXED in prompts]:**
  - Add a subtle first-line indentation tab (`\hspace*{1.2em}` or `\indent`) at the start of the `Professional Summary` paragraph across `master_cv`, `generalist_online_resume`, and `targeted_resume` (leaving `networking_resume` flush-left for its bold uppercase availability headline).
- **Remove Hallucinated `focusAreas` Blocks (Screenshot 7) — [FIXED in sanitizer + prompts]:**
  - French and Portuguese Master CVs emitted unsolicited `Apprentissage automatique : ...` / `Áreas de Foco:` lines below the summary from MongoDB `focusAreas` (and prepended `i18n_strings.tagline`). Stripped `"focusAreas"` and `i18n_strings.tagline` completely in `compact_professional_data_for_llm()` across all strategies/document types, and every resume strategy, the Coder prompt, and the Reasoner prompt now explicitly forbid focus-area lists.

### Header & Hyperlinks Across Languages and Tiers
- **Missing `|` Separators on French Continental / Master CV Headers (Screenshot 6) — [FIXED in `coder_prompts.py`]:**
  - `master-curriculum-vitae_..._fr_resume.tex` separated header contact channels with `\quad` instead of `\quad \textbar \quad`. Enforce uniform `\quad \textbar \quad` separators on every line across all photo-bearing and photo-free headers in `en`, `fr`, and `pt-br`.
- **Missing Topic Hyperlinks in French & Non-Master Resumes (Screenshots 7 & 9) — [FIXED in sanitizer + prompts]:**
  - `fr` Master CV omitted `\href{...}{...}` links on Education institutions and Project/Achievement titles even though MongoDB URLs were present and `en`/`pt-br` included them. Ensure verified entry URLs (`institutionUrl`, `url`, `certificateUrl`) render as clickable hyperlinks across all resume tiers (`master_cv`, `generalist_online_resume`, `targeted_resume`, `networking_resume`) and all languages (`en`, `fr`, `pt-br`).

### Dates, Achievements & Line Wrapping
- **Omit Education Start Dates on Master CV (Screenshot 5) — [FIXED in sanitizer + prompts]:**
  - EN Master CV emitted `Sep 2025 -- Expected: Jun 2027` and `Aug 2024 -- Completed: Jun 2025`. Remove Education start dates on `master_cv` as well so every resume tier displays strictly `Expected: [Abbr. Month] [Year]` / `Completed: [Abbr. Month] [Year]` (localized in FR/PT-BR).
- **Achievement Date Wrapping & Escaping / Link Color Bug (Screenshot 8) — [FIXED in prompts: `\mbox{}` dates + black `\href` titles]:**
  - *Observed Bug:* In PT-BR Master CV, wrapping the long `\textbf{\href{...}{Bolsa de Excelência BRAFITEC}}` line caused the bold title to turn crimson (`urlcolor=secondary`) and split `Set` / `2025` across lines (`Set` on the right margin of line 2, `2025` stranded on line 3).
  - *Fix:* Wrap right-aligned date tokens in `\mbox{...}` (`\hfill \textcolor{darkgray}{\mbox{Set 2025}}`) so month + year never split across lines, keep achievement styling/linking uniform and readable without mid-phrase line tears, and escape special characters consistently across `href` labels.
- **Multi-Date Achievements Format (`YYYY \& YYYY` Only) (Screenshot 10) — [FIXED in sanitizer + prompts]:**
  - *Observed Bug:* Achievements spanning multiple dates (`Concurso Canguru de Matemática Brasil`) rendered `Nov 2018 -- Nov 2019` instead of `2018 \& 2019`, and PT-BR Generalist omitted `\textbar{}` and `\textit{}` on the award/eventType subtitle while placing achievements inside an `itemize` list.
  - *Fix:* Whenever an achievement has two or more dates, format strictly year-only numbers separated by `\&` (`2018 \& 2019`, `2015 \& 2016`), NEVER `--`, and enforce uniform `\par\vspace{...}\noindent\textbf{Event} \textbar{} \textit{Role/Type} \hfill \textcolor{darkgray}{\mbox{Date}}\par` formatting across all tiers.

### Bullet Symbol Audit & Resume Consistency
- **Full Audit of Bullet Point Symbols Across Strategies & Languages — [FIXED in prompts: `\frenchbsetup{StandardItemLabels=true}` + explicit `label=\textbullet`]:**
  - *French En-Dash (`--`) Bullets:* `\usepackage[french]{babel}` automatically replaces `\labelitemi` bullets (`\bullet`) with en-dashes (`--`) unless `\frenchbsetup{StandardItemLabels=true}` is declared in the French preamble.
  - *Missing Bullets on Education/Entries (PT-BR Generalist):* PT-BR `generalist_online_resume` emitted unbulleted plain paragraphs under CentraleSupélec and UFRGS while EN used `\begin{itemize}...\item`. Enforce consistent `\textbullet` nested lists across Education, Projects, and Experience for every strategy and language (and keep `label={}` strictly for flat `Technical & Language Skills` and `Interests` lists).

---

## 5. Observed Cloud Gemini Cost Telemetry (`gemini-4-hydrogen`, December 10, 2026)

| Workload | Observed Cost | Per-Document Average | Roadmap Priority |
| --- | --- | --- | --- |
| Master CV × 3 languages (`en`, `fr`, `pt-br`) | ~€1.00 | ~€0.33 / doc | Phase 2 deterministic/cached Master CV builder (~90%+ reduction target) |
| Generalist Online Resume × 3 languages (`en`, `fr`, `pt-br`) | ~€0.36 | ~€0.12 / doc | Tighten payload compaction + reduce baseline token overhead |
| Job Application (`targeted_resume` / `networking_resume`) + `cover_letter` | ~€0.20 | ~€0.10 / doc | Keep compaction & caching efficient ahead of high-volume Phase 3 runs |

---

## 6. Permanent QA Regression Ledger (December 13, 2026 — Resolved)

Every issue diagnosed during December 13 live QA sessions is permanently recorded here with its root cause, resolution commit, and regression safeguard so future modifications never reintroduce it.

### A. Early December 13 Hardening (`93e2c4f` – `9b646a2`)
- **Continental / Master CV PDF Preview Clipping in WebKitGTK — [FIXED in `93e2c4f`]:**
  - *Root Cause:* High-resolution/progressive embedded `ProfilePhoto*.jpg` files (~3812×3812) and Type 3 PK bitmap font fallbacks exhausted WebKitGTK's Canvas2D command buffer in `pdfjs-dist`.
  - *Fix & Regression Guard:* Added `ensure_vector_fonts()` (`\usepackage{lmodern}` alongside T1 `fontenc`), `optimize_cached_profile_photo()` (600 px / 1000 px baseline RGB JPEGs without touching Cloudinary originals), and Poppler PNG rasterization (`GET /api/artifacts/{id}/pages/{n}.png`) with `pdfjs-dist` canvas fallback (`tests/test_compiler.py`, `tests/test_cloudinary.py`, `PdfPreview.test.tsx`).
- **Database Skill Grounding & Soft Skill Separation — [FIXED in `7dfa8f6`]:**
  - *Root Cause:* Soft skills stored under `subCategory: "Core Competencies"` leaked into 1-page resumes/networking handouts, and `master_cv` mixed soft skills into hard competencies.
  - *Fix & Regression Guard:* Added `is_soft_skill_category()`, `audit_professional_skills()`, `master_cv` `Soft Skills` separation, and strict soft-skill omission on all 1-page tiers and cover letters (`tests/test_sanitizer.py`).
- **Automatic LaTeX Compile-Error & Page-Overflow Self-Repair + Experience-Aware Page Caps — [FIXED in `ea4e9a5`]:**
  - *Root Cause:* Users had to manually click `Fix with AI` on compile errors and 1-page overflows, and the 1-page ceiling did not distinguish early-career vs. senior (`>= 8` non-overlapping full-time YoE) professionals.
  - *Fix & Regression Guard:* Added `estimate_full_time_years_of_experience()`, `resolve_max_pages()`, and bounded automatic `stream_compile_with_auto_repair()` (`MAX_AUTO_REPAIR_ATTEMPTS=2`) with transparent `stage="repair"` SSE updates (`tests/test_compiler.py`, `tests/test_api.py`).
- **Clarification Timing Detection on Fixed Ranges, Permanent Contracts & Flexible Postings — [FIXED in `9b646a2`]:**
  - *Root Cause:* Permanent/CDI/CLT contracts occasionally triggered `preferred_duration` when JD text mentioned mentoring interns, while flexible postings skipped duration/start prompts.
  - *Fix & Regression Guard:* Added explicit fixed-range suppression, permanent-contract duration suppression (ignoring experience years and `'early-stage'`/`'mentor interns'` prose), and dual flexible start/duration detection (`tests/test_clarification.py`).

### B. December 13 Live QA Batch (`840f838` – `84ce93d`)
- **Baseline Singleton Duplicates (`ObjectId` vs. `str`), Legacy `_2026` Templates, Legacy Cloudinary `image` PDFs & Canonical Baseline Slugs (Screenshot 12) — [FIXED in `840f838`]:**
  - *Root Cause:* `save_document` stored `professionalId` as `str` while legacy MongoDB baseline docs stored `ObjectId` + `generalist_online_resume_2026` / `master_cv_2026`, so `build_baseline_singleton_filter` missed all 6 legacy rows; legacy Cloudinary files were `resource_type="image"` without folder prefix in `public_id`; baseline defaults used `generalist-software-engineer` / `master-curriculum-vitae` with `country="france"`.
  - *Fix & Regression Guard:* Normalized valid 24-hex `professionalId` to `ObjectId` while querying `{"$in": [ObjectId, str]}` and versioned `templateUsed` prefixes (`^{tier}(?:_|$)`), added `CloudinaryClient.cleanup_superseded_baseline_assets()` sweeping both `raw` and legacy `image` uploads in `portfolio/resumes/{lang}`, standardized baseline filenames to `YYYY-MM-DD_HH-MM-SS_{master-cv|generalist-online-resume}_none_none_{lang}_resume.pdf`, and live-verified strictly 6 baseline docs in MongoDB and 6 `raw` baseline PDFs in Cloudinary (`tests/test_db_client.py`, `tests/test_cloudinary.py`, `tests/test_api.py`).
- **Duplicate MongoDB Rows on `Save & Publish` Followed by `Save Both` & Ambiguous Batch Save Feedback (Screenshot 9) — [FIXED in `840f838` + `0329cbc`]:**
  - *Root Cause:* `save_resume` and `save_cover_letter` always called `insert_one`, and `handleSaveBatch` re-uploaded slots that had already been saved with the same `artifact_id`.
  - *Fix & Regression Guard:* Made MongoDB `save_resume` and `save_cover_letter` idempotent by `(professionalId, finalOutput.pdfUrl)` (updating in place without deleting the active Cloudinary asset), added frontend `savedArtifactId` tracking in `App.tsx` to skip already-saved slots during `Save Both` / `Save All`, and added an explicit multi-document confirmation banner (`batch-save-banner`) listing every saved PDF (`tests/test_db_client.py`, `frontend/src/App.test.tsx`).
- **`pllima.com` Blank White Page After Portfolio Rebuild (Screenshot 13) — [DIAGNOSED — External `PLL-Portfolio` Vite Chunk Cycle]:**
  - *Root Cause:* Verified `https://pllima.com/data/portfolio.json` and all 3 Cloudinary `publicResumes` PDFs return HTTP 200 cleanly. The blank white screen is an uncaught boot exception in `PLL-Portfolio`'s Vite production bundle (`TypeError: Cannot read properties of undefined (reading 'createContext')` at `vendor-i18n-DoweqOgt.js:1:45561`) caused by a circular ESM chunk import between `vendor-react` (`import {g as ia} from "./vendor-i18n-..."`) and `vendor-i18n` (`import {r as $} from "./vendor-react-..."`) introduced by `PLL-Portfolio`'s `manualChunks` configuration. Requires fixing `vite.config.ts` inside `PLL-Portfolio` so React and `react-i18next` never form a circular chunk graph.
- **`pdflatex` `UnicodeDecodeError` Crash Aborting Auto-Repair & Empty Local Ollama Stage 1 Output (Screenshots 3 & 4) — [FIXED in `350ea57` + `32ec204`]:**
  - *Root Cause:* `subprocess.run(..., text=True)` in `src/utils/pdf_compiler.py` decoded `pdflatex` stdout with strict UTF-8, crashing on raw non-UTF-8 byte `0x88` before structured `CompileResult` diagnostics or automatic repair could run. Simultaneously, `OllamaAgent.generate(..., think=True)` on `qwen3.5:4b` returned `""` when thinking exhausted `OLLAMA_NUM_CTX=4096`, causing Stage 2 to receive an empty blueprint and hallucinate `\begin{verbatim}` without `\documentclass`.
  - *Fix & Regression Guard:* Added `encoding="utf-8", errors="replace"` to `pdflatex` and `pdfinfo` subprocess calls; hardened `strip_thinking_blocks` for truncated `<think>` tags; made `OllamaAgent.generate` retry once with `think=False` when `think=True` yields empty output and raise a clear `RuntimeError` if still empty; pre-filled `fixFeedback` in `App.tsx` whenever a stream error occurs after LaTeX has already been emitted (`tests/test_compiler.py`, `tests/test_agents.py`, `frontend/src/App.test.tsx`).
- **Misplaced PDF Preview Hyperlink Overlays (Screenshot 7) — [FIXED in `0329cbc`]:**
  - *Root Cause:* `pdfjs-dist` v6 removed `PageViewport.convertToViewportRectangle()`, causing `pdfLinks.ts` to fall back to an unscaled `[x1, height - y1, x2, height - y2]` calculation (missing the `1.15x` render scale and shifting links down by ~118 px).
  - *Fix & Regression Guard:* Applied `viewport.transform` 2D affine matrix (`[a, b, c, d, e, f]`) with `viewport.scale` fallback in `frontend/src/utils/pdfLinks.ts` (`frontend/src/utils/pdfLinks.test.ts`).
- **Broken `Open Cloudinary PDF` & External Anchors in Tauri WebView (Screenshot 8) — [FIXED in `0329cbc`]:**
  - *Root Cause:* `<a target="_blank">` links in `App.tsx`, `StrategyBanner.tsx`, and `BlueprintViewer.tsx` did not invoke `openViaTauriIfAvailable(url)`, so WebKitGTK blocked external navigation.
  - *Fix & Regression Guard:* Audited every `<a href>` across `frontend/src/` and routed all external URLs through `openViaTauriIfAvailable` (`frontend/src/utils/pdfLinks.test.ts`, `frontend/src/App.test.tsx`).
- **Cross-Category Workspace Leakage & Premature Empty Editor/Preview Boxes (Screenshots 11 & 14) — [FIXED in `32ec204`]:**
  - *Root Cause:* All workflow modes shared a single `docs`/`strategyResolution` state object, leaking Targeted ATS banners onto Baseline CVs and Generalist Online outputs onto Master Reference CV, while empty Tab 2 CodeMirror/PDF/Diagnostics panels rendered before any generation occurred.
  - *Fix & Regression Guard:* Partitioned workspace state into 4 isolated in-memory categories (`targeted`, `networking`, `generalist`, `master`) in `frontend/src/utils/workspaceState.ts` preserved until app exit, and hid workspace tabs, `StrategyBanner`, and empty CodeMirror/PDF/Diagnostics panels until output exists for the active category (`frontend/src/App.test.tsx`).
- **Non-Selectable Header, Processing Status & Active Banner Labels (Screenshots 1, 2 & 5) — [FIXED in `86d4d00`]:**
  - *Root Cause:* `select-none` on `StudioHeader` `<header>` and `cursor-default select-none` on static banner/processing labels prevented text selection.
  - *Fix & Regression Guard:* Audited all UI components (`StudioHeader`, `StrategyBanner`, `DiagnosticsDrawer`, `PdfPreview`, `JobConfigSidebar`, `ClarificationDialog`, `App`) so all non-interactive prose, titles, statuses, badges, and diagnostics use `cursor-text select-text` while interactive controls keep `cursor-pointer select-none` and disabled controls keep `cursor-not-allowed select-none` (`frontend/src/App.test.tsx`).
- **Misspelled / Incomplete Candidate Clarification Answers (Screenshot 6) — [FIXED in `86d4d00`]:**
  - *Root Cause:* Informal user entries such as `"5-6 monghts"` were injected verbatim without deterministic spelling normalization or explicit LLM typo-correction guidance.
  - *Fix & Regression Guard:* Added deterministic `normalizeClarificationAnswer()` in `frontend/src/utils/clarification.ts` (preserving valid FR/PT-BR words) plus explicit `[Candidate Clarifications]` silent typo-normalization rules in `src/prompts/reasoner_prompts.py`, `src/prompts/coder_prompts.py`, and synced `agent-system-prompts.md` (`frontend/src/utils/clarification.test.ts`, `tests/test_prompts.py`).
- **Event-Driven Networking Handout Workflow, PDF/URL Ingestion & Web Open-Role Discovery (Screenshot 10) — [FIXED in `84ce93d`, refined in `2480590` & `ab5f6e0`]:**
  - *Root Cause:* Networking Handouts initially forced a mandatory `Job Title`, kept `Cover Letter` selectable alongside in-person handouts (silently making `Job Description & Context` mandatory whenever Cover Letter remained checked), misaligned `Company *` vs. two-line `Event Location / Country *` inputs, and split URLs and notes into two separate textareas.
  - *Fix & Regression Guard:* Added `src/utils/networking_context.py` (`extract_text_from_uploaded_file` via `pdftotext` for `.pdf`/`.txt`/`.md`, `extract_urls_from_text`, SSRF-hardened `fetch_event_urls_context` blocking private/loopback/link-local IPs), `POST /api/jd/extract-file`, optional `event_name` / `event_urls` request fields, and web open-role discovery in `GeminiCompanyResearcher` & `CompanyResearchClient`. Refined the Networking Handout sidebar to resume-only (auto-deselecting and hiding `Cover Letter` when `Networking Handout (In-Person)` is ON), bottom-aligned `Company *` and `Event Location / Country *` via `items-end`, and consolidated strictly to 5 fields (`Event / Occasion (Optional)`, mandatory `Company *`, mandatory `Event Location / Country *`, `Target Role Focus (Optional)`, and a single unified optional `Context, Links & Notes (Optional)` textarea accepting notes, career/event URLs automatically extracted on both frontend & backend, `.pdf`/`.txt`/`.md`, and screenshots) (`tests/test_networking_context.py`, `tests/test_api.py`, `frontend/src/utils/formValidation.test.ts`, `frontend/src/App.test.tsx`).
- **Blueprint Markdown Nested Bold Links, Long Inline-Code URL Clipping & Raw Subtitle Backticks — [FIXED in `3f43e90`]:**
  - *Root Cause:* `blueprintMarkdown.ts` parsed `[**Title**](https://...)` into plain link text without recursively parsing inline formatting, inline `<code>` tags lacked `break-all` (causing long LinkedIn URLs to stretch list cards and clip text / `? Why` badges on the right edge), and the Stage 1 subtitle rendered literal backticks around `[TARGET MATCH]` and `[SECONDARY ENTRY]`.
  - *Fix & Regression Guard:* Parsed link labels recursively into `children: InlineToken[]` rendered with inherited accent color inside `BlueprintViewer.tsx`, added `break-all` to inline `<code>` and `min-w-0` / `break-words` across list cards, centered `? Why` tooltips safely on desktop, and styled the Stage 1 subtitle tags as matching inline badges (`frontend/src/utils/blueprintMarkdown.test.ts`).
- **Raw Unstructured Cloud Spend-Cap / Quota Error Banner (`429 RESOURCE_EXHAUSTED`) — [FIXED in `99c111f`]:**
  - *Root Cause:* `App.tsx` rendered raw backend exceptions (`ClientError: 429 RESOURCE_EXHAUSTED. {'error': ...}`) in a flat single-line banner with no title, recovery actions, or dismiss control.
  - *Fix & Regression Guard:* Added pure `parseStudioError()` (`frontend/src/utils/errorDisplay.ts`) and `ErrorAlertBanner.tsx` to classify monthly spend-cap, rate-limit, auth, and local Ollama errors into scannable cards with extracted human messages, one-click `Switch to Local Mode` / `Switch to Cloud Mode`, Google Billing / AI Studio links routed through Tauri, collapsible `Technical details` with Copy button, and Dismiss (`frontend/src/utils/errorDisplay.test.ts`, `frontend/src/App.test.tsx`).
- **Missing Single & Batch Local Folder PDF Export — [FIXED in `6057d8e`]:**
  - *Root Cause:* Compiled PDFs could only be published to MongoDB/Cloudinary without a direct option to save either one PDF or the entire batch into a user-selected local folder.
  - *Fix & Regression Guard:* Added `POST /api/artifacts/export-local` and `?download=true` disposition (`src/api/app.py`, `src/api/pipeline_helpers.py`), cross-platform Tauri 2 native folder picker & opener commands (`pick_local_folder` / `open_local_folder` in `src-tauri/src/lib.rs` with Linux `zenity`/`kdialog`, macOS `osascript`, and Windows PowerShell `FolderBrowserDialog`), `frontend/src/utils/localExport.ts` (Tauri folder export with Chromium `showDirectoryPicker` and `<a download>` browser fallbacks), and `Export PDF` / `Export Both PDFs` / `Export All PDFs (N)` toolbar buttons plus category-isolated confirmation banner with `Open Folder` (`tests/test_local_export.py`, `src-tauri/src/lib.rs`, `frontend/src/utils/localExport.test.ts`, `frontend/src/App.test.tsx`).
