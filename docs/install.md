# Install, Set Up and Update

How to install Career Architect from a release, fill in its settings, update it and remove it. To run it from the source code instead, see [Development](development.md).

- [Install the app](#install-the-app)
- [First start and settings](#first-start-and-settings)
- [Update the app](#update-the-app)
- [Before You Update to v3.0.0](#before-you-update-to-v300)
- [Convert the database (optional)](#convert-the-database-optional)
- [Uninstall](#uninstall)

## Install the app

The installers on the [Releases page](https://github.com/PLLima/career-architect/releases) hold the whole app. You need no Python, no Node.js and no source code, but two free programs that build the PDFs: TeX (with `pdflatex`) and Poppler.

### Linux

Download the `.deb` (Ubuntu, Debian) or the `.rpm` (Fedora), and install it with App Center, `sudo apt install ./<file>.deb` or `dnf`. TeX Live and Poppler are installed with it.

The `.AppImage` cannot install them. With it, install these packages yourself: `texlive-latex-base`, `texlive-latex-extra`, `texlive-fonts-recommended`, `lmodern` and `poppler-utils`, or what your system calls them.

### Windows

1. Install [MiKTeX](https://miktex.org/download), and allow it to install missing packages.
2. Install [Poppler for Windows](https://github.com/oschwartz10612/poppler-windows/releases), and add its `bin` folder to `PATH`.
3. Download and start the `.msi` or the `.exe`. The builds are not signed yet, so SmartScreen asks you to confirm: **More info** → **Run anyway**.

### macOS

1. Install [MacTeX](https://www.tug.org/mactex/) (or BasicTeX), and Poppler with `brew install poppler`.
2. Download the `.dmg` and copy the app to your applications. The builds are not signed yet, so macOS asks you once to open the app from **System Settings → Privacy & Security**.

### Optional programs

- [Ollama](https://ollama.com/) for [Local Mode](#local-mode-with-ollama), in which no text goes to a cloud model.
- `tesseract` to read the text of screenshots in Local Mode, with its French and Portuguese data if you need them.

> [!NOTE]
> The `.deb` was tried by hand on Linux, and the `.deb` and the `.dmg` by a program on computers of GitHub. What was not tried yet is listed under [Open work](open-work.md#installing-on-each-system).

## First start and settings

1. **Start the app once.** It creates your settings file, which only you can read (on Linux and macOS). Each account of the computer has its own.
2. **Open it:** select the problem that the header names, and then **Open settings folder**.
3. **Fill it in.** `MONGODB_URI` and `GEMINI_API_KEY` are enough to begin.
4. **Save it and restart the app.** The header names no problem any more, and the Main Menu shows your name once there is a profile in the database.
5. **Add your photo and signature** in **Career Database → Visual Media**, unless Cloudinary holds them already. Without them, documents are made without them.

| System | Settings file | Documents and cached images |
| :--- | :--- | :--- |
| Linux | `~/.config/com.pllima.career-architect/.env` | `~/.local/share/com.pllima.career-architect/` |
| Windows | `%APPDATA%\com.pllima.career-architect\.env` | `%LOCALAPPDATA%\com.pllima.career-architect\` |
| macOS | `~/Library/Application Support/com.pllima.career-architect/.env` | the same folder |

### How the settings file works

It is a copy of [`.env.example`](../.env.example), with a comment for each setting. When you run the app from its source code, you copy that file to `.env` yourself.

- Paste each value right after its `=`. A setting that is left empty is not used.
- A line that starts with `#` is a note, and the app ignores it. A note with a value shows a default: to change it, delete the `#` first.
- The app never replaces a file that you already have. In an older file, optional settings can still sit on lines with `#`: **System Diagnostics** name such a line when it holds a value.

### Database (required)

| Setting | What it is |
| :--- | :--- |
| `MONGODB_URI` | The connection string of your MongoDB, for example from MongoDB Atlas |
| `DB_NAME` | The name of the database, `portfolio` by default |

### Cloud Mode with Google Gemini (recommended)

| Setting | What it is |
| :--- | :--- |
| `LLM_PROVIDER` | `gemini` to start in Cloud Mode, `ollama` to start in Local Mode |
| `GEMINI_API_KEY` | A key of [Google AI Studio](https://aistudio.google.com/) from a project with billing |

[What a document costs](model-costs.md) was measured. The app can also offer a second try when that account has no credit left:

| Setting | What it is |
| :--- | :--- |
| `GEMINI_FREE_API_KEY` | A key from a **separate** project without billing |

> [!IMPORTANT]
> Google may use what is sent with a key without billing to improve its models. The app uses that key only when you select **Retry with Gemini Free Tier**, and shows this note first.

### Local Mode with Ollama

Install Ollama, and get the two models:

```bash
ollama pull qwen3.5:4b
ollama pull qwen2.5-coder:7b
```

Without a graphics card, a document takes about seven minutes. Local Mode is meant for the time without a cloud account, or for texts that must not leave the computer.

### Cloudinary: photo, signature and published PDFs (optional)

| Setting | What it is |
| :--- | :--- |
| `CLOUDINARY_URL` | `cloudinary://API_KEY:API_SECRET@CLOUD_NAME` |

Instead of it, you can set `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY` and `CLOUDINARY_API_SECRET`. Without Cloudinary, documents are saved in the database and stay on your computer.

### Update of the portfolio website (optional)

| Setting | What it is |
| :--- | :--- |
| `GITHUB_DEPLOY_TOKEN` | A token that may run the workflow of the website |
| `GITHUB_PORTFOLIO_REPO` | Its repository, as `owner/repository` |
| `GITHUB_PORTFOLIO_WORKFLOW` | The name of the workflow, `deploy.yml` by default |

### GitHub profile (optional)

| Setting | What it is |
| :--- | :--- |
| `GITHUB_USERNAME` | Your account; the GitHub link of your profile by default |
| `GITHUB_PROFILE_TOKEN` | Needed to publish, not to import |

The token is a fine-grained one with **Contents** and **Administration** set to write, or a classic one with `public_repo`. For importing repositories, it only raises the number of requests that GitHub allows.

<details>
<summary><strong>Settings that you rarely need</strong></summary>

| Setting | Default | What it does |
| :--- | :--- | :--- |
| `GEMINI_REASONER_MODEL`, `GEMINI_CODER_MODEL`, `GEMINI_RESEARCH_MODEL` | `gemini-helium` | The model for the plan, for the text and for the search |
| `GEMINI_FREE_REASONER_MODEL`, `GEMINI_FREE_CODER_MODEL`, `GEMINI_FREE_RESEARCH_MODEL` | `gemini-3.5-flash-lite` | The same for the key without billing |
| `GEMINI_USE_GOOGLE_SEARCH` | `true` | Looks companies up with Google |
| `GEMINI_REASONER_THINKING_LEVEL` | `high` | How long the model thinks about a targeted document |
| `COMPACT_CLOUD_PROMPTS` | `true` | Short prompts for Cloud Mode |
| `USE_LATEX_SCAFFOLD` | `true` | The app writes the head of each document, not the model |
| `USE_DETERMINISTIC_MASTER_CV` | `true` | The app writes the Master CV without a model |
| `REASONER_MODEL`, `CODER_MODEL` | `qwen3.5:4b`, `qwen2.5-coder:7b` | The two models of Local Mode |
| `REASONER_THINK`, `OLLAMA_REASONER_THINK`, `CODER_THINK` | `true`, `false`, `false` | Whether each step may think first: the plan with Gemini, the plan with Ollama, the text |
| `OLLAMA_HOST` | `http://localhost:11434` | Where Ollama answers |
| `OLLAMA_KEEP_ALIVE` | `0` | How long a model stays in memory after an answer |
| `OLLAMA_NUM_CTX`, `OLLAMA_NUM_THREADS` | `8192`, `6` | The size of the context, and the processor threads |
| `MAX_AUTO_REPAIR_ATTEMPTS` | `2` | How often a model may repair a document |

[`src/config.py`](../src/config.py) holds every setting that the app reads.

</details>

### If something does not work

Select the problem that the header names. **System Diagnostics** say in plain words which parts are ready, what is missing, why the background service is not running, and what to do.

If a service from the source code already runs on port 8000, the installed app uses that one, with its settings. Stop it before you try new settings.

## Update the app

Install the new version over the old one. Your settings, your unpublished work and your documents stay.

- Read the notes of each version in between in the [changelog](../CHANGELOG.md). A version whose first number goes up asks you to do something.
- From `v2.3.0` or older, an icon that was pinned to the dock or the taskbar may have to be pinned again, because the program has another name since `v2.3.1`.

## Before You Update to `v3.0.0`

**Once `v3.0.0` has saved to a database, `v2.5.0` and older versions must not use that database any more.** This also counts for every version after `v3.0.0`.

1. **Copy the database first**, for example with `mongodump`, the backup of your provider, or [the first command below](#convert-the-database-optional).
2. **Update every computer that uses this database**, and close the older version on all of them before the first start of the new one.
3. **Do not go back.** The only safe way is to restore the copy first, which loses what was added since.

You do not have to convert anything. The app reads what `v2.5.0` stored, and gives each application its new form when it changes for the first time.

<details>
<summary><strong>What v2.5.0 gets wrong with such a database</strong></summary>

It opens the applications without a warning, but:

- It shows an unknown status, and neither the day the documents were sent nor how the position was found.
- It creates a second application when another document is saved for the same position.
- It refuses to save the details of an application with a status that it does not know, such as checks or a waiting list.
- What it changes about how the position was found is ignored by `v3.0.0`.

</details>

## Convert the database (optional)

`scripts/update_database.py` compares every record with the structure of today: applications, job postings, resumes, letters, the Career Database, and what is known about companies. It reports what differs, converts what needs no decision, and asks about the rest. The app shows the same before and after.

> [!WARNING]
> Do this only when the new version is on every computer that uses the database. Afterwards, `v2.5.0` can use none of its applications.

It runs from a checkout of the [source code](development.md#set-up-from-source), with the database of its `.env`. To use the settings of the installed app instead, put `CAREER_ARCHITECT_SETTINGS_FILE=` with the path of its [settings file](#first-start-and-settings) before each command. Close the app first, so that nothing changes meanwhile.

```bash
# 1. Copy the whole database into a new folder.
.venv/bin/python -m scripts.update_database --make-copy ~/career-copy

# 2. See what would change, and what has to be decided. This only reads.
.venv/bin/python -m scripts.update_database --report ~/career-report.txt --questions ~/career-questions.json

# 3. Convert every record that no question is about.
.venv/bin/python -m scripts.update_database --write --copy ~/career-copy

# 4. Answer the questions in the file, look at the report again, and convert the rest.
.venv/bin/python -m scripts.update_database --report ~/career-report-2.txt --answers ~/career-questions.json
.venv/bin/python -m scripts.update_database --write --copy ~/career-copy --answers ~/career-questions.json
```

- **The copy** is needed for every `--write`. It has to hold every record of the collections that change, each exactly as it is now. Otherwise nothing is written, and the command says why.
- **The report** does everything in memory first, and compares what the app shows before and after. If something differed without a reason, `--write` would refuse. After writing, the database is compared once more.
- **Questions** are about what only you can know, such as which entry an old resume means by a name that it no longer has. Replace the `null` after `"answer"`. A record waits until all of its questions have an answer.
- **It can be stopped at any moment.** Each record is converted in one write, and only if it is still as it was read. Doing it again completes it.
- **The files hold private data.** Only you can read them (on Windows, whoever can open their folder), and the command refuses to put them into a Git repository. Delete them when you no longer need them.

`--from-copy FOLDER` makes the report about a copy, without connecting to the database.

### Go back to the copy

Close the app on every computer. The first command says how many records changed since, and the second one brings them back. What you entered in these records since the copy is lost, and records that were added since stay.

```bash
.venv/bin/python -m scripts.update_database --go-back --copy ~/career-copy
.venv/bin/python -m scripts.update_database --go-back --copy ~/career-copy --write
```

## Uninstall

Remove the app as any other program of your system: with App Center, `sudo apt remove career-architect` or `dnf`, with the settings of Windows, or by deleting it from the applications of macOS.

Your settings and documents stay in [their folders](#first-start-and-settings), unless the uninstaller offers to delete them and you agree. Delete the settings folder to remove your keys. What is in your database, at Cloudinary and on GitHub stays there.
