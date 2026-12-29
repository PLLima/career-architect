# Open Work

What is open in the parts that are finished: tests that nobody did yet, known limits, and decisions to take. New features are on the [roadmap](roadmap.md), and solved bugs under [Fixed bugs](fixed-bugs.md).

- [Installing on each system](#installing-on-each-system)
- [The installer test on GitHub](#the-installer-test-on-github)
- [App tests to do by hand](#app-tests-to-do-by-hand)
- [Known limits](#known-limits)
- [Decisions to take](#decisions-to-take)

## Installing on each system

The [quick check](app-tests.md#quick-check) and the tests marked 💻 have to be done once on each system.

| System | By hand | By [a program on GitHub](#the-installer-test-on-github) |
| :--- | :--- | :--- |
| Ubuntu, `.deb` | Done, last on December 29, 2026 | Passes, except for a mistake of the test, which is fixed |
| Fedora, `.rpm` | **Open**, also that it installs TeX Live and Poppler | Not tried |
| `.AppImage` | **Open** | Not tried |
| Windows, `.msi` and `.exe` | **Open:** SmartScreen, MiKTeX, Poppler in `PATH` | **Open:** the test stopped too early. It is fixed, and has to run again |
| macOS, `.dmg` | **Open:** Gatekeeper, and MacTeX and Homebrew found from the Finder | Passes |

The window on Linux and macOS draws its pages with WebKit, another engine than that of the browser in which the program tests.

## The installer test on GitHub

**Try the Installers** ran for the first time on December 29, 2026, with `v3.1.0`. 5 of 12 jobs passed. It found no mistake of the app, but nothing is known about the installed app on Windows yet.

| | New installation | Over `v3.0.0` | Over `v2.3.0` |
| :--- | :---: | :---: | :---: |
| macOS `.dmg` | ✅ | ✅ | ✅ |
| Ubuntu `.deb` | ❌ INS-4 only | ✅ | ✅ |
| Windows `.exe` and `.msi` | ❌ no table | ❌ no table | ❌ no table |

All that failed was in the test, not in the app, and is fixed:

1. **Ubuntu, INS-4:** the computers of GitHub have no Ollama, and the test counted that as a problem. Only Local Mode needs it, so Cloud Mode leaves it out.
2. **Windows, new installation:** the workflow asked for `EDGEWEBDRIVER`, but the computer has `EdgeWebDriver`, and the shell tells the two apart. The program looks for the driver itself now.
3. **Windows, updates:** Python writes to a log of Windows in `cp1252`, which has no ✅. The program writes UTF-8 everywhere now.
4. **Windows, INS-4:** without TeX, the header names pdflatex in the Document Studio and not on the Main Menu, so the test looks there.
5. **One run says more:** an unexpected error ends only its own test, each result is in the table at once, and each failure is also an annotation, which can be read without a login.

**Found on the way**, before a run could reach it:

- All programs on GitHub's Windows computers have the rights of an administrator, and WebView2 has ignored the variable of the driver for such programs since version 150. No window would have opened to the test. A policy of that computer allows it now, only while a window is tested.
- The driver opens only windows of its own version, and WebView2 is updated apart from Edge. If the two differ, the program fetches the driver that fits from Microsoft.
- The `.msi` writes short names such as `CAREER~1.EXE` into its shortcut, and the `.exe` uninstaller goes on after its command has ended.
- An app that one test left open could have answered in the next one.

**Tried here** (December 29, 2026): a new installation of the `.deb` of `v3.1.0` without Ollama, with and without TeX, and on a screen of 1024 × 768. All seven tests passed. The `.exe` and the `.msi` were updated from `v2.3.0` to `v3.1.0` in Wine.

**To do:** once these changes are on GitHub, select **Actions → Try the Installers → Run workflow** again, and note the result here. INS-2, INS-4 and NAV-5 have never run on a real Windows, so more can come up there.

**Tried on Linux before that** (December 28, 2026): the same program with the `.deb` files of `v2.3.0`, `v2.5.0` and `v3.0.0`, in a folder of its own and with a real, empty database. All tests passed.

## App tests to do by hand

These tests have no result by hand yet. A program does what it can of each.

| Tests | What a person looks at |
| :--- | :--- |
| DIG-13 | The Job Digest with the lists of real sites |
| DIG-14 | A LinkedIn search that is copied in your own browser |
| NAV-2 | `Alt`+`6`, and the names of six views in the header |
| PUB-6, PUB-12 | Enlarged documents in the installed window, also on Windows and macOS |
| TRK-34 | Whether a real model judges a posting that you know as you would |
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

- **It judges by words.** Of 80 titles that were checked by hand, 3 were doubtful. A rare title for a job that fits can be left out: **Where to Look** shows all of them.
- **The first looks leave pages for later,** about 1,000 after the first one with all lists, because a look opens at most 200.
- **After an update that changes the words,** the first list after each start takes 5 to 9 seconds, until the next look.
- **Some words mislead:** Databricks counts as a tool in the jobs of Databricks itself, and "as Excel, but more powerful" as Excel.
- **Copied pages** were tried with invented ones that are built like those of LinkedIn and Indeed. DIG-14 tries a real one.

### The first start

- Without settings, the app says correctly that the database is not set up, but the log of the service also gets the long text of an error, because the profile is asked for all the same.

### Updating

- An icon that was pinned before `v2.3.1` may have to be pinned again.
- Python itself crashed once in its tests (signal 11, Python 3.14.4, December 27, 2026), in no line of this project. It did not come back in 40 repeats.

## Decisions to take

- **The original of the profile photo:** Cloudinary keeps it as it was uploaded, for example 9.82 MB, while the copy for documents has about 136 kB. The app could make it smaller when it is uploaded (2,000 pixels at most, quality 85), which saves storage and bandwidth.
- **Where data and files live** once there is a hosted service: [the arguments so far](architecture.md#open-decision-where-data-and-files-live).
