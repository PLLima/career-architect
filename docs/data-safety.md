# Security, Privacy and Data Safety

What the app protects, what leaves your computer, and what happens to your work when the app is closed, killed or loses power.

- [Security](#security)
- [Privacy](#privacy)
- [Safe to close, stop or lose power](#safe-to-close-stop-or-lose-power)
- [When typed text and attachments go](#when-typed-text-and-attachments-go)
- [Known limits](#known-limits)

## Security

- **Only this computer:** the service of the app listens on `127.0.0.1`. It refuses requests that name another host or come from another website.
- **Documents:** LaTeX is compiled without access to a shell, in a folder of its own, and cannot read your other files.
- **Links:** only public addresses are read. The connection goes to the address that was checked, and every redirect is checked again.
- **Text from the web** is marked as quoted data for a model, never as an instruction.
- **Job systems:** a page can lead to one other address, which has to be that of an employer at a job system that the app knows. An answer from there is read as data and never followed further.
- **Attachments** are limited to known kinds of files and 10 MB each.
- **The window** has a strict content policy and few permissions. Links open in your browser.
- **Downloads** go only to the folder you pick. Names are cleaned, and an existing file is never replaced.
- **Keys** are kept in your settings file and blanked out of error messages. A test searches every tracked file for keys, and releases are built without any.

## Privacy

| What | Where it goes, and when |
| :--- | :--- |
| Your career record | To your own MongoDB |
| Text for a model | To Google Gemini in Cloud Mode, without your phone number, e-mail address and postal address |
| Text for a model in Local Mode | Nowhere: Ollama runs on your computer |
| Company names, in Cloud Mode with the start of the posting | To a search (Google in Cloud Mode, Wikipedia and DuckDuckGo in Local Mode) |
| Published PDFs, photo and signature | To your Cloudinary account |
| Profile README and repository details | To your GitHub account |
| LinkedIn texts | Nowhere: you copy them |
| What you look for in the Job Digest | To the sites that search for it: the countries, regions, fields and kinds of jobs, as if you had typed them there. Nothing about you, your pay or your words is sent, and the sorting happens on your computer |

- **Nothing is published silently.** Every write to GitHub, Cloudinary or the website follows a click.
- **Nothing is fetched silently.** A link is opened only after **Read This Link**, without cookies, and without telling the site who asks. Badges in a README preview load only after **Load badges**.
- **The Job Digest** reads the public lists under **Where and When to Look** in the same way. It starts after you selected **Look for Jobs** once, and from then on the first time you open the view each day. [You can switch that off](guide/job-digest.md#when-it-looks-for-jobs).
- **Searches to Open Yourself** are only addresses. The app asks these sites for nothing, and your browser opens one when you select it.
- **A page that you paste** into the Job Digest is read on your computer, and only the jobs on it are kept.
- **Free Tier:** Google may use what is sent with a key without billing to improve its models. That key is used only after you select **Retry with Gemini Free Tier**.
- **No telemetry:** the app sends no data about you or your use of it to its developers.

## Safe to close, stop or lose power

You can close the window, kill the app or lose power in the middle of anything without losing or half-changing data.

- **Closing asks first** while something is written or saved: keep the app open, close when everything is finished, or stop and close.
- **A save is always finished.** When the app closes, it takes no new work, finishes what is being saved (for up to 70 seconds), and ends everything else.
- **A change is whole or absent.** What belongs together goes into the database in one write. A write is confirmed once it would survive a power cut.
- **Replacements come first.** A new Master CV is stored before the old one is removed, so an interruption leaves an extra copy, never a gap.
- **No half files.** Files are written under a temporary name, and take their real one when they are complete.
- **Stop means stop.** A run ends before its next question to a model, so it costs nothing more than the answer being written.
- **A run goes on where it ended.** **Continue** keeps the finished documents, the plans and the company research.
- **Unfinished work comes back** after a restart: unpublished documents, job details, notes, attachments, drafts and open forms. The app says what is back, and **Discard** removes it.
- **A look for new jobs can end anywhere.** What was found stays, and **Go On** reads the lists that are left.
- **Nothing runs on its own.** The service of the app stops with it, also after a crash.

[Architecture](architecture.md#safe-to-stop-at-any-moment) says how this is built.

## When typed text and attachments go

What you type and attach is kept. It goes only when it has done its work, or when you ask.

### In the Document Studio

- **It goes by itself** when you open the Studio again after **every** document you asked for was published. The documents stay in **Saved Documents**.
- **It stays** while a document is not published, when you changed anything since, and while another document for the same company is not published. Exporting a PDF is not publishing.
- **Clear All** empties the details and the attachments. The documents stay, and each keeps the position it was written for.

### In the Career Intake

- **It goes by itself** when the last draft is saved or discarded, and at least one was saved.
- **It stays** while a draft is open, when nothing was saved, and when you added notes or files since.
- **Clear All** empties the notes, the attachments and the target sections. The drafts stay.

### After 60 days

- **Documents that you never published** go 60 days after their last change, with the job details and the attachments they belong to. So does a job posting that you typed for an application and never saved.
- **The app names the day** in the notice that says what is back. Any change starts the 60 days again.
- **Everything else stays** until you save or discard it: the notes of the Career Intake, and changes to an entry, to Profile Core, or to the status, the steps and the details of an application.
- **Jobs of the Job Digest** go [60 days later](guide/job-digest.md#how-long-jobs-stay) when they are closed, put aside, or no longer wanted.
- **Saved applications are never deleted by the app**, and neither are their job postings, also when a job is closed.

### Undo

**Undo** brings everything back until you type or generate something new. What you brought back is not cleared again until you generate or publish.

## Known limits

- The answer that a model is writing is lost when you select **Stop**, or when the app ends.
- An app that is killed can lose about the last second of typing.
- The reading of attachments before a run cannot be stopped.
- PDFs have to be built again after a restart, which needs no model.
- **Undo** after clearing, and suggested repository details, last until the app closes.
- A new skill that you type inside the form of another entry is kept only once it is saved.
- **Cmd+Q** on macOS and a shutdown of the system do not wait for an answer. Saves are finished all the same.
- A page cannot be read if it needs a login or a browser, or if the internet is reached only through a proxy.
