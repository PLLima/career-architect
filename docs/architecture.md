# Architecture

How Career Architect is built, and why. To run and change it, see [Development](development.md).

- [The parts](#the-parts)
- [Boundaries that do not move](#boundaries-that-do-not-move)
- [How a document is made](#how-a-document-is-made)
- [What the models see, and how their answers are checked](#what-the-models-see-and-how-their-answers-are-checked)
- [How links and jobs are read](#how-links-and-jobs-are-read)
- [How the Job Digest works](#how-the-job-digest-works)
- [How applications and matches are stored](#how-applications-and-matches-are-stored)
- [Safe to stop at any moment](#safe-to-stop-at-any-moment)
- [Project map](#project-map)
- [Database collections](#database-collections)
- [Open decision: where data and files live](#open-decision-where-data-and-files-live)
- [Local models on a small computer](#local-models-on-a-small-computer)

## The parts

```mermaid
flowchart LR
    UI["Desktop window<br/>Tauri 2 + React 19"] <-->|"REST and events<br/>127.0.0.1:8000"| API["Local service<br/>FastAPI (src/api)"]
    API --> DB[("MongoDB<br/>career, documents,<br/>applications")]
    API --> LLM["Google Gemini<br/>or Ollama"]
    API --> TEX["pdflatex + Poppler"]
    API --> OUT["Cloudinary, GitHub<br/>after a click"]
    API --> WEB["Company research,<br/>pages of job sites"]
```

| Part | Technology | Its job |
| :--- | :--- | :--- |
| Desktop window | Tauri 2 (Rust) | Starts and stops the service, native dialogs, the clipboard, installers |
| Interface | React 19, TypeScript, Tailwind CSS 4 | Every view, CodeMirror 6 for LaTeX, `pdf.js` and Poppler pictures for PDFs |
| Service | Python 3.12+, FastAPI | Everything else, behind typed contracts |
| Data | MongoDB, Cloudinary | Records, and published PDFs with the photo and signature |

An installed app carries the service as a program frozen by PyInstaller. A development build runs the Python sources of the checkout.

### What a hosted part would change

A hosted service for several computers is only [planned](roadmap.md#later). The window would keep talking to the local service, which holds the models, LaTeX and visible browser sessions. The hosted one would hold accounts, sessions and the synchronized data.

## Boundaries that do not move

1. **The interface talks only to the service.** It never reaches MongoDB, Cloudinary, Ollama or `pdflatex` itself, so a part of the service can move elsewhere without a change of the interface.
2. **Little memory.** On a computer with 14 to 16 GB and no graphics card, a local model and a heavy program such as a browser never run at the same time.
3. **Any model behind one interface.** `BaseAgent` hides whether Gemini or Ollama answers.
4. **The rules of other platforms count:**
   - *LinkedIn* has no official way to write a profile, so the app is copy only.
   - *Application forms:* official interfaces of job systems first. A browser that fills in a form stays visible, and the person does logins, CAPTCHAs, unclear questions and the final click.
   - *Keys:* no installer ever contains the password of a database.
5. **At least 95% of the code is covered by tests**, with no warning of a linter or type checker.
6. **Safe to stop at any moment**, also for work that will one day run without a person.

## How a document is made

```mermaid
flowchart LR
    A["Career record,<br/>posting, research"] --> B["Sort, choose the language,<br/>mask contact data"]
    B --> C["Stage 1<br/>plan with reasons"]
    C --> D["Stage 2<br/>LaTeX"]
    D --> E["PDF<br/>fit and repair"]
    E --> F["Export or<br/>publish"]
```

| Document | Key in the code | What is kept |
| :--- | :--- | :--- |
| Master CV | `master_cv` | The newest per language |
| Generalist Online Resume | `generalist_online_resume` | The newest per language |
| Targeted ATS Resume | `targeted_resume` | All |
| Networking Handout | `networking_resume` | All |
| Cover Letter | `cover_letter` | All |

### Stage 1: the plan

- **One-page resumes:** the model answers with a few hundred tokens of JSON: which entries to show, why, and a summary (`entry_choice.py`). Python checks the facts and writes the plan that you read and edit.
- **Letters:** the model writes a plan of the paragraphs.
- **Master CV:** Python writes the plan without a model.
- Every choice comes with its reason, shown under **Why?**. In a targeted resume, a tag says whether an entry fits the posting directly.

### Stage 2: the page

- **Resumes** are laid out by Python from their plan (`latex_renderer.py`), so what the plan says is what gets printed. A plan with lines in a form of their own, such as an instruction, goes to the model.
- **Letters** are written by the model. In Cloud Mode, one more call corrects the wording (`letter_editing.py`). The change to a paragraph is used only when every number, date, name, role and team is the same and its LaTeX is safe.
- **The head of every document** comes from Python (`latex_scaffold.py`), with the verified contact data. That saves about 380 to 590 tokens of an answer.

### From the page to the PDF

1. `pdf_compiler.py` removes metadata, enforces vector fonts, and runs `pdflatex` with a time limit.
2. A document that is too long gets tighter spacing, down to a readable limit (`layout_fit.py`).
3. A resume that is still too long loses details and entries, the least relevant first (`content_fit.py`). The Studio names them.
4. Only then does a model repair it, at most twice. The same goes for LaTeX that does not compile.

### Several languages at once

The model chooses the entries once, in the first language, and then translates only the summary and the reasons (`shared_selection.py`). Titles, dates, links and bullets come from the database, so every language shows the same. Entries with the same dates follow their English titles in every language.

`kept_entries.py` does the same for the next resume: it keeps the entries of the last one. `starting_resumes.py` starts from an earlier resume.

### One look for every document

The rules are in `latex_formatting.py`, which the Master CV, the plans and the prompts all read:

- One accent color, a black name, vector fonts, and links without color
- Dates that never break over a line
- One table of section titles, skill labels and months for each language
- A round photo where the standard asks for one

<details>
<summary><strong>Exact values</strong></summary>

- The accent color is `RGB(165, 39, 51)`. The summary has an indent of `\hspace*{1.2em}`, except for the `SEEKING …` line of a networking handout.
- The parts of the header are separated by `\quad \textbar \quad`, and dates are inside `\mbox{}`.
- Achievements with several dates show years only: `YYYY \& YYYY`.
- French uses `\frenchbsetup{StandardItemLabels=true}` for round bullets, and section titles in sentence case joined by "et".
- Skills keep the names of the Career Database, and are sorted without regard to accents in the language of the document.

</details>

## What the models see, and how their answers are checked

- **Less text:** only the language of the document is sent, and prompts are short (`local_prompts.py`). That made the templates 77% to 87% smaller.
- **No contact data:** `pii_shield.py` replaces phone number, e-mail address and postal address by tokens before each cloud call, and puts them back on your computer.
- **Thinking only where it helps:** `low` for the Master CV, `medium` for a generalist resume, and `high` for a targeted document.
- **Facts of a summary** (`summary_facts.py`): numbers, names, months, years of experience and words that make a role bigger have to be in the Career Database. A summary with a claim that has no source is not used.
- **Skills** (`shown_skills.py`) and **achievements** (`shown_achievements.py`) are decided after the model has answered.
- **Values of a drafted entry** pass the same checks as typed ones (`entry_checks.py`, `contact_checks.py`). What is wrong or missing stays open in the form.
- **Pages and postings** are marked as quoted data (`quoted_page.py`), never as an instruction.

**Companies** get one of nine types, such as startup, consulting or public institution. The type, the country and the posting decide the language and the standard (`strategy_resolution.py`). What a search finds is kept for 90 days in `companies`, without anything about the person.

**The free second try** (`GEMINI_FREE_API_KEY`) is no third mode. It is offered when the paid account refuses, stays on until the next new run, and leads to Local Mode when it fails as well.

## How links and jobs are read

| Step | Module |
| :--- | :--- |
| Open an address safely, and follow redirects | `page_reader.py`, `site_rules.py` |
| Ask a job system for the same jobs | `job_systems.py`, `job_sites.py` |
| Find the text, or the list, in a page | `page_content.py`, `page_tree.py`, `job_lists.py` |
| Find jobs that a page holds as data | `page_data.py`, `job_data.py`, `page_values.py` |
| Find the next page of a list, or the list behind a careers page | `list_pages.py` |
| Say whether a text looks like a posting | `posting_signs.py` |

The [Job Digest](#how-the-job-digest-works) uses the same modules.

[Links to job postings](guide/job-links.md) says what a person sees of this, and [Security](data-safety.md#security) which addresses are opened.

Some interfaces of job systems are open but not documented. That is why the page itself is read when one of them says nothing to use.

## How the Job Digest works

```mermaid
flowchart LR
    S["Thousands of lists"] --> C["Choose those that can<br/>have a job for you"]
    C --> R["Read them,<br/>each site slowly"]
    R --> J["Judge every title:<br/>level, field, country"]
    J -->|"fits"| K[("foundJobs")]
    J -->|"says too little"| P["Open its page,<br/>the newest jobs first"]
    P --> K
    J -->|"only misses a detail"| K
    J -->|"does not fit"| L["Left out, with the reason"]
    K --> V["Fit, worked out<br/>when the list is shown"]
```

No model is asked anywhere, and nothing about the person is sent. A site that can search is asked for countries, regions, fields and kinds of jobs.

- **The lists** are data: `src/data/job_sources.tsv` has more than 3,500 employers in 28 kinds of business, with the countries and the fields in which each had jobs. The app read every one of these lists itself (December 31, 2026). `scripts/check_job_sources.py` reads them again and renews the file. `job_sources.py` keeps the key of an employer the same, because the database has it.
- **Which lists a look reads** (`digest_sources.py`): those that can have a job in the countries and fields that somebody looks for, the lists of the person, and those in which something fit before. What an employer needs changes, so every look also reads 40 of the others in the same countries, in turn. A setting reads all of them. A list that was read for the same wishes in the last hour counts as read, so a second look right after the first one costs the sites nothing.
- **A look** (`digest_look.py`) reads all these lists first, and the jobs show up as soon as their list is read. Then it opens at most 400 pages of new jobs, those of the newest ones first. It takes at most 20 minutes, and what is left waits for the next one. `looks_under_way.py` allows one look at a time for each person. There can be any number of them on a day, because they cost no money. Afterwards `memory.py` gives back what was read, which Linux would not do by itself: a look with 82,000 jobs needs 800 MB while it runs.
- **One lane for each site** (`site_lanes.py`): 14 sites are read at the same time, but the questions to one site follow each other. A job system with the lists of many employers gets three threads, because its answers take longer than the pauses. Workday and Eightfold count the questions to all their employers together, so their lists have one lane with long rests, and at most eight employers of each take their turn in a look.
- **Room:** at most 3,000 open jobs are kept. When there are more, the newest ones stay, and the view says how many were left out. Jobs that the person saved or applied to are not part of the count.
- **Reading** (`job_harvest.py`, `digest_reading.py`): one question after the other for each site, with a pause between them, and a longer one where its rules ask for it (`Crawl-delay`). All lists of a job system count as one site. A list can be 40 MB long and take 30 seconds to answer. `robots.txt` counts for the lists, too, because nobody clicked on them, and also at a site that another one leads to. The first `429` ends that site for this look.
- **Whole lists of job systems** (`job_boards.py`, `job_feeds.py`): Greenhouse, Lever, Ashby, Workable, Teamtailor, Recruitee, Personio, Breezy, Gupy (Brazil), JOIN (Germany, Austria, Switzerland, France), Beisen (China) and Talentio (Japan) give every job of an employer to programs, most of them with its text, so no page has to be opened. A new system is one function and one line in the table. A feed that declares entities of its own is refused, because these can grow without end. Any other list is read as a page.
- **The newest jobs of large employers** (`career_sites.py`, `company_sites.py`): SAP SuccessFactors, Phenom, Radancy, Workday, employers with a `.jobs` address, Amazon, Google, IBM and Tencent have thousands of jobs all over the world. They are asked for the countries that somebody looks for, the newest first, and for at most 300 jobs of a list (100 at Workday, which wants long pauses). `narrowed_lists.py` holds that limit. Such a list is not whole, so a job that it does not show stays open. The address says nothing about the system, so the entry of the source has to name it.
- **Job sites with many employers** (`many_employers.py`, `src/data/job_sites.toml`): 137 of them, such as the public employment services of the European Union, Canada and Singapore, and sites for one kind of work or one country. Each is a few lines of data: its address, what it has jobs for, and where the title, the company and the place stand in its answer (`site_forms.py`, in six ways of writing a list). They are asked for the newest jobs, with a few words for each field when they can search (`search_words.py`, in 31 languages). A site is there only when its terms do not forbid programs, its `robots.txt` allows the address, and `scripts/check_job_sites.py` has read it. What a site asks to be named with stands next to its jobs.
- **Searches that a person opens** (`open_yourself.py`, `src/data/closed_sites.tsv`): job sites and employers that refuse programs, need a browser or an account, or cannot be read yet. The app asks them for nothing. It fills in the address of a search for each field, country and kind of job, in the language of the country, and says when nobody could try that address. A page that is copied there (`copied_page.py`) is read on the computer.
- **Sitemaps** (`job_sitemaps.py`): files that employers write for search engines, with the address of every open job, also where the list itself needs a browser. The title is guessed from the address, and replaced by the one of the page as soon as that is read. A site that names its jobs only by numbers cannot be read this way.
- **Judging** (`job_wishes.py`) works with words only (`job_levels.py`, `job_fields.py`, `job_places.py`, `job_terms.py`, `job_tools.py`, `job_text.py`), and has three answers instead of two. A job fits, does not fit, or does not say it. What is not said never leaves a job out: it is an open point, which the list shows.
- **Two kinds of "does not fit".** A job of another field, kind or country is not kept. One that only misses a detail, such as its pay, its region or its age, is stored and hidden, so it is there again as soon as that wish changes.
- **The terms of a job** (`job_terms.py`): workplace, contract, hours, pay, start, length and experience, in the languages in which most jobs are offered. Remote work and the kind of a job, from an internship to a doctorate, are known in more than thirty (`job_levels.py`). Pay is only compared within one currency, because the app knows no rates, and by the year with 35 hours a week.
- **Fields of work** (`job_fields.py`, `src/data/job_fields.txt`): 45 fields for every kind of work, in eight groups, with some 6,000 entries in more than thirty languages. The app knows the words with which it searches a site in each of them, and frequent occupations. A title is read word by word, and the longest entry wins, so "business development" is sales and "software development" is not. What somebody does counts more than what it is about: an accountant in a hospital is in finance. The file says how to add a word.
- **Places** (`places.py`, `src/data/places.tsv`): the regions of every country and 70,000 towns, from the open data of GeoNames, and the names of the countries in 35 languages, from the Unicode CLDR. `scripts/build_places.py` writes the file. Regions and large towns are also known in the script of their country, such as 東京 and Москва. The script also redraws the regions that have changed since (eastern Denmark, Jeonnam-Gwangju in South Korea, Negros in the Philippines) and knows the names that older postings use, such as the regions of France before 2016. `job_places.py` reads a place from its parts: "Cambridge, MA" is in Massachusetts, and "Dover, DE" in Delaware, but "Berlin, DE" is in Germany. "Newport, CA" is in California, because the largest Newport has no such state, and "Cuba, MO" is a town. Words that are a place somewhere and mostly something else ("IT", "APAC", "Police") say nothing alone. A name alone means the largest place that has it, and nothing when two countries have one of a similar size, because a wrong country would leave a job out without a word. Places of the same size have a fixed order, so that a name means the same after each start.
- **The fit is never stored as truth.** `digest_fit.py` works it out when the list is asked for, so it follows every change of the Career Database at once. What a text says (its tools, fields, terms and languages) is stored with the job, together with `FIT_VERSION`. Whoever changes the words raises that number, or a test fails. **Applications** shows the same number (`first_fit.py`) as long as no model has compared the posting. The field of work only counts for somebody who has said what they look for.
- **Names as people write them** (`company_names.py`, `job_titles.py`, `capitals.py`, `job_names.py`): lists write one company in many ways, and put the kind of job, the place and "H/F" into its titles. What a list says stays stored. The tidy name, its group and the short title are worked out for each answer, without a model. A name belongs to a group when a part of it is called a group ("Sonovision - Ortec Group"), when it begins like a company of `src/data/company_groups.txt` or of the catalog, or when another job there has only the beginning ("Zorglab France" next to "Zorglab"). Who owns whom is not said. A title loses only what its card shows next to it: a place in another region, or a year without a month, stays. On 921 jobs of one person, 284 spellings became 257 companies, and the titles 45 instead of 58 characters long on average (December 31, 2026). An application made from a job gets the tidy names, with the kind of job in the title.
- **The standard form without a model** (`posting_form.py`, `posting_words.py`, `src/data/posting_headings.txt`): a line is a heading when it has no other words than headings have, which tells "Technical skills" from "Strong technical skills in Python". Without headings, the first words of a line tell a task from what is asked for, and the lines below an unknown heading decide together what it is about. The words of the headings come from about 30 languages, and are data that can grow. On 260 postings of other employers that the rules had not been written with, both the tasks and the profile were found in 240 (December 31, 2026); most of the others were open applications or name only one of the two. Only headings that the parts replace, buttons and other jobs are left out. The form is worked out for each answer and never stored, in **Applications** as long as no model has written one. Texts of pages keep the marks of their lists for it (`page_tree.py`).
- **The same job twice** (`found_jobs.py`): the same number at the same job system, the same address, the same company with the same title and country, or the same text under the same title.
- **When a job closes:** its list was read to the end without it, its date passed, or its own page is gone. A refusal says nothing, and a list that suddenly has less than half of its jobs closes none until the next look finds the same.
- **What was found out about a list** (`digest_states.py`) is one small record for each person and list. A look stores 20 of them with one question, after the jobs of these lists. The lists with their records are only read for the view that shows them, so the list of jobs opens fast.
- **A look that begins later wins.** It is one write, and an older look on another computer ends at its next one.

## How applications and matches are stored

These decisions hold for `applications` and `jobPostings`:

- **A posting belongs to an application.** Both are created and deleted together.
- **Two words for the status:** how far an application got (`stage`), and what happens there (`state`). So "rejected after the interview" is not the same as "rejected". Every step stays in a history with its day.
- **`matchScore` belongs to the application**, because it depends on the person, too. It is stored with every line, its reason and proof, the version of the method, what it was made from, and the date. Scores of two methods are never compared.
- **No address and no place of the job:** postings are taken down, so their text is kept, and the country comes from the app's list.

For the match, the model judges line by line and names its proof. Python checks the proof (`match_check.py`), looks up tools by name (`named_tools.py`) and counts (`match_score.py`).

## Safe to stop at any moment

[Data safety](data-safety.md#safe-to-close-stop-or-lose-power) says what this means for a person. It is built like this:

- **Every endpoint is one of two kinds.** What changes something is a save, and is finished before the service ends. `api/safe_to_stop.py` lists the work that can end anywhere. A test names the kind of each endpoint.
- **One change is one write.** `_change_sections` in `db/professional_crud.py` changes a profile only if nobody else changed it meanwhile.
- **An order that leaves a copy, never a gap:** an upload comes before the record that points at it, and a replacement before what it replaces is removed.
- **Files** are written through `utils/safe_files.py`: under a temporary name, confirmed on the disk, then renamed.
- **External programs** run through `utils/external_tools.py`, with a time limit, and end with the service.
- **The service ends with the window**, also after a crash, because the system closes the input that the window holds open (`desktop_backend.py`, `backend.rs`).
- **Closing asks first** when the interface knows of work (`CloseGuard.tsx`, `closing.rs`). A window that hangs still closes after three seconds.
- **Stop** ends a run before its next call to a model (`utils/running_work.py`). A cloud answer that never comes is given up after ten minutes.
- **A look for new jobs** stores the jobs of a list first, and that the list was read last. **Go On** reads what is missing.
- **Continuing a run** is in `utils/studioRun.ts` and `api/continued_run.py`.
- **Kept work** is stored within a second of each change (`unsavedDocuments.ts`, `keptAttachments.ts`, `unsavedIntake.ts`, `useKeptDraft.ts`). `workAge.ts` knows when it changed, and what goes [after 60 days](data-safety.md#after-60-days). Stored state is checked when it is read, and what cannot be read is ignored.

## Project map

| Path | What is in it |
| :--- | :--- |
| `src/api/` | The service: routes, contracts, the steps of a run |
| `src/agents/` | Gemini and Ollama behind one interface, and the two stages |
| `src/prompts/` | The prompts, and the rules for each kind of document |
| `src/utils/` | The work itself, one concern per module |
| `src/db/` | Reading and writing MongoDB |
| `src/main.py` | The command line |
| `frontend/src/` | The interface: `components/` by view, `hooks/`, `utils/` |
| `frontend/scripts/` | Checks in a real browser, pictures for these pages, the build of the installers |
| `src-tauri/src/` | The desktop window: start of the service, dialogs, clipboard, closing |
| `scripts/` | Test runner, badges, the frozen service, the trial of the installers, the update of a database |
| `tests/` | The Python tests, and examples that both languages are tested with |
| `.github/` | [CI and releases](development.md#what-ci-does) |

<details>
<summary><strong>The most important modules of <code>src/api</code> and <code>src/utils</code></strong></summary>

**A run** (`src/api/`)
- `service.py` holds it together, and `document_stream.py` takes one document from its plan to its PDF.
- `blueprint_stage.py` and `latex_stage.py` are the two stages.
- `run_progress.py` has the numbered steps and their texts, and `sse.py` sends them.
- `local_access.py` answers only this computer.

**Documents** (`src/utils/`)
- `resume_content.py`, `resume_plan.py` and `latex_renderer.py`: content, plan and page of a one-page resume
- `strategy_tier.py`, `target_language.py`, `strategy_resolution.py` and `strategy_context.py`: which document, language and standard
- `document_corpus.py`, `document_standing.py` and `track_record.py`: what is learned from earlier documents
- `clarification_detector.py` and `earlier_answers.py`: the questions before a run

**Outside** (`src/utils/`)
- `gemini_research.py`, `company_research.py`, `company_profile.py` and `company_classification.py`: companies
- `cloudinary_client.py`, `github_deploy.py` and `github_profile.py`: publishing
- `health_probes.py`: System Diagnostics

**Input** (`src/utils/`)
- `attached_files.py` and `jd_image_extractor.py`: files and screenshots
- `entry_checks.py`, `contact_checks.py` and `countries.py`: what may be stored, tested with the same examples as their twins in the interface

</details>

### Documents outside this repository

The exact schemas, the prompts and the layout at Cloudinary are described in files that the owner keeps outside Git (`def-database-structure.md`, `def-cloudinary-structure.md`, `agent-system-prompts.md`, `ai_context.md`). `src/prompts/` holds the same prompts, and `tests/test_prompts.py` compares both where the files exist. The app needs none of them.

## Database collections

| Collection | What is in it |
| :--- | :--- |
| `professionals` | The career record of a person |
| `resumes`, `coverLetters` | Saved documents with their LaTeX |
| `applications`, `jobPostings` | Applications and the postings they answer |
| `companies` | Public facts about companies, for 90 days |
| `jobDigests` | What a person looks for in the Job Digest, where, and how far the last look came |
| `digestSources` | What the looks of a person have found out about each list |
| `foundJobs` | The jobs that were found, with what the person decided |

Planned with the features on the [roadmap](roadmap.md):

| Collection | What it is for |
| :--- | :--- |
| `userSettings` | Languages, the preferences of each view, and the answers to its first questions |
| `templateProfiles` | Layouts to choose from: colors, fonts, spacing |
| `users`, `sessions` | Accounts, and sessions on several computers that can be ended |

A new collection is specified before it is built.

## Open decision: where data and files live

MongoDB Atlas and Cloudinary stay while the app is for one person. The question comes back before the first hosted service, because moving is cheapest before other people's data is in it.

- **Links between records are no reason to move.** MongoDB handles them well at this size, and career entries, with their languages and nested lists, suit documents.
- **Separating people is one.** With shared collections, every query has to name its owner, and one that forgets it shows somebody else's career. A database with row-level security, such as PostgreSQL, refuses that by itself.
- **Files have to become private.** Today, anybody with the link of a PDF can open it. That is meant for the public resume, but not for a targeted resume or a letter.
- **Leaning toward** one service with PostgreSQL, private files and sign-in, hosted in the European Union, such as Supabase. Entries can stay documents in it (`jsonb`), and Cloudinary would go. The alternative is MongoDB with another file storage and a separate sign-in.
- **To keep the move small,** database access stays inside `src/db/`. About a dozen modules know of Cloudinary, and new code should not add to them. The portfolio website reads the same database, so it moves together with the app.
- **To check before deciding:** regions and terms for data processing, the cost with the expected number of people, export and deletion of one person's data, and a trial move of a copy.

## Local models on a small computer

Cloud Mode is the default because of what was measured on a laptop with 14 GB of usable memory and no graphics card (Ryzen 7 5700U). A model with 9 billion parameters needed 6.4 to 7.5 GB, plus its context, and froze the computer for about 20 minutes while memory was swapped.

Local Mode therefore uses `qwen3.5:4b` for the plan and `qwen2.5-coder:7b` for the text:

- One language and short prompts, 85% to 90% smaller than the full ones
- A context of 8,192 tokens, 6 threads, no thinking, and no model kept in memory after its answer
- The head of each document from Python, and screenshots read by Tesseract instead of a model

Two settings of Ollama itself help as well: `OLLAMA_FLASH_ATTENTION=1` and `OLLAMA_KV_CACHE_TYPE=q8_0`. [Model costs](model-costs.md#local-mode) has the times.
