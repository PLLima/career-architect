# Career Architect — Backlog & Permanent QA Regression Ledger

This document separates **active open work** (top) from **cost telemetry** and the **permanent QA regression ledger** (bottom). Every resolved bug remains permanently recorded with its commit hash, root cause, and automated test guard so future modifications never reintroduce fixed defects.

---

## 1. Open Backlog (Post-`v1.0.0`)

### Optional Local Host Upgrade: Pull `qwen2.5-coder:7b` & Enable Ollama `q8_0` KV Cache
- **Status:** Partially Shipped (`v1.0.1` code remediation shipped; host model download & systemd drop-in deferred due to ~78 KB/s throttled network during live pull).
- **Code Remediation Shipped (December 14, 2026):**
  - **Compact Single-Language Local Prompt Profile (`src/prompts/local_prompts.py`):** Cuts Stage 1 & Stage 2 prompt template overhead by **84–90%** (`targeted_resume`: 18,221 → 1,782 chars Stage 1; 22,439 → 3,026 chars Stage 2) and isolates target-language directives (`en`, `fr`, `pt-br`) to eliminate EN/FR/PT-BR mixing.
  - **Deterministic Gold-Standard LaTeX Scaffold (`src/utils/latex_scaffold.py`):** Generates the canonical crimson preamble, `lmodern` vector fonts, PDF metadata hygiene, optional `fontawesome5`/`babel` guards, TikZ circular photo / Anglo-Saxon / cover-letter verified candidate headers, and deterministic post-assembly repair (stripping code fences, duplicate preambles/headers, `[TARGET MATCH]`/`[Why?]` tags, leftover `**bold**` / `**Section**` markdown, unescaped `&`, and unclosed `itemize` blocks before section/entry boundaries).
  - **Ollama Runtime & Non-Thinking Model Hardening (`src/config.py`, `src/agents/base.py`):** Raised safe defaults to `OLLAMA_NUM_CTX=8192`, `OLLAMA_NUM_THREADS=6`, `OLLAMA_REASONER_THINK=false`, and `CODER_MODEL=qwen2.5-coder:7b` (active `.env` currently pinned to installed `qwen3.5:4b` until the 4.7 GB download finishes). Added automatic recovery + caching in `OllamaAgent` when non-thinking models reject Ollama's `think` parameter with HTTP 400.
  - **Live `qwen3.5:4b` Before-vs-After Benchmark (December 14, 2026, 14 GiB CPU host):**
    - Stage 1 Reasoner dropped from **~15 min (empty `think=True` overflow + malformed links)** to **2m 31s (151.3s)** with clean grounded Markdown, valid `[Why?]` tooltips, and zero cross-language leakage.
    - Full Stage 1 + Stage 2 pipeline dropped from **~35 min (41 compile errors, dropped `\documentclass`, `Candidate Name` / `123 Innovation Drive` hallucinations, truncated output)** to **6m 40s (400.3s)** with exact 1-page output, verified candidate header, and zero placeholder hallucinations; remaining small-model slips (`**bold**`, `**Section**`, bare `&`, unclosed `itemize`) are now deterministically repaired during assembly.
- **Remaining Host-Side Steps (when on fast network):**
  1. Run `ollama pull qwen2.5-coder:7b` (4.7 GB; resumes partial download) and uncomment `CODER_MODEL="qwen2.5-coder:7b"` in `.env` for dedicated 7B Stage 2 LaTeX generation.
  2. Add `/etc/systemd/system/ollama.service.d/override.conf` setting `OLLAMA_FLASH_ATTENTION=1` and `OLLAMA_KV_CACHE_TYPE=q8_0` (`sudo systemctl daemon-reload && sudo systemctl restart ollama`) so 8K–12K local KV caches stay under ~0.8 GiB RAM.

---

## 2. Observed Cloud Gemini Cost Telemetry (`gemini-4-hydrogen`)

