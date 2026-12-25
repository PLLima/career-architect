# Career Architect — Rules for Claude

## How to carry out a request
The owner expects these steps every time, without having to ask:

1. **Audit first.** Read the code, tests and docs involved and find the root cause before editing.
2. **Code carefully**, one concern at a time.
3. **Test.** Add or update tests with every change. Coverage stays **≥ 95%** on each stack (Python, frontend).
4. **Document** in the same change: `README.md`, `ROADMAP.md`, the regression ledger in `BACKLOG_FIXES.md`, and **always** `MANUAL_TESTS.md` (see "The manual tests always match the app"). `ai_context.md`, `agent-system-prompts.md` and the `def-*.md` files follow, too. They are links into the owner's Google Drive, outside Git: write into the real file, never with a tool that puts a new file in its place (`sed -i`, `mv`, `cp` over it), and read it back.
5. **Commit atomically**: one fix or feature per commit, with its tests and docs, in Conventional Commits style.
6. **When everything is done**, do one overhaul refactor of what changed, update the docs once more, and make one final commit.
7. **Say when it is ready to test**, and list what could not be verified automatically. Propose the next version as "Semantic Versioning" below says. Releases (version bumps, tags, pushes) wait for the owner's go-ahead.

## The manual tests always match the app
`MANUAL_TESTS.md` is how the owner checks the installed app, here and on other systems. It is updated without being asked, in the same commit as **every** change a person can notice:
- **Added or changed**: a test says what to do and what should happen, also when something is refused. Change the test that covers it already, or add one at the end of its area, so that known numbers keep their meaning.
- **Done by a program where it can be**: a new or changed test that needs no real model, account or system window also gets its step in `frontend/scripts/app/`, under the same number, and the mark 🤖. `npm --prefix frontend run check:app` does them all.
- **Removed or renamed**: its test, the labels and the table "What to test after a change" follow. `tests/test_manual_tests_guide.py` finds labels that are gone, never a test that is missing: look for that yourself.
- **Handing over**: the final message and the follow-up in `BACKLOG_FIXES.md` name the tests to do for this batch. Results the owner reports are noted there with their date.
- **Nothing to notice** (a refactor, a test): the guide stays as it is.

## Never weaken security, privacy or accessibility
Every feature, fix and refactor leaves all three at least as strong as before:
- **Security**: new endpoints sit behind the local-access guard, validate every input (paths, names, sizes) and never expose secrets or stack traces.
- **Privacy**: no new data leaves the computer, and no remote content (images, fonts, scripts) loads, without an explicit user action. Rendered HTML from Markdown or models is sanitized.
- **Accessibility**: new UI meets the WCAG 2.1 AA rule below and is covered by the axe tests in `accessibility.test.tsx`.

If a request can only be done by weakening one of them, say so and propose a safer way instead of doing it quietly.

## Safe to close, stop, kill or lose power at any moment
The app must survive a closed window, a killed process, a crash and a power cut in the middle of anything it does (MongoDB, Cloudinary, GitHub, a model, pdflatex) without losing or half-changing data. Every feature, fix and refactor keeps this; `README.md` ("Safe to Close, Stop or Lose Power") says how it works today.
- **A save is finished, a run can end anywhere.** Every new endpoint that is not a `GET` is added to one of the two lists in `tests/test_safe_to_stop.py`, and to `describeWork` in the frontend when closing should ask first. Work that can end anywhere writes nothing that needs a second step.
- **One change, one write.** What belongs together goes into the database in one operation. A replacement is stored before what it replaces is removed, and an upload before the record that points at it. If two systems must change, choose the order in which an interruption leaves an extra copy, never a gap, and make doing it again complete it.
- **Files are written whole**, through `utils/safe_files.py`. External programs run through `utils/external_tools.py`, with a time limit, and end with the service.
- **Work that costs money or typing is kept** until it is saved: documents, notes, drafts and forms that would be missed come back after a restart. Stored state is checked when it is read, and anything unreadable is ignored, not fatal.
- **Closing asks while work is under way** and never traps the user. **Stop** ends the work in the service too, before its next model call.
- **Test the interruption**, not only the success: stop between two steps and check what is left.

