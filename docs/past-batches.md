# Past Batches

What was decided in finished batches of work, and why, with the results of tries on real data. Read it before you change something that looks odd: there may be a reason. The newest is first.

What each version brought is in the [changelog](../CHANGELOG.md), and every solved bug under [Fixed bugs](fixed-bugs.md).

- [A Job Digest for everybody](#a-job-digest-for-everybody-december-31-2026)
- [The Job Digest, shorter documents and the match everywhere](#the-job-digest-shorter-documents-and-the-match-everywhere-december-29-2026)
- [Links to job sites](#links-to-job-sites-december-29-2026)
- [Pasted links and lists of jobs](#pasted-links-and-lists-of-jobs-december-28-2026)
- [Applications in any order, one-page resumes and the match](#applications-in-any-order-one-page-resumes-and-the-match-december-28-2026)
- [Small batches of December 27 and 28](#small-batches-of-december-27-and-28-2026)
- [Applications and their postings](#applications-and-their-postings-december-25-2026)
- [Achievements and the name of the program](#achievements-and-the-name-of-the-program-december-24-2026)
- [Only correct values reach the database](#only-correct-values-reach-the-database-december-24-2026)
- [When typed text goes, and going on after a stop](#when-typed-text-goes-and-going-on-after-a-stop-december-24-2026)
- [Resumes, LinkedIn and the first installer](#resumes-linkedin-and-the-first-installer-december-23-2026)
- [Career Intake and GitHub](#career-intake-and-github-december-17-to-18-2026)
- [Local Mode on a small computer](#local-mode-on-a-small-computer-december-14-2026)

## A Job Digest for everybody (December 31, 2026)

### Decisions

- **For every kind of work:** 45 fields instead of the few of the first person who used it, nine kinds of jobs, and sources on every continent.
- **What a job does not state never leaves it out** (decided by the owner). It is shown with a note, because most jobs name no pay, start or length.
- **No daily limit, and no model for new jobs** (both decided by the owner). A look costs nothing, and a match with AI costs about €0.04, which is too much for thousands of jobs.
- **A site is read only when its terms and its `robots.txt` allow programs.** stage.fr was read until `v3.2.0`; its terms forbid it, so it is a search to open yourself now (decided by the owner). Slower or fewer requests would not have changed that.
- **France Travail and La Bonne Alternance wait:** both were closed for maintenance until January 4, 2027. They are on the [roadmap](roadmap.md).
- **Names are tidied when they are shown, not when they are stored,** so better rules reach older jobs, and nothing that a list said is lost.
- **The original posting is used for resumes and letters,** never the standard form.
- **Not taken from a study that the owner had made:** imitating a browser, proxies, and reading sites against their rules.

### Results

| What was tried | Result |
| :--- | :--- |
| A look for data and software in France | 504 lists with 100,975 jobs in 344 seconds, 512 fit |
| A look for nursing and social work in Germany | 363 lists with 81,971 jobs in 288 seconds, 2,999 fit; about 5 of 25 that were looked at are doubtful |
| The fit without AI next to the match with AI, 13 applications | 13 points apart on average, and hardly the same order (correlation 0.15). The half about tools and skills agrees better (0.78, with 8 postings) |
| Names of companies in 921 found jobs | 284 spellings became 257 companies, and titles are 45 characters long instead of 58 |
| 477 frequent occupations in 31 languages | 471 are in the expected field |

## The Job Digest, shorter documents and the match everywhere (December 29, 2026)

Released in `v3.2.0`.

### Decisions

- **No schedule, and at most two looks a day** (decided by the owner). A look starts when somebody opens the view, never by itself while the app is closed.
- **No model looks for jobs or scores them,** so a look costs nothing, whatever its size. The first idea was one call for each day. Words, countries and tools are enough to sort thousands of jobs, and the match with AI stays a click in **Applications**.
- **Called Fit, not Match,** because it is only a first idea. It has the same words and limits as the match, so that both read alike.
- **The filters of a site are not used,** except where they were checked to be complete, because employers fill them in differently. One title in the lists was an internship only in a field that no filter knows. The app reads the whole list and filters itself.
- **What is not clear is kept.** A job without a country, or for students of a kind that is not said, stays in the list with a note.
- **Every job that was left out can be looked up** at its source, with the reason.
- **LinkedIn is not read** (its rules for programs prohibit it). The digest prepares its searches, opens them in the browser, and reads the page that a person copies there. It uses words, not LinkedIn's own filters, which hide what employers left out.
- **A list that suddenly has less than half of its jobs closes none** in that look, because an outage looks just like it. A site that refuses (`401`, `403`, `429`) says nothing about its jobs either.
- **Applications and their postings are never deleted by the app,** also when a job is closed or nobody applied yet, because they can teach something later (decided by the owner). Jobs of the digest that nobody wants, documents that were never published and postings that were never used go after 60 days.
- **Changes to a saved application do not go by themselves,** nor do the notes of a Career Intake, because nobody asked for that.
- **Not taken from a study that the owner had made:** imitating a browser, another database, comparing texts with fingerprints (company, title and country are enough, and hide nothing by mistake), and public lists of internships in the USA and Canada.

### Results

| What was tried | Result |
| :--- | :--- |
| All 75 lists, one after the other | About 13,000 jobs in under 3 minutes |
| The longest list | 3,629 jobs in 1 second |
| 215 real internships | 169 shown and 46 left out by their field, all of them plausible |

- **Closed to programs by their own rules:** the search of Welcome to the Jungle, Workable's search page, LinkedIn, and some employers at Workday and SmartRecruiters.
- **Closed in practice:** Workday (a check for people after a few requests), and job sites that answer programs with `403`.
- **Two boards of the same name:** one that was thought to be a French fund belongs to a company in Colorado. `scripts/check_job_sources.py` therefore compares the name that the board itself gives.

## Links to job sites (December 29, 2026)

Released in `v3.1.0`. The owner tried links to six sites, and only one of them was read well. Because the [Job Digest](guide/job-digest.md) depends on it, this came first. The owner tested the result twice on December 29, 2026 (at `f3bd0b3` and `90157af`), and all tests pass.

### Decisions

- **The order is interface, data, text.** A job system is asked first, then the data in a page is used, then its text. A study that the owner had made suggested this order, too.
- **No window in which a person passes the check of a site** or logs in, and whose text the app then reads (decided by the owner). Copying the text is less trouble.
- **The app never pretends to be a browser.** It would break with every change of the check, and goes against what the site asks for.
- **One step from a careers page, and only one:** the address that the page itself names is asked, and the row says which one it is.
- **A page that is no posting is used all the same,** with a hint. The person decides.
- **Greenhouse is asked only when its page leads away,** because its pages can be read, as can those of Lever, Ashby, Recruitee, Breezy, Teamtailor, Personio and SmartRecruiters.

### Results

| What was tried | Result |
| :--- | :--- |
| 48 employers from a public list, 4 at each of 12 job systems | 46 give their jobs, 1 has none, 1 says that nothing is open |
| 16 employers at Workable, Rippling, BambooHR and Pinpoint | All read, none before |
| Lists at Workday, Oracle and Eightfold | 372 to 6,220 jobs, with their filters |
| 38 careers pages of employers | 20 give their jobs |
| 6 employers whose page at Greenhouse leads to their own site | Whole lists of 16 to 3,629 jobs |
| Whether a page looks like a posting | Right for 53 of 55 pages, in seven languages |

- **The 18 careers pages without jobs** have wrong addresses, refuse programs, are drawn by a program, or only welcome people. Twelve of the first 20 could be read at another address.
- **Two of the 46 were first counted as gone,** because the public list has them without the `.eu` in their address (`jobs.eu.lever.co`).
- **A page of any other site that shows nothing** is tried for data at its own address (`/search.json`), which one large employer has.

What was wrong, cause by cause, is under [Fixed bugs](fixed-bugs.md#links-and-job-sites).

## Pasted links and lists of jobs (December 28, 2026)

Released in `v3.0.0` (`e544b58` to `27b24df`). A pasted link was only an address to the model. Tested by the owner with real pages, for about €0.03 (INT-17) and €0.10 (NET-2).

- **Only after a click** on **Read This Link** (decided by the owner). Networking handouts opened links by themselves before, and no run does that any more.
- **In a form of a job posting,** the page is written into the field and saved with it. Elsewhere, it is kept next to the field.
- **A repository on GitHub** leads to **Import from GitHub** in the Career Intake, also one of somebody else.
- **Generating and saving wait** while a page is being read, and say so.
- **LinkedIn does answer the app.** The page of a job holds its whole posting, next to about 11,000 characters of other text, of which only the job is used. It asks for a pause after a few requests.
- **A selected job in a LinkedIn search** (`?currentJobId=`) is read from its own page. What the address says about the search is not sent.
- **A list is no posting.** An application does not use it. A handout does, and the model has to choose kinds of roles that the list really has and that fit the person.
- **Tried with real pages:** the lists of seven sites in 1 to 13 seconds, one with 234 jobs from 24 pages. The longest went up to the limit (278 of 738 jobs, and 367 of 876). Six single jobs had their whole text, two of them only from their data.

## Applications in any order, one-page resumes and the match (December 28, 2026)

Released in `v3.0.0` (`96268e3` to `30e72a4`), and tested by the owner in the installed app, the update over `v2.5.0` among it.

- **What is true for everybody is in the posting, what is true for the person in the application.** Where an application stands is read from its history.
- **Nothing is migrated by itself.** A record gets the new form with its next change, or with [an optional script](install.md#convert-the-database-optional).
- **What came of a document decides what is learned from it.** Rejected ones come last, and are used only while there are fewer than five others.
- **A one-page resume is a choice, not a text.** The model names entries and writes the summary. Everything else comes from the Career Database.
- **The match is no chance of being hired.** What they ask for counts 70% and the work itself 30%. Conditions stay out of the number, because one that does not fit can rule a job out.
- **The version is `v3.0.0`, not `v2.6.0`,** because `v2.5.0` cannot use an application that this version has changed. This was tried with the code of `v2.5.0` in a database in memory, and [Install](install.md#before-you-update-to-v300) lists what goes wrong.

### Every record in the new form (December 27, 2026)

The owner's database was converted as a whole, after a copy. The app showed the same before and after for every application, posting and document. A second comparison, written apart from the script, found only the expected fields changed, and the code of the website gives the same content.

One question came up: resumes that show an experience under a name it no longer has. That is why the script asks such things instead of guessing.

### A posting that was changed (December 28, 2026)

Its commits are `aeb88f6`, `0578528`, `b71501d` and `68bf1ae`.

- A posting remembers which text its standard form was written from. One that was saved before this says nothing, because nobody knows.
- A new form replaces the old one only while the text and the form are the ones that were read. **Stop**, a lost connection or a change meanwhile leaves the old one.

## Small batches of December 27 and 28, 2026

- **A program does most of the app tests.** On December 27, `check:app` did 177 of 190 instead of 156, and 192 of 207 the day after. [What is left for you](app-tests.md#what-is-left-for-you) says what needs a person, and why.
- **The check reaches nothing real.** In trial runs, it asked the real Google with an invented key, because Google's client uses another library than the one that was replaced. Every request was refused, and nothing personal was sent. Now the check refuses every address outside this computer (`test_app_check_internet.py`).
- **Pylint reads every folder** (`56ecdea` to `560e298`). Four folders of `src` had no `__init__.py`, so it left them out without a word. About 110 remarks were dealt with, and `company_research.py` became seven modules without a change of a prompt.
- **The reason of a renamed entry stays.** When two entries of a section were renamed in a language whose old names were not saved, no reason is shown, because a wrong one would be worse than none.
- **Volunteering is on the website, interests are not** (`82d4aeb`, `b208bdb`). The website switch of an interest stays, and the form says that it changes nothing.
- **A file that is too long is named,** and the model is told that the document goes on, so that it does not guess the rest.

## Applications and their postings (December 25, 2026)

Released in `v2.5.0`. The wish was to keep what each document was written for, and to follow every application to its answer.

- **An application appears only when a document is saved and published.** A letter for the same position joins it later, and a document that was sent is never replaced.
- **Not every document is sent,** so an application says which ones were.
- **Handouts use the same collections:** the event is the source, and there was no posting.
- **English right after saving** only with Gemini, which has read these texts already. In Local Mode, and for texts added later, it takes a button.
- **A number, link or name that the original does not have** is never taken over from the model. The text is left out, and the app says so.
- **Job titles keep their original names** until the app itself has several languages.

## Achievements and the name of the program (December 24, 2026)

**Achievements by their outcome** (`v2.4.0`, `495faff`)
- One rule decides for the list and for the resume, and both are tested with the same examples (`tookPart` in `tests/entry_examples.json`).
- The card names every participation, also one that nobody chose, so that it agrees with the filter.
- The field does not make a run cheaper: the rule works without a model.

**The program is called like the app** (`v2.3.1`, `4961257`)
- The installed program was still called `ai-resume-studio`. The settings, drafts and documents were never in a folder of that name, so nothing moved.
- Tried on Linux from `v2.3.0`. The installer for Windows removes the old program by itself, as Tauri says, which was not tried by hand.

## Only correct values reach the database (December 24, 2026)

Released in `v2.3.0`, and tested by the owner "very thoroughly".

### Decisions

- **Lists before typing:** 243 countries are found by their English, French or Portuguese name, their code or a common short form.
- **Years go from 1900 to 2099.** A year alone is no date: the month is asked for.
- **An end is a month or Present,** never empty, so that a forgotten date does not read as "still going on".
- **One language is enough** for a text that an entry needs.
- **A document that exists** keeps the country it was made for, even one that is not in the list.
- **One stored form for links:** profiles are stored as `linkedin.com/in/…` and `github.com/…`, because the website adds the `https://` itself. Links of entries have their `https://`.
- **A field speaks** once it is left or the form is saved, never while somebody types.
- **Phone numbers:** the interface knows the numbers of each country. The service has no such list, and checks only the international form.
- **A link from a model** stays only when the notes, the files or the profile name it. A model cannot change the e-mail address, the phone number or the links of the profile.
- **No link is opened to check it,** because that would tell other sites what is being written.
- **Names in lists follow the selected language.** What is stored does not change, and the words of the app itself stay in English. A skill group of your own has one name for all languages.

### What the audit found

- Entries could be saved without a name. A new skill had level 4, and a new language "Fluent – C1", before anybody chose.
- A missing date became this month in a draft, a year alone its January, and a missing title "Untitled". One value of the wrong kind lost the whole paid answer.
- The number of projects on the website turned an empty field into 6, and 80 into 50.
- All stored entries of the owner passed the new rules, which was checked without writing.

## When typed text goes, and going on after a stop (December 24, 2026)

Released in `v2.3.0`.

**When typed text goes** (`9a1fbd2`, `e037509`)
- Kept by default. Once everything is published or saved, it is cleared the next time the view is opened. Exporting a PDF does not count (the owner's rules).
- Everything stays while one of the documents is not published, and when anything was changed after publishing, because more work is coming.
- **Clear All** never removes a document or a draft that is not saved.
- What **Undo** brought back is not cleared again until something is generated or published.

**Going on after a stop**
- **One Stop button,** next to the progress, because it also stops a PDF, a correction and a publication.
- **Continue** appears while the settings are the same. Another setting asks for another run.
- **Recompile All** shows only while two or more documents have a text and no PDF, so it never stands next to **Export All** and **Save & Publish All**.
- Stored files and texts survive `kill -9` in WebKitGTK when it comes at least half a second after the last change.

## Resumes, LinkedIn and the first installer (December 23, 2026)

### A resume with the same entries (`2b4069f`)

- **Where:** in the form of the Baseline CVs, under **Entries**. **Recreate Generalist Resume** opens that form, too.
- **Default:** keep, until an entry is added or deleted. Then **Let AI choose again** is preselected.
- **Summary:** word for word while the About text and its numbers are unchanged. Otherwise one short call corrects it, and one translates it into a language that the saved resume did not have.
- **Only here:** the Master CV holds every entry anyway, and all other documents answer one posting or event.

### Results before participation (`5cf6603`)

- Only an award or role that is nothing but "Participant", in any of the three languages, counts as a participation. "Selected Participant (100+ Builders)" stays a selection.
- A result always comes first, however old it is.

### LinkedIn texts in every language at once (`cf68e7e`, `5fa9586`)

- An answer that leaves a language out changes none. A change in the Career Database marks all of them as outdated.
- Texts are copied with formatting, too: one paragraph per line, and an empty one between sections. Otherwise LinkedIn drops the blank lines.

### Fixed addresses for public documents (`3e94d80`)

The Generalist Online Resume and the Master CV were published under fixed names on December 22, 2026. Each of the six addresses opens the new PDF, and the website uses them.

49 older records named a folder that the address of their PDF does not have. They were corrected after a backup, and one PDF that was missing online was built again from its stored LaTeX.

### Eleven tries of the installed app (December 22 and 23, 2026)

The first installers came with `3c81c1d`, `2b04404`, `2d31be0` and `0e8dad9`. The owner installed the `.deb` again and again, and read every document that it made. Each finding became a rule or a check:

| Try | What was wrong | Fixed by |
| :---: | :--- | :--- |
| 1 | No document compiled: TeX could not read a folder that starts with a dot | `064c8fc` |
| 2 | The compile failed without the signature, and the paid repair deleted it | `9cd480f`, `f38296c`, `9ebfa7f` |
| 2 | A letter of 633 words, "I led" for a team project, motivation from the size of the firm | `6f93907`, `335c660` |
| 2 | Achievements repeated what a project and a degree had said | `94ec713` |
| 3 | Values were pasted behind a `#`, and the settings file came late | `80a786e`, `afaa2fc`, `ebb7ede` |
| 4 | "Independent research experience", which only the posting asks for; a cut sentence | `c141590`, `2674f69` |
| 5 | A sentence of 66 words; a paid repair only to fit the page | `ddd5a53`, `66b1c0e` |
| 6 | The date stood twice in the letter | `f929437` |
| 7 | "Available in July and August" for a start in July or August; small wording slips | `d8b7d5e`, `c6e99e6` |
| 8 | Tasks of the posting told as experience; 43 bold phrases; the file named after the day before | `af667cc`, `4ebeb97`, `c4d0e92` |
| 9 | What the resume contains, "the" missing before a university; the wrong day and the wrong copy in Saved Documents | `d111ae5`, `792a5d3`, `a7bb677` |
| 10 | "Including" left out; two facts tied together that have nothing to do with each other | `1fd0a3d`, `ba04479` |
| 11 | Nothing: the resume and the letter passed | |

- **Generated documents are sent as they are,** so the app has to avoid wording slips itself (decided by the owner).
- **Six documents of `v2.2.0`** were compared with the database: every sentence, date and skill matched. The last page of the French Master CV held only the interests, so pages are filled before the next one starts (`0788a38`).
- **All 276 bullets** of the six documents after that are stored texts, word for word.
- **LinkedIn texts:** the About of one language named a project that another left out (`a73aaf2`), and two headlines did not say "student" (`4e02ee0`).
- **A killed app left its service running** with old settings. The service now ends with it (`eca01ba`).

## Career Intake and GitHub (December 17 to 18, 2026)

- **The app never writes a career description to a repository by itself** (decided by the owner on December 18, 2026). It suggests values about the product, and the person picks, edits and confirms them.
- **Releases, Deployments and Packages** of a repository cannot be switched by any public interface, so these stay advice with a link.
- **Every write is confirmed** in a dialog. This has to stay.
- The Career Intake was tried by hand with every section, kind of file and model on December 17, 2026, before GitHub and LinkedIn were built on it. The features on real data were closed by the owner on December 23, 2026.

## Local Mode on a small computer (December 14, 2026)

Tried with the whole career record and `qwen3.5:4b` with `qwen2.5-coder:7b`:

- **What went wrong:** the prompt was longer than the 8,192 tokens of the context. Ollama dropped its beginning without a word, and the model made up studies and dates, took the internal name of a kind of employer for its name, and wrote `#` in a way that LaTeX refuses.
- **What helped:** only the entries that fit the posting are sent, about 4,700 tokens instead of 11,500. Earlier documents are not used as examples, `#` is escaped, and a second signature is removed.
- **What stays:** it is slow, so it is for emergencies. [Model costs](model-costs.md#local-mode) has the times.