| Workload | Observed Baseline Cost | Optimization Applied / Target |
| :--- | :---: | :--- |
| Master CV × 3 languages (`en`, `fr`, `pt-br`) | ~€1.00 (~€0.33 / doc) | `COMPACT_CLOUD_PROMPTS=true` (-84.7% S1 / -82.6% S2 template), `USE_LATEX_SCAFFOLD=true` (~590 output tokens offloaded), `ThinkingLevel.LOW` on Stage 1; Phase 2 deterministic builder targets ~90%+ reduction |
| Generalist Online Resume × 3 languages (`en`, `fr`, `pt-br`) | ~€0.36 (~€0.12 / doc) | Compact prompts (-85.7% S1 / -82.8% S2 template), deterministic scaffold, `ThinkingLevel.MEDIUM` on Stage 1 |
| Job Application (`targeted_resume` / `networking_resume`) + `cover_letter` | ~€0.20 (~€0.10 / doc) | Compact prompts (-76.6% to -86.5% input templates, -95.7% auto-repair), deterministic scaffold (~380–590 output tokens offloaded) |

---

## 3. Permanent QA Regression Ledger (`v1.0.0` — Resolved)

### Summary Index (December 13, 2026 Hardening & Release Polish)

| Area | Issue Resolved | Commit(s) | Automated Regression Guard |
| :--- | :--- | :---: | :--- |
| **Preview & Fonts** | WebKitGTK Canvas2D clipping on photo CVs & Type 3 PK bitmap fonts | `93e2c4f` | `test_compiler.py`, `test_cloudinary.py`, `PdfPreview.test.tsx` |
| **Skills & Privacy** | Soft skills leaking from `Core Competencies` into 1-page resumes | `7dfa8f6` | `test_sanitizer.py` |
| **Auto-Repair & Caps** | Manual compile/overflow repair + rigid 1-page cap for senior profiles | `ea4e9a5` | `test_compiler.py`, `test_api_repair.py` |
| **Clarifications** | Permanent-contract duration false positives & missing flexible prompts | `9b646a2` | `test_clarification.py` |
| **MongoDB & CDN** | Baseline singleton duplicates (`ObjectId`/legacy `_2026`/legacy `image` PDFs) + canonical slugs | `840f838` | `test_db_client.py`, `test_cloudinary.py`, `test_api.py` |
| **Idempotent Saves** | Duplicate DB rows on `Save & Publish` → `Save Both` & ambiguous feedback | `840f838`, `0329cbc` | `test_db_client.py`, `App.test.tsx` |
| **`pllima.com` Outage** | Blank white screen after rebuild (external `PLL-Portfolio` Vite chunk cycle) | *External* | Diagnosed via live bundle execution; added `verify-bundle.mjs` here (`cf14c05`) |
| **Compiler & Ollama** | `pdflatex` `UnicodeDecodeError` (`0x88`) crash & empty local `think=True` output | `350ea57`, `32ec204` | `test_compiler.py`, `test_agents.py`, `App.test.tsx` |
| **PDF Links & Tauri** | Shifted `pdfjs-dist` v6 link overlays & blocked `<a target="_blank">` in WebKitGTK | `0329cbc` | `pdfLinks.test.ts`, `App.test.tsx` |
| **Workspace Isolation** | Cross-category state leakage & premature empty CodeMirror/PDF panels | `32ec204` | `App.test.tsx` |
| **Text & Cursors** | Non-selectable headers/statuses/prose & inconsistent semantic cursors | `86d4d00` | `App.test.tsx` |
| **Clarification Typos** | Misspelled candidate inputs (e.g. `"5-6 monghts"`) passed verbatim to LLMs | `86d4d00` | `clarification.test.ts`, `test_prompts.py` |
| **Networking Handout** | Mandatory role, Cover Letter offered in-person, misaligned inputs, split URL box | `84ce93d`, `2480590`, `ab5f6e0` | `test_networking_context.py`, `formValidation.test.ts`, `App.test.tsx` |
| **Blueprint Markdown** | Raw `**` inside `[**Title**](url)` links, long code URL clipping, raw subtitle backticks | `3f43e90` | `blueprintMarkdown.test.ts`, `App.test.tsx` |
| **Error Alert UX** | Raw `ClientError: 429 RESOURCE_EXHAUSTED` dict dump with no recovery controls | `99c111f` | `errorDisplay.test.ts`, `App.test.tsx` |
| **Local PDF Export** | Missing single & batch save-to-local-folder workflow | `6057d8e` | `test_local_export.py`, `lib.rs`, `localExport.test.ts`, `App.test.tsx` |
| **CI & Release Hygiene** | Multi-stack CI badges, V8/Python coverage, circular chunk guard, `v1.0.0` badge | `cf14c05`, `4dea549` | `test_ci_scripts.py`, `App.test.tsx` |
| **CI & Multi-OS Release** | Missing `lmodern` in CI `pdflatex`, Tauri `beforeBuildCommand` CWD, matrix draft race, Node 20 action warnings | `v1.0.0` | `ci.yml`, `release.yml`, `tauri.conf.json`, `run-tauri.mjs` |
| **Local Qwen & Scaffold** | `num_ctx=4096` silent prompt truncation, EN/FR/PT-BR mixing, dropped preamble/header hallucinations, non-thinking model HTTP 400 | *Current* | `test_local_scaffold_and_prompts.py`, `test_agents.py`, `test_api.py` |
| **Gemini Free Retry UX** | Opt-in Paid → Gemini Free Tier (`GEMINI_FREE_API_KEY`, live-verified `gemini-3.5-flash-lite`) → Local Mode retry escalation + model-aware `thinking_level`/`thinking_budget` + test-fixture PII scrub | *Current* | `test_agents.py`, `test_health_probes.py`, `errorDisplay.test.ts`, `App.test.tsx`, `lib.rs` |
| **Cloud Cost & Coverage** | Applied compact single-language prompts + deterministic LaTeX scaffold + strategy-aware `ThinkingLevel` to Cloud Gemini (`USE_LATEX_SCAFFOLD`, `COMPACT_CLOUD_PROMPTS`); fixed `client.ts` consumed `Response` body bug on plain-text HTTP errors; enforced mandatory ≥ 95% coverage floor across Python, Frontend & CI (272 tests, ~97.5% combined); refactored `src/main.py` and decomposed `App.tsx` (2,806 → 1,196 lines) | *Current* | `test_agents.py`, `test_ci_scripts.py`, `test_local_scaffold_and_prompts.py`, `client.test.ts`, `StudioComponents.test.tsx`, `App.test.tsx` |

