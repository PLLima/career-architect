# Career Architect

[![CI](https://github.com/PLLima/career-architect/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/PLLima/career-architect/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/PLLima/career-architect?label=release)](https://github.com/PLLima/career-architect/releases)
[![Tests](https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2FPLLima%2Fcareer-architect%2Fbadges%2Ftests.json)](https://github.com/PLLima/career-architect/actions/workflows/ci.yml)
[![Coverage](https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2FPLLima%2Fcareer-architect%2Fbadges%2Fcoverage.json)](https://github.com/PLLima/career-architect/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**Write your career down once. Get a resume and a cover letter for every job posting, and follow what comes of them.**

Career Architect is a desktop app for Linux, Windows and macOS. It keeps your projects, jobs, studies and skills in a database of your own, in English, French and Brazilian Portuguese. From there, it writes PDFs that applicant tracking systems (ATS) can read, and it never makes up a fact.

It is made for people who apply to many positions, in several countries or languages, and want every document to be true, current and good to look at.

[![The Document Studio with the LaTeX of a Master CV beside its PDF](docs/images/studio.png)](docs/guide/documents.md)

| Main Menu | Career Database | Applications |
| :---: | :---: | :---: |
| [![The Main Menu with one way into each part of the app](docs/images/main-menu.png)](docs/images/main-menu.png) | [![The projects of the Career Database](docs/images/career-database.png)](docs/guide/career-database.md) | [![Applications with their status and match](docs/images/applications.png)](docs/guide/applications.md) |

*The person and the companies in these pictures are invented.*

## What it does

**Write documents** ([guide](docs/guide/documents.md))
- Tailors a one-page resume and a cover letter to a job posting, and says why it chose each entry.
- Makes a handout for career fairs, a general resume for your website, and a complete Master CV.
- Shows the plan, the LaTeX and the PDF, and you can edit each of them.

**Read job postings** ([guide](docs/guide/job-links.md))
- Takes a posting as text, a PDF, a screenshot or a link, and also reads the jobs of many job systems.

**Keep your career record** ([guide](docs/guide/career-database.md))
- Has nine sections in three languages, with checked dates, links and countries.
- Turns notes, certificates and GitHub repositories into entries that you review ([Career Intake](docs/guide/career-intake.md)).

**Follow applications** ([guide](docs/guide/applications.md))
- Keeps the posting, what you sent and what happened, in any order of stages.
- Says line by line how well a position matches your record, with the proof for each line.

**Find jobs** ([guide](docs/guide/job-digest.md))
- Reads the public job lists of more than 3,500 employers and 137 job sites, for every kind of work and on every continent, and needs no AI for it.
- Prepares searches at 940 more sites that let no program read their jobs.
- Says how well each job fits you, and why.

**Update your profiles** ([guide](docs/guide/github-and-linkedin.md))
- Writes the README of your GitHub profile, and texts for LinkedIn that you copy.

**Keep your data yours** ([details](docs/data-safety.md))
- Runs on your computer with your own accounts, and publishes nothing without a click.
- Hides your contact data from cloud models, or uses a model on your computer instead.
- Loses nothing when you close it, stop it or lose power.

## Install

1. Get the installer for your system from the [Releases page](https://github.com/PLLima/career-architect/releases).
2. Install TeX and Poppler, which build the PDFs. The `.deb` and the `.rpm` bring them along. For Windows and macOS, see [Install, Set Up and Update](docs/install.md#install-the-app).
3. Start the app once. It creates your settings file, and the header leads you to its folder.
4. Fill in `MONGODB_URI` and `GEMINI_API_KEY`, save the file, and restart the app.

[First start and settings](docs/install.md#first-start-and-settings) says where the settings file is, and explains the optional parts: Local Mode, Cloudinary, GitHub and the website.

> [!IMPORTANT]
> Updating from `v2.5.0` or older? Read [Before You Update to v3.0.0](docs/install.md#before-you-update-to-v300) first, and copy your database.

## Run it from source

You need Python 3.12, Node.js 22.13, Rust, TeX Live and Poppler, or newer versions of them.

```bash
git clone https://github.com/PLLima/career-architect.git && cd career-architect
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt -r requirements-dev.txt
npm install --prefix frontend
cp .env.example .env                    # fill in MONGODB_URI and GEMINI_API_KEY
npm --prefix frontend run tauri:dev
```

[Development](docs/development.md) has the libraries for Linux, the checks and the tests.

## Documentation

| For everybody | What it says |
| :--- | :--- |
| [Install, Set Up and Update](docs/install.md) | Every system, every setting, updating and uninstalling |
| [Write documents](docs/guide/documents.md) | The Document Studio, from a posting to a published PDF |
| [Links to job postings](docs/guide/job-links.md) | Which pages and lists of jobs can be read |
| [Career Database](docs/guide/career-database.md) | Your record, saved documents, photo and signature |
| [Career Intake](docs/guide/career-intake.md) | Entries from notes, files and GitHub repositories |
| [Applications](docs/guide/applications.md) | Status, stages, job postings and the match |
| [Job Digest](docs/guide/job-digest.md) | Jobs that fit you, from the lists of many employers |
| [GitHub and LinkedIn](docs/guide/github-and-linkedin.md) | Your profiles, brought up to date |
| [Keyboard and accessibility](docs/guide/keyboard-and-accessibility.md) | Shortcuts and window sizes |
| [Security, privacy and data safety](docs/data-safety.md) | What leaves your computer, and what is kept |
| [Model costs](docs/model-costs.md) | What documents cost with a cloud model |
| [Changelog](CHANGELOG.md) | What each version brought |

| For whoever works on it | What it says |
| :--- | :--- |
| [Contributing](CONTRIBUTING.md) | The rules that every change follows |
| [Development](docs/development.md) | Setup, commands, checks and CI |
| [Architecture](docs/architecture.md) | How it is built, and why |
| [App tests](docs/app-tests.md) | Every feature, step by step, for a program or a person |
| [Releasing](docs/releasing.md) | Version numbers, releases and installers |
| [Roadmap](docs/roadmap.md) | What is planned, and in which order |
| [Open work](docs/open-work.md) | Open bugs, tests, limits and decisions |
| [Fixed bugs](docs/fixed-bugs.md) | Every solved bug, with the test that guards it |
| [Past batches](docs/past-batches.md) | Closed work: what was decided, and why |

## Built with

| Part | Technologies |
| :--- | :--- |
| Desktop | Tauri 2 (Rust) |
| Interface | React 19, TypeScript, Vite, Tailwind CSS 4, CodeMirror 6, `pdf.js` |
| Service | Python, FastAPI, Pydantic |
| Models | Google Gemini, or Ollama on your computer |
| Documents | LaTeX (`pdflatex`), Poppler, Tesseract |
| Data | MongoDB, Cloudinary |

## License

[MIT](LICENSE). The names of regions and towns come from [GeoNames](https://www.geonames.org), under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), and the names of countries in other languages from the [Unicode CLDR](https://cldr.unicode.org), under the [Unicode License v3](https://www.unicode.org/license.txt).
