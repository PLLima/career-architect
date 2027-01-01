# Roadmap

What is planned, in this order, with the ideas and decisions so far. What is finished is in the [changelog](../CHANGELOG.md), and what is open in finished parts is under [Open work](open-work.md).

| Phase | Versions | State | What it is about |
| :---: | :--- | :--- | :--- |
| 1 | `v1.0.0` to `v1.1.0` | Finished | The Document Studio |
| 2 | `v2.0.0` to `v2.4.0` | Finished | Career Database, Career Intake, GitHub, LinkedIn |
| 3 | from `v2.5.0` | Since December 24, 2026 | Applications, the Job Digest, settings, help with forms |
| 4 | `v4.0` | Planned | Several people |
| Beyond 4 | Later | Idea | Statistics and insights (personal and admin) |

The versions of what is ahead are targets, not promises. Each finished batch is released on its own, so a phase spans several releases.

- [Next: settings and the first start](#next-settings-and-the-first-start)
- [The Job Digest](#the-job-digest)
- [Email Signature Generator & Updater](#email-signature-generator--updater)
- [Later](#later)
- [Phase 4: several people](#phase-4-several-people)
- [Beyond Phase 4: statistics and insights](#beyond-phase-4-statistics-and-insights)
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
- **App view mode (Simplified, Neutral, or Detailed):** 2 or 3 interface complexity presets so different kinds of users see only the level of detail they want — for example, **Simplified** (core actions, essential fields, and fewer badges or advanced options), **Neutral** (balanced default with primary metadata and common filters), and **Detailed** (full breakdowns, diagnostics, extra metadata, and advanced controls visible inline without expanding); stored with the user's preferences and changeable anytime without altering stored records
- What is masked before a cloud model sees it
- A copy of the Career Database as a file, and reading one back
- Keyboard shortcuts, and asking the first questions again

**Where they are kept:** in a settings file for one person, and what documents need in `professionals.metadata`. With several people, they move to `userSettings`.

**Open questions:** which languages are offered first, whether sections may have different ones, what happens to the texts of a removed language, and how much of the app is translated in the first version.

### First questions for each view

The app never blocks the start with one long questionnaire. Each view has its own short questions with pictures, once, and each answer can be changed in **Settings**.

1. **First start (app-wide):** preferred interface view mode (**Simplified**, **Neutral**, or **Detailed**, shown with short visual previews and defaulting to **Neutral** if skipped), alongside the app language.
2. **Document Studio**
   - *Layout:* 4 to 6 layouts to choose from, tested and written by the app, with colors and fonts
   - *Details:* pairs of examples for the density of bullets, the emphasis of numbers, dates and dividers
   - *Voice:* pairs of examples for how results are told, and for the opening of a letter. They become short instructions, not long texts.
3. **GitHub and LinkedIn:** the layout of the profile README, and the tone, length, hashtags and languages of LinkedIn texts. Today's preferences are in one place each (`README_STYLE`, `LINKEDIN_STYLE`).
4. **Job Digest:** fields, kinds of jobs, places, pay, work permits and languages, with [suggestions for each](#what-the-settings-should-ask).

## The Job Digest

[The Job Digest](guide/job-digest.md) came with `v3.2.0`. It reads the public lists of employers and job sites when you open it, and says how well each job fits, without a model. This is what can come next, once it has been used for a while.

### More places to look

| Where | What it needs |
| :--- | :--- |
| France Travail and La Bonne Alternance | A free key of your own, as sources that you turn on. Both are closed for maintenance until January 4, 2027, so their terms could not be read yet. **First of these, if the terms allow it** |
| Employers whose lists change their address | A way to renew the catalog between two versions of the app |
| Public lists of internships on GitHub | Little for Europe: of 3,158 open entries in the largest one, none was in France |

**Sites that refuse programs** stay closed to the app. It prepares searches for them, and reads a page that you copy there. A program that pretends to be a person, or signs in as you, is ruled out: it breaks the rules of these sites, and can cost you your account.

### A better first look

- **Unchanged lists** could answer "nothing new" (`If-Modified-Since`), where a site supports it.
- **The words of a skill in several languages** could come from ESCO, a public list, so that two names of the same skill count as one.
- **More terms from the systems:** some of them (Greenhouse, Ashby) say pay, length and start next to the text, which is surer than reading them in it.
- **What you save and put aside** could teach the order of the list, on your computer and in a way that it explains.

### What the settings should ask

Until there are settings, the digest looks for the active focus areas of the Career Database, with quantitative finance next to those that are close to it, and **What You Look For** changes that. These are suggestions for the [first questions](#first-questions-for-each-view), to decide together:

| Question | Today | Suggestion |
| :--- | :--- | :--- |
| **Fields** | Active focus areas, with quantitative finance next to data, software and science; without any, the digest asks | Say for each focus area whether it steers the digest. Quantitative finance is no longer added by itself |
| **Kinds of jobs** | Internships while a degree is ongoing, else regular, senior and management jobs | Ask once, with the end of the degree as a hint |
| **Places** | Everywhere, or countries with some of their regions | Cities with a distance, and where you would move to |
| **Work permits** | One choice: hide jobs that are only for citizens or sponsor no visa | The countries where you can work without help from the employer, so that the rest follows by itself |
| **Pay** | One lowest pay, compared within its currency | The lowest pay for each country |
| **Languages at work** | One choice: hide jobs that ask for a language that you do not have | Which ones you want to work in, and which ones only if needed |
| **Employers** | A switch for each list, and companies never to show | Kinds of employers that you prefer |
| **How often** | A first look each day, which can be switched off, and as many as you start | Whether weekends count |
| **AI** | None. The match of a job begins in **Applications**, one at a time | The same: a match for every new job would cost too much |

One rule should hold for every answer: a posting that does not say something is never hidden for it. It stays, and says "Not stated".

## Email Signature Generator & Updater

Planned for late Phase 3 or early Phase 4, living under **Career Database → External Profiles** alongside GitHub and LinkedIn (copy-only, with no email account credentials stored and no automatic writes to external mail servers).

### What it generates from the Career Database

- **Single source of truth:** pulls your full name, email address, formatted international phone number, location, portfolio link, LinkedIn, GitHub, and current headline or student/job title directly from **Profile Core** and active entries, so your signature never falls behind a new role, degree, phone number, or link.
- **Out-of-date reminders:** when you save changes in Profile Core (such as a new phone number, location, or link) or update an active degree or experience, the saved-changes notice can remind you that your email signature may need an update and lead straight to it.
- **Single-language and multilingual layouts:** supports one language or a stacked multilingual title block (for example, a bold primary title line with secondary translations underneath in muted smaller type, using your configured languages).
- **Signature variants and toggles:** lets you keep a full signature (for applications and first outreach) and a compact reply signature, choosing accent color, layout style (left accent bar, horizontal divider, or optional small profile photo), and which fields appear (phone, location, links, optional disclaimer).
- **Email-client-safe HTML and plain text:** generates deterministic, table-based HTML with inline CSS only (no `<style>` blocks, flexbox, or external scripts), explicit line heights, web-safe fonts, and dark-mode-safe neutral colors, without needing AI. Includes a live **Light & Dark preview toggle**, a plain-text fallback, and warnings for client quirks (such as Gmail's 10,000-character HTML cap or clients that block remote images).
- **Three copy/export actions:**
  - **Copy formatted signature** (`text/html` + `text/plain` on the clipboard) to paste straight into rich editors such as Gmail, Outlook, Apple Mail, and Proton Mail
  - **Copy HTML source** and **Save `.html` file** for clients that take raw HTML or a signature file (such as Thunderbird or Roundcube)
  - **Copy plain text** for plain-text mailers and mobile apps that strip HTML

### Step-by-step update guides (web, desktop, and mobile)

Because external email providers do not allow safe automatic signature writes from a local desktop app, the view includes concise, searchable step-by-step instructions grouped by provider and platform, highlighting where mobile syncs from the web and where mobile supports plain text only:

- **Gmail:** Web (Settings → See all settings → Signature → paste formatted HTML) and Android/iOS (noting that Gmail mobile has a separate plain-text-only mobile signature and leaves the web HTML signature untouched when blank).
- **Outlook / Microsoft 365:** Outlook on the web, New Outlook (Windows/macOS), Classic Outlook desktop, and Outlook mobile (noting synced roaming signatures vs. per-device mobile settings).
- **Apple Mail:** macOS (Settings → Signatures, unchecking "Always match my default message font" before pasting) and iOS/iPadOS (Settings → Apps → Mail → Signature, noting iOS formatting quirks and plain-text fallback).
- **Mozilla Thunderbird:** Desktop (Account Settings → "Use HTML" or attaching the exported `.html` file) and Thunderbird for Android (plain text).
- **Proton Mail, iCloud Mail, Fastmail, Yahoo Mail, Zoho Mail, and university/work webmail (Roundcube, SOGo):** short verified paths with HTML-support notes.
- **Optional local checklist:** lets you label where you keep signatures (such as "Personal Gmail" or "School webmail", with no passwords or account tokens) and shows which ones have not been refreshed since your last Profile Core change.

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

## Beyond Phase 4: statistics and insights

A dedicated **Statistics** view is planned for after the current four phases. It turns stored operational and historical data that is rarely inspected today into filterable charts, summaries, and drill-down tables, with personal metrics for every user and aggregate platform metrics restricted to system administrators once multi-user accounts and roles exist.

### Access scopes and privacy

- **Personal scope (every user):** shows only the signed-in user's own Career Database, documents, applications, and Job Digest statistics.
- **User-group and all-users scopes (system admins only):** available only after Phase 4 introduces accounts, roles, and server-side authorization. Admins can compare metrics across all users or within filtered user groups and cohorts (such as target field, country, career stage, or admin-defined groups).
- **Privacy safeguards:** cross-user and group statistics expose aggregated counts and distributions only — never raw job postings, answers, notes, or career texts — and enforce a minimum cohort size so small groups cannot identify an individual.

### Job Digest performance and source health

- **Run duration statistics:** average, maximum, minimum, and standard deviation — plus median and 95th percentile so occasional slow runs do not skew the average — of Job Digest look duration per user, per user group (admin), and across all users (admin).
- **Data prerequisite:** `jobDigests.look` currently overwrites the previous run and keeps only the most recent `startedAt` and `finishedAt`. Tracking historical run-time distributions requires an append-only run log (such as `digestRuns`) recording each look's start and end timestamps, outcome (`finished`, `stopped`, `timed_out`, `offline`, `overtaken`), lists read, pages opened, new jobs found, and jobs left out due to the cap.
- **Source and conversion metrics:** share of sources by status (`read`, `partly`, `refused`, `failed`, `gone`), fitting-job yield per source, rate-limit (`429`) and dead-link (`404`/`410`) trends across the catalog (useful to admins for detecting broken job boards), and funnel conversion from found jobs to saved jobs and tracked applications.

### Applications, sources, and outcomes

- **"Found through" breakdown:** pie or donut charts showing the share of applications by `source` (`job_digest`, `company_site`, `job_board`, `social_network`, `search`, `event`, `recruiter`, `referral`, `school`, `other`) per user, per user group (admin), and across all users (admin), with optional breakdowns by submission `channel` and `sentDocuments` (resume only vs. resume and cover letter).
- **Application counts and funnel:** open vs. closed application totals, counts by current `stage` and `state`, stage-to-stage progression rates (for example, `documents` → `assessment` → `interview` → `offer`), response vs. `no_answer` rates, and elapsed days between steps calculated from `statusHistory[].date`.
- **Match score and gap analysis:** distributions of `matchScore.score` grouped strictly within the same `methodVersion` (never mixing two scoring methods), comparison of match scores against advancing past document review, and ranked lists of requirements or tools most often marked `missing` vs. `met` across postings.

### Documents and Career Database usage

- **Document counts and patterns:** counts of saved documents by pattern (`master_cv`, `generalist_online_resume`, `targeted_resume`, `networking_resume`, `cover_letter`), target language, target country, and time period; how often each Career Database entry appears in `resumeChoice.entries` (showing most-reused vs. unused experiences and projects); and optional generation telemetry (auto-repair frequency and Cloud vs. Free Tier vs. Local Ollama share, if logged).
- **Career Database balance:** entry counts per section, translation coverage across configured languages, active vs. inactive focus areas, and skills linked through `techStackRefs` vs. unlinked skills.
- **Admin operational overview (Phase 4+):** active users over time; total looks, documents, and applications per period; and storage footprint trends.

### Filters, sorting, pagination, and accessibility

- **Shared browse controls:** statistics views and drill-down tables use the app's shared browse components — one main line of filters with the rest under **More filters**, sorting on the same line as each section title, and pagination on every ranked list or table (such as top-yielding sources, most-used career entries, skill-gap rankings, individual digest runs, and admin group tables).
- **Filters:** date ranges using the app's own calendar (never the browser's native date input), country, language, document pattern, application source, channel, open/closed state, stage, and (for admins) user or cohort filters.
- **Accessibility and view modes:** every chart pairs with a keyboard-accessible data table and plain-text summary (WCAG 2.1 AA), uses high-contrast colorblind-safe palettes without relying on color alone, respects `prefers-reduced-motion`, and adapts to the active app view mode (headline counts and main charts in **Simplified**; standard deviations, percentiles, and drill-down tables in **Detailed**).

## Smaller ideas

- Compare the content of entries, not only names and links, when the app looks for an entry that you may have already.
- Fix the third-party actions of the GitHub workflows to exact commits.
- Translate job titles, once the app itself has several languages.