---

<details>
<summary><strong>Detailed Root Causes & Fixes — December 10, 2026 QA Batch (UI, Strategy & Multilingual LaTeX Audit)</strong></summary>

#### Interactive UX & In-Flight Workspace
- **Batch AI Repair (`Fix All with AI` / `Fix Both with AI`):** Sequential repair trigger across errored/overflowing batch documents in `DiagnosticsDrawer.tsx` and `App.tsx`, skipping already-clean slots.
- **Clear Stale Canvas in `PdfPreview`:** Cleared `container.innerHTML = ''` and hid `pdf-pages-container` immediately when `pdfUrl` resets to `null`.
- **Hide Empty Tab 2 Panels In-Flight:** Added `latex-processing-state` until Stage 2 emits code.
- **Safe Read-Only In-Flight Inspection:** Clickable completed batch pills in `StrategyBanner.tsx` allow inspecting finished slots (`Blueprint`, read-only `LaTeX`, `PDF Preview`, `Follow live`) while locking all mutating controls.
- **Pre-Generation Interactive Clarifications:** Implemented deterministic gap detection (`clarification_detector.py` + `POST /api/pipeline/clarify` + `ClarificationDialog.tsx`) scoped strictly to active runs without mutating MongoDB.

#### Strategy Routing & LaTeX Formatting Rules
- **Targeted ATS Leaking Networking Headline:** `App.tsx` now sends explicit `strategy: 'targeted_resume'` when `Networking Handout` is OFF so JD boilerplate (`"career fair"`) never triggers `SEEKING ...` headlines.
- **Summary Title, Emphasis & Indentation:** Standardized `Professional Summary` across all tiers (including `master_cv`), normalized `i18n_strings.about` & `tagline` `*bold*` markers in `data_sanitizer.py`, added `\noindent\hspace*{1.2em}` tab (flush-left reserved for `networking_resume`), and stripped `focusAreas` / `i18n_strings.tagline`.
- **Headers, Hyperlinks, Dates & Bullets:** Enforced `\quad \textbar \quad` separators across all languages, black clickable `\href{...}{\textcolor{black}{\textbf{...}}}` topic links on all resume tiers/languages, omitted Education start dates (including `master_cv`), wrapped right-aligned dates in `\mbox{...}`, formatted multi-date achievements strictly as year-only `YYYY \& YYYY` outside `itemize`, and enforced `\frenchbsetup{StandardItemLabels=true}` + `label=\textbullet` across all languages.

