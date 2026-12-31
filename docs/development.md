# Development

How to run Career Architect from its source code, change it, and check it. Read [Contributing](../CONTRIBUTING.md) for the rules that every change follows, and [Architecture](architecture.md) for how it is built.

- [Set up from source](#set-up-from-source)
- [Run it](#run-it)
- [Checks before a commit](#checks-before-a-commit)
- [Check where the Job Digest looks](#check-where-the-job-digest-looks)
- [The checks in a real browser](#the-checks-in-a-real-browser)
- [Tests and coverage](#tests-and-coverage)
- [What CI does](#what-ci-does)
- [Pictures of these pages](#pictures-of-these-pages)

## Set up from source

You need:

- **Python 3.12** or newer, **Node.js 22.13** or newer, and **Rust** (`rustup`)
- **TeX Live** with `pdflatex` and `lmodern`, and **Poppler**, as for [the installed app](install.md#install-the-app)
- **On Linux**, the libraries of Tauri: `libwebkit2gtk-4.1-dev`, `libayatana-appindicator3-dev`, `librsvg2-dev`, `patchelf`, `libfuse2t64` and `xdg-utils`
- **A MongoDB**, and a Gemini key or [Ollama](install.md#local-mode-with-ollama)

```bash
git clone https://github.com/PLLima/career-architect.git
cd career-architect

python3 -m venv .venv
.venv/bin/pip install -r requirements.txt -r requirements-dev.txt
npm install --prefix frontend

cp .env.example .env      # then fill it in
```

On Windows, the programs of the environment are in `.venv\Scripts` instead of `.venv/bin`.

`MONGODB_URI` and `GEMINI_API_KEY` are enough to begin. [Install, Set Up and Update](install.md#first-start-and-settings) explains every setting. `.env` is ignored by Git and must stay out of it.

## Run it

```bash
# The desktop app, with the service, and both reloaded when the code changes
npm --prefix frontend run tauri:dev
```

<details>
<summary><strong>The service, the interface or the command line alone</strong></summary>

```bash
# The service, with its description at http://127.0.0.1:8000/docs
.venv/bin/python -m src.desktop_backend --reload

# The interface in a browser, at http://127.0.0.1:5173
npm --prefix frontend run dev

# Documents from the command line
.venv/bin/python -m src.main resume en --role software-engineer --company acme --country france \
  --strategy targeted_resume --jd-file posting.txt
.venv/bin/python -m src.main resume fr --strategy generalist_online_resume
.venv/bin/python -m src.main cover_letter en --role data-analyst --company acme --country france \
  --jd-file posting.txt
```

</details>

To build installers on your own computer, see [Releasing](releasing.md#build-installers-on-your-computer).

## Checks before a commit

Run those of the parts that you changed, and all of them before the last commit of a branch.

**Python**

```bash
.venv/bin/python -W error -m coverage run --source=src,scripts -m scripts.run_python_tests
.venv/bin/python -m coverage report

.venv/bin/python -m ruff check src tests scripts
.venv/bin/python -m flake8 src tests scripts
.venv/bin/python -m pylint src tests scripts
.venv/bin/python -m mypy src tests scripts
.venv/bin/python -m pyright src tests scripts
```

**Interface**

```bash
npm --prefix frontend run check          # linter, types, tests with coverage, build
npm --prefix frontend run check:layout   # after any change of the interface
npm --prefix frontend run check:app      # after any change that a person can notice
```

**Desktop window**

```bash
cargo test --manifest-path src-tauri/Cargo.toml
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
```

## Check where the Job Digest looks

```bash
.venv/bin/python -m scripts.check_job_sources
```

It asks every employer of `src/data/job_sources.tsv` for its list, and says how many jobs came back and which one needs a look: a list that is gone, empty, or belongs to somebody else. With a part of a name (`check_job_sources airbus`), it asks only these employers. All of them take about 40 minutes. It costs nothing, and needs the internet.

**The job sites** of `src/data/job_sites.toml` have a check of their own, also with a part of a name: `.venv/bin/python -m scripts.check_job_sites`. The top of the file says what each line means, and how to add a site. Read its terms and its `robots.txt` first. A site that refuses programs belongs in `src/data/closed_sites.tsv`, where a person opens it.

**To group the branches of a company,** write its name in `src/data/company_groups.txt`. Every name that begins with it then belongs to it, so only write names that nobody else begins with, and give a company of its own that begins alike a line of its own.

**To add an employer,** write a line in `src/data/job_sources.tsv` whose last three columns (countries, fields, home) are empty, check it by its name, and let the script fill in the rest:

```bash
.venv/bin/python -m scripts.check_job_sources --write ~/.cache/career-architect-sources
```

The folder keeps what was read. The script therefore goes on after a stop, reads only employers that it does not have there yet, and can work out the columns again after the words of a field changed. Empty the folder to read all of them again, about twice a year. `home` is the country of jobs that name no place, for employers with jobs in only one.

## The checks in a real browser

Both need Chrome, Chromium or Edge, use invented data only, and reach nothing outside.

### `check:layout`: every view at ten window sizes

It opens every view and dialog from 320 to 2560 pixels wide, and looks for anything that is cut off, covered, squeezed or scrolled sideways. It takes about 40 seconds. A new view, dialog or state is added to `frontend/scripts/layout/scenes.mjs`.

| Option | What it does |
| :--- | :--- |
| `-- result,repositories` | Checks only these views |
| `-- all shots` | Also saves pictures |
| `-- --output layout.json` | Saves the results |

### `check:app`: the tests of the app, done by a program

It does the tests marked 🤖 in [app-tests.md](app-tests.md), more than nine tenths of them, in about four minutes. It needs `pdflatex` and Poppler, too. A new test goes into the file of its area in `frontend/scripts/app/`, under the same number.

| Option | What it does |
| :--- | :--- |
| `-- TRK,PUB-5` | Does only this area and this test |
| `-- --output app.json` | Saves the results |

## Tests and coverage

| Part | Where | With |
| :--- | :--- | :--- |
| Python | `tests/` | `unittest`, `coverage` |
| Interface | next to the code, `frontend/src/**/*.test.ts(x)` | Vitest, Testing Library, axe-core |
| Desktop window | inside `src-tauri/src/` | `cargo test` |

At least **95%** of the lines have to be covered, in Python, in the interface and in both together. Each file of tests starts with one sentence on what it is about. Some guard a rule for the whole project:

| Test | What it guards |
| :--- | :--- |
| `test_safe_to_stop.py`, `test_interrupted_writes.py` | Work that is interrupted anywhere |
| `test_repository_privacy.py` | No key or password in a tracked file |
| `test_local_access.py` | Only this computer may ask the service |
| `test_contact_checks.py`, `test_entry_checks.py` | The same rules for input as the interface, on the examples in `tests/*_examples.json` |
| `test_user_facing_texts.py` | No setup details and no common slips of English in what people read |
| `test_app_tests_guide.py`, `test_documentation.py` | Tests by hand and documents that match the app, and links that work |
| `accessibility.test.tsx`, `theme.test.ts` | WCAG 2.1 AA in every view, and the contrast of both themes |
| `test_prompts.py` | Prompts that match their description outside Git, where that exists |

## What CI does

[`ci.yml`](../.github/workflows/ci.yml) runs on each push to `main`, on each pull request, and by hand.

- **Quality, Tests & Coverage** runs all the checks above for Python, the interface and Rust.
- **App Tests & Window Sizes** runs `check:app` and `check:layout`. It keeps a picture of every failed test for 14 days (`failed-app-tests`).
- **Report & Badges** writes a summary with the names of failed tests, and publishes the badges. The full reports stay for 90 days (`ci-test-reports`, `browser-test-reports`).

### The badges

- **Tests** counts every automated test: Python, Vitest, Rust, each app test done by the program, and each view of the layout check as one. One failure turns it red. If results are missing, it says "incomplete" in orange.
- **Coverage** is that of Python and the interface together.
- Both are kept on a branch of their own, `badges`, with a single commit. That way they last, and `main` gets no commits for them.

### When a package cannot be downloaded

`.github/scripts/apt-install.sh` stops a stalled download after 3 minutes and tries again, up to 3 times. The step ends after 15 minutes.

## Pictures of these pages

The pictures in the [README](../README.md) and the guide show an invented person. One command takes them again, with the real service and nothing from outside:

```bash
npm --prefix frontend run screenshots
```

Run it after a change that they show, and look at the pictures before you commit them. It fails if one gets larger than 250 kB.
