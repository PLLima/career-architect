# Career Architect — Backlog & Permanent QA Regression Ledger

This document separates **active open work** (top) from **cost telemetry** and the **permanent QA regression ledger** (bottom). Every resolved bug remains permanently recorded with its commit hash, root cause, and automated test guard so future modifications never reintroduce fixed defects.

---

## 1. Open Backlog (Post-`v1.1.0`)

### ✅ Manual QA Gate — Career Intake Before LinkedIn / GitHub Sync (Passed December 17, 2026)
- **Status:** ✅ Run by the user on December 17, 2026; its findings became the second QA round below (section 3), after which GitHub sync and the LinkedIn export assistant shipped.
- **Commit a Career Intake entry end-to-end:** Draft an entry, commit it with **Commit to Career Database**, then confirm it in the Career Database (card, edit modal, linked/new skills, translation references, website settings) and in a regenerated Master CV and Generalist Resume (accept or decline the rebuild prompt).
- **Exercise more drafting cases:** Every target section (projects, experiences, education, achievements, volunteering, languages, interests, focus areas) plus auto-detect; notes-only vs. screenshots vs. PDFs vs. Markdown/code attachments; Cloud Gemini (PIIShield masking + native vision) vs. Local Ollama (CPU-only Tesseract OCR, `keep_alive=0`); and the STAR loop (**Answer in notes** → **Draft Entry** again) to confirm results are never invented and bullets follow Situation/Task → Action → Result.
- **Job Description import queue:** Mixed drops of more than 5 screenshots, text PDFs and scanned PDFs (expect the "No text could be extracted" message), Markdown/code files, and a **Retry with Gemini Free Tier** while other files are queued.

### ⏳ Manual Follow-Up — Second QA Round Features on Real Data
- **Career Intake:** several target sections at once and auto-detect splitting one record (an award-winning project → project + achievement); notes asking to update or delete a stored entry; the **Tagline & About** target.
- **GitHub:** **Import from GitHub** with a real account (forks, archived repositories, long READMEs); publish the profile README with `GITHUB_PROFILE_TOKEN` (first publish replacing a README without markers, then a republish keeping text outside them); ask for suggestions on a few repositories, apply some, and rename one that a project links to.
- **LinkedIn:** paste each block into LinkedIn and confirm the limits still match its editor; check the "Changed since last copy" flags after editing an entry.
- **Desktop input on real WebKitGTK:** `Ctrl+V` of copied files and screenshots and drag-and-drop from the file manager (automated tests only simulate the webview events).

