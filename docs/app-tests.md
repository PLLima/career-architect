# App Tests

These tests check every feature of Career Architect the way a person uses it. [A program does](#let-a-program-do-it) more than nine tenths of them. A person does the rest in the installed app, with a real window, real files, a real model and real accounts.

Use them on another operating system, before a release, or after a change that touches a feature. You need to know nothing about the code.

- [How to use it](#how-to-use-it), [with a program](#let-a-program-do-it) or [on GitHub](#let-github-try-the-installers)
- [What is left for you](#what-is-left-for-you)
- [Prepare](#prepare)
- [Quick check](#quick-check)
- [Full check](#full-check)
  - The app: [Install](#1-install-and-first-start-ins) · [Window and keyboard](#2-window-navigation-and-keyboard-nav) · [Stop, close and crash](#13-stop-close-and-crash-saf) · [Problems and Local Mode](#14-problems-free-tier-and-local-mode-err) · [Update and uninstall](#17-update-and-uninstall-upd)
  - Career Database: [Profile Core](#3-profile-core-cor) · [Career sections](#4-career-sections-sec) · [Visual Media](#5-visual-media-med) · [Career Intake](#6-career-intake-int)
  - Document Studio: [Job application](#7-job-application-app) · [Networking handout](#8-networking-handout-net) · [Baseline CVs](#9-baseline-cvs-bas) · [Plan, LaTeX and PDF](#10-plan-latex-and-pdf-edt) · [Export and publish](#11-export-publish-and-saved-documents-pub) · [Clearing the inputs](#12-clearing-the-inputs-clr)
  - Outside: [Applications](#18-applications-trk) · [GitHub](#15-github-git) · [LinkedIn](#16-linkedin-lin)
- [Read the documents](#read-the-documents)
- [Known limits](#known-limits)
- [What to test after a change](#what-to-test-after-a-change)
- [Report](#report)

---

## How to use it

1. **Tick each box** in a copy of this file or on paper: ✅ it did what the table says, ❌ it did not. Write down the number of each ❌, such as `APP-4`.
2. **Keep the order within a section,** because a test often uses what the one before it made. The sections can be done on different days.
3. **Look at the marks** next to a number:

| Mark | What it means |
| :---: | :--- |
| 🤖 | A program can do this test, alone or up to [what is left for you](#what-is-left-for-you) |
| € | A paid model is called |
| 🌐 | Something changes online: Cloudinary, GitHub or the website |
| 💻 | It depends on the operating system, so do it again on each one |

**On another operating system**, do the [Quick check](#quick-check) and every test marked 💻. The rest behaves the same everywhere.

### Let a program do it

One command does every test marked 🤖 in about four minutes, and says which ones passed:

```bash
npm --prefix frontend run check:app
```

- **What it does:** it opens the app in Chrome, Chromium or Edge, in a window that is not shown, and clicks, types and reads like a person.
- **What is real:** the app and its service. The person, the database in memory, the answers of the model, and the accounts at GitHub, Cloudinary and the website are invented.
- **What it leaves alone:** your database, your files, your clipboard and your accounts. Nothing is paid. Where the app asks the system for a folder or a browser, the program answers, and notes what was asked.
- **When a test fails,** it says what it expected, and keeps a picture of the window.
- **Only some tests:** add `-- TRK` for an area, or `-- TRK-3,PUB-5` for these two.

It needs the [development setup](development.md#set-up-from-source), and tests the source code, not the installed app. It works in up to four windows at once, each with its own data.

NAV-5 has a program of its own, `npm --prefix frontend run check:layout`, which measures every view at ten window sizes. Only the installed window at its smallest is left for you.

GitHub runs both programs after every change of the main branch, and the tests badge counts them.

### Let GitHub try the installers

Once a release is published, start **Try the Installers** by hand under **Actions** on GitHub (**Run workflow**). It installs the release on new computers with Ubuntu, Windows (`.exe` and `.msi`) and macOS, starts it from the menu, kills it, and updates to it from the release before and from version 2.3.0.

The page of the run has a table with the number of each test and what went wrong. It fills up while the tests run, and each failure is also shown as an annotation, which can be read without a login. It costs nothing, takes no key, and cannot change or stop a release.

| Test | Where | What is still left for you |
| :--- | :--- | :--- |
| INS-1 | All three | Installing by hand, with the warnings of Windows and macOS, and the PDF programs on these two |
| INS-6, SAF-6 | All three; INS-6 not on Windows, which has no such permissions | Nothing |
| UPD-1 | All three | Your unpublished work and your applications: it only checks the version, the settings file and the documents |
| UPD-2 | All three; macOS has no uninstaller, so there the app is only deleted | What the uninstaller asks |
| UPD-3 | All three | An icon that was pinned |
| INS-2, INS-4 | Ubuntu and Windows, with an invented person in a database of its own | Your own settings file, and all of macOS |
| NAV-5 | Ubuntu and Windows, at the smallest size | The largest screen, and all of macOS |

Fedora (`.rpm`) and the `.AppImage` are not tried.

### What is left for you

- **🤖 alone:** nothing. Skip the test.
- **🤖 with another mark:** only what the table below says.
  - **€** when the model, or what it is asked, has changed
  - **🌐** when publishing has changed
  - **💻** once on each new system, because the installed window draws its pages with another browser (WebKit on Linux and macOS)
- **Without 🤖:** the whole test. A person has to install something, restart the computer, listen, or judge what a real model wrote.
- **APP-18, APP-20, APP-22 and APP-24 to APP-28:** a program does them with invented sites. Real sites change without notice, so do these eight by hand before a release, too. They cost nothing.

| Mark | What the program does not see | Tests |
| :---: | :--- | :--- |
| € | That a real model reads and chooses well, writes well, and claims nothing that you did not enter | INT-4, INT-8 to INT-18, APP-1, APP-7, APP-11, APP-14, NET-2, NET-5, BAS-2, EDT-8 to EDT-10, GIT-5, LIN-4, LIN-6, TRK-15, TRK-16, TRK-29, TRK-30, TRK-36 |
| € | That a real search finds the right company | APP-9 |
| € | That the page of a real site is read with its whole text and little else, that a list is read to its end, and that a page that refuses says what to do instead | INT-17, APP-14, NET-2, NET-5 |
| 🌐 | That your own online storage has the file, shows it under its link, and deletes it | MED-2, MED-3, MED-5, PUB-3, PUB-8, TRK-2 |
| 🌐 | That GitHub runs the update, and that the website then shows the new resume | PUB-4, PUB-9 |
| 🌐 | That only what you confirmed has changed on GitHub | GIT-4, GIT-6 |
| 💻 | That the app starts from the menu, and finds its settings file | INS-2, INS-4 |
| 💻 | That the system's folder window or file manager opens, and the files are there | INS-3, MED-1, PUB-1, PUB-2, PUB-7 |
| 💻 | That your own browser or PDF program opens | NAV-8, EDT-6, PUB-2, PUB-6 |
| 💻 | That files arrive from your file manager, and that text can be copied from and into other programs | NAV-9, SEC-2, INT-2, INT-3, EDT-5, PUB-6, GIT-3, LIN-1, LIN-6 |
| 💻 | That the keys, the lists and the calendar work in the installed window | NAV-2, NAV-3, NAV-10, COR-7, SEC-2, SEC-11, SEC-14, EDT-3, TRK-6, TRK-25 |
| 💻 | That the LaTeX of the system makes the PDF, that its pages are sharp, and that the colors follow the system | BAS-1, EDT-3, EDT-4, NAV-6, PUB-12 |
| 💻 | That the window really closes, and that nothing is lost when the program is killed | SAF-3 to SAF-5, SAF-10, TRK-9, TRK-25, TRK-28 |
| € 🌐 | Nothing. They cost money or change something online only because they need a document or a draft | INT-19, APP-5, APP-10, APP-12, APP-13, APP-21, BAS-3, BAS-4, CLR-2, CLR-3, CLR-6, CLR-7, CLR-9, CLR-10, NET-4, SAF-1, SAF-2, SAF-7, TRK-1, TRK-11, TRK-13, TRK-20, TRK-26, TRK-31, TRK-32 |

<details>
<summary><strong>Real addresses to try</strong></summary>

Each one gave what the test says on December 28 or 29, 2026. A company can move or close its list, so take another one of the same system before you report a problem.

| What it is | Addresses |
| :--- | :--- |
| A list that a program can read | `https://job-boards.greenhouse.io/gitlab` (Greenhouse), `https://jobs.lever.co/palantir` (Lever), `https://jobs.ashbyhq.com/ashby` (Ashby), `https://bunq.recruitee.com/` (Recruitee), `https://breezy.breezy.hr/` (Breezy), `https://career.teamtailor.com/jobs` (Teamtailor), `https://personio.jobs.personio.de/` (Personio) |
| A list that shows nothing without a browser | `https://workday.wd5.myworkdayjobs.com/Workday` (Workday, about 40 seconds), `https://apply.workable.com/huggingface/` (Workable), `https://ats.rippling.com/rippling/jobs` (Rippling), `https://workwithus.pinpointhq.com/` (Pinpoint), `https://careers.oracle.com/en/sites/jobsearch/jobs` (Oracle), `https://app.eightfold.ai/careers` (Eightfold) |
| A careers page that leads to a job system | `https://aircall.io/careers/` (Greenhouse), `https://pigment.com/careers` (Lever), `https://owkin.com/careers` (Ashby) |
| A careers page that leads to a list at its own site | `https://openai.com/careers/`, `https://optiver.com/working-at-optiver/` |
| Neither a posting nor a list | `https://www.spotifyjobs.com/students`, `https://canonical.com/careers/hiring-process` |
| A page at Greenhouse that leads to a site of the employer | `https://job-boards.greenhouse.io/helsing` (about 150 jobs, all read), `https://job-boards.greenhouse.io/spacex` (about 380 of more than 3,600 jobs, because a list ends at 16,000 characters) |
| Refused by its site, and named as such | `https://www.jobteaser.com/fr/job-offers` |

</details>

**Cost.** A full check should cost about €1 to €2; nobody has measured it as a whole. [Model costs](model-costs.md) has what each kind of document cost. The Master CV costs nothing.

## Prepare

### Protect your real data
The app works on the database named in its settings file. Choose one way:

- **A copy (safest).** In MongoDB Compass, create a database named `portfolio_test` and import the collections of `portfolio` that you exported as JSON (`professionals`, `resumes`, `coverLetters`, `jobPostings`, `applications`, `companies`). In the settings file, set `DB_NAME=portfolio_test`, and leave the Cloudinary and website update settings empty, because a published Generalist Online Resume or Master CV replaces the real one online even when the database is a copy. Publishing then saves in the copy only. Leave out the other tests marked 🌐: MED-2, MED-3, MED-5, PUB-4, PUB-9, GIT-4 and GIT-6.
- **Your own database.** Start the name of everything you add with `TEST`, and delete it at the end. Do the 🌐 tests only when you are happy to replace what is online.

### Files to have ready
| Name used here | What it is |
| :--- | :--- |
| **Posting** | The text below, copied as text |
| **Screenshot** | A picture (PNG) of the posting, with its title, company and country visible |
| **PDF** | Any PDF with text that can be selected, such as a certificate |
| **Notes file** | A short `.md` or `.txt` file about something you did |
| **Job link** | The address of a job posting that everybody can open without a login |
| **Wrong file** | A file the app does not read, such as a `.zip` or an `.mp3` |
| **Photo** | A portrait from a phone (JPEG), which holds its place and camera data |

> Software Engineering Intern, Example Robotics, Paris, France. Internship of 6 months with a flexible start date. You will build simulation tools in Python and C++ for mobile robots, write tests, and present your results to the team. You are studying computer science or engineering and enjoy working with others.

---

## Quick check

About 17 checks that show whether the app works on a computer. Do them in this order.

| ✓ | Test | In short |
| :---: | :--- | :--- |
| ☐ | [INS-1](#1-install-and-first-start-ins) to INS-4 | It installs, starts, and is healthy with a settings file |
| ☐ | NAV-1, NAV-2 | The six views open, by mouse and by keyboard |
| ☐ | SEC-1, SEC-8 | An entry can be added and deleted |
| ☐ | INT-2, INT-4 | Files can be dropped and pasted, and become a draft |
| ☐ | BAS-1 | A Master CV is made in three languages, for free |
| ☐ | EDT-4, EDT-6 | The PDF is sharp, and its links open in the browser |
| ☐ | PUB-1 | A PDF is saved in a folder you choose |
| ☐ | SAF-3, SAF-5 | Closing asks first, and a killed app loses nothing |
| ☐ | APP-1 to APP-4 | A resume and a letter are written for a posting |
| ☐ | TRK-1, TRK-3 | Publishing one of them creates its application, and the status can be changed |

---

## Full check

### 1. Install and first start (INS)

| ✓ | Test | Do this | You should see |
| :---: | :--- | :--- | :--- |
| ☐ | INS-1 💻 | Install as [the guide says](install.md#install-the-app). **Linux:** the `.deb` or `.rpm`. **Windows:** MiKTeX and Poppler first, then the `.msi` or `.exe`. **macOS:** MacTeX and Poppler first, then the `.dmg`. | It installs. On Linux, TeX Live and Poppler come with it. Windows and macOS warn once, because the app is not signed, and let you go on. |
| ☐ | INS-2 🤖 💻 | Start the app from the system's menu, without a settings file. | The window opens on the **Main Menu**. The header names a problem, and opening it shows **System Diagnostics** with what is missing. Each part is marked in words: **Ready**, **Needs attention**, **Not working** or **Not set up**. |
| ☐ | INS-3 🤖 💻 | Select **Open settings folder**. | Your file manager opens at the settings file. |
| ☐ | INS-4 🤖 💻 | Fill in the database and Gemini settings, save the file, and start the app again. | Your name is on the Main Menu, with the number of entries of each section. The header shows no problem. |
| ☐ | INS-5 🤖 | Disconnect from the internet and select **Check the connections again** in the header. Connect and select it again. | The problems are named in plain words, then go away. No setting, key or address is shown. |
| ☐ | INS-6 💻 | Look at the settings file's permissions. | Only you can read it (Linux and macOS: `-rw-------`). |

### 2. Window, navigation and keyboard (NAV)

| ✓ | Test | Do this | You should see |
| :---: | :--- | :--- | :--- |
| ☐ | NAV-1 🤖 | From the Main Menu, open each tile, and come back each time. | Each one opens its own place: Document Studio, Career Intake, Applications, Job Digest, Profile Core, the nine sections, Saved Documents, Visual Media, GitHub, LinkedIn. |
| ☐ | NAV-2 🤖 💻 | Press `Alt`+`1` to `Alt`+`6` (`Option` on a Mac). | The six views open in the order of the header. |
| ☐ | NAV-3 🤖 💻 | Press `?`, then `/` in the Career Database. In the list of shortcuts, turn the single keys off and try again. | The list opens with the keys of your system; `/` goes to the search box. Turned off, the two keys do nothing, also after a restart. |
| ☐ | NAV-4 🤖 | Put the mouse away. With `Tab`, `Enter`, the arrow keys and `Esc`, open a section, edit an entry, and close without saving. | You always see where you are. The dialog keeps the keyboard inside, asks before it drops a change, and gives the keyboard back to where you were. |
| ☐ | NAV-5 💻 | Make the window as small as it goes, then fill the largest screen you have. Visit each view. | Nothing is cut off or covered, and nothing scrolls sideways. |
| ☐ | NAV-6 🤖 💻 | Switch the system between light and dark. | The app follows at once, and all text is easy to read. |
| ☐ | NAV-7 💻 | Turn on the system's screen reader (Orca, Narrator or VoiceOver) and go through the Document Studio form. | Every field and button says what it is, and messages are read when they appear. |
| ☐ | NAV-8 🤖 💻 | Select any link that leaves the app, such as **Open my LinkedIn profile**. | It opens in your browser, and the app stays where it was. |
| ☐ | NAV-9 🤖 💻 | On the Main Menu, drop a file onto the window. | The app says where files can be attached. It does not open the file. |
| ☐ | NAV-10 🤖 💻 | Type a few words in fields without bold and italics: the **Company** of a job application, a search box, and a website in Profile Core. In each, press `Ctrl`+`Z` (`⌘`+`Z`) several times, then `Ctrl`+`Shift`+`Z` (`⌘`+`Shift`+`Z`). | The words go and come back in the same order, one by one. Each field has its own steps. |
| ☐ | NAV-11 🤖 | Read the tiles of the Main Menu. Add an application that you have not sent yet, and come back. Then choose **I applied** for it, and come back. Add a project without a description, and come back once more. | **Applications** says how many wait for you and how many for an answer, and its colored edge says whose turn it is. The number of projects goes up by one, and so does the number **to complete** below it. |

### 3. Profile Core (COR)

| ✓ | Test | Do this | You should see |
| :---: | :--- | :--- | :--- |
| ☐ | COR-1 🤖 | Open **Profile Core** and try to type. Then select **Edit Profile Core**. | It is locked until you ask to edit. |
| ☐ | COR-2 🤖 | Change the tagline in English, look at it in French, and select **Cancel**. | Each language has its own text, with the default language below it while you translate. Cancel brings the old text back. |
| ☐ | COR-3 🤖 | Change one word of the tagline and save. Then change it back. | The saved changes notice names the change and offers the next steps, such as the LinkedIn export. |
| ☐ | COR-4 🤖 | Empty the email address and save. Then type `ada@example`, which has no ending such as `.com`, and save. Then cancel. | Each one is refused, with the reason below the field, and the keyboard goes there. The stored address stays. |
| ☐ | COR-5 🤖 | Paste the addresses of your LinkedIn and GitHub profiles as your browser shows them, and leave each field. | Each becomes its short form, such as `linkedin.com/in/ada`. |
| ☐ | COR-6 🤖 | Type `my site` as the website, only `github` as the **GitHub URL**, and `photo.jpg` as the **Profile Picture Path**. Leave the fields, save, correct one of them, and cancel. | Nothing you typed is completed into an address by itself. All three say what to enter, the first of them has the keyboard, and nothing is saved. The reason goes away as soon as a value is right. |
| ☐ | COR-7 🤖 💻 | Open the country next to **Phone (Optional)**, type `braz`, and press `Enter`. Look at the example in the empty field, type a Brazilian number, and leave the field. | The list finds a country by its name or its code (`55`). The example and your number are written as in Brazil. |
| ☐ | COR-8 🤖 | Paste a number of another country with its `+` code, such as `+44 20 7946 0000`. Remove a digit and leave the field. Then paste `+55 06 72 43 46 11` over it, leave the field, correct the number digit by digit, and cancel. | The country changes by itself, and its code leaves the number. Both wrong numbers are refused, because they do not exist there. The country stays the same while you correct the number. |
| ☐ | COR-9 🤖 | Choose your own country, type your own number, and save. Make a Master CV. | Profile Core and the document show it in its international form, such as `+33 6 12 34 56 78`. |
| ☐ | COR-10 🤖 | Type `80` as **Projects Shown on Website (max)**, and save. Then try `2.5` and an empty field. Press the up and down arrow keys, and cancel. | Every wrong number stays as you typed it, and the field asks for a whole number from 1 to 50. The arrow keys step through the numbers that are allowed. |

### 4. Career sections (SEC)

Do SEC-1 to SEC-8 with a project named `TEST Rocket Simulator`. Then open the other eight sections, and in each one add, edit and delete one `TEST` entry. Skills are added inside a project or an experience, as in SEC-4.

| ✓ | Test | Do this | You should see |
| :---: | :--- | :--- | :--- |
| ☐ | SEC-1 🤖 | Select **Add Project** and fill in the name, dates and two bullets in English. Select **Create Entry**. | The project is in the list. One notice names the change and offers to recreate the documents it reaches. |
| ☐ | SEC-2 🤖 💻 | Edit it. In a bullet, make a word bold and another italic with the keyboard, type `Uses *Python* daily`, undo, and redo. Paste formatted text from a browser or an office program. | The formatting works, with the marks as well, and the spaces around a formatted word stay. Undo goes back word by word, and pasted text keeps only its bold and italics. |
| ☐ | SEC-3 🤖 | Add the French and Portuguese texts. | The default language is shown below each field while you translate. A check stands at each language that has a text. |
| ☐ | SEC-4 🤖 | In the project, link an existing skill, and create a new one named `TEST Skill`. Then delete `TEST Skill` in **Skills**. | The new skill is linked and listed. The notice says that the deleted one was unlinked from the project. |
| ☐ | SEC-5 🤖 | Add the same project again, then one with a slightly different name. | The first is refused as already there. For the second, the app offers to update the stored one or to add it anyway. |
| ☐ | SEC-6 🤖 | Show one project more on the website than Profile Core allows. | The app asks which one to hide, or saves the new one without showing it. |
| ☐ | SEC-7 🤖 | In each section, search, filter, sort in both directions, clear the filters, and change the page size. | The list follows, and only filters that can narrow it are offered. What a filter asks for can be sorted by, too, unless an entry has several of it, such as skills. **Sort by** is next to the title of the list, and never alone in a box. The number of entries is below the filters, always on the same side. A section without entries says so. |
| ☐ | SEC-8 🤖 | Open **Details** on the card of the `TEST` entry, select **Delete**, and cancel. Then delete it. | It asks first, and names the entry. After canceling, the keyboard is at **Delete** again; after deleting, it is at the title of the list. The notice reminds you that LinkedIn keeps the entry. |
| ☐ | SEC-9 🤖 | In a **Focus Area**, search for an icon and choose it. In a **Language**, choose a framework and a level. In an **Achievement**, look at **Outcome**. | Icons are found by name, levels come with their text in three languages, and the outcome can be left for the app to decide. |
| ☐ | SEC-10 🤖 | In a `TEST` project, type `example.com/rocket` as **Project / Repository URL** and leave the field. Then type `not a link` and save. | The first gets its `https://`. The second is refused with the reason below the field, and the form stays open with everything you typed. |
| ☐ | SEC-11 🤖 💻 | In a `TEST` project, open the calendar in **Start Date**. Go to another year with the arrows, then select the year itself to go further back, and choose a month. Do it again with the arrow keys, `Page Up`, `Page Down` and `Enter`. | The month you chose is in the field. The end date's calendar does not offer the months before it. |
| ☐ | SEC-12 🤖 | Type `9/2025` as the start date and leave the field. Then type `2025-13`, and an end date before the start, and save. Empty the end date, and select **Present**. | The first becomes `2025-09`. The others are refused, with the reason below the field. Emptying the end date only asks for one, until you select **Present**. |
| ☐ | SEC-13 🤖 | In a `TEST` achievement, choose one date, type another and press `Enter`, and remove one. Remove the other too, and save. | Each date joins the list. Without any, the app asks for one. |
| ☐ | SEC-14 🤖 💻 | In a `TEST` education entry, open **Country**, type `alle`, and press `Enter`. Look at the entry in French and in Portuguese. Open the list again and type `usa`. | The list finds a country by its name in any of the three languages, or by a usual short form. Germany is written in each language. |
| ☐ | SEC-15 🤖 | In a `TEST` project, select **New Skill** and open **Proficiency Level (Optional)**. Then open **Portfolio Website**, type `1.5` as the **Display Order**, and try to close that part and to save. | The levels are a list from 1 to 5, and a new skill has none. The wrong order is refused, and its part stays open until it is correct. |
| ☐ | SEC-16 🤖 | In each section except Skills, select the button that adds an entry, and then **Create Entry** right away. Write the name of one in French only, and save it. | Every form asks for what the entry cannot go without, such as its name or its company, and goes to the first empty field. One language is enough. Delete the entry again. |
| ☐ | SEC-17 🤖 | Add a `TEST` language. Choose the framework **CEFR** and a level, then another framework. Choose **Custom Framework** and save without a name. Then cancel. | A new language has no level until you choose one, and changing the framework asks for the level again. The name of your own framework is asked for. |
| ☐ | SEC-18 🤖 | In a `TEST` project, select **New Skill** and open **Sub-Category**. Type `languages`, and press `Enter`. Open it again, type `TEST Group`, and press `Enter`. Then cancel. | The list looks and works like the one of the countries. The first text finds the group that exists, `Languages`, and does not offer to add it again. The second is offered as a new group, and becomes the one of this skill. |
| ☐ | SEC-19 🤖 | In a `TEST` education entry, choose `Germany` as the **Country** and `Language Course` as the **Education Type**, and select **FR**. Open both lists, and do the same with **PT-BR**. Save the entry, select **FR** for the whole list, and open the filter **Type**. | The lists, the chosen values, the card of the entry and the filter show the names in the language you selected (`Allemagne`, `Cours de langue`). The countries are in the alphabetical order of that language. The other lists of an entry do the same: a skill's category, sub-category and level, a language's framework and level, and an achievement's outcome. |
| ☐ | SEC-20 🤖 | In **Achievements**, add a `TEST` entry with `Participant` as its award or role, and leave **Outcome** at **Decided from the award or role**. Open the filter **Outcome**, choose **Took part only**, and then **Prize, medal, ranking or selection**. Clear the filter, and sort by **Outcome** in both directions. Then edit the entry, choose **Prize, medal, ranking or selection** as its **Outcome**, and save. Delete it. | The card says **Took part only**, although nobody chose it, and the filter finds it with the others that only say so. Sorted by outcome, results come first, the latest before the others. After the edit, the label is gone and the entry is among the results. |
| ☐ | SEC-21 🤖 | In **Interests**, add a `TEST` entry, and open **Portfolio Website** in its form. Switch **Show on website (pllima.com)** off, save, and open **Details** on its card. Open the entry again, and delete it. Then look at the form and the card of a project. | A sentence next to the switch of the interest says that interests are not shown on the website, so it changes nothing there. The card says `Hidden` for its **Website Visibility**, with the same sentence after it. The switch still keeps what you chose. A project has neither sentence. |
| ☐ | SEC-22 🤖 | Add a `TEST` project with a name and dates only, and look at its card. Choose **Something is missing** in the filter **Completeness**, and open **Details**. Write a brief description in English, save, and look again. Then add the other two languages. | The card says **No description yet**, and its edge has the same color. The filter finds it, and the details say what is missing. After the English text, the card names the languages that are missing, because your other entries have them. In the end, it says nothing more, and its edge is like that of the others. |

### 5. Visual Media (MED)

| ✓ | Test | Do this | You should see |
| :---: | :--- | :--- | :--- |
| ☐ | MED-1 🤖 💻 | Enlarge the photo and the signature, then **Download** one, and **Download all shown**. | They open large, and are saved in the folder you choose. **Open Folder** shows them. |
| ☐ | MED-2 🤖 🌐 | Select **Upload Profile Photo** and choose the photo from your phone. | Two versions are made, and the notice says that the camera and place data were removed. Upload your usual photo again afterwards. |
| ☐ | MED-3 🤖 🌐 | Select **Upload Signature** with a picture of a signature. | It is turned into the format the letters use. Upload your usual one again afterwards. |
| ☐ | MED-4 🤖 | Select **Sync from Cloud**, once without a connection to the internet. | It says how many files it downloaded, or that the cloud could not be reached. |
| ☐ | MED-5 🤖 🌐 | Select **Delete** on the signature or a photo, and cancel. Then delete it. Upload your usual file again afterwards. | It asks first, and names the file. After canceling, the keyboard is at **Delete** again. Deleting removes it here and online, and the card shows **Not in the cloud** and **Not on this computer**. |

### 6. Career Intake (INT)

| ✓ | Test | Do this | You should see |
| :---: | :--- | :--- | :--- |
| ☐ | INT-1 🤖 | Type a sentence about something you did. | **Clear All** appears next to the title of the notes. |
| ☐ | INT-2 🤖 💻 | Drag the PDF and the notes file from your file manager onto the window. | The window says where they will go, and each becomes a chip with its name, type and size. |
| ☐ | INT-3 🤖 💻 | Take a screenshot and press `Ctrl`+`V` (`⌘`+`V`) in the notes. Then copy a file in the file manager and paste it. | Both become chips. Selecting the picture enlarges it. |
| ☐ | INT-4 🤖 € | Start the notes with `TEST`, and select **Draft Entry**. | The files are read, then one card for each entry is shown in three languages, with nothing you did not write. Its orange edge and **To review** say that it waits for you. |
| ☐ | INT-5 🤖 | Drop the wrong file. | It is refused with the reason, and the rest stays. |
| ☐ | INT-6 🤖 | Change a sentence in a card. If a card asks questions, select **Answer in notes**. | The change stays, and the questions are written into the notes, ready to be answered. |
| ☐ | INT-7 🤖 | Look at the suggested skills of a card, turn one off, open **Raw JSON**, and select **Commit to Career Database**. | The entry is in the database with only the skills you left on. |
| ☐ | INT-8 🤖 € | Describe a project that won a prize. Save everything with **Commit All to Database**. | The project and its achievement are drafted in two cards, and both are saved. |
| ☐ | INT-9 🤖 € | Ask to change the end date of a `TEST` entry, then ask to delete one. | A card marked **Update** shows the changed entry, and another with a red edge, marked **Delete**, asks before it deletes. Nothing changes until you confirm. |
| ☐ | INT-10 🤖 € | Ask: "Are my projects up to date with the rest of my profile?" | You get an answer, even when nothing needs to change. |
| ☐ | INT-11 🤖 € | Choose **Tagline & About** and ask for a shorter tagline. Discard the draft. | The card shows the new texts in three languages, and Profile Core stays as it was. |
| ☐ | INT-12 🤖 € | Select **Import from GitHub**, search, show the forks, and attach a repository. Select **Draft Entry**. | Repositories that are in the database already are marked. The draft holds facts from the README only. |
| ☐ | INT-13 🤖 € | Describe a `TEST` project and write its link as `example.com/rocket`. Select **Draft Entry**. In the card, change the link to `not a link` and select **Commit to Career Database**. Then discard the draft. | The card has the link with its `https://`. The wrong one is refused with the reason below the field, and nothing is saved. |
| ☐ | INT-14 🤖 € | Describe a `TEST` project without a link, and add: "Fill in the link of its repository, too." Select **Draft Entry**. Then discard the draft. | The link is empty. If the assistant made one up, the card shows it apart and says so: **Open Link** opens it in your browser, and **Use This Link** puts it into the field. |
| ☐ | INT-15 🤖 € | Describe two `TEST` projects at once and select **Draft Entry**. In the second card, click the words **Project Name**, not the field below them. Then discard both drafts. | The cursor goes to the field of the second card, not to that of the first. |
| ☐ | INT-16 🤖 € | Write: "TEST: in 2025 I built a small rocket simulator." Select **Draft Entry**, and then **Commit to Career Database**. Then discard the draft. | The card does not make up a month: **Start Date** shows `2025`, says right away what it needs, and nothing is saved until you choose the month. An end that the notes leave open is asked for, too. |
| ☐ | INT-17 🤖 € | Start the notes with `TEST`, paste the address of a page about something you did, and select **Read This Link**. Then select **Draft Entry**, and discard the draft. | The title of the page and its length appear below the notes, and the notes stay as you typed them. The draft uses facts of the page, and its link is the one you pasted. |
| ☐ | INT-18 🤖 € | Paste the address of a repository on GitHub that is not yours. Select the **Import from GitHub** next to the link, attach the repository, and select **Draft Entry**. Then discard the draft. | The repository is the first one of the list and already chosen. Once it is attached, the link says **Imported from GitHub**, and the cursor is in the notes. The draft holds facts from the README only. |
| ☐ | INT-19 🤖 € | Attach a short file and a PDF with more than 16,000 characters of text, about six full pages. Select **Draft Entry**, and discard the draft. | The reply names the long file and says how many of its characters were used. It says nothing about the short one. |

### 7. Job application (APP)

| ✓ | Test | Do this | You should see |
| :---: | :--- | :--- | :--- |
| ☐ | APP-1 🤖 € | In the **Document Studio**, choose **Resume** and **Cover Letter**, leave the job title, company and country empty, and attach the screenshot. Select **Generate Resume + Cover Letter**. | The screenshot is read, and the three empty fields are filled in from it. |
| ☐ | APP-2 🤖 | Read the questions. Answer the start date, such as "July or August 2027", and select **Apply & Generate**. | Questions are asked only about what the posting leaves open. **Skip & Generate** would go on without an answer. |
| ☐ | APP-3 🤖 | Watch the run, open another view, and come back. Once the resume is ready, read it while the letter is written, then select **Follow live**. | Each step is named in plain words with its number and time. The run goes on while you are away, and the Main Menu says so. |
| ☐ | APP-4 🤖 | When it ends, open both documents with their tabs. | Each has one page. A line says what the document is, for whom, and why this format was chosen. Then do [Read the documents](#read-the-documents). |
| ☐ | APP-5 🤖 🌐 | While both documents are unpublished, type another company in the form and publish the resume. | In **Saved Documents**, the resume is stored under the company it was **written for**. Put the first company back. |
| ☐ | APP-6 🤖 | Paste the posting as text, and attach the PDF and the notes file by dropping them. | They become chips below the description, and nothing is added to the text. |
| ☐ | APP-7 🤖 € | Generate a resume for a posting written in French, in France. | The resume is in French, and the line about the format says why. |
| ☐ | APP-8 🤖 | Open **Country**, type a word that is no country, and press `Esc`. Then type `braz` and press `Enter`. | The first finds nothing, and `Esc` closes only the list. The second chooses Brazil. |
| ☐ | APP-9 🤖 € | Generate a resume for another position at the company of APP-1, with a similar job title. Then select **Look Up Again** in the lines about the company, and generate the resume once more. | The second run says that it uses what was found about the company, and on which day, instead of researching it. The lines about the company show the same day. After **Look Up Again**, the next run researches the company. When the search with Gemini failed and only free encyclopedias answered, nothing is kept, and there is no **Look Up Again**. |
| ☐ | APP-10 🤖 🌐 | Generate a resume for an internship whose start date is flexible, answer the start date, and publish it. Then change the company in the form, select **Generate Resume**, and read the questions. | The start date holds your last answer, and the line below it says for which position and on which day you gave it. It can be changed, and nothing is written before you select **Apply & Generate**. A start date that has passed is never suggested, nor is the duration of another kind of contract. For a letter, your motivation is suggested only for the same company. |
| ☐ | APP-11 🤖 € | Do this once at least three applications for similar positions have reached a test, an interview or an offer after you sent their resumes. Generate a resume for one more position of that kind. | It answers the posting as well as before. Where two entries fit the posting equally well, it prefers the one that those resumes showed. |
| ☐ | APP-12 🤖 € 🌐 | Publish a resume for a position. In **Projects**, change one word in the name of a project that it shows. In the **Document Studio**, fill in another job title, company and job description. Open **Entries**, type a part of the earlier company's name, choose that resume, and generate. Then change the name of the project back. | Each earlier resume says when it was saved, its language, how far it got with the employer, and how many of its entries were deleted since. The new resume shows the same entries with their current texts, and a summary for the new position. It is faster than when AI chooses the entries. |
| ☐ | APP-13 🤖 € 🌐 | Publish a resume for a `TEST` company. For another position, choose it in **Entries**, close the app, and open it again. Delete the resume in **Saved Documents**, go back to the Document Studio, and select **Generate Resume**. Then choose **Let AI choose the entries**, and generate again. | The choice is still there after the restart. The first run stops right away and says that the resume was deleted, and everything you filled in stays. The second one writes the resume. |
| ☐ | APP-14 🤖 € | Paste the job link into the job description, between two words of yours. Select **Read This Link**, and then **Show Text**. Generate a resume. | Nothing is read before you select it. Then the title of the page and the number of characters appear, and the text is that of the posting. The field still holds only what you typed. The resume answers the posting of the page. |
| ☐ | APP-15 🤖 | Paste the link of a page that asks for a login, `https://example.com/not-there`, `http://127.0.0.1/` and `https://jobs.lever.co/`, and select **Read This Link** for each. | Each one says in a sentence why it was not read and what to do instead. Nothing else changes, and **Try Again** is offered. |
| ☐ | APP-16 🤖 | Paste seven links. Select **Read This Link** twice quickly on one, and then **Stop**. Look above **Generate Resume**. | Five links are offered, and a line says that two more follow. The double click starts one reading, and **Stop** leaves everything as it was. Above the button, it says how many links were not read. **Generate Resume** waits only while a page is being read. |
| ☐ | APP-17 🤖 | Read the job link, close the app, and open it again. Go to the **Document Studio**, and select **Remove** next to the page. | The Main Menu says that the text of the link is back, too. It can still be shown. After **Remove**, the link can be read again. |
| ☐ | APP-18 🤖 | Search for jobs on LinkedIn, select one in the list, and copy the address of the browser, which has `currentJobId` in it. Paste it into the job description, and select **Read This Link** and **Show Text**. | The title and the text are those of the job you selected, not of the list. The row names the page of the job itself, which was read, and its link opens it. |
| ☐ | APP-19 🤖 | Paste the address of a company's job search into the job description, and select **Read This Link**. Turn **Networking Handout (In-Person)** on, and off again. | For an application, the row says that the page is a list of so many jobs, that it is not used, and that the link of the job itself is needed. For a handout, the same row says how many jobs were read, and "all read" only when the page has no button or link to more of them. Nothing is read a second time. |
| ☐ | APP-20 🤖 | Open `https://jobs.ashbyhq.com/ashby` in your browser, which is the list of a company whose pages show nothing without one, and select a job. Read the link of that job in the app, and then the link of the list. Without the name of a company behind it, `https://jobs.ashbyhq.com/` leads to no list, and the app says so (APP-15). | The text of the job is there from its first to its last line, with the company and the place. The list says how many jobs were read. A site that hides its jobs from everything but a browser is named as one, and asks for the text or a screenshot. |
| ☐ | APP-21 🤖 € | Attach a short file and a PDF of about six full pages to the job description, and generate a resume. Close the app and open it again. | Once the files are read, a line below them names the long one and says how many of its characters are used. It is still there after the restart. |
| ☐ | APP-22 🤖 | Turn on **Networking Handout (In-Person)**. Paste `https://apply.workable.com/huggingface/`, the address of a company's jobs at a job system that shows nothing without a browser. Others are `https://ats.rippling.com/rippling/jobs` and `https://workwithus.pinpointhq.com/`. Select **Read This Link**. Open the list in your browser, select a job, and do the same with its link. | The first row says how many jobs were read, and **Show Text** lists them with their places. The second one shows the whole posting. When the app cannot use the filters of an address, the row says so. |
| ☐ | APP-23 🤖 | Paste the address of a page about internships or about working at a company, which describes no job and lists none, such as `https://www.esa.int/About_Us/Careers_at_ESA/Student_Internships2`, and select **Read This Link**. Generate a resume, or turn **Networking Handout (In-Person)** on. | The row says that the page does not look like the posting of a job, that it is used as it is, and that the link of the job itself is better. **Show Text** and **Generate Resume** work as with any page. For a handout, nothing is said. |
| ☐ | APP-24 🤖 | Turn on **Networking Handout (In-Person)**. Paste `https://www.monzo.com/careers` or `https://www.dataiku.com/careers/`. On such a page, a company talks about working there, and its button for open positions leads to a job system, here Greenhouse. Select **Read This Link** and **Show Text**. | The row has the title of the page, says how many jobs were read, and names the address of the job system where they were read. The text has these jobs, and then what the page says about working there. |
| ☐ | APP-25 🤖 | Turn on **Networking Handout (In-Person)**. Paste `https://job-boards.greenhouse.io/celonis`, the address of a company's jobs at Greenhouse that leads to the company's own site in a browser. Select **Read This Link** and **Show Text**. Do the same with a job that does not exist there: `https://job-boards.greenhouse.io/celonis/jobs/7`. | The first row says how many jobs were read, whatever the site of the company shows, and the text lists them with their places. The second one says that the page no longer exists. |
| ☐ | APP-26 🤖 | Turn on **Networking Handout (In-Person)**. Open `https://jobs.workable.com/search?location=Toulouse` in your browser, select a job in the list, and copy the address, which has `selectedJobId` in it. Read this link in the app, and then the one without the job. | The first row has the title of the job and its company, and names the page of the job itself, which was read. The second one says how many jobs were read, and **Show Text** names the company of each. |
| ☐ | APP-27 🤖 | Turn on **Networking Handout (In-Person)**. Paste `https://www.criteo.com/careers/` or `https://www.getyourguide.careers/`. Such a page welcomes people, and leads to the list of jobs with a link such as "View all jobs". Select **Read This Link** and **Show Text**. | The row has the title of the page, says how many jobs were read, and names the address of the list. The text has these jobs, and then what the page says about working there. |
| ☐ | APP-28 🤖 | Turn on **Networking Handout (In-Person)**. Paste `https://www.stage.fr/jobs/`, a site whose cards end with the button "Voir l'offre". Select **Read This Link** and **Show Text**. | Each line starts with the title of a job, as its card shows it. No line starts with what a button says, such as "Voir l'offre" or "Garder l'offre". |

### 8. Networking handout (NET)

| ✓ | Test | Do this | You should see |
| :---: | :--- | :--- | :--- |
| ☐ | NET-1 🤖 | Turn on **Networking Handout (In-Person)**. | The form asks about the event. Only the company and the event's country are required, and there is no letter. |
| ☐ | NET-2 🤖 € | Enter a real company, its country and an event name. Paste the address of its career page into the notes, select **Read This Link**, and generate. | The title of the page appears below the notes. The one-page resume names roles that the company really offers. |
| ☐ | NET-3 🤖 | Turn the handout off and on again. | The documents of the job application and the handout do not mix. |
| ☐ | NET-4 🤖 € | Paste a link into the notes for a handout, do not read it, and generate. | A line above the button says that only its address is used, and the handout is written all the same. The link still says **Not read yet**: no run opens a link by itself. |
| ☐ | NET-5 🤖 € | On the site of a real company, search for jobs so that the results fill several pages, and copy the address. Paste it into the notes for a handout, select **Read This Link** and **Show Text**, and generate. | The row says how many jobs were read, and the number is that of the site. If the list is too long, it says how many of them were read, and how to get the others. The text names jobs and places, and no filters. The roles on the handout are of kinds that this list really has and that fit you, never a category of the site. |

### 9. Baseline CVs (BAS)

| ✓ | Test | Do this | You should see |
| :---: | :--- | :--- | :--- |
| ☐ | BAS-1 🤖 💻 | Choose **Baseline CVs** and **Master Reference CV** in three languages, and generate. | Three PDFs with every entry of the database, with no model used. |
| ☐ | BAS-2 🤖 € | Choose **Generalist Online Resume**, **Let AI choose again** if it is offered, and three languages. Generate. | Three resumes of one page with the **same entries**, and no phone number. |
| ☐ | BAS-3 🤖 🌐 | Publish the three (this replaces the ones online), correct one word of a listed entry in the database, and select **Recreate Generalist Resume** in the notice. | The form opens with **Keep the same entries** chosen, and lists them with the date of the last resume. |
| ☐ | BAS-4 🤖 € | Generate. | Only the corrected word is different, and the plans are ready almost at once, because no model chooses anything. In **1. Blueprint**, the renamed entry still has its **Why?**, with the same reason. |

### 10. Plan, LaTeX and PDF (EDT)

Use the documents of the last section.

| ✓ | Test | Do this | You should see |
| :---: | :--- | :--- | :--- |
| ☐ | EDT-1 🤖 | Open **1. Blueprint** and point at **Why?** next to an entry, or reach it with `Tab`. | The plan is easy to read, and the entries that match the posting best are marked **TARGET MATCH**. The reason for each choice is shown. |
| ☐ | EDT-2 🤖 | Open the plan of the resume and select **Edit Raw**. Change a word of a bullet, remove an entry with all its lines, and select **Generate LaTeX from Blueprint**. | The new document is ready after a moment, because its page is laid out **without an AI model**. It says exactly what the plan says, and nothing you removed comes back. |
| ☐ | EDT-3 🤖 💻 | Open **2. LaTeX & PDF**, change a word, and press `Ctrl`+`Enter` (`⌘`+`Enter`). | The PDF is built again with the new word. |
| ☐ | EDT-4 🤖 💻 | Zoom in and out, change pages, and switch between **Editor only**, **Split view** and **Preview only**. | Pages stay sharp, and nothing overlaps. |
| ☐ | EDT-5 🤖 💻 | Select text in the preview, also the text of a link, copy it, and paste it elsewhere. | The copied text is what you selected, accents included, and the link does not open. |
| ☐ | EDT-6 🤖 💻 | Select a link in the preview. | It opens in your browser. |
| ☐ | EDT-7 🤖 | Break the LaTeX (delete a `}`), and select **Recompile**. | The error is named with its line, and selecting it goes to that line. Undo brings the good text back. |
| ☐ | EDT-8 🤖 € | Break it again, and select **Fix with AI & Recompile**. | Before the repair, the preview is marked **Compile errors** in red. After it, the document compiles, with only that change. When several documents need a repair, one button repairs them all. |
| ☐ | EDT-9 🤖 € | Select **Edit Raw** again, add a line for the model at the end, such as `(make the summary shorter)`, and select **Generate LaTeX from Blueprint**. | While it is written, the progress says that the plan has lines in a form of their own, so the AI model writes the text. |
| ☐ | EDT-10 🤖 € | Generate a tailored resume again, and compare its plan with your entries in the Career Database. | Titles, dates, links and descriptions are the ones you saved. Only the summary and the reasons are new, and the summary claims nothing that you did not enter yourself. |
| ☐ | EDT-11 🤖 | Give an entry that fits the posting three very long details, and generate a tailored resume. | While it is made, the progress says that the least relevant parts are being left out. The resume has one page, one sentence under the preview says what it leaves out or says less about, and the plan shows the same as the page. |

### 11. Export, publish and Saved Documents (PUB)

| ✓ | Test | Do this | You should see |
| :---: | :--- | :--- | :--- |
| ☐ | PUB-1 🤖 💻 | Select **Export PDF** and choose a folder. Do it a second time in the same folder. Then cancel a third one. | The system's own folder window opens. The second file gets ` (2)`, nothing is replaced, and canceling changes nothing. |
| ☐ | PUB-2 🤖 💻 | Select **Export All PDFs**, then **Open Folder**. | Every PDF is there under a readable name, and opens in your PDF program. |
| ☐ | PUB-3 🤖 🌐 | Select **Save & Publish** for a targeted resume. | The notice names what was saved, opens it in **Saved Documents**, and opens its application with **Open Application**. Without Cloudinary, it says that the document is not online. |
| ☐ | PUB-4 🤖 🌐 | Publish the three Generalist Online Resumes with **Save & Publish All**. | The website update starts once. Some minutes later, the website shows the new resume, and the old link opens it too. When the update cannot start, the notice says so and why: the resumes are saved and online all the same. |
| ☐ | PUB-5 🤖 | In **Saved Documents**, switch between **Resumes & CVs** and **Cover Letters**, and between the list and **Cards**. Search, filter by type, company and language, and sort. Choose **Saved from** in the calendar (under **More filters**, unless the window is wide), and type `soon` in **Saved until**. | The list follows, and each card shows the first page. The calendar is the app's own, like the one in the forms; `soon` is refused with one sentence and filters nothing. The date is your local day, and languages have their names. The types are **Master CV**, **Generalist Online Resume**, **Targeted ATS Resume** and **Networking Handout**, and every resume has one of them. |
| ☐ | PUB-6 🤖 💻 | Enlarge a document, turn its pages with the arrow keys, copy a sentence, and select a link on a page. Then close it, and select **Open PDF**. | A page opens as wide as the window allows, sharp and large enough to read, and is turned like that of a book. The link opens in your browser, and the document stays enlarged in the app. The published PDF opens in your browser, too. |
| ☐ | PUB-7 🤖 💻 | Filter the list and select **Download all shown**. | Only the documents that are shown are saved. |
| ☐ | PUB-8 🤖 🌐 | Select **Delete** on a `TEST` document, and cancel. Then delete the `TEST` documents. | It asks first, and names the document. After canceling, the keyboard is at **Delete** again. Deleting removes them here and online. Their applications stay, and say that the document was deleted. |
| ☐ | PUB-9 🤖 🌐 | Select **Deploy pllima.com** in the Career Database. | It says that the update started, and GitHub shows it running. When GitHub refuses, a message says why. |
| ☐ | PUB-10 🤖 | In both tabs of **Saved Documents**, filter by **Application status**, and choose **No application**. Clear the filter, and sort by **Application status** in both directions. Then change the status of one application, and come back. | Each document shows where its application stands, in the list and on the cards, and its edge has the color of whose turn it is: orange for yours, blue while you wait. Sorted, the ones that got furthest come first, and the button next to it turns them around. Baseline CVs have no application, and come last both ways. The new status is there without a restart. |
| ☐ | PUB-11 🤖 | In **Saved Documents** and in **Applications**, make the window as wide as it gets, and then narrower step by step. In a narrow window, open **More filters**, choose a country, and select **Fewer filters**. | One line of filters is shown at every width, and the others are under **More filters**, which goes away once everything fits. The country you chose stays on the line. Above every list, the number of entries is below the first field. |
| ☐ | PUB-12 🤖 💻 | In the list of **Saved Documents**, select **Preview** on a document. Press `Page Down` until the next page is there, and zoom with the buttons and with `+`, `-` and `0`. Make the window narrower, and press `Escape`. | The document opens as it does from the cards. A page that is larger than the window moves first, and is turned at its end. The letters are sharp at every size, also in the narrower window. At the smallest size, the whole page is there. At the end, the list is as it was. |

### 12. Clearing the inputs (CLR)

What you type and attach stays until it has done its work.

| ✓ | Test | Do this | You should see |
| :---: | :--- | :--- | :--- |
| ☐ | CLR-1 🤖 | In a job application, type in every field and attach a file. Select **Clear All**, next to the first field, and then **Undo**. | Everything goes, the attachment included, and all of it comes back. |
| ☐ | CLR-2 🤖 € | Generate a resume for a `TEST` company, only **export** the PDF, open the Main Menu, and come back. | Everything is still there. |
| ☐ | CLR-3 🤖 🌐 | **Publish** it. Before you leave, look at the form. Then open the Main Menu and come back. | Nothing goes while you look at it. After you come back, the form and the document are gone, and the form says **Cleared after publishing**. The document is in Saved Documents. |
| ☐ | CLR-4 🤖 | Select **Undo**, open the Main Menu, and come back. | The details, the file and the document are back, and stay this time. |
| ☐ | CLR-5 🤖 | Change the job description, open the Main Menu, and come back. | Everything stays, because the text is new. |
| ☐ | CLR-6 🤖 € 🌐 | Generate a resume and a letter, publish only the resume, leave, and come back. Then publish the letter, leave, and come back. | Everything stays the first time, and is cleared the second time. |
| ☐ | CLR-7 🤖 🌐 | With a document that is not published, select **Clear All**, and publish the document. | The document stays when the form is cleared, and is stored with its own company, role and country. |
| ☐ | CLR-8 🤖 | Do CLR-1 for a networking handout and for the notes of a Career Intake. | The same. In Career Intake, the target sections are cleared too. |
| ☐ | CLR-9 🤖 € | In Career Intake, have two `TEST` entries drafted. Save one, close the app, open it, and discard the other. | The notes and files stay until the last card is gone, then they are cleared. |
| ☐ | CLR-10 🤖 € | Have one `TEST` entry drafted, add a sentence to the notes, and save the entry. | The notes and files stay, because the sentence was not used yet. |

### 13. Stop, close and crash (SAF)

To kill the app, use the system's own tool: **System Monitor** on Linux, **Task Manager** on Windows (**End task**), **Activity Monitor** on macOS (**Force Quit**).

| ✓ | Test | Do this | You should see |
| :---: | :--- | :--- | :--- |
| ☐ | SAF-1 🤖 € | Generate the Generalist Online Resume in three languages, with **Let AI choose again**. Select **Stop** once the first is finished. | It stops at once. The button now says **Continue (2 left)**. |
| ☐ | SAF-2 🤖 € | Select it. | The first document is not written again, and the other two show the same entries. |
| ☐ | SAF-3 🤖 € 💻 | During a run, close the window. Select **Keep it open**. Close it again, and select **Close when finished**. | The app names what is running. First nothing changes; then the app closes by itself at the end. |
| ☐ | SAF-4 🤖 💻 | Open the app again. | A notice says that the documents are back. **Recompile All** builds their PDFs, without a model. |
| ☐ | SAF-5 🤖 💻 | Fill in a job application with a file, and the notes of a Career Intake with a screenshot. Wait two seconds and kill the app. Open it again. | Both notices say what is back, and all of it is there, files included. |
| ☐ | SAF-6 💻 | Kill the app again, and look for `career-architect-backend` in the list of processes. | It is gone after a few seconds. |
| ☐ | SAF-7 🤖 🌐 | Publish a document and close the window during it. | The app asks, and the document is whole in Saved Documents afterwards. |
| ☐ | SAF-8 € 💻 | Restart the computer during a run, without closing the app first. | The app starts normally, finished documents are back, and the run can go on. |
| ☐ | SAF-9 🤖 | In a notice about the last session, select **Discard**. | It asks first. What was published or saved stays. |
| ☐ | SAF-10 🤖 💻 | Edit an entry of a career section, change its title, and kill the app. Open it again, and select **Open Career Database** in the notice. Save it. Do the same with a new `TEST` entry, and cancel that one. | The Main Menu names what you were changing. The form opens again with your text, and saves it. What you cancel is gone, with its notice. |
| ☐ | SAF-11 🤖 | In **Profile Core**, change your name without saving it. Select **Refresh**, then open another section and come back. Go to the Main Menu, and select **Discard** in the notice. | The form keeps what you typed each time. The Main Menu says that your changes are kept, but not saved yet. **Discard** asks first, and then the old name is there. |
| ☐ | SAF-12 🤖 | Fill in a job application in the Document Studio, wait two seconds, and close the app. Open it again. | The notice says that the job details are back, and on which day they will be deleted: 60 days after your last change. |

### 14. Problems, Free Tier and Local Mode (ERR)

| ✓ | Test | Do this | You should see |
| :---: | :--- | :--- | :--- |
| ☐ | ERR-1 🤖 | Disconnect from the internet and generate a document. | The problem is explained in plain words. Connect, and **Continue** or **Generate** works again. |
| ☐ | ERR-2 🤖 | Put a wrong Gemini key in the settings file, start the app again, and generate. Put the right one back afterwards. | A message says what is wrong, offers what can be done, and does not show the key. |
| ☐ | ERR-3 🤖 | With a Free Tier key set, select **Retry with Gemini Free Tier** when it is offered (it is when the paid account has no credit left). | The privacy note is shown first, and only what failed is written again. |
| ☐ | ERR-4 💻 | With Ollama installed, choose **Local** and generate a resume. | It is slow (about 7 minutes for a document without a graphics card), but it works, and nothing goes to Gemini. |
| ☐ | ERR-5 💻 | In **Local**, draft a Career Intake from a screenshot. | The text of the picture is read on your computer. |

### 15. GitHub (GIT)

| ✓ | Test | Do this | You should see |
| :---: | :--- | :--- | :--- |
| ☐ | GIT-1 🤖 | In **GitHub**, change the language, the projects to feature and the sections of the README. | The suggested README follows. |
| ☐ | GIT-2 🤖 | Compare **Suggested**, **Current on GitHub** and **Side by side**, as **Markdown** and as **Preview**. Scroll one side. | The other side follows. Badges are text until you select **Load badges**. |
| ☐ | GIT-3 🤖 💻 | Edit the text, and select **Copy Markdown**. Then **Discard my edits**. | The clipboard holds your version, then the suggested one is back. |
| ☐ | GIT-4 🤖 🌐 | Select **Publish to GitHub**. | It asks first. On GitHub, only the part made by the app changed. |
| ☐ | GIT-5 🤖 € | In **Repository Details**, search and filter, open a repository, and select **Suggest improvements**. | The suggestions describe the product, with no number or link that is not in the repository. |
| ☐ | GIT-6 🤖 🌐 | Pick one field and select **Update on GitHub**. | It asks first, and only that field changes. A new name is never picked for you. |
| ☐ | GIT-7 🤖 | In **Repository Details**, type `my site` as the website of a repository, then `example.com`. Do not update it. | The first is refused with the reason. With the second, **Update on GitHub** asks about `https://example.com`. Cancel. |
| ☐ | GIT-8 🤖 | In **GitHub**, edit the text of the README, open another section, and come back. Then select one of the sections of the README. | Your text is still there, and a line says that it stays until you publish or discard it. Choosing a section asks before it replaces what you wrote. |

### 16. LinkedIn (LIN)

| ✓ | Test | Do this | You should see |
| :---: | :--- | :--- | :--- |
| ☐ | LIN-1 🤖 💻 | In **Profile sections**, copy the About and paste it into LinkedIn, without saving it there. | The empty lines between the sections are kept, and it fits the limit. |
| ☐ | LIN-2 🤖 | Copy one skill, then **Copy all**. | One word, then the whole list. |
| ☐ | LIN-3 🤖 | Change a copied entry in the database, and come back. | It is marked **Changed since last copy**, and **Show changes** marks the words. |
| ☐ | LIN-4 🤖 € | Select **Write with AI in all languages** for the headline and About, and compare the three languages. | They tell the same facts in the same order, and each fits. **Use my Career Database text in all languages** goes back. |
| ☐ | LIN-5 🤖 | Search, filter by section, copy status and year, and sort. | Only filters that fit the section are offered. **Sort by** is next to the number of blocks. |
| ☐ | LIN-6 🤖 € 💻 | In **Announcement post**, choose an entry, add notes, have it written, and make a word bold. Copy it and paste it into LinkedIn, without posting it. | Bold and italics are kept. Nothing was sent to LinkedIn by the app. |
| ☐ | LIN-7 🤖 | Close the app and open it again. | The written texts are still there. |
| ☐ | LIN-8 🤖 | In **Announcement post**, add `https://example` below **Links at the end**, leave the field, and complete it to `https://example.com`. | The wrong link is named below the field until it is right. |

### 17. Update and uninstall (UPD)

| ✓ | Test | Do this | You should see |
| :---: | :--- | :--- | :--- |
| ☐ | UPD-1 💻 | With unpublished work and a few applications in the app, one of them for the `TEST` company, copy the database. Then install a newer version over the old one, look at the applications, and update the status of the one for `TEST`. | The version in the header is new. A build of your own shows the version it was built from. The settings and the unpublished work are still there. Every application has the status, the days, the source and the documents it had, also the one that you changed. |
| ☐ | UPD-2 💻 | Uninstall the app. | It is gone from the system's menu. Your settings and documents stay in their folders, unless the uninstaller offers to delete them and you agree. |
| ☐ | UPD-3 💻 | With version 2.3.0 or older installed and its icon pinned to the dock or the taskbar, install a newer version. Start the app from the system's menu, look at the list of running programs, and then start it from the pinned icon. | The menu has one **Career Architect**, and it starts with its icon. The program is called `career-architect`, and no `ai-resume-studio` is left. An icon that was pinned before may have to be pinned again. |

### 18. Applications (TRK)

An application is created when the first document for a position or an event is published, or by hand with **Add Application**. Use the `TEST` company of the job application, with a resume and a letter that are not published yet.

| ✓ | Test | Do this | You should see |
| :---: | :--- | :--- | :--- |
| ☐ | TRK-1 🤖 🌐 | Publish only the resume, and select **Open Application** in the notice. | **Applications** opens with this one unfolded: **Not applied yet**, today's date, the posting, what is known about the company, and the start date you answered in APP-2 under **Questions and answers**. Its texts are put in English within a few seconds (TRK-15). |
| ☐ | TRK-2 🤖 🌐 | Go back, publish the letter, and open the application again. | It is the same application, now with both documents, and nothing is there twice. **Open Resume** and **Open Cover Letter** open the published PDFs. |
| ☐ | TRK-3 🤖 | Select **Update Status**, then **I applied**. Leave only the resume ticked, choose how you applied, and select **Save Status**. | The status says **Sent, awaiting an answer** with today's date, the resume is marked as sent, and the letter is not. |
| ☐ | TRK-4 🤖 | Go on as in a real application: invited to an interview, had the interview, received an offer, and declined it. Look at the choices each time. | The choices fit where the application stands. **History** lists every step with its day and note, the stages show how far it got, and the number of **Closed** applications goes up at the end. |
| ☐ | TRK-5 🤖 | Select **Undo Last Step** and confirm. Then select **Update Status**, **Something else**, and choose any status. | The offer waits for you again. Every status can be chosen, also one that seldom follows. |
| ☐ | TRK-6 🤖 💻 | In **Update Status**, select **Save Status** without a choice. Then type `08/09/2026` as the day, then tomorrow's date, and then choose a day in the calendar with the arrow keys and `Enter`. | It asks what happened. The first two days are refused with one sentence, and nothing is saved until the day is right. The calendar offers no day after today. |
| ☐ | TRK-7 🤖 | Select **Edit Application**. Open the list of resumes. Add a question and its answer, a note, and what you know about the company. Remove a question, and save. | Each resume in the list says its language, company and day, and until all are there, the list says that it is loading them. Everything you saved is under **Details**. An empty question or answer is refused, and the first wrong field gets the keyboard. |
| ☐ | TRK-8 🤖 | Select **Edit Job Posting**. Empty the title and save, then correct it and save. Then select **Edit Application**, choose **An event** under **Found through**, name the event, and save. Then do the same with **Something else**, and say what it was. | The empty title is refused. After saving, the event is in the details, and a search for its name finds the application. The same goes for what it was, which takes the place of the event. |
| ☐ | TRK-9 🤖 💻 | Open **Edit Application**, type a note, wait two seconds, and kill the app. Open it again, and select **Open Applications** in the notice on the Main Menu. | The notice says that your changes to an application are kept, but not saved yet. The form opens again with your note. **Cancel** drops it, and neither the form nor the notice comes back. |
| ☐ | TRK-10 🤖 | In an open application without a letter, select **Write a Cover Letter**. Do it again after typing another job title in the Document Studio. | The Studio opens with the position, the posting and your earlier answers, ready to write a letter. The second time, it asks before it replaces what you typed. |
| ☐ | TRK-11 🤖 🌐 | Publish another resume for the same company, title and country: once while the application is open and its resume was sent, and once after the status says **Rejected after document review**. | The first time, the notice says that the application keeps the resume you sent. The second time, a new application is created. |
| ☐ | TRK-12 🤖 | Select **Your turn**, and select it again. Search, filter by status, company, country and source, and by the ones under **More filters**, and sort. | The numbers filter the list, and the same number shows everything again. The list follows, and only the choices that make a difference are offered. What waits for you comes first. |
| ☐ | TRK-13 🤖 🌐 | Publish a networking handout and a baseline CV. | The handout gets an application for the event, with its name. The CV gets none. |
| ☐ | TRK-14 🤖 | At the end, select **Delete** in the `TEST` applications. | It says what goes and asks first. The documents stay in **Saved Documents**. |
| ☐ | TRK-15 🤖 € | Publish a resume for a posting in French or Portuguese, open its application, and wait. Compare **Job posting** with its **Original text**. | It is in English, in short lines under the same titles for every job, with every number, link and reference. The questions, answers and the text about the company are in English too, each with its original text. The job title keeps its original name. |
| ☐ | TRK-16 🤖 € | Add a note in French to an application, save, and select **Put in English with AI**. Close the app while it works, open it again, and select it again. | Closing asks first. Nothing is lost, and the second time the note is in English, with the original below it. |
| ☐ | TRK-17 🤖 | In **Edit Application**, open **Status History**. Add a step, save without a status, then choose one, give it a day before the step before it, and correct that. Move it up, remove another step, and save. | The missing status and the wrong day are refused with one sentence each. **History** shows the corrected steps, and the last one is where the application stands. |
| ☐ | TRK-18 🤖 | In **Edit Job Posting**, open **Standard Form** and change a line. Then change **Job posting** to **There was no posting**. | The line is changed under **Details**. Without a posting, its text is shown as context, and nothing asks to put it in its standard form. |
| ☐ | TRK-19 🤖 | Sort by **Day of the last step**. Then update the status of the application that comes last, and give the step a later day than all others have. | The application with the newest step comes first, and the updated one moves there. The button next to the list of orders turns them around. |
| ☐ | TRK-20 🤖 🌐 | Write a resume and a letter for one posting, and publish only the resume. Correct the job title in its application with **Edit Job Posting**, go back to the Document Studio, and publish the letter. | The letter joins the same application, which keeps the corrected title. There is no second one. |
| ☐ | TRK-21 🤖 | Accept an offer. Then select **Update Status** and **They have checks to do first**, for the references, the medical exam or the visa that the employer still asks for. After that, select **I did my part**, and then **The offer is final**. | The row of stages gets **Checks**, where the application stands. The offer stays at the end, with a dashed circle and the words "not final", until it is final. A stage that was skipped is still shown, but dimmed. |
| ☐ | TRK-22 🤖 | Take a test in another application, and select **They put me on a waiting list**. Look at the choices, and then select **The list ended**. | The status says **On a waiting list after the test**, and the application counts under **Waiting for an answer**. From there, an offer, an interview, a test or checks can follow. At the end it is closed, with **No answer after the test**. |
| ☐ | TRK-23 🤖 | In an application that was not sent yet, select **Update Status** and **I have a test first**. Go on with **I took the test**, **They asked for my documents** and **I sent my documents**. | The row of stages follows what happened, with the test before the documents. The status says **Documents to prepare** instead of **Not applied yet**. What you sent, and how, is asked only at the end. |
| ☐ | TRK-24 🤖 | Under the row of stages of an application that was sent, select **Change the order**. Look at the choices, select **Interview before the test**, and save. Then open it again, and go back to **Usual order**. | Every choice shows its order as a small row of icons, with an example of who works like this. The row of stages follows, with the interview before the test, and what happened already stays where it is. The second time, the order you chose is ticked. |
| ☐ | TRK-25 🤖 💻 | In **Change the order**, select **Your own order**. Remove the test, add the checks, and move them up with the keyboard until they come first. Kill the app, open it again, and save. | **Preparation**, **Documents** and **Offer** cannot be removed, and a button that would break the order cannot be pressed. The keyboard stays on a button that still does something. Your order is back after the restart, and the row of stages follows it once it is saved. |
| ☐ | TRK-26 🤖 🌐 | Select **Add Application**, and then **Save Application** without filling anything in. Then type a `TEST` position with its posting, and choose **Test to take** under **Where it stands now**. Go on with **I took the test** and **They asked for my documents**, write a resume with the button in its details, publish it, open the application, and select **I sent my documents**. | What is missing is said under each field, and the first one gets the keyboard. The new application opens unfolded, with the test at the start of its row of stages. The resume joins it, so there is no second application, and **History** has every step from the test on. |
| ☐ | TRK-27 🤖 | Select **Add Application** and add a position with the same company, job title and country as an open application. Then change the job title, and save again. | The form says that you already have an open application for this position, and keeps what you typed. With the other title, it is saved. |
| ☐ | TRK-28 🤖 💻 | In **Add Application**, type a position, wait two seconds, and kill the app. Open it again, select **Open Applications** in the notice, and save. | The notice says that your changes to a new application are kept, but not saved yet. The form opens again with what you typed, and the application is there once. |
| ☐ | TRK-29 🤖 € | Add a `TEST` position by hand with the text of its posting, and look at its card. In its details, read the part **Match**, and select **Check the Match with AI**. When it is done, close the details and select the match on the card. Then select **Show Why**, and at the end **Hide Why**. | The card says **Match not checked**. Nothing runs before you select the button, and a sentence says that this is not your chance of being hired. The posting is put in its standard form first. Then the card says how well it matches, such as "Good match · 75%", and also when a condition does not fit. Selecting that opens the details at **Match**, which shows the same words and the day of the check, but not the reasons. After **Show Why**, each part shows its percentage, how much it counts and its points, and each line of the posting shows whether it is met, why, and what proves it. What is missing comes first. **Hide Why** puts all of that away again. |
| ☐ | TRK-30 🤖 € | After TRK-29, add a focus area to your Career Database that is close to the position, and open the match again. Select **Show Why**, and then **Check Again**. | First, the old result is still there. The card says that it is out of date, and a sentence in the details says that something changed after that. After the new check, both are gone, and the reasons are still shown: **What you would do** counts 30%, and its lines name your focus area. |
| ☐ | TRK-31 🤖 € | Check a match and select **Stop** while it runs. Open the app again. Then check it once more, and go to another view until it is done. | After **Stop**, nothing has changed, also after the restart. The second check goes on without the view, and its result is there when you come back. |
| ☐ | TRK-32 🤖 € | Add a `TEST` position without the text of its posting, and select what its card says about the match. Add the text with **Edit Job Posting**, turn off the network, and check the match. Turn the network on, and check it again. Then select what the card of an event says about the match, add a text with **Edit Job Posting**, and save. Open the form again, choose **Still open** for **Job posting**, save, and check the match. | Without a text, the card says **No match score: no job description**. There is nothing to check, and the part **Match** leads to the form. Without the network, a plain sentence says that the match was not checked and why, and the second time it works. The card of the event says **No match score: no job posting**. Its form says that the text is only kept as context, and after saving, the text is shown as **Context**, still without a match. Once the posting is **Still open**, its match can be checked. |
| ☐ | TRK-33 🤖 | With a position whose match was checked, one whose match was not, one without the text of its posting, and an event, sort the list by **Match**, and turn the order around. In the filter **Match**, choose **Not checked with AI**, and then **No job description or posting**. | Every card says something about its match. The one that was checked comes first, and the three without a number come last in both directions. The first filter shows only the position that can still be checked, and the second one shows the position without a text and the event. |
| ☐ | TRK-34 € | Check the match of a posting that you know well, once in Cloud Mode and once in Local Mode, select **Show Why**, and read every line. | No line is met by something you have not done, and none of your work is overlooked. A focus area never proves what they ask for. A work permit, the pay, the hours and remote work are **Only you can tell**, unless an answer of yours settles the first one. The reasons are correct English and say nothing that your Career Database does not. In Local Mode, a long posting can be refused with a sentence that says what to do. |
| ☐ | TRK-35 🤖 | In an application whose match was checked, select **Edit Job Posting**, add a sentence to the original text, and save. Look at **Job posting** and **Match** in its details, and close the app and open it again. Select **It Still Fits** and confirm. Add another sentence to the text, open **Standard Form** in **Edit Job Posting**, correct a line, and save. | The standard form and the match stay as they were. A sentence with each of them says that the form is out of date, because the text was changed after it was written, and the card says that the match is out of date, also after the restart. All of that is gone after **It Still Fits**, which leaves the form as it is. The sentences come back with the next change of the text, and are gone once the line is corrected. The match is still out of date then, because the form is another one now. An empty line at the end of the text changes nothing. |
| ☐ | TRK-36 🤖 € | Correct a line of a standard form by hand, and then change the original text. Under **Job posting**, select **Write It Again with AI** and **Cancel**. Select it again, confirm, and select **Stop** while it runs. Do it once more without the network, and once more with it until it is done. | It asks first, and says that corrections made by hand are replaced. After **Cancel**, after **Stop** and without the network, the old form with your correction is still there, and so is the sentence that it is out of date. At the end, the form is about the new text, your correction is gone, and so are the sentences. If what is compared is different now, **Match** says that something changed after the check. |
| ☐ | TRK-37 🤖 | In an application, select **Edit Job Posting**, paste the job link below the original text, and select **Read This Link**. Press `Ctrl+Z` (`Cmd+Z` on macOS) in the field, and then `Ctrl+Y` (`Cmd+Shift+Z`). Kill the app two seconds later, open the form again, and save. Then paste a link in **Add Application**, select **Read This Link**, and **Stop**. Paste the address of a list of jobs there, and read it. | The text of the page is added below yours, and the cursor is in the field. Undo takes it away again, and redo brings it back. It is still there after the restart, without another reading, and it is saved. **Save Job Posting** waits while the page is read, and says so. After **Stop**, the field is as it was. A list is refused, because the form is about one job, and the field stays as it was. |
| ☐ | TRK-38 🤖 | Add a `TEST` position by hand whose posting has headings, such as "Your missions" and "Your profile", in any language and with a list below each. Do not use AI. Read **Job posting** in its details, and select **Original text**. Then empty the text with **Edit Job Posting**. | The lines stand under **What you would do** and **What they ask for**, in the words of the posting, and a sentence says that this was done without AI. No line is missing but the headings. The original text is as you entered it. Without a text, no parts are shown. |
| ☐ | TRK-39 🤖 | Add a `TEST` position by hand whose posting names at least three tools or methods, such as Python, C++ and Rust, and asks for people who are pursuing a PhD. Select what its card says about the match, and then **Show Why**. Then empty the text with **Edit Job Posting**. | The card shows a fit and says **(without AI)**, such as "Good fit · 68% (without AI)", and nothing was sent to a model. The details call it a first idea and offer **Check the Match with AI**. The reasons show the field of work, and which tools are in your Career Database and which are not. A note says that the posting asks for a PhD, unless you have one. Once you check the match with AI, its number takes the place of the fit. Without a text, there is neither. |

---

### 19. Job Digest (DIG)

The app looks for open jobs at the lists of employers and job sites. No model is called, and nothing about you is sent. You can look as often as you want.

| ✓ | Test | Do this | You should see |
| :---: | :--- | :--- | :--- |
| ☐ | DIG-1 🤖 | Open **Job Digest** from the Main Menu, and wait a moment. If it asks what you look for, select **Choose What You Look For**, choose a field of work, and select **Save Choices**. Then select **Look for Jobs**. | First, the page says what a look does, and nothing happens by itself. Without an active focus area in your Career Database and without a choice of yours, it asks for a field of work before a look is possible. The look has two steps: it counts the lists that were read, and then the pages of single jobs. At the end it says how many new jobs there are, and shows each as a card with its company, place, day, kind of job and fit. The **Main Menu** then says when the last look was. |
| ☐ | DIG-2 🤖 | Start a look, open another view, and close the window. Select **Keep it open**, go back, and select **Stop**, then **Go On**. Close the app during the look, start it again, and select **Go On** once more. At the end, select **Look Again** twice. | Closing asks first and names the look. After **Stop**, and after the restart, the page says that not every list has been read yet. **Go On** reads only the rest. You can look again as often as you want, and no job is there twice. |
| ☐ | DIG-3 🤖 | Open the Job Digest again on the next day. Then select **Where and When to Look**, clear **Look for jobs once a day by itself**, and select **Back to Job Digest**. Open it once more a day later. | The first time, a look starts by itself, and the page says why. The setting is stored as soon as you change it. The second time, nothing starts until you select **Look for Jobs**. |
| ☐ | DIG-4 🤖 | At a job, select **Details**, twice. Choose a country, clear the filters, search for a city, and sort by **Job title** and by **Company**. Select **Read the Posting** at a job whose posting asks for people who are pursuing a PhD, and then **Original Text**. | The details have the terms of the job, such as its length, and the parts of the fit with the tools and skills that the job names. They close again. The list follows every filter and the order, and starts with the job that was posted last. The posting opens in the app, sorted into parts such as **What you would do**, and **Original Text** shows it as it was written. A note at the job says that it asks for a PhD, unless you have one. |
| ☐ | DIG-5 🤖 | Select **Not for Me** at a job, **Undo**, and **Not for Me** again. Select **Save** at another one. Start the app again and open **Saved** and **Not for me**. Select **Show Again**. | The first job stays as one line with **Undo** until the list changes. After the restart, both are where you put them. The page says that jobs under **Not for me** are deleted 60 days after the app last saw them. **Show Again** brings the job back to **Open jobs**. |
| ☐ | DIG-6 🤖 | Select **Details** and **Add to Applications** at a job, then **Open Application**. Go back, and do the same at a job without a country: first select **Add Application** without choosing one. | The application has the company, the country and the text of the posting, and was found through Job Digest. For the second job, the app asks for the country, says what is missing, and adds it once you chose one. Nothing is there twice. |
| ☐ | DIG-7 🤖 | Select **Read the Posting** at a job, and then **Write a Resume** below its text. Look at **Applications** after that. | The **Document Studio** opens with the job title, the company, the country and the posting of this job. The job is in **Applications** as **Not applied yet**, and no document was written by itself. |
| ☐ | DIG-8 🤖 | Open **What You Look For**. Under **Fields of work**, select **Choose myself** and choose nothing. Open **More**, enter `1200,50` as the amount of the lowest pay, and select **Save Choices**. Empty the amount and choose a field. Under **Words that never fit**, type `trading, sales`, press `Enter`, remove **sales**, and type it again without pressing `Enter`. Add a country, and close the app without saving. Start it again, select **Open Job Digest**, save, and look for jobs. | Both mistakes are named below their fields, and nothing is saved. Each word becomes a small box of its own that can be removed. After the restart, a notice says that your changes are kept, and they are back in the form. Then the page says what you look for in one sentence. No job has one of the two words in its title. A job that names no country is still shown, with a note that says so. |
| ☐ | DIG-9 🤖 | Open **Where and When to Look** after a look, and then the sector of a list. Open the jobs that were left out of it. Clear one list, and then the switch of a whole sector. Start the app again and sort the lists by **Name**. Select **Use None**, then **Undo**. | Every list says when it was read, how many jobs it had and how many fit, or why it could not be read. Every job that was left out has a reason. After the restart, the same lists are in use. **Undo** brings back exactly what was in use before. |
| ☐ | DIG-10 🤖 | Under **Where and When to Look**, select **Add a List**. Enter `careers`, then the address of a list that is there already, then that of a page without jobs, each time with **Check This List**. Then check the careers page of an employer, and select **Add List**. At last, select **Remove** and **Remove List** at the new list. | The first three are refused, each with its own reason, and the address stays in its field. For the last one, the app says how many jobs the list has, whether it can read all of them, how many fit, and names some of them. Only **Add List** adds it, and it is gone after you removed it. |
| ☐ | DIG-11 🤖 | Under **Searches to Open Yourself**, select **Paste a Copied Page**. Paste a text without links, then a copied page with a list of jobs. Select **Find Jobs** and show the new jobs. | The text is refused with what to copy instead. The page is recognized, and nothing in it is loaded. The app says how many jobs are new, how many were found before, and how many were left out. |
| ☐ | DIG-12 🤖 | Disconnect from the internet and look for jobs. Connect again and select **Go On**. | The app says once that none of the sites could be reached, and blames no list. **Go On** finishes the look. |
| ☐ | DIG-13 | Look for jobs with the lists that come with the app, and let the look finish. Select **Details** and **Open Page** at three jobs, and look at the lists **With a problem** under **Where and When to Look**. | It ends within about ten minutes, and the first jobs are there long before. The three pages show the same open jobs. No list you use often is among those that could not be read. A site that asks to be named next to its jobs is named at its list and in the details of its jobs. |
| ☐ | DIG-14 💻 | Under **Searches to Open Yourself**, open a search at LinkedIn. In your browser, scroll to the end, select the whole page, copy it, and paste it under **Paste a Copied Page**. | Your browser opens the search with what you look for. The app recognizes LinkedIn, and the found jobs have their title, company and place. |
| ☐ | DIG-15 🤖 | Under **What You Look For**, add a country and one of its regions. Open **More** and enter a length of at most 4 months. Save, and look for jobs. Under **Found Jobs**, select **Length** in the line about hidden jobs, empty the field, save, and go back. | Only jobs in this region are shown, and those that do not say where they are. What a job does not state is said on it, such as "Not stated: the country, the region, and the length." The line says how many found jobs a detail hides, and leads to the field of this detail. Without the limit, the hidden jobs are there at once, without another look. |
| ☐ | DIG-16 🤖 | Under **What You Look For**, enter a word that never fits, and open **Found Jobs** without saving. Select **Go to the Changes**, **Discard Changes** and **Discard**. Enter the word again and save it. | A note says that you did not save your changes yet, and the list still follows the old ones. After **Discard**, the word is gone. Once it is saved, the jobs with this word in their title are gone from the list at once. |
| ☐ | DIG-17 🤖 | Choose a country in which few employers have jobs. Under **Where and When to Look**, switch on **Read every list in use**, and off again. Look for jobs, and select **Show Why** next to the number of lists that could not be read. Select **Check Again** at one of them. Then select **All lists** and search for an employer. | The page says how many of the lists fit your countries and fields of work, and that the next look reads all of them once the setting is on. **Show Why** opens only the lists with a problem, each with its reason. After **Check Again**, the list says what was found now. The search finds the employer in every sector. |
| ☐ | DIG-18 🤖 | Paste a copied page with a job whose title also has the kind of job, the place and the company, such as `Internship - Quantitative Developer - Lyon, France - EXAMPLE GROUP (m/f/d)`. Select **Details** at this job. | The card shows the title without what it says elsewhere, and the company in its usual spelling. The details have the title **As published**. An application made from this job has the tidy names, too, with the kind of job in its title. |
| ☐ | DIG-19 🤖 | Open **Searches to Open Yourself**. Select **All sites**, search for LinkedIn, clear the filters, and sort by **Name**. | First, only the sites are shown that fit what you look for, by their sectors. **All sites** has the others, too. Each card says why the app does not read the site, and whether its address was ever tried. Nothing is opened before you select it. |

## Read the documents

The app never sends a document for you, so the last check is always a person reading it. Compare it with the Career Database.

- ☐ Every number, date, name and link is stored there. Nothing was invented, not even a skill that only the posting asks for.
- ☐ Nothing is listed twice, such as a prize that its project already names.
- ☐ Results come before events you only took part in.
- ☐ A resume or letter has one page, with no large empty space. The Master CV leaves nothing out.
- ☐ A title that is too long for its line continues on the next one, with its date at the right edge. Signs that you typed, such as `→` or `≥`, are printed, and quotation marks are those of the language.
- ☐ The three languages show the same entries, and each reads naturally, with its own accents and dates.
- ☐ The Generalist Online Resume has no phone number.
- ☐ The letter gives your start date as you wrote it, tells your interest as an interest and not as experience, names the company correctly, and carries your signature and one date.
- ☐ The letter sounds like your earlier ones, but repeats none of their sentences, companies or reasons.
- ☐ The photo is there in countries where it is usual, and missing where it is not (the United States, the United Kingdom).

## Known limits

These are not faults:

- The answer a model is writing when you press **Stop**, or when the app ends, is lost.
- An app that is killed can lose about the last second of typing.
- The reading of attachments before a run cannot be stopped.
- **Undo** after clearing lasts until the app closes, and PDFs have to be built again after a restart.
- An entry drafted under another title than the stored one may not be recognized as a duplicate.
- A document made without the photo or signature, because none is stored, does not say so.
- The app is not signed, so Windows and macOS warn when it is installed.

## What to test after a change

First [let a program do](#let-a-program-do-it) the tests marked 🤖. Then do [what is left](#what-is-left-for-you) of these by hand:

| Changed | Test again |
| :--- | :--- |
| The window, the installer or a system tool | The Quick check and everything marked 💻, on each system |
| The settings file, or what the app says about a problem | INS-2 to INS-5 and ERR |
| What the app asks of the system: a folder, a file or a link | INS-3, NAV-8, MED-1, EDT-5, EDT-6, PUB-1, PUB-2, PUB-6 and PUB-7 |
| The Main Menu | NAV-1, NAV-11 and DIG-1 |
| A form, a card or a layout | NAV-4 to NAV-7 and the section of that view |
| What is kept or cleared | CLR, SAF, APP-13, TRK-9, TRK-25, TRK-28, GIT-8, DIG-8 and DIG-16 |
| How an address, a phone number or a link is checked | COR-4 to COR-9, SEC-10, INT-13, INT-14, GIT-7 and LIN-8 |
| How a link is read, or what is said about it | INT-17, INT-18, APP-14 to APP-20, APP-22 to APP-28, NET-2, NET-4, NET-5 and TRK-37 |
| How an attached file is read | INT-2 to INT-4, INT-19, APP-6 and APP-21 |
| How dates, countries, numbers and names are entered | COR-10, SEC-11 to SEC-19, INT-16, APP-8, TRK-6, TRK-8, TRK-17, TRK-26, DIG-8 and DIG-15 |
| What a list is filtered or sorted by | SEC-7, SEC-19, SEC-20, SEC-22, PUB-5, PUB-10, PUB-11, LIN-5, TRK-12, TRK-19, TRK-33, DIG-4, DIG-9 and DIG-19 |
| How a posting is sorted into its parts | TRK-29, TRK-36, TRK-38, DIG-4 and DIG-6 |
| How a match is worked out, or what it is made from | TRK-29 to TRK-36 and TRK-39 |
| Where jobs are looked for, how they are judged, or what is kept of them | DIG |
| What a model is asked | The sections marked € that use it, and [Read the documents](#read-the-documents) |
| The LaTeX or the page fit | BAS, EDT and [Read the documents](#read-the-documents) |
| Saving, Cloudinary or the website | MED, PUB, SAF-7, TRK-1, TRK-2, TRK-11, TRK-13, TRK-20 and TRK-26 |
| Applications and their postings | TRK, PUB-3 and PUB-8 |
| What is remembered for the next document | APP-9 to APP-13 |
| A new feature | Add its tests here, in the same change, and to the program when it can do them |

## Report

Copy this for each run:

| | |
| :--- | :--- |
| Date and person | |
| App version (in the header) | |
| System and version | |
| Installer used | |
| Database | copy / own |
| Quick or full check | |
| Tests that failed | |
| Tests left out, and why | |
| Cost, if you know it | |

For each failure, write what you did, what you saw, and what you expected, with a picture if it helps. Leave out keys, the settings file and personal data.