</details>

<details>
<summary><strong>Detailed Root Causes & Fixes — December 13, 2026 QA Batch (Detailed Forensic Log)</strong></summary>

- **WebKitGTK Preview Clipping (`93e2c4f`):** High-res/progressive `ProfilePhoto*.jpg` (~3812×3812) + Type 3 PK bitmap fonts exhausted WebKitGTK Canvas2D. Fixed via `ensure_vector_fonts()` (`lmodern`), `optimize_cached_profile_photo()` (600 px / 1000 px baseline RGB JPEGs), and Poppler PNG preview endpoint `/api/artifacts/{id}/pages/{n}.png`.
- **Database Skill Grounding (`7dfa8f6`):** Soft skills under `subCategory: "Core Competencies"` leaked into 1-page resumes. Fixed via `is_soft_skill_category()`, `audit_professional_skills()`, `master_cv` `Soft Skills` separation, and strict omission on 1-page tiers/cover letters.
- **Auto-Repair & Experience-Aware Caps (`ea4e9a5`):** Added `estimate_full_time_years_of_experience()` (2-page cap at ≥ 8 non-overlapping full-time YoE or explicit `metadata.resumeMaxPages`) and bounded `stream_compile_with_auto_repair()` (`MAX_AUTO_REPAIR_ATTEMPTS=2`).
- **Clarification Timing Rules (`9b646a2`):** Suppressed duration prompts on fixed ranges and permanent/CDI/CLT contracts (ignoring `'early-stage'`/`'mentor interns'` and experience-year prose) while prompting both start + duration on flexible postings.
- **Baseline Singleton Cleanup & Idempotent Saves (`840f838`, `0329cbc`):** Normalized 24-hex `professionalId` to `ObjectId`, queried `{"$in": [ObjectId, str]}` + versioned `^{tier}(?:_|$)` prefixes, swept legacy Cloudinary `raw` + `image` PDFs in `portfolio/resumes/{lang}`, standardized canonical `{master-cv|generalist-online-resume}_none_none_{lang}_resume.pdf` filenames, made saves idempotent by `(professionalId, finalOutput.pdfUrl)`, tracked `savedArtifactId` on the frontend, and live-verified strictly 6 baseline docs in MongoDB and 6 `raw` PDFs in Cloudinary.
- **`pllima.com` Blank White Screen (External `PLL-Portfolio` Diagnosis):** Verified `portfolio.json` and Cloudinary PDFs return HTTP 200. Proved crash inside `PLL-Portfolio`'s production bundle (`TypeError: Cannot read properties of undefined (reading 'createContext')` at `vendor-i18n-DoweqOgt.js:1:45561`) caused by circular `vendor-react` ↔ `vendor-i18n` `manualChunks`. Added `frontend/scripts/verify-bundle.mjs` here so `career-architect` enforces zero circular static chunk imports on every build.
- **`pdflatex` UTF-8 Crash & Empty Local Reasoner (`350ea57`, `32ec204`):** Added `encoding="utf-8", errors="replace"` to `pdflatex`/`pdfinfo` subprocesses, hardened `strip_thinking_blocks` for truncated `<think>`, added single `think=False` retry + descriptive `RuntimeError` in `OllamaAgent`, and pre-filled `fixFeedback` if a stream fails after emitting LaTeX.
- **PDF Link Overlays & Tauri External Links (`0329cbc`):** Replaced removed `pdfjs-dist` v6 `convertToViewportRectangle` with `viewport.transform` 2D affine projection in `pdfLinks.ts` and routed every `<a href>` across the app through `openViaTauriIfAvailable`.
- **4-Category Workspace Isolation & Empty-Panel Gating (`32ec204`):** Split workspace state into `targeted`, `networking`, `generalist`, and `master` buckets in `workspaceState.ts` preserved until app exit, hiding empty tabs/banners/CodeMirror/PDF/Diagnostics panels until output exists.
- **Selectable Text Audit & Typo Normalization (`86d4d00`):** Audited all UI components for `cursor-text select-text` vs. interactive cursors; added deterministic `normalizeClarificationAnswer()` (preserving valid FR/PT-BR words) plus prompt-level silent normalization.
- **Resume-Only 5-Field Networking Handout (`84ce93d`, `2480590`, `ab5f6e0`):** Added `networking_context.py` (`pdftotext` `.pdf`/`.txt`/`.md` upload extraction, `extract_urls_from_text`, SSRF-hardened `fetch_event_urls_context`), `POST /api/jd/extract-file`, web open-role discovery, resume-only Networking Handout mode hiding `Cover Letter`, bottom-aligned `Company *` + `Event Location / Country *` (`items-end`), and one unified optional `Context, Links & Notes (Optional)` field.
- **Blueprint Markdown Nested Links & Wrapping (`3f43e90`):** Recursively parsed inline tokens inside `[label](url)` links with inherited accent color, added `break-all` on inline `<code>` and `min-w-0` / `break-words` on cards, centered `? Why` tooltips, and replaced raw subtitle backticks with styled badges.
- **Structured `ErrorAlertBanner` (`99c111f`):** Added `errorDisplay.ts` + `ErrorAlertBanner.tsx` classifying 429 spend-cap, rate-limit, auth, and Ollama errors with `Switch to Local Mode` / `Switch to Cloud Mode`, Billing/Usage links, collapsible raw payload with Copy, and Dismiss.
- **Single & Batch Local PDF Folder Export (`6057d8e`):** Added `POST /api/artifacts/export-local`, `?download=true` attachment filenames, cross-platform Tauri `pick_local_folder` / `open_local_folder` commands, `localExport.ts` (Tauri + `showDirectoryPicker` + `<a download>` fallbacks), `Export PDF` / `Export Both PDFs` / `Export All PDFs (N)` toolbar buttons, and category-isolated confirmation banner with `Open Folder`.
- **CI `lmodern` & Multi-OS Tauri Release Fix:** Added Debian `lmodern` (`lmodern.sty`, skipped by `--no-install-recommends`) to `.github/workflows/ci.yml` so T1 `fontenc` tests compile in CI; modernized `timezone.utc` → `datetime.UTC` (`UP017` under Ruff 0.17+), pinned `[tool.ruff] target-version = "py312"` in `pyproject.toml`, and passed `--pythonpath "$(which python)"` to `pyright` in CI (no `.venv` directory on GitHub runners); set explicit `"cwd": "../frontend"` on `beforeDevCommand`/`beforeBuildCommand` in `src-tauri/tauri.conf.json`; updated `frontend/scripts/run-tauri.mjs` to execute `@tauri-apps/cli/tauri.js` via `process.execPath` with case-insensitive Windows `Path` preservation; updated `.github/workflows/release.yml` with a pre-matrix `create-release` job (`releaseId`), `projectPath: .`, `tauriScript: node frontend/scripts/run-tauri.mjs`, Ubuntu 24.04 AppImage flags (`NO_STRIP=true`, `APPIMAGE_EXTRACT_AND_RUN=1`, `libfuse2t64`, `xdg-utils`), a post-matrix `publish-release` job that flips `draft=false` only after all 3 OS builds succeed, and Node 24 GitHub Actions versions (`checkout@v6`, `setup-node@v6`, `setup-python@v6`, `upload-artifact@v7`, `download-artifact@v8`).

</details>