## No input can bring a problem into the database
Applies to every new or changed way to enter something: a field, a list, a file, a request, and an answer of a model. Nobody should be able to store a value that is wrong, incomplete or in the wrong form, however it is typed, pasted or generated.
- **Choose before typing.** What has a fixed set of answers is a list (`SelectMenu`, with a search when it is long; `CountrySelect`), a month is a `MonthField`, a number a `WholeNumberField`. Any other text with rules is a `CheckedField`, and a text an entry cannot go without says so with `required`.
- **Say it, never guess it.** A wrong value stays as it was typed, with one sentence below the field on what to enter, shown on leaving the field or saving and gone once it is right. The first wrong field gets the focus, and nothing is saved. Never complete, round, cut or replace a value without the person seeing it: only its form may change ("9/2025" to `2025-09`), and one part of a value never changes another while it is corrected. An error is never out of sight.
- **Check it twice, with one set of rules.** The service checks everything again when it saves (`src/utils/contact_checks.py`, `entry_checks.py`, `countries.py`, through `src/api/profile_schemas.py`), including types, lengths, choices and characters the database cannot store. Both sides are tested on the same examples in `tests/*_examples.json`.
- **A model is a person who makes mistakes.** Its values pass the same checks. What it left out or got wrong stays open in the form for the user (`validate_draft_item`), is never filled in, and does not cost the rest of the answer.
- **Undo and redo** work in every text field (`fieldHistory.ts` covers native ones), and what the app writes into a field is an undo step.
- **Test the wrong input**: empty, too long, out of range, a decimal, another alphabet, pasted with extra characters, changed halfway. Add a manual test for what people see.
- **Existing data stays usable.** Before a rule gets stricter, check read-only that what is stored passes it, or say what will not.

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

## Semantic Versioning: small releases, often
The app follows [Semantic Versioning](https://semver.org). More than 120 commits went by between `v1.1.0` and `v2.0.0`, which must not happen again. `README.md` ("Versioning & Releases") has the full table and the release steps.
- **Choose the number** from every commit since the last tag; the highest part that applies goes up and the parts after it return to 0. **MAJOR**: people must act after updating or lose something (a data migration, a removed feature, a setup or `.env` change that breaks an installation). **MINOR**: any `feat`. **PATCH**: only `fix` or `perf`. Only `docs`, `test`, `refactor` or `chore`: no release.
- **Type commits by their effect on people**, because the number depends on it, and mark a breaking change with `!` after the type and a `BREAKING CHANGE:` footer that says what to do. Ask the owner before making one.
- **Propose one release per finished batch**: end the final message with the next version, why it is that one, and short release notes in plain English. Propose a security fix or a fix for lost data on its own, right away. If finished work is still unreleased when a new batch starts, say so.
- **Release only after the owner's go-ahead**, which covers one version: a `chore(release): vX.Y.Z` commit that changes the version everywhere, then `main` with CI green, then the annotated tag. Never change the version in a feature or fix commit.
- **Never move, delete or reuse a pushed tag.** A faulty release is fixed by the next PATCH.

## Checks that must pass before each commit
```bash
.venv/bin/python -W error -m coverage run --source=src,scripts -m scripts.run_python_tests && .venv/bin/python -m coverage report
.venv/bin/python -m ruff check src tests scripts && .venv/bin/python -m flake8 src tests scripts && .venv/bin/python -m pylint src tests scripts && .venv/bin/python -m mypy src tests scripts && .venv/bin/python -m pyright src tests scripts
npm --prefix frontend run check
npm --prefix frontend run check:layout   # after any interface change
npm --prefix frontend run check:app      # after any change a person can notice (about 2 min)
cargo test --manifest-path src-tauri/Cargo.toml && cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
```
Run the stacks a change touches for each commit, and all of them before the final one.

## Product rules
- **No implementation details in the UI**: no `.env` keys, collection names, file paths or model internals in text users read. Setup details belong in `README.md`.
- **Nothing leaves the computer unconfirmed**: every write to GitHub, Cloudinary or the website needs an explicit user action. LinkedIn is copy-only.
- **GitHub repository settings are suggestions**, reviewed and applied field by field. Never write a project's career description to a repository.
- **Never invent facts** (numbers, dates, links) in drafted text. Mask personal data (`PIIShield`) before any cloud model call.
- **Every list** gets search, filters, sorting and pagination through the shared browse components: sorting next to the title, one line of filters with the rest under **More filters**, and the number of entries below them.
- **Accessibility is WCAG 2.1 AA**: keyboard operable, visible focus, focus kept inside dialogs and restored on close, labeled controls, `prefers-reduced-motion` respected.
- **Linux, Windows and macOS** all matter; say so when a platform could not be tested.
- Personal preferences (README layout, LinkedIn style) are defaults that a later setup wizard will make configurable: keep them in one place.

## Secrets
Credentials live only in the gitignored `.env`. Never commit, log or print them, and never put real personal data in tests.
