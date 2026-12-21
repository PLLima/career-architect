# Career Architect — Rules for Claude

## How to carry out a request
The owner expects these steps every time, without having to ask:

1. **Audit first.** Read the code, tests and docs involved and find the root cause before editing.
2. **Code carefully**, one concern at a time.
3. **Test.** Add or update tests with every change. Coverage stays **≥ 95%** on each stack (Python, frontend).
4. **Document** in the same change: `README.md`, `ROADMAP.md`, and the regression ledger in `BACKLOG_FIXES.md`.
5. **Commit atomically**: one fix or feature per commit, with its tests and docs, in Conventional Commits style.
6. **When everything is done**, do one overhaul refactor of what changed, update the docs once more, and make one final commit.
7. **Say when it is ready to test**, and list what could not be verified automatically. Releases (version bumps, tags, pushes) wait for the owner's go-ahead.

## Never weaken security, privacy or accessibility
Every feature, fix and refactor leaves all three at least as strong as before:
- **Security**: new endpoints sit behind the local-access guard, validate every input (paths, names, sizes) and never expose secrets or stack traces.
- **Privacy**: no new data leaves the computer, and no remote content (images, fonts, scripts) loads, without an explicit user action. Rendered HTML from Markdown or models is sanitized.
- **Accessibility**: new UI meets the WCAG 2.1 AA rule below and is covered by the axe tests in `accessibility.test.tsx`.

If a request can only be done by weakening one of them, say so and propose a safer way instead of doing it quietly.

## Correct English in everything people read
Applies to interface texts, messages, prompts' visible output and docs, in American English. Read every new or changed text against this list; `tests/test_user_facing_texts.py` only catches the slips a pattern can find.
1. **Grammar**: subject and verb agree, pronouns match what they stand for; right tense and verb form (present perfect or past simple, base form after modals, gerund or infinitive); right article (`a`, `an`, `the`, none) for countable and uncountable nouns; right preposition ("married to"); right pronoun and modifier (who/whom, affect/effect), with no dangling or misplaced modifier.
2. **Vocabulary**: no look-alikes swapped (their/there/they're, its/it's, your/you're, lose/loose); right word of a confusing pair (say/tell, make/do, win/earn, miss/lose/waste); no false friends or literal translations ("explain it to me", not "explain me").
3. **Sentences**: no fragments, run-ons or comma splices; natural word order, above all in indirect questions ("I don't know where Diego is"); no redundancy; a tone that fits the context.
4. **Punctuation and spelling**: apostrophes for possessives and contractions, never for plurals; commas in compound sentences; hyphens in compound adjectives ("a two-hour drive"); no typos. Counts agree with their noun through `countOf` / `count_of`, never "error(s)".
5. **Slip or error**: a slip is fixed where it is; an error that repeats is fixed everywhere, and gets a pattern in the test when one can find it.

Texts never say where something is ("on the left"), because the layout moves with the window.

## Every view fits the window
- Views work from 320 px to 2560 px wide, and in short windows: nothing is cut off, covered, squeezed or scrolled sideways, and every control stays reachable.
- Size a component by its own pane (`@container`), not by the window, when it can sit in panes of different widths. Never put a dialog that is not portaled inside an `@container` element.
- After any interface change run `npm --prefix frontend run check:layout` (about 40 s, needs Chrome or Chromium). Add every new view, dialog and state to `frontend/scripts/layout/scenes.mjs`.

## Checks that must pass before each commit
```bash
.venv/bin/python -W error -m coverage run --source=src,scripts -m scripts.run_python_tests && .venv/bin/python -m coverage report
.venv/bin/python -m ruff check src tests scripts && .venv/bin/python -m flake8 src tests scripts && .venv/bin/python -m pylint src tests scripts && .venv/bin/python -m mypy src tests scripts && .venv/bin/python -m pyright src tests scripts
npm --prefix frontend run check
npm --prefix frontend run check:layout   # after any interface change
cargo test --manifest-path src-tauri/Cargo.toml && cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
```
Run the stacks a change touches for each commit, and all of them before the final one.

## Product rules
- **No implementation details in the UI**: no `.env` keys, collection names, file paths or model internals in text users read. Setup details belong in `README.md`.
- **Nothing leaves the computer unconfirmed**: every write to GitHub, Cloudinary or the website needs an explicit user action. LinkedIn is copy-only.
- **GitHub repository settings are suggestions**, reviewed and applied field by field. Never write a project's career description to a repository.
- **Never invent facts** (numbers, dates, links) in drafted text. Mask personal data (`PIIShield`) before any cloud model call.
- **Every list** gets search, filters, sorting and pagination through the shared browse components.
- **Accessibility is WCAG 2.1 AA**: keyboard operable, visible focus, focus kept inside dialogs and restored on close, labeled controls, `prefers-reduced-motion` respected.
- **Linux, Windows and macOS** all matter; say so when a platform could not be tested.
- Personal preferences (README layout, LinkedIn style) are defaults that a later setup wizard will make configurable: keep them in one place.

## Secrets
Credentials live only in the gitignored `.env`. Never commit, log or print them, and never put real personal data in tests.
