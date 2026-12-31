# Roadmap

What is planned, in this order, with the ideas and decisions so far. What is finished is in the [changelog](../CHANGELOG.md), and what is open in finished parts is under [Open work](open-work.md).

| Phase | Versions | State | What it is about |
| :---: | :--- | :--- | :--- |
| 1 | `v1.0.0` to `v1.1.0` | Finished | The Document Studio |
| 2 | `v2.0.0` to `v2.4.0` | Finished | Career Database, Career Intake, GitHub, LinkedIn |
| 3 | from `v2.5.0` | Since December 24, 2026 | Applications, the Job Digest, settings, help with forms |
| 4 | `v4.0` | Planned | Several people |

The versions of what is ahead are targets, not promises. Each finished batch is released on its own, so a phase spans several releases.

- [Next: settings and the first start](#next-settings-and-the-first-start)
- [The Job Digest](#the-job-digest)
- [Later](#later)
- [Phase 4: several people](#phase-4-several-people)
- [Smaller ideas](#smaller-ideas)

## Next: settings and the first start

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
3. **Job Digest:** fields, kinds of jobs, places, pay, work permits and languages, with [suggestions for each](#what-the-settings-should-ask).

## The Job Digest

[The Job Digest](guide/job-digest.md) came with `v3.2.0`. It reads the public lists of 75 employers and job sites when you open it, and says how well each job fits, without a model. This is what can come next, once it has been used for a while.

### More places to look

Each of these was tried on December 29, 2026, or is from the studies of that day and the one before. The terms of each site have to be read before it is added.

| Where | What it needs |
| :--- | :--- |
| France Travail, La Bonne Alternance | A free key, which the first questions could ask for |
| Teamtailor (`/jobs.json` of an employer) | A reader of its own. It works, but no employer in the list uses it yet |
| Personio (`/xml` of an employer) | The same. Only some employers have it turned on |
| Bundesagentur für Arbeit, JobTech (Sweden), Get on Board and Gupy (Latin America) | A reader each, once somebody looks for jobs there |
| Public lists of internships on GitHub | Little for Europe: of 3,158 open entries in the largest one, none was in France |
| A public list of [31,685 employers' boards](https://github.com/storesignalhq/ats-job-boards) | A way to suggest employers, because reading all of them every day would be a burden for the sites |

**Sites that refuse programs** stay closed to the app: LinkedIn, Indeed, Welcome to the Jungle, the search of HelloWork, JobTeaser, and employers at Workday, which shows programs a check for people after a few requests. The digest prepares searches for the first three, and reads a page that you copy there. A program that pretends to be a person, or signs in as you, is ruled out: it breaks the rules of these sites, and can cost you your account.

### A better first look

- **Unchanged lists** could answer "nothing new" (`If-Modified-Since`), where a site supports it.
- **The words of a skill in several languages** could come from ESCO, a public list, so that two names of the same skill count as one.
- **Pay, length and start** are said by some systems (Greenhouse, Ashby), and could be shown on the card.
- **What you save and put aside** could teach the order of the list, on your computer and in a way that it explains.

### What the settings should ask

Until there are settings, the digest looks for the active focus areas of the Career Database, with quantitative finance next to those that are close to it, and you can change that in the view itself. These are suggestions for the [first questions](#first-questions-for-each-view), to decide together:

| Question | Today | Suggestion |
| :--- | :--- | :--- |
| **Fields** | Active focus areas, with quantitative finance next to data, software and science; without any, the digest asks | Say for each focus area whether it steers the digest, and add fields that are in no focus area. Quantitative finance is no longer added by itself |
| **Level** | Internships while a degree is ongoing, else regular jobs | Ask once, with the end of the degree as a hint |
| **Length and start** | Not looked at | The shortest and longest length, and the months in which you can start |
| **Places** | Everywhere, or a list of countries | Cities with a distance, remote work, and where you would move to |
| **Work permits** | A note when a job is only for citizens | The countries where you can work without help from the employer |
| **Pay** | Not looked at | The lowest pay, for each country |
| **Languages at work** | A note when the Career Database does not have one | Which ones you want to work in, and which ones only if needed |
| **Employers** | A switch for each source, and lists of your own | Kinds of employers that you prefer, and names that never fit |
| **How often** | At most twice a day, when you open the view | Once or twice, and whether weekends count |
| **AI** | None | None, or the match of the best new jobs with a limit for each day, with its price before it starts |

One rule should hold for every answer: a posting that does not say something is never hidden for it. It stays, and says "Not stated".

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