### 📌 Decision — GitHub Repository Settings Are Suggestions Only (Implemented)
- **Owner's decision (December 18, 2026):** the system must **never write a project's `briefDescription` to a repository description automatically**. Since the third QA round, **External Profiles → GitHub → Repository Details** suggests a description, topics, website and name per repository; the user picks, edits and confirms.
- **Suggestion style:** general and product-level, not the career-entry wording (the prompt holds the owner's reference example).
- **Limit:** neither the REST nor the GraphQL API exposes the Releases/Deployments/Packages sidebar toggles, so those stay advice with a link. Keep the confirmation dialog for every write.

### Duplicate Check Beyond Names (Known Limitation)
- **Today:** similar entries are found by comparing name fields (similarity ≥ 0.8) and links. It works for GitHub imports, but entries drafted from CVs, certificates or reports with another title are often missed (third QA round).
- **Option:** compare dates, organization, skills and description too, or ask the model, which already sees every stored label, to name the entry a draft repeats.

### Cloudinary Profile Photo Originals (Observation, Not Implemented)
- **Context:** Visual Media now reports real sizes (`6770330`): Cloudinary keeps the original upload (e.g. a **9.82 MB** profile photo) while the local LaTeX cache is **~136 kB**.
- **Option:** Downscale/re-encode originals on upload (e.g. long edge ≤ 2000 px, quality ~85) to cut Cloudinary storage and bandwidth; the LaTeX pipeline already uses its own optimized cache. Awaiting a decision.

### Local Ollama Host Upgrade & Fallback Reality (`qwen3.5:4b` + `qwen2.5-coder:7b`)
- **Status:** ✅ Shipped & Live-Benchmarked (December 14, 2026) — emergency offline fallback verified; Cloud Gemini remains primary.
- **Host & Runtime Shipped:**
  - Pulled `qwen2.5-coder:7b` (`4.7 GB`) alongside `qwen3.5:4b` (`3.3 GB`), enabled `/etc/systemd/system/ollama.service.d/override.conf` (`OLLAMA_FLASH_ATTENTION=1`, `OLLAMA_KV_CACHE_TYPE=q8_0`), and configured `OLLAMA_NUM_CTX=8192`, `OLLAMA_NUM_THREADS=6`, `OLLAMA_KEEP_ALIVE=0`.
  - **Root-Cause Remediation from Live Manual Testing:** On the full 15-project MongoDB profile, unpruned `targeted_resume` JSON pushed Stage 1 prompts past `8192` tokens, causing silent KV-cache eviction (hallucinated education/dates, `quant_ib` enum leaked as employer name, unescaped `Unity/C#` triggering ~10 min of auto-repair retries, duplicate signature name). Fixed deterministically via JD-relevance local budget compaction (`compact_professional_data_for_llm(..., local_budget_jd=...)`, cutting local targeted prompts from ~11.5K tokens to ~4.7K tokens), skipping raw `.tex` corpus exemplars in Local Mode, human-readable employer archetype labels in `format_strategy_context_block`, bare `#` escaping (`C#` → `C\#`), and cover-letter signature deduplication.
  - **Honest Hardware Trade-Off:** Even without freezes or compile crashes, 7B CPU-only inference remains slow (~7 min single doc / ~15–20 min dual-doc on Ryzen 7 5700U); Local Mode is positioned strictly as an emergency offline fallback behind Cloud Gemini Paid and opt-in Free Tier retry.

---

## 2. Observed Cloud Gemini Cost Telemetry (`gemini-4-hydrogen`)

| Workload | Observed Baseline Cost | Optimization Applied / Target |
| :--- | :---: | :--- |
| Master CV × 3 languages (`en`, `fr`, `pt-br`) | ~€1.00 (~€0.33 / doc) | `COMPACT_CLOUD_PROMPTS=true` (-84.7% S1 / -82.6% S2 template), `USE_LATEX_SCAFFOLD=true` (~590 output tokens offloaded), `ThinkingLevel.LOW` on Stage 1; Phase 2 deterministic builder targets ~90%+ reduction |
| Generalist Online Resume × 3 languages (`en`, `fr`, `pt-br`) | ~€0.36 (~€0.12 / doc) | Compact prompts (-85.7% S1 / -82.8% S2 template), deterministic scaffold, `ThinkingLevel.MEDIUM` on Stage 1 |
| Job Application (`targeted_resume` / `networking_resume`) + `cover_letter` | ~€0.20 (~€0.10 / doc) | Compact prompts (-76.6% to -86.5% input templates, -95.7% auto-repair), deterministic scaffold (~380–590 output tokens offloaded) |

---

## 3. Permanent QA Regression Ledger (`v1.0.0` – `v1.1.0` — Resolved)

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
| **Cloud Cost & Coverage** | Applied compact single-language prompts + deterministic LaTeX scaffold + strategy-aware `ThinkingLevel` to Cloud Gemini (`USE_LATEX_SCAFFOLD`, `COMPACT_CLOUD_PROMPTS`); fixed `client.ts` consumed `Response` body bug on plain-text HTTP errors; enforced mandatory ≥ 95% coverage floor across Python, Frontend & CI (274 tests, ~97.5% combined); refactored `src/main.py` and decomposed `App.tsx` (2,806 → 1,196 lines) | `2ad9297`..`3211de1` | `test_agents.py`, `test_ci_scripts.py`, `test_local_scaffold_and_prompts.py`, `client.test.ts`, `StudioComponents.test.tsx`, `App.test.tsx` |
| **Manual QA Layout & Local Budget Audit** | Fixed `.00` integer decimals on Gemini Free Tier (`4,000.00`/`50.00%`), global `\parindent=0pt` + `\setlist[itemize]`, reverse-chronological/multi-line skills/courseworkEndDate rules, Knuth flush-right-on-wrap `\resumeAchievement` dates, balanced Anglo-Saxon/Cover-Letter/Master-CV margins + `\widowpenalty=10000` (eliminating FR Master CV page-6 widow), `quant_ib` human-readable label, bare `C#` escaping, duplicate cover-letter signature dedup, and 8K Local Mode JD-budget compaction | `a1ba82f` | `test_local_scaffold_and_prompts.py`, `test_company_research.py`, `test_api.py` |
| **Free Tier Stickiness, Markdown & Single-Month Dates** | Made `activeGeminiTier` sticky per workspace so follow-up Stage 2 and `Fix with AI & Recompile` stay on Gemini Free Tier instead of snapping back to exhausted Paid `gemini-4-hydrogen` (escalating cleanly to `Retry in Local Mode` on Free Tier failure); mapped upstream `429`/`502`/`503`/`504` errors to native FastAPI `HTTPException` responses with zero ASGI tracebacks (`_call_with_upstream_error_mapping`); suppressed raw `.tex` exemplars on Free Tier Stage 1 + added explicit Markdown-only Reasoner mandate and spaced ` -- ` cover-letter en-dashes; collapsed `startDate == endDate` single-month timelines across all strategies (fixing PT-BR `Dez de 2026 – Dez de 2026` duplicates); added `sanitize_repaired_latex_body()` to escape bare `#`/`&` after `\begin{document}` on repaired LaTeX | `9499726`, `f46b360` | `test_local_scaffold_and_prompts.py`, `test_api_repair.py`, `App.test.tsx` |
| **Free-Tier-Only Date Collapse & Anglo-Saxon Floor** | Scoped strictly to `gemini_tier == "free"` (zero change to Paid `gemini-4-hydrogen` or Local Ollama): deterministically collapse `courseworkEndDate` → `endDate` in `data_sanitizer.py` (preventing `Expected: Jun 2027 & Dec 2028`) and add explicit Anglo-Saxon completeness/rendering floor guardrails (mandatory Summary, exact `Mon YYYY` dates, preserved `\href` URLs, verified achievement metrics) in `local_prompts.py`, `reasoner.py`, and `coder.py`; documented the Phase 2 deterministic JSON-to-LaTeX renderer in `ROADMAP.md`; bumped release version to `v1.1.0` | `9bcae89`, `45f4224` | `test_local_scaffold_and_prompts.py`, `test_api_repair.py`, `test_agents.py`, `App.test.tsx` |
| **Phase 2 Milestone 1 — App Shell & Career Database CRUD** | Added `src/db/professional_crud.py`, `src/api/profile_schemas.py`, `src/api/profile_routes.py` (8 `/api/profile*` routes aligned verbatim with `def-database-structure.md` across Profile Core, all 9 embedded arrays `focusAreas`/`skills`/`languages`/`experiences`/`education`/`projects`/`volunteering`/`achievements`/`interests` with dangling `techStackRefs` cleanup, saved `resumes`/`coverLetters` archives, and `pllima.com` deploy), plus React `MainMenuHome`, `StudioHeader` navigation switcher preserving in-memory Studio state, and modular `CareerDatabaseView` (`ProfileCoreEditor`, `SectionItemModal`, `LocalizedFields`, `ArchivedDocumentsView`) | `5912914`, `a2c443c`, `486f9fd` | `test_profile_crud.py`, `CareerDatabaseView.test.tsx`, `client.test.ts`, `App.test.tsx` |
| **Phase 2 Milestone 1 — Database UX, Rich Text & Archive Overhaul** | Added `*bold*`/`**italic**` renderer + WYSIWYG `RichTextEditor` with floating selection toolbar, uniform `items-end`/`h-8` form alignment, locked read-only `ProfileCoreEditor`, human-readable enum labels (`Language Course`, `Hard Skill`, `Master CV`, etc.) + `cursor-text select-text` pills, `pllima.com`-matched Hard vs. Soft skill colors, linked-only skill creation inside Experience/Project modals (removing standalone Add Skill), localized Language `Native` toggle + Framework → Proficiency presets, rendered Focus Area Lucide icons + searchable `LucideIconPicker`, retractable website metadata on cards and modals, SSRF-hardened cached `GET /api/profile/documents/{col}/{id}/preview.png` Poppler thumbnail route (plus Tauri CSP `img-src`), tabbed List/Cards `ArchivedDocumentsView` with multi-criteria filtering & asc/desc sorting, and AI-view-scoped `Cloud \| Local` header switcher | `a19258d`, `12481ce`, `e18dcd7`, `a00d628` | `careerRichText.test.ts`, `RichTextEditor.test.tsx`, `CareerDatabaseView.test.tsx`, `ArchivedDocumentsView.test.tsx`, `test_profile_crud.py`, `client.test.ts`, `App.test.tsx` |

### Summary Index (December 17, 2026 Career Database, Intake & Cross-Platform UX Batch)

| Area | Issue Resolved | Commit(s) | Automated Regression Guard |
| :--- | :--- | :---: | :--- |
| **CI Health** | Pylint `R0801` duplicate-code failures and frontend coverage below the 95% floor | `92b8609` | `tests/shared_fixtures.py`, `client.test.ts`, `ProfileCoreEditor.test.tsx`, `MultimodalIntakeView.test.tsx` |
| **Profile Core Layout** | Identity & Contact / Localized Bio card content not vertically centered; Profile Picture Path shown as raw text instead of a compact link like Website/LinkedIn | `087813a`, `b7c101d` | `ProfileCoreEditor.test.tsx`, `displayLinks.test.ts` |
| **Visual Media Sizes** | Cards showed the local LaTeX cache size in binary KiB labelled "KB" instead of the real Cloudinary size | `6770330` | `byteSize.test.ts`, `MediaManagerView.test.tsx`, `test_media_manager.py` |
| **Undo / Redo** | `Ctrl+Z` / `Cmd+Z` (and `Ctrl+Shift+Z`, `Ctrl+Y`, `Cmd+Shift+Z`) did nothing in Career Database rich-text fields | `8a4e8dc` | `editHistory.test.ts`, `RichTextEditor.test.tsx` |
| **Rich Clipboard** | Copying partly bold/italic text and pasting into a rich field lost the formatting (now via a private MIME type plus HTML from browsers, Google Docs and office suites) | `8e71a5d` | `richClipboard.test.ts`, `RichTextEditor.test.tsx` |
| **Page-Cap Wording** | Unclear "YoE" abbreviation in the resume page-cap selector | `7e2acfd` | `ProfileCoreEditor.test.tsx` |
| **Archive Scale** | Saved Documents Archive loaded every LaTeX body (capped at 120 records) and rendered all cards at once; now a slim projection without a cap plus pages of 12/24/48/96 | `7d4d2ef`, `2bce565` | `test_profile_crud.py`, `pagination.test.ts`, `ArchivedDocumentsView.test.tsx` |
| **Cursors** | Arrow cursor while selecting text across WebKitGTK/WKWebView/WebView2 (global `cursor: auto` + I-beam on badges and pills) | `9e8ae9d` | `CareerDatabaseView.test.tsx`, `MultimodalIntakeView.test.tsx` |
| **User-Facing Copy** | Implementation-specific subtitles (MongoDB field names, Cloudinary paths) shown to users | `bc20f05` | `ProfileCoreEditor.test.tsx`, `MediaManagerView.test.tsx`, `ArchivedDocumentsView.test.tsx`, `CareerDatabaseView.test.tsx` |
| **Test Stability** | Full-flow component tests timing out under coverage load | `527daa6` | `frontend/vite.config.ts` |
| **Translation References** | No default-language text under localized fields while translating (LinkedIn-style references, per bullet and for untranslated extras) | `c1744ed` | `translationReference.test.ts`, `LocalizedFields.test.tsx` |
| **Intake Draft Persistence** | Career Intake notes and attachments lost when switching to Document Studio or Career Database | `fa7f95c` | `App.test.tsx` |
| **Attachments on Every Desktop** | `Ctrl+V` and drag-and-drop of files did nothing in Career Intake and the GTK picker hid `.md` files; file-manager paths are now read via the Tauri `read_local_attachment` command (extension whitelist, 10 MiB cap, regular files only) | `a4dcb09`, `afea723` | `localAttachments.test.ts`, `lib.rs` tests, `test_networking_context.py`, `MultimodalIntakeView.test.tsx`, `StudioComponents.test.tsx` |
| **Attachment Previews & Queue** | Imports gave no feedback; now AI-chat-style chips (image thumbnails; PDF/Markdown/code/text cards) with a sequential queue in Career Intake and the Job Description sidebar (screenshot batches of 5, Free Tier retry updates the chip, empty PDFs reported) | `c14e2e9`, `ebe704d` | `AttachmentChips.test.tsx`, `useContextImportQueue.test.ts`, `MultimodalIntakeView.test.tsx`, `StudioComponents.test.tsx`, `App.test.tsx` |
| **Intake Review Editor** | Lowercase `projects • gemini` badges; single "one bullet per line" textarea showing raw `*asterisks*`; now the Career Database form with one rich editor per bullet | `5d7fb50`, `269110a` | `providerLabel.test.ts`, `MultimodalIntakeView.test.tsx` |
| **STAR Drafting** | Intake bullets were not structured as STAR and lacked results; now STAR rules, no invented numbers, `star_gaps` follow-up questions and Markdown backticks removed | `6781ad8` | `test_career_intake.py`, `starFollowUps.test.ts`, `MultimodalIntakeView.test.tsx` |


### Summary Index (December 17, 2026 Second QA Round — Database, Intake & Profile Sync)

| Area | Issue Resolved | Commit(s) | Automated Regression Guard |
| :--- | :--- | :---: | :--- |
| **Header Centering** | View switcher (with or without `Cloud \| Local`) not centered in the window | `493a6c4` | `App.test.tsx` |
| **Dropdowns & Cursors** | Native selects with inconsistent cursors; labels showing the I-beam | `54a3d01` | `SelectMenu.test.tsx` |
| **Translation Alignment** | Side-by-side fields (company/location, ...) misaligned when only one showed a default-language reference | `c678d7d` | `SectionModalForms.test.tsx` |
| **Bullet Editors & Website Panel** | Bullet editors lacked the bold/italic hint, tooltip and language pills; Brief Website Description outside the website panel | `0957698` | `SectionModalForms.test.tsx`, `CareerDatabaseView.test.tsx` |
| **Section Browsing** | No filters, sorting or pagination in the nine Career Database sections | `5afaf12` | `sectionBrowse.test.ts`, `CareerDatabaseView.test.tsx` |
| **Studio Clean-Up** | Obsolete "Stage 1 Only: Draft Blueprint" shortcut | `33ca853` | `App.test.tsx`, `StudioComponents.test.tsx` |
| **File Drops** | Dropping a file navigated the whole app to it; now a full-window overlay routes drops to the active view | `8d92fd9` | `FileDropLayer.test.tsx`, `MultimodalIntakeView.test.tsx` |
| **Paste** | `Ctrl+V` pasted file paths or nothing instead of attaching copied files and screenshots | `b28d984` | `localAttachments.test.ts`, `MultimodalIntakeView.test.tsx` |
| **Attachment Speed** | Markdown/text files were read on attach (slow); now attached instantly and read at Draft/Generate, with Retry; job context no longer copied into the text box or counted | `6f443b4` | `useAttachmentList.test.ts`, `jobContextAttachments.test.ts`, `App.test.tsx` |
| **Chat Box Shortcuts** | No undo/redo or `Ctrl+Enter` send in the chat-style boxes | `950c4fc` | `useTextHistory.test.tsx` |
| **Website Project Cap** | No limit on projects shown on the website; the (n+1)th now asks which to hide (API `409` otherwise) | `c6a55dc` | `test_website_slots.py`, `websiteSlots.test.ts` |
| **Duplicate Entries** | Identical or similar entries could be added again from the database or Career Intake | `de9366b` | `test_entry_similarity.py`, `similarEntries.test.ts`, `DuplicateEntryDialog.test.tsx` |
| **Multi-Section Intake** | One target section per draft; now "Target section(s)" multi-select and auto-detect splitting one record | `7c46f17` | `test_career_intake.py`, `MultimodalIntakeView.test.tsx` |
| **STAR Scope** | STAR enforced everywhere; now required for projects/experiences/education/volunteering, optional for achievements and the tagline/about | `14cc618` | `test_career_intake.py` |
| **Intake Updates & Deletes** | Notes could not change or remove stored entries | `3600516` | `test_intake_changes.py`, `MultimodalIntakeView.test.tsx` |
| **Tagline & About** | Tagline and about/summary seed could not be rewritten by the Career Intake | `832db3f` | `test_career_intake.py`, `MultimodalIntakeView.test.tsx` |
| **User Settings Plan** | Fixed `EN \| FR \| PT-BR`; roadmap now plans first-run working-language questions and a Settings view | `f71e2f6` | *Docs* |
| **GitHub Import** | Repositories had to be described by hand; **Import from GitHub** attaches metadata + README briefs to the Career Intake | `dcea036` | `test_github_profile.py`, `GitHubImportDialog.test.tsx` |
| **GitHub Export** | No profile README or repository description sync; marked-block README publishing and description updates after confirmation | `2d72248` | `test_github_profile.py`, `githubReadme.test.ts`, `GitHubSyncView.test.tsx` |
| **LinkedIn Export** | No LinkedIn assistant; copy-only, limit-checked blocks with change diffs and post drafts | `699dc7b` | `linkedinExport.test.ts`, `wordDiff.test.ts`, `LinkedInExportView.test.tsx` |
| **Release Polish** | Shared `useEscapeKey`, `errorMessage`, `togglePillClass` and GitHub API headers; Career Database sidebar extracted to `DatabaseSidebarNav` | *This round's final refactor commit* | Full suites (Python ≥ 95%, frontend ≥ 95% lines) |

### Summary Index (December 20, 2026 Third QA Round — Media, Profiles, Intake & Accessibility)

| Area | Issue Resolved | Commit(s) | Automated Regression Guard |
| :--- | :--- | :---: | :--- |
| **Last Database Section** | Returning to the Career Database opened the section the Career Intake last linked to (e.g. Languages) instead of the last one open | *pending* | `App.test.tsx` |
| **External Links** | Plain links (Open my LinkedIn profile, View on GitHub) did nothing in the desktop window; every external link now opens in the system browser | *pending* | `useExternalLinks.test.tsx` |
| **Enlarged View** | Clicking a saved document or media preview opened its link; it now enlarges in the app over a blurred background, page by page for documents (arrow keys, Home/End, Esc) | *pending* | `Lightbox.test.tsx`, `ArchivedDocumentsView.test.tsx`, `test_profile_crud.py` |
| **Visual Media Manager** | Cached size and Copy URL box removed; cloud size, pixel size and upload date shown, with hover zoom, search, filters, sorting, pagination and an Open button | *pending* | `MediaManagerView.test.tsx`, `test_media_manager.py` |
| **Shared Browsing** | Filters, sorting and pagination were tied to Career Database sections; one generic module now serves every list | *pending* | `sectionBrowse.test.ts`, `MediaManagerView.test.tsx` |
| **Drag-and-Drop** | Drops showed the overlay but attached nothing on Linux: the webview does not hand the files to the page. The Linux window now reports the file paths itself; Windows and macOS keep page drops | *pending* | `FileDropLayer.test.tsx`, `test_tauri_config.py` |
| **Attachment Preview** | Images attached to the chat boxes could not be checked; clicking a thumbnail now enlarges it | *pending* | `AttachmentChips.test.tsx` |
| **Intake Initiative** | Awards implied by a project, experience or degree were not drafted, and new or deleted facts never updated the tagline/about; both now come as **Suggested** drafts next to the chosen sections | *pending* | `test_intake_changes.py`, `MultimodalIntakeView.test.tsx` |
| **Intake Reviews** | Asking whether sections are up to date returned nothing: the assistant saw only entry labels and an unchanged tagline was dropped silently. It now sees a digest of the whole profile and always replies | *pending* | `test_intake_changes.py`, `MultimodalIntakeView.test.tsx` |
| **Intake Entry Limit** | Choosing more than 4 target sections drafted only the first 4 | *pending* | `test_intake_changes.py` |
| **Saved Banner** | The dismiss X wrapped below long text; it stays at the top right corner | *pending* | `MultimodalIntakeView.test.tsx` |
| **Commit All** | Several drafted entries, deletions included, had to be saved one by one; **Commit All to Database** saves them in order and stops at questions or errors | *pending* | `MultimodalIntakeView.test.tsx` |
| **Plain Setup Messages** | GitHub, Cloud Mode, Free Tier, database, Cloudinary and website-update messages named `.env` and its keys. They now say what is not set up and point to the README, where the setup steps are. | *pending* | `test_user_facing_texts.py` (scans every backend sentence and every interface line), `errorDisplay.test.ts`, `GitHubSyncView.test.tsx` |
| **GitHub Profile README** | The generated README was a plain Markdown list, far simpler than the owner's hand-made one. It now follows that layout: centered greeting and contact badges, About Me bullets, a Technical Arsenal of brand badges, a Featured Projects table and a closing line, with a picker for the projects to feature. Brand badges are found in every language, and a double degree is mentioned only when the profile says so. | *pending* | `githubReadme.test.ts`, `techBadges.test.ts`, `GitHubSyncView.test.tsx` |
| **Repository Details** | Repository descriptions copied the project's STAR-like career entry and covered nothing else. The renamed section suggests a product-level description, topics, website and name per repository, shown when a repository is opened and applied one by one, with search, filters, sorting and pagination. Renames relink the stored project and are refused for repositories the app depends on. | *pending* | `test_repository_suggestions.py`, `test_github_profile.py`, `repositoryDetails.test.ts`, `GitHubSyncView.test.tsx` |
| **LinkedIn Style & Browsing** | LinkedIn blocks repeated the brief, used • bullets and buried skills in the description. They now follow the owner's LinkedIn layout (sectioned about, – lines, Activities and societies, coursework and projects), with skills as pills copied one by one, suggested media and links per entry, and search, filters, sorting and pagination in every section. | *pending* | `linkedinStyle.test.ts`, `linkedinExport.test.ts`, `linkedinBrowse.test.ts`, `linkedinMedia.test.ts`, `LinkedInExportView.test.tsx` |
| **Formatting After Emojis** | Bold and italic applied to text after an emoji landed a few letters off, because the editor counted an emoji as one character and the browser as two or more. Both now count the same way. | *pending* | `careerRichText.test.ts` |
| **LinkedIn Drafts & Posts** | Posts were one plain text per language with the entry's bullets. They now follow the owner's format (one block per language, bold opening line, team voice, shared links and hashtags, attachment ideas), and a model can write them as well as the headline, about, projects and awards, from stored facts only and with unsourced numbers flagged. | *pending* | `test_linkedin_drafts.py`, `test_fact_checks.py`, `linkedinDrafts.test.ts`, `linkedinPosts.test.ts`, `LinkedInExportView.test.tsx` |
| **Local API Access** | Any website open in a browser on the same computer could reach the local API: a domain pointed at 127.0.0.1 could read the whole profile (DNS rebinding), and a page could trigger actions that need no body. The API now answers only requests addressed to this computer and sent by the app, and no longer allows credentials across origins. | *pending* | `test_local_access.py` |
| **LaTeX Confinement** | A LaTeX source could read any file of this computer into the PDF and run the few commands TeX allows, and an endless one blocked the app. LaTeX now reads only the document's folder, the managed images and the TeX installation, runs no commands, and stops after two minutes. | *pending* | `test_compiler.py` |
| **Event Page Redirects** | When reading an event or company page, redirects were followed first and checked after, so a public page could make the app request a service of this computer or network. Each hop is now checked before it is followed, only public addresses are allowed, long pages are cut while downloading, and the request no longer names the owner's website. | *pending* | `test_networking_context.py` |
| **Credentials in Errors** | An error from a service could repeat a connection string or key on screen and in the log of failed requests. Every configured credential is now blanked out of the error text. | *pending* | `test_http_errors.py` |
| **Desktop Window Policy** | The desktop window's content policy now also forbids plug-ins, a changed base address, form submissions and embedding, and an attachment link named like a document can no longer read a file of another kind. | *pending* | `test_tauri_config.py`, `lib.rs` tests |
| **Privacy Guard** | Nothing stopped a key, a connection string or the settings file from being committed to this public repository. A test now scans every tracked file for them, in CI too. | *pending* | `test_repository_privacy.py` |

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
