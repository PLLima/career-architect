# Write Documents: the Document Studio

The Document Studio writes resumes, cover letters and CVs from your [Career Database](career-database.md), shows the PDF, and publishes it when you say so.

![The Document Studio with the LaTeX of a Master CV beside its PDF](../images/studio.png)

- [The five documents](#the-five-documents)
- [Write for a job posting](#write-for-a-job-posting)
- [Prepare a networking handout](#prepare-a-networking-handout)
- [Make your baseline CVs](#make-your-baseline-cvs)
- [Follow, stop and continue a run](#follow-stop-and-continue-a-run)
- [Check and edit a document](#check-and-edit-a-document)
- [Export and publish](#export-and-publish)
- [What a resume shows](#what-a-resume-shows)
- [How a cover letter is written](#how-a-cover-letter-is-written)
- [Cloud Mode, Free Tier and Local Mode](#cloud-mode-free-tier-and-local-mode)

## The five documents

| Document | Pages | For |
| :--- | :---: | :--- |
| **Targeted ATS Resume** | 1, or 2 from 8 years of full-time work | One job posting |
| **Cover Letter** | 1 | The same posting |
| **Networking Handout** | 1 | A career fair or a forum, in person |
| **Generalist Online Resume** | 1 | Your public website, without a phone number |
| **Master CV** | As many as it takes | Your own complete record |

- **Photo:** the Master CV has one. The other resumes have one where it is usual (the Continental standard), and none where it is not (the Anglo-Saxon standard, such as in the United States or the United Kingdom). Letters have your signature instead.
- **Language:** English, French or Brazilian Portuguese. For a posting, the app chooses the language and the standard from the posting, the country and the company, and says why.
- **Copies:** the Generalist Online Resume and the Master CV exist once per language, and each publish replaces the one before. All others are kept.
- **Page limit:** you can set the one of targeted resumes yourself in **Profile Core**.

## Write for a job posting

1. Choose **Resume**, **Cover Letter** or both.
2. Fill in the job title, the company and the country. Paste the posting into the job description, or attach it.
3. Select **Generate**. The app asks only about what the posting leaves open, such as your start date.
4. Read the plan and the PDF, change what you like, and export or publish it.

### Attach files and links

- **Files:** drop them anywhere on the window, paste them, or pick them: screenshots, PDFs, Markdown, text and source code, up to 10 MB each. They become chips below the text, and are read when you generate.
- **Screenshots** also fill in an empty job title, company or country.
- **Long files:** up to 16,000 characters of each are used, and a line names each file that is longer.
- **Links** are read only after a click on **Read This Link**. [Links to job postings](job-links.md) says what can be read, and what happens with a list of jobs.
- **A file that could not be read** stops the run, and its chip offers **Retry**.

### Questions before the document is written

The app asks when the posting leaves something open: the start date, the duration, your motivation, moving to another place, or the right to work. It asks nothing for a permanent position with a fixed date, and nothing for a baseline CV.

- A question starts with your last answer when that can still be true, and says for which position and on which day you gave it.
- Two possible months are a choice: "July or August 2027", never "July and August".
- Typing mistakes such as "5-6 monghts" are corrected.

### What is known about the company

The app looks the company up once, to find out its type, its language and what it does. What it finds is kept for 90 days, without anything about you or from the posting, and used again for similar work there. **Look Up Again** has it researched anew.

### Start from an earlier resume

**Entries** offers up to twenty earlier resumes, those that got further with an employer first. The new resume shows the same entries with the texts of today, and only its summary is written anew. That is faster and cheaper than a new choice.

### What the app learns from earlier documents

Saved documents count by what came of them ([Applications](applications.md) keeps that):

- Those that led to a waiting list, a test, an interview or an offer come first. Then come those without a known result, then those that got no answer. Rejected ones are used only while there are fewer than five others.
- They help with a doubtful language or standard, and the best letter in the same language shows the model how you write.
- Once at least three resumes for similar positions got further, the model hears which entries they showed. That decides only between entries that fit the posting equally well.

## Prepare a networking handout

Turn on **Networking Handout (In-Person)** for a career fair or a forum. Only the company and the country of the event are required. The event, the role you look for, and notes with links and files make it better.

The app finds out which roles the company has open, by a search or from a list of jobs that you had it read. There is no letter. A handout and a job application never mix, and each keeps its own form.

## Make your baseline CVs

**Baseline CVs** makes the Generalist Online Resume or the Master CV, in up to three languages at once.

- **The Master CV** holds every entry. The app writes it without a model, so it costs nothing and cannot get a fact wrong.
- **The Generalist Online Resume** shows a choice that the model makes once, for all languages of the run. Make the languages together, because separate runs choose separately.

### Keep the same entries

After you correct a sentence, you may want the same resume with that correction only. **Entries** then offers two ways:

- **Keep the same entries** takes the entries of the last resume you saved, with their texts of today. The summary stays word for word while your About text and its numbers are unchanged.
- **Let AI choose again** starts over. It is preselected once an entry was added to or deleted from the Career Database, and the form names these entries.

## Follow, stop and continue a run

- The Studio says in plain words what it is doing, which step this is ("Step 6 of 9") and how long each took. You can read a finished document while the next one is written, and use the other views meanwhile.
- **Stop** ends the run at once. Nothing more is asked of a model, and only the answer that was being written is lost.
- After **Stop**, an error, a closed window or a crash, **Generate** becomes **Continue**. Finished documents and plans are not written, or paid for, again. **Start over** writes everything anew.

## Check and edit a document

Each document has a tab with its state and its number of pages. A line below says what it is and why this format was chosen.

- **1. Blueprint** is the plan of the document: which entries it shows, and why. Point at **Why?** to read the reason. **Edit Raw** lets you change it, and **Generate LaTeX from Blueprint** makes the page again. For a one-page resume, that needs no model: what the plan says is what gets printed.
- **2. LaTeX & PDF** has the code and the PDF side by side, or one of the two. In the PDF, text can be copied and links open in your browser.
- **Recompile** builds the PDF after you changed the code, without a model. **Recompile All** builds every missing PDF.
- **Fix with AI & Recompile** has a model correct the document, with your instructions if you give any.

A document that is slightly too long is fitted by itself, first with tighter spacing. A one-page resume then leaves out what matters least, and the Studio names what that was. Only what is still too long, or does not compile, goes to a model, at most twice.

## Export and publish

- **Export PDF** and **Export All PDFs** save copies in a folder you choose. A file that is already there is never replaced: the copy gets ` (2)`.
- **Save & Publish** stores the document in [Saved Documents](career-database.md#saved-documents), and online when Cloudinary is set up. For a posting or an event, it also creates or completes the [application](applications.md).
- **The Generalist Online Resume and the Master CV** keep one fixed address online per language, so every link you gave away opens the newest version.
- **The website** is updated after you publish the Generalist Online Resume, the only document it shows. If the update cannot start, the notice says why.

Once every document you asked for is published, the form is cleared the next time you open the Studio. [What is kept and cleared](../data-safety.md#when-typed-text-and-attachments-go) has the exact rules.

## What a resume shows

These rules are applied by the app after the model has answered, so no model can break them:

- **Facts come from your Career Database.** Titles, dates, links and bullets are printed as you stored them. What a summary says is checked, too: with a claim that has no source, your stored About text takes its place.
- **Only skills that the page proves.** A one-page resume lists the hard skills that its own projects and experiences use, or that its summary names. A targeted resume and a handout also list the stored skills that the posting names. If a skill is missing, link it to the entry that uses it.
- **Nothing is told twice.** An achievement that a project, a job or a degree on the page already names is left out.
- **Results come before participation.** A prize or a medal is shown before any event that you only took part in, however old it is.
- **The same in every language.** All languages of a run show the same entries in the same order.

The Master CV is the exception: it shows every entry, skill and achievement.

## How a cover letter is written

A letter has 350 to 450 words in short sentences, tells of at most four projects or jobs, and never claims what only the posting says.

- The tasks of the posting are told as an interest, never as experience.
- Your availability is a start date. If the posting does not allow it, the letter says so once, and asks about a later start.
- Roles are worded as you stored them, and the letter never says what your resume contains.
- In Cloud Mode, one more short call then corrects the wording. Its change to a paragraph is used only when every number, date, name, role and team is still the same.

The app never sends a document. Read each one before you do: [Read the documents](../app-tests.md#read-the-documents) is a short list of what to look at.

## Cloud Mode, Free Tier and Local Mode

You choose **Cloud** or **Local** in the header.

- **Cloud** uses Google Gemini with your own key. Your phone number, e-mail address and postal address are replaced by placeholders before anything is sent.
- **Local** uses two small models on your own computer, so nothing goes to a cloud model. It is slow, and its texts are simpler.
- **Free Tier:** when your account has no credit left, the app offers **Retry with Gemini Free Tier** if you [set up a key for it](../install.md#cloud-mode-with-google-gemini-recommended). Google may use what is sent that way to improve its models. If that fails as well, the app offers Local Mode.

[Model costs](../model-costs.md) lists what each kind of document cost.
