# Open Work

What is open in the parts that are finished: tests that nobody did yet, known limits, decisions to take, and ideas that were set aside. New features are on the [roadmap](roadmap.md), and solved bugs under [Fixed bugs](fixed-bugs.md).

- [Reminder: January 5, 2027](#reminder-january-5-2027)
- [Installing on each system](#installing-on-each-system)
- [The installer test on GitHub](#the-installer-test-on-github)
- [App tests to do by hand](#app-tests-to-do-by-hand)
- [Known limits](#known-limits)
- [Decisions to take](#decisions-to-take)
- [Ideas set aside](#ideas-set-aside)

## Reminder: January 5, 2027

Choisir le service public, France Travail and La Bonne Alternance are closed for maintenance until January 4 or 5, 2027. Nothing is tried or built for them before that.

1. From January 5, open the three sites in the browser. If one is still closed, wait a few more days.
2. Once all three open again, send Gemini this:

   ```text
   The French public job sites are open again. Do what .claude/handoff-digest-2/handover/after-january-5.md says. Start with Choisir le service public. For France Travail and La Bonne Alternance, only read their terms first, and tell me what you found before you build anything.
   ```

3. Remove this reminder when it is done.

The file named in the message is only on the owner's computer, not in Git. Keep its folder until this is done.

## Installing on each system

The [quick check](app-tests.md#quick-check) and the tests marked 💻 have to be done once on each system.

| System | By hand | By [a program on GitHub](#the-installer-test-on-github) |
| :--- | :--- | :--- |
| Ubuntu, `.deb` | Done, last on December 29, 2026 | Passes |
| Fedora, `.rpm` | **Open**, also that it installs TeX Live and Poppler | Not tried |
| `.AppImage` | **Open** | Not tried |
| Windows, `.msi` and `.exe` | **Open:** SmartScreen, MiKTeX, Poppler in `PATH` | Passes |
| macOS, `.dmg` | **Open:** Gatekeeper, and MacTeX and Homebrew found from the Finder | Passes |

The window on Linux and macOS draws its pages with WebKit, another engine than that of the browser in which the program tests.

## The installer test on GitHub

**Try the Installers** passed all 12 jobs for the first time on January 1, 2027, with `v3.3.1` (run `53177579489`), including `NAV-5` on a new Windows installation.

| | New installation | Over `v3.3.0` | Over `v2.3.0` |
| :--- | :---: | :---: | :---: |
| macOS `.dmg` | ✅ | ✅ | ✅ |
| Ubuntu `.deb` | ✅ | ✅ | ✅ |
| Windows `.exe` and `.msi` | ✅ | ✅ | ✅ |

A run a few minutes earlier (`53177078437`) passed 11 of 12 jobs: only the new macOS `.dmg` installation failed, and it passed in the next run without any change, so it was a flake of the runner.

**Third run (January 1, 2027, `v3.3.0`, run `53084280368`):** 10 of 12 jobs passed; `NAV-5` failed on new Windows `.exe` and `.msi` installations.

**What NAV-5 showed on Windows:** the test found a window named "Career Architect" and called `SetWindowPos` to shrink it, yet the window stayed at `1028 × 749` pixels (waiting 10 seconds) on both `.exe` and `.msi`. All other checks on those runners (`INS-1`, `INS-2`, `INS-4`, `SAF-6`, `UPD-2`) passed.

**Fixed in `v3.3.1`:** two causes were addressed together. On Windows, the app's windowing layer (`tao`) handled `WM_WINDOWPOSCHANGING` without calling `DefWindowProcW`, so programmatic resizes (`SetWindowPos`) bypassed `minWidth` and `minHeight` and shrank the native window to `1 × 1` (`0 × 0` client area), leaving WebView2's reported viewport frozen at `1028 × 749`. A Windows window subclass now forwards resizing `WM_WINDOWPOSCHANGING` messages to `DefWindowProcW` so `WM_GETMINMAXINFO` clamps the window to `480 × 480`. In `scripts/installer_check/systems.py`, `shrink_window` now also filters running processes to `career-architect`, skips hidden windows, restores a maximized window first, and reports `SetWindowPos` errors.

**Earlier runs:**
- **Second run (December 30, 2026, `v3.2.0`):** 10 of 12 jobs passed (same pattern: `NAV-5` failed on new Windows `.exe` and `.msi`). Updating the test to match the app window title and report the actual window size produced the `1028 × 749` reading above.
- **First run (December 29, 2026, `v3.1.0`):** 5 of 12 jobs passed, and all that failed was in the test. What is worth knowing from it:

- All programs on GitHub's Windows computers have the rights of an administrator, and WebView2 has ignored the variable of the driver for such programs since version 150. A policy of that computer allows it, only while a window is tested.
- The driver opens only windows of its own version, and WebView2 is updated apart from Edge. If the two differ, the program fetches the driver that fits from Microsoft.
- The `.msi` writes short names such as `CAREER~1.EXE` into its shortcut, and the `.exe` uninstaller goes on after its command has ended.
- The computers of GitHub have no Ollama and no TeX. Cloud Mode does not count the first as a problem, and the header names pdflatex only in the Document Studio.

## App tests to do by hand

The owner did DIG-13, DIG-14, NAV-2, PUB-6, PUB-12 and TRK-34 on Ubuntu on December 29, 2026, before `v3.2.0`, and all of them pass.

On January 1, 2027, the owner did DIG-1, DIG-4, DIG-13, DIG-14, DIG-15, DIG-18, TRK-8, TRK-29, TRK-33, TRK-38, TRK-39, NAV-11, SEC-8, SEC-22, PUB-8, INT-9 and EDT-8 on Ubuntu (`.deb`), and all of them pass. Four problems noticed during that run — vertical overscroll in LinkedIn, quoted or repeated job titles and mixed location formats, pasting split-pane job search pages, and deleting visual media — were fixed right after, and the owner's follow-up check of MED-5, LinkedIn scrolling, tidied job titles and locations, and split-pane copy-paste passed on January 1, 2027 (noting the split-pane copy-paste limitation under Known limits).

The tests below have no result by hand yet. A program does what it can of each.

| Tests | What a person looks at |
| :--- | :--- |
| PUB-6, PUB-12 | Enlarged documents in the installed window on Windows and macOS |
| SAF-10, SAF-11, GIT-8 | Forms and the profile README that come back |
| SEC-2 | Bold and italic words |
| SEC-7, PUB-5, LIN-5 | One line of filters |
| TRK-15, TRK-16 | What a real model writes |
| TRK-1, TRK-2, TRK-11, TRK-13 | Publishing with Cloudinary |
| TRK-6 | The calendar |
| ERR-1 | The app without the internet |
| PUB-4 with PUB-9 | The next update of the website |

## Known limits

[Data safety](data-safety.md#known-limits) has those about closing the app, and [Links to job postings](guide/job-links.md#when-a-page-cannot-be-read) those about pages.

### Documents

- A document that is made without the photo or the signature does not say so. A notice could name the missing picture and lead to **Visual Media**.
- A model can leave out a value or get it wrong. The form then asks for what is missing.

### Career Database

- **Entries that you may have already** are found by similar names (80% alike or more) and links. Entries from certificates or reports under another title are often missed. It could compare dates, organizations, skills and texts, or ask the model, which sees the names of all entries anyway.
- **Texts over 5,000 characters** are refused when saving, not below their field.
- **Links** are checked for their form, not opened, because that would tell other sites what you write. A link inside the sentences of an entry is not checked.
- **A link that stands only in a picture** is left out of a draft and shown next to it.

### Links to job sites

- Many large job portals, and some employers, let only a browser in.
- Workday allows few requests in a short time at some employers. The app stops at the first refusal and says how many jobs it has.
- Some interfaces of job systems are not documented and can change.
- A few sites put some of their jobs into the page, and get the others with a program without a word about it. "All read" is wrong there.
- A list ends at 16,000 characters, which is what a model reads.

### The Job Digest

- **It judges by words.** Of 80 titles that were checked by hand, 3 were doubtful. A rare title for a job that fits can be left out: **Where and When to Look** shows all of them.
- **The first looks leave pages for later,** because a look opens at most 400. For nurses in the whole of Germany, 13,600 were left. The newest jobs come first, and the others are shown with what their list says.
- **Large wishes fill the room:** the same look found more than the 3,000 jobs that are kept. The view says so. A region or fewer days help.
- **Recruitee** asks for a key of the employer from February 10, 2027. The lists of its 206 employers have to be tried again then.
- **Choisir le service public (French State)** answered HTTP 503 on both live checks on December 31, 2026 (while EURES returned 299 jobs and NHS Jobs returned 120). Check it again later; if it keeps refusing programs, move it to **Searches to Open Yourself**.
- **After an update that changes the words,** the first list after each start takes 5 to 9 seconds, until the next look.
- **Languages:** the words of the fields and the kinds of jobs are checked in 31 languages with 477 frequent occupations. Most of the real titles that were read by hand were in English and French, so other languages have more gaps.
- **Some words mislead:** Databricks counts as a tool in the jobs of Databricks itself, and "as Excel, but more powerful" as Excel.
- **Copied pages and Searches to Open Yourself:** many job portals (including LinkedIn, Workable, and other split-pane sites) fail when copying the full page with `Ctrl+A` and `Ctrl+C`, returning errors in the app. **Searches to Open Yourself** needs a later rework to handle these split-pane layouts cleanly.

### The first start

- Without settings, the app says correctly that the database is not set up, but the log of the service also gets the long text of an error, because the profile is asked for all the same.

### The website of the owner

- **Deploy pllima.com** in the Career Database is a fixed text. It has to become a setting before other people use the app.

### Updating

- An icon that was pinned before `v2.3.1` may have to be pinned again.
- Python itself crashed once in its tests (signal 11, Python 3.14.4, December 27, 2026), in no line of this project. It did not come back in 40 repeats.

## Decisions to take

- **The original of the profile photo:** Cloudinary keeps it as it was uploaded, for example 9.82 MB, while the copy for documents has about 136 kB. The app could make it smaller when it is uploaded (2,000 pixels at most, quality 85), which saves storage and bandwidth.
- **Where data and files live** once there is a hosted service: [the arguments so far](architecture.md#open-decision-where-data-and-files-live).

## Ideas set aside

These are not planned. They are kept with what was found out, so that nobody has to start from the beginning.

### A filter for the size of a company in the Job Digest

Somebody could look only for jobs at small or at large companies. It was set aside on December 31, 2026, because without a model the size of only about one employer in six is known, and most jobs would say "size not known".

| Where the size could come from | Employers with a size | What was wrong |
| :--- | :--- | :--- |
| Wikidata (number of employees, by the exact name) | 274 of 484 large employers, 302 of 3,181 others | Of 34 of the others, 6 were another company or a wrong number, and 2 more were probably in the wrong group. Of all 576 numbers, 251 had no date or were from before 2021. |
| The French register of companies (`recherche-entreprises.api.gouv.fr`, no key, 7 requests a second) | 41 of 50 employers with most of their jobs in France | Many companies have the same name, and of a group it often knows only the French branch. |
| What postings say ("a team of 380 people") | 7 of 57 employers, clearly | One number was that of the people in a county. |

What to know when it is taken up again:

- **When to look it up:** once, when the list of employers is made, so that the app does not have to ask another site for it while somebody uses it.
- **Groups:** up to 50, 250 and 5,000 employees, and more. The French register uses nearly the same ones.
- **What is not known** stays in the list with a note, like a job that does not say its pay.
- **A smaller step:** show the sentence with the number in the details of a job, without a filter. In 27 of 250 postings there was one.
- **What would change the decision:** an open source with the size of small companies in many countries, matched by their website instead of their name.
