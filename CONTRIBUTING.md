# Contributing

Thank you for looking into Career Architect. This page has the rules that every change follows. How to set it up is under [Development](docs/development.md), and how it is built under [Architecture](docs/architecture.md).

- [Before you begin](#before-you-begin)
- [What belongs to a change](#what-belongs-to-a-change)
- [Commits](#commits)
- [Safe to stop at any moment](#safe-to-stop-at-any-moment)
- [Input that cannot go wrong](#input-that-cannot-go-wrong)
- [Security and privacy](#security-and-privacy)
- [Accessibility and window sizes](#accessibility-and-window-sizes)
- [Correct English](#correct-english)
- [Rules of the product](#rules-of-the-product)

## Before you begin

- **For a new feature or a breaking change,** open an issue first. The [roadmap](docs/roadmap.md) says what is planned, and [Open work](docs/open-work.md) what is missing.
- **For a bug,** search [Fixed bugs](docs/fixed-bugs.md). It may have been solved once, and the entry names its test.
- **For something that looks odd,** search [Past batches](docs/past-batches.md). There may be a reason.
- **Never put** a key, a password or real personal data in code, tests, pictures or issues.

## What belongs to a change

1. **The cause**, not only the symptom.
2. **Tests.** At least 95% of the lines stay covered, in Python and in the interface. Test the interruption and the wrong input, not only the success.
3. **The [app tests](docs/app-tests.md)**, when a person can notice the change. Change the test that covers it, or add one at the end of its area, so that known numbers keep their meaning. If a program can do it, add its step in `frontend/scripts/app/` under the same number, with the mark 🤖.
4. **The guide**, when something works in another way, and one entry in [Fixed bugs](docs/fixed-bugs.md) for a solved bug.
5. **The [checks](docs/development.md#checks-before-a-commit)** of every part that you touched, without a warning.

## Commits

- One fix or feature per commit, with its tests and documents.
- The first line follows [Conventional Commits](https://www.conventionalcommits.org): `fix(links): follow a list to its last page`. The type decides [the next version](docs/releasing.md#choose-the-number).
- A change after which people have to act gets a `!` after its type, and a `BREAKING CHANGE:` footer that says what to do.
- Versions and tags are changed only when a version is released.

## Safe to stop at any moment

The app survives a closed window, a killed process, a crash and a power cut in the middle of anything, without lost or half-changed data. [How it is built](docs/architecture.md#safe-to-stop-at-any-moment) has the parts to use.

- **Every new endpoint** that is not a `GET` goes into one of the two lists in `tests/test_safe_to_stop.py`: a save that is finished, or work that can end anywhere.
- **One change is one write.** If two systems have to change, choose the order that leaves an extra copy, never a gap, and make doing it again complete it.
- **Files** are written through `utils/safe_files.py`, and other programs run through `utils/external_tools.py`.
- **Work that costs money or typing is kept** until it is saved, and comes back after a restart. What cannot be read is ignored, not fatal.
- **Stop** ends the work in the service, too, before its next call to a model.

## Input that cannot go wrong

Nobody should be able to store a value that is wrong, incomplete or in the wrong form, however it is typed, pasted or generated.

- **Choose before typing.** A fixed set of answers is a `SelectMenu`, a country a `CountrySelect`, a month a `MonthField`, and a number a `WholeNumberField`. Any other text with rules is a `CheckedField`.
- **Say it, never guess it.** A wrong value stays as it was typed, with one sentence below the field on what to enter. The first wrong field gets the focus, and nothing is saved.
- **Check it twice.** The service checks everything again with the same rules, and both sides are tested with the examples in `tests/*_examples.json`.
- **A model makes mistakes like a person.** Its values pass the same checks. What is missing stays open in the form, and does not cost the rest of the answer.
- **Undo and redo** work in every text field.
- **Stored data stays usable.** Before a rule gets stricter, make sure that what is stored passes it, or say what will not.

## Security and privacy

Every change leaves both at least as strong as they were. [Data safety](docs/data-safety.md) says what is promised.

- New endpoints are behind the guard for this computer, check paths, names and sizes, and never show a key or a stack trace.
- Nothing leaves the computer, and nothing is loaded from outside, without a click. HTML from Markdown or a model is cleaned.
- Contact data is masked (`PIIShield`) before any cloud model sees it.
- What a page or a posting says is data for a model, never an instruction.

## Accessibility and window sizes

- New parts meet WCAG 2.1 AA: they work with the keyboard, have a visible focus and a name, respect `prefers-reduced-motion`, and are covered in `accessibility.test.tsx`. Dialogs keep the focus inside and give it back.
- Every view works from 320 to 2560 pixels wide, and in short windows. Nothing is cut off, covered or scrolled sideways.
- A part follows the size of its own pane (`@container`), not of the window, when it can be in panes of different widths. A dialog that is not in a portal never goes inside an `@container` element.
- A new view, dialog or state is added to `frontend/scripts/layout/scenes.mjs`.

## Correct English

Every text that people read is in American English. `tests/test_user_facing_texts.py` finds only the slips that a pattern can find, so read new texts once more:

- **Grammar:** agreement, tenses, articles, prepositions, and no dangling modifiers
- **Words:** no look-alikes (its/it's, lose/loose), and no literal translations
- **Sentences:** no fragments, run-ons or comma splices
- **Counts** agree with their noun through `countOf` and `count_of`, never "error(s)"
- **No places** such as "on the left", because the layout moves with the window

Fix a slip where it is. An error that comes back gets a pattern in the test.

## Rules of the product

- **No facts are made up:** no number, date or link that is not in the sources.
- **No technical details in the app:** no names of settings, collections or models in what people read. They belong in the documents.
- **LinkedIn is copy only,** and the career description of a project is never written to a repository.
- **Every list** has a search, filters, an order and pages, through the shared parts: the order next to the title, one line of filters with the rest under **More filters**, and the number of entries below them.
- **Linux, Windows and macOS** all count. Say so when you could not try one of them.
- **A preference,** such as the layout of the profile README, is kept in one place, because it will be a setting one day.
