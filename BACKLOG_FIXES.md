# Backlog & QA Fixes Tracker

This document tracks visual, UX, prompt, LaTeX, and cost-optimization issues identified during live testing (December 10, 2026), together with near-term interactive workflow enhancements prioritized before Phase 2.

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
