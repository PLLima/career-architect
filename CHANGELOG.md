# Changelog

What each version brought, the newest first. The numbers follow [Semantic Versioning](docs/releasing.md#choose-the-number), and the installers are on the [Releases page](https://github.com/PLLima/career-architect/releases).

> [!IMPORTANT]
> Do you update from `v2.5.0` or older? Read [Before You Update to v3.0.0](docs/install.md#before-you-update-to-v300) first.

| Version | Date | In short |
| :--- | :--- | :--- |
| [v3.2.0](#v320) | December 29, 2026 | The Job Digest, a match for every application, readable previews |
| [v3.1.0](#v310) | December 29, 2026 | Links to many more job sites, and whole lists of jobs |
| [v3.0.0](#v300) | December 28, 2026 | Match, stages in any order, learning from earlier applications |
| [v2.5.0](#v250) | December 25, 2026 | Applications |
| [v2.4.0](#v240) | December 24, 2026 | Achievements by outcome |
| [v2.3.1](#v231) | December 24, 2026 | Name of the installed program |
| [v2.3.0](#v230) | December 24, 2026 | Safe to close, stop or lose power |
| [v2.2.0](#v220) | December 23, 2026 | Proofread letters, progress in plain words |
| [v2.1.0](#v210) | December 22, 2026 | Installers that need no Python |
| [v2.0.1](#v201) | December 22, 2026 | The same order in every language |
| [v2.0.0](#v200) | December 22, 2026 | Career Database, Career Intake, GitHub, LinkedIn |
| [v1.1.0](#v110) | December 14, 2026 | Free Tier, shorter prompts |
| [v1.0.0](#v100) | December 13, 2026 | Document Studio |

## v3.2.0

December 29, 2026

### Added

- The Job Digest reads the public job lists of 75 employers and job sites when you open it, at most twice a day, and shows the jobs that fit you. It uses no AI and costs nothing.
- Each job says how well it fits and why. From there, you can write a resume or add it to Applications.
- Searches for LinkedIn and other closed sites are prepared for you, and the app reads a page that you copy there.
- Every application says how it stands with its match, also when a job description is missing.
- Saved Documents have a Preview button in the list.

### Changed

- The reasons of a match are hidden until you select **Show Why**.
- Documents that were never published, and job postings that were typed and never saved, are deleted 60 days after their last change. The app says on which day.
- The documentation has a short README, and a page for each part of the app.

### Fixed

- An enlarged document is sharp and large enough to read, and can be zoomed.
- In a list of jobs, the text of a button is no longer taken for the title of a job.

### Known limits

- A look opens at most 200 pages of new jobs, so the list of the Job Digest grows during the first days.

## v3.1.0

December 29, 2026

### Added

- Jobs at Workday, Workable, Rippling, BambooHR, Pinpoint, Oracle Recruiting and Eightfold are read, although their pages show nothing without a browser.
- Workable's own job search is read, with the job that is selected in it.
- The careers page of a company leads to its jobs, at the job system that the page names or in the list at its own site. The app says where it read them.
- The app says when a page is neither a job posting nor a list of jobs.
- A list with jobs of several companies names the company of each job.
- A workflow on GitHub can try the installers of a release on Ubuntu, Windows and macOS.

### Fixed

- Lists of jobs are recognized at many more sites, read to their last page, and have the right title for each job.
- The app says when it could read only some of the jobs of a list.
- Jobs that a page keeps in its data are found in more places.
- Companies whose page at Greenhouse leads to their own site keep their list.
- A link without the name of the company, a job that is gone and a list without open jobs are each named as what they are.
- A page that shows a few jobs is no longer taken for the posting of one.

### Known limits

- Some sites let only a browser in. The app says so: paste the text or a screenshot of such a page.
- A few sites load a part of their list later without saying so. Then the app can miss jobs.

## v3.0.0

December 28, 2026

**Before you update:** close the older version on every computer that uses the same database, and copy the database. Once this version has saved to it, `v2.5.0` and older versions must not use it any more. [The details](docs/install.md#before-you-update-to-v300).

### Added

- Applications can have their stages in any order, and a position can be added before any document is written for it.
- A match says how well a job posting fits your Career Database, and why.
- New documents learn from those that got further in earlier applications. A resume can start from an earlier one, answers that you gave before are suggested, and a company is looked up only once.
- A link to a job posting, or to a list of jobs with all its pages, is read when you select **Read This Link**.
- The app says when the standard form of a job posting is out of date, and writes it again when you ask for it.
- An optional script gives every record of the database the new form at once.

### Changed

- One-page resumes are written by the app from your Career Database. The model only chooses the entries and writes the summary.
- The links in the notes of a networking handout are opened only when you ask for it.
- An interest says that it does not appear on the website.

### Fixed

- Text can be selected and links open in every PDF preview.
- The app names an attached file that is too long to be used whole.
- A selected job in a LinkedIn search is read instead of the list around it.
- Personal data in a job description is masked before a company is looked up.
- When Gemini, the online storage or another service cannot be reached, the app says so in plain words.

## v2.5.0

December 25, 2026

**After updating:** do not go back to an older version. It stores letters under an old type and creates no applications.

### Added

- **Applications:** every position that you save a document for gets an application, with its job posting, the company research, your answers and the documents you wrote. Its status has a history with days, which can be corrected.
- The texts of an application in English, next to the original.
- Saved Documents can be found by the status of their application.
- A form that you leave without saving comes back, also after the app was closed or killed. The Main Menu says what is waiting.

### Changed

- Every list has its sorting next to the title and one line of filters. What does not fit is under **More filters**, and the count is below the filters.
- Saved Documents uses the app's own calendar, and saved documents have five types.

### Fixed

- Edits to the GitHub profile README are kept, and the app asks before it replaces them.
- When the website update does not start, the app says so and why.
- Without the internet, the app says in plain words what could not be reached.
- A bold or italic word no longer loses the space after it when it is edited.
- A keyboard shortcut works right after a dialog closes.

## v2.4.0

December 24, 2026

### Added

- Achievements can be filtered and sorted by their outcome: results (a prize, medal, ranking or selection), or participation only.

### Changed

- The card of an achievement says "Took part only" also when the app decided it from the award or role, so it agrees with what a one-page resume shows.

## v2.3.1

December 24, 2026

### Fixed

- The installed program and its icons are called career-architect, like the app. An icon that is pinned to the dock or the taskbar may have to be pinned again.

## v2.3.0

December 24, 2026

### Added

- Close the app, stop it or lose power at any moment: nothing is lost or half-changed. Closing while something is running asks first.
- Unfinished work comes back: documents that you have not published, job details, notes and drafts, with their attachments.
- One **Stop** button. After a stop, an error or a crash, **Continue** goes on where the run ended instead of paying for it again.
- **Recompile All** makes every missing PDF at once. **Clear All** empties what you typed and attached, which is also cleared once everything is published or saved.
- LinkedIn texts are written in every language at once.
- A resume can be made again with the same entries, and achievements with a result come before plain participation.
- Dates come from a calendar or are typed. Countries and the phone number's country come from a list with a search.
- A guide for testing every feature of the installed app.

### Fixed

- E-mail addresses, phone numbers, links, dates and numbers are checked in the form and again when they are saved. A wrong one says what to enter.
- Career Intake no longer makes up links, months, titles or levels. It leaves them open and asks for them.
- Undo and redo work in every text field.
- Lists, cards and filters name countries, types and levels in the language you selected, and every list looks and works the same.
- A text copied for LinkedIn keeps its blank lines.
- The pages of a Master CV are filled before the next one starts.

## v2.2.0

December 23, 2026

### Added

- Cover letters are proofread before the PDF is made. A correction that would change a number, a name or a role is not used. With a cloud model, this adds one short call for each letter.
- The Studio says in plain words what it is doing, how far along it is and how long it has taken.

### Fixed

- Your availability is written as a start date ("July or August"), never as the months you are free.
- Cover letters keep separate facts separate, tell the tasks of a job posting as an interest and not as experience, and no longer describe your resume.
- Resumes keep "including" before a list that names only some of the items.
- Saved Documents shows the right day, and **Open PDF** opens the published copy.
- Dates and file names follow your computer's time zone.
- The LinkedIn headline and About name the same projects, positions and focus areas in English, French and Portuguese.
- LinkedIn texts and the GitHub profile README say in every language that a degree is in progress.

## v2.1.0

December 22, 2026

### Added

- The installers carry the whole app: no Python or source code is needed. Your keys go in one settings file, which the app writes at its first start, and a button opens its folder.

### Changed

- A document that runs slightly past its page is fitted in about a second, without a paid model call.

### Fixed

- The installed app compiles PDFs, also without a photo or signature.
- Public links to the Generalist Online Resume and the Master CV stay the same after every update.
- Cover letters are shorter, keep the signature, show the date once and never claim what only the job posting says.
- One-page resumes no longer repeat an achievement that a project or degree already names.
- Job titles and company names are written as you typed them.
- System Diagnostics say how to fix a setting that is missing or switched off.

## v2.0.1

December 22, 2026

### Fixed

- Entries with the same dates come in the same order in every language of a document. Ties follow the English titles.
- A one-page resume lists the skills that its summary names.

## v2.0.0

December 22, 2026

The app grows from a document studio into a workspace for your whole career record.

### Added

- A Main Menu that leads to every part of the app.
- **Career Database:** browse, search, add, edit and remove every part of your record and your saved documents, and a view for your photo and signature.
- **Career Intake:** describe what you did, attach files, and review drafts for one or more sections, including updates, removals, a tagline and an About text.
- **GitHub:** import repositories, write your profile README, and review suggested repository details field by field before anything is written.
- **LinkedIn assistant:** texts and posts in several languages, ready to copy.
- **Document Studio:** one tab per document with its state and page count, one PDF page beside its code, and saved documents opened in the app.

### Changed

- The same section titles, dates and achievement lines in every language of every document. The languages of a run share one choice of entries.
- The Master CV is written without a model, so it costs nothing.
- Keyboard and screen reader access to WCAG 2.1 AA, and every view fits windows from 320 to 2560 pixels wide.
- A security and privacy audit: local-only access, checked inputs, and nothing sent anywhere without your action.

**After updating:** if you run the app from source, install the Python requirements again. If your settings still name the retired model `gemini-4-hydrogen`, change it to `gemini-helium`.

## v1.1.0

December 14, 2026

### Added

- When the paid Gemini account has no credit left, the app offers a second try with a key of the Gemini Free Tier, and then Local Mode.

### Changed

- Prompts are 77% to 87% shorter, and the head of each document comes from the app. That makes documents cheaper and Local Mode faster.

## v1.0.0

December 13, 2026

The first release: the **Document Studio**.

- Resumes, Master CVs, networking handouts and cover letters in English, French and Brazilian Portuguese, for Linux, Windows and macOS
- Cloud Mode with Google Gemini, and Local Mode with Ollama
- Job descriptions from text, PDFs and screenshots, and questions about what is missing before a document is written
- A plan that you can read and edit, LaTeX beside its PDF, and automatic repair of errors
- Export to a folder, and publishing to Cloudinary, MongoDB and the portfolio website
