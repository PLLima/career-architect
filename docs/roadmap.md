# Roadmap

What is planned, in this order, with the ideas and decisions so far. What is finished is in the [changelog](../CHANGELOG.md), and what is open in finished parts is under [Open work](open-work.md).

| Phase | Versions | State | What it is about |
| :---: | :--- | :--- | :--- |
| 1 | `v1.0.0` to `v1.1.0` | Finished | The Document Studio |
| 2 | `v2.0.0` to `v2.4.0` | Finished | Career Database, Career Intake, GitHub, LinkedIn |
| 3 | from `v2.5.0` | Since December 24, 2026 | Applications, the Job Digest, settings, help with forms |
| 4 | `v4.0` | Planned | Several people |

The versions of what is ahead are targets, not promises. Each finished batch is released on its own, so a phase spans several releases.

- [Next: the Job Digest](#next-the-job-digest)
- [Then: settings and the first start](#then-settings-and-the-first-start)
- [Later](#later)
- [Phase 4: several people](#phase-4-several-people)
- [Smaller ideas](#smaller-ideas)

## Next: the Job Digest

A view that finds jobs that fit you. It reads the public interfaces of job systems (Greenhouse, Lever, Ashby, RSS feeds) and the job searches of companies that you name, with the reader of pasted links (`src/utils/page_reader.py`). It scores the jobs against your Career Database, with the method of the match, and against what you look for. From a job, one click leads to the Document Studio.

It does not run on a schedule: it starts when you open the view.

**There already**
- A list is read to its end as jobs with a title, an address, a place and a contract, whatever the site looks like, and a single job with its whole posting (`job_lists.py`, `page_data.py`).
- Seven job systems whose pages show nothing without a browser are asked for their jobs, and so is Greenhouse when its page leads to a site of the employer (`job_systems.py`).
- The careers page of an employer leads to its board at one of 15 systems (`job_sites.py`), or to the list at its own site (`list_pages.py`).
- `robots.txt` is respected (`site_rules.py`). An employer that is gone, a list without a job and a site that asks for a pause are told apart.

**The very next feature** (decided on December 28, 2026)
- It has to read as many job sites as possible, so [the links that were read wrongly](past-batches.md#links-to-job-sites-december-29-2026) came first.
- Nobody pastes a text while the digest runs. It needs a way to get the jobs of sites that refuse a program or show their lists only in a browser.
- A site for which there is no way is named in the digest, never left out without a word.

**LinkedIn**
- The wish is a connector that edits the profile and uses its job listings. LinkedIn has no official one that this app could use, so the profile stays copy only, and a single job is read from its link.
- How its listings can reach the digest within its rules is open.

**Still needed**
- The addresses that are known already, so that only new jobs are opened and scored
- A pause between requests, above all at Workday, and an end at the first site that asks for one
- Lists without the limit of 16,000 characters, which is there for what a model reads

**Where jobs can come from**, besides the lists that you name. This is from the study of December 28, 2026. Each one still has to be tried, and its terms read. Several of them ask to be named as the source.
- A public list of 31,685 employers' boards at 12 job systems ([ats-job-boards](https://github.com/storesignalhq/ats-job-boards)), which exists and was used for the measurements
- Workable's search through the jobs of all its customers (`jobs.workable.com`), which the reader knows with its filters for a place and for words
- The free interfaces of France Travail, Bundesagentur für Arbeit, EURES, JobTech (Sweden), Arbeitnow, Jobicy, Remote OK and Gupy (Brazil), and the monthly hiring thread of Hacker News

**Rules for reading without a person**
- The address of the list itself has to be allowed by `robots.txt`, too, because nobody clicked on it. Some employers at Workday do not allow it.
- A page that did not change is not read again (`If-Modified-Since`), and only new addresses are opened.

**When a job is closed**
- Only after its list was read to the end without an error, and the job was not on it
- Or when its own page says so: its date has passed (`validThrough`), a sentence such as "no longer accepting applications", or an address that leads back to the list

**The same job twice** is found in three steps without a model:
1. The same number at the same job system
2. The same company, title and place in one form
3. Texts that are nearly the same

**A score that explains itself**
- It says which skills of the posting the Career Database proves, by the method of the match, before any model is asked.
- ESCO, a public list of skills and their names in several languages, can help to see that two words mean the same.

## Then: settings and the first start

### A view for settings

**Settings** holds every preference, and is reached from the Main Menu and by a gear icon. A few questions, which can be skipped, come up the first time somebody opens a feature, and "Re-run setup" asks them again.

**Languages of your choice**, instead of the fixed English, French and Portuguese:
- *Of the career record:* at least one of a list, such as Spanish, German, Italian or Dutch, and the main one that is shown below each field when you translate
- *Of the documents:* a default for each kind, for example a Master CV in every language, and a targeted resume in that of the posting
- *Of the app itself*, separate from the other two

**Where the choice counts**
- Every switch between languages, and the Career Intake, which drafts only the chosen ones
- The writing rules of each language, such as the spaces before `:` in French, with the options of LaTeX and the forms of dates
- The portfolio website, which shows only the chosen ones

**What it means for the data**
- Texts are stored by their language already, so nothing has to be converted.
- A new language leaves its fields empty and says so ("12 fields missing in Spanish"). **Translate missing fields** proposes texts to review.
- Removing a language hides its texts. They are deleted only when you ask for it.

**Other settings that belong here**
- The model to start with, the Free Tier, and the models of Ollama
- The page limit of resumes and the number of projects on the website, which are in **Profile Core** today
- The form of dates, the region, and the theme
- What is masked before a cloud model sees it
- A copy of the Career Database as a file, and reading one back
- Keyboard shortcuts, and asking the first questions again

**Where they are kept:** in a settings file for one person, and what documents need in `professionals.metadata`. With several people, they move to `userSettings`.

**Open questions:** which languages are offered first, whether sections may have different ones, what happens to the texts of a removed language, and how much of the app is translated in the first version.

### First questions for each view

The app never blocks the start with one long questionnaire. Each view has its own short questions with pictures, once, and each answer can be changed in **Settings**.

1. **Document Studio**
   - *Layout:* 4 to 6 layouts to choose from, tested and written by the app, with colors and fonts
   - *Details:* pairs of examples for the density of bullets, the emphasis of numbers, dates and dividers
   - *Voice:* pairs of examples for how results are told, and for the opening of a letter. They become short instructions, not long texts.
2. **GitHub and LinkedIn:** the layout of the profile README, and the tone, length, hashtags and languages of LinkedIn texts. Today's preferences are in one place each (`README_STYLE`, `LINKEDIN_STYLE`).
3. **Job Digest:** roles and seniority, countries and cities, remote or on site, contracts, industries, the lowest pay, work permits and languages.

## Later

- **Live application copilot:** a panel that drafts answers to open questions of an application, from the career record and new research about the company.
- **Help with application forms:** a visible browser window (Playwright) fills in the clear fields and attaches the PDFs. It stops for logins, CAPTCHAs, unclear questions, and before the application is sent. The local model leaves the memory first.
- **Several computers:** a hosted service with sign-in keeps the record and the preferences in sync. Before it, there is [a decision about where data and files live](architecture.md#open-decision-where-data-and-files-live).
- **Contacts** of an application, with dates to remember.
- **Signed builds** for Windows and macOS, and the settings form for the same file that people edit by hand today.

Whatever runs without a person keeps the promise of being [safe to stop at any moment](data-safety.md#safe-to-close-stop-or-lose-power).

## Phase 4: several people

- **Separate people:** the service enforces the owner of every record, and each person has a folder for files of their own. Preferences travel between devices.
- **A start without a database:** an existing resume or a LinkedIn export becomes a checked career record, with questions about seniority and privacy.
- **Layouts and models:** the full set of layouts, and a choice between a local model, one's own key and a paid service. LaTeX runs in a sandbox.
- **Privacy law (GDPR, LGPD):** export of one's own data, and deletion of the account with everything in it.

## Smaller ideas

- Compare the content of entries, not only names and links, when the app looks for an entry that you may have already.
- Fix the third-party actions of the GitHub workflows to exact commits.
- Translate job titles, once the app itself has several languages.
