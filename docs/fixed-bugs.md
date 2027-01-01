# Fixed Bugs

Every bug that was solved, and every gap that was closed, with what guards it from coming back. The newest is first in each part. Before you change something here, search this page for it.

Each entry says what was wrong. Where that is not clear from it, it also says what happens now. The small line below has the day, the commits, and the guard: a test, a view of the [layout check](development.md#checklayout-every-view-at-ten-window-sizes), or the number of an [app test](app-tests.md).

- [What documents say](#what-documents-say)
- [Cover letters](#cover-letters)
- [LaTeX, pages and PDFs](#latex-pages-and-pdfs)
- [Runs, stops and kept work](#runs-stops-and-kept-work)
- [Models, costs and Local Mode](#models-costs-and-local-mode)
- [Publishing, saved documents and downloads](#publishing-saved-documents-and-downloads)
- [Career Database](#career-database)
- [Career Intake and attachments](#career-intake-and-attachments)
- [Applications and the match](#applications-and-the-match)
- [Links and job sites](#links-and-job-sites)
- [GitHub and LinkedIn](#github-and-linkedin)
- [Window, lists and texts](#window-lists-and-texts)
- [Accessibility](#accessibility)
- [Security and privacy](#security-and-privacy)
- [Installing and settings](#installing-and-settings)
- [Tests, CI and code](#tests-ci-and-code)
- [Root causes worth knowing](#root-causes-worth-knowing)
- [The longer texts](#the-longer-texts)

## What documents say

Entries, skills, facts and dates of resumes and CVs.

- **The Reason of a Renamed Entry Disappeared.** The reason of an entry was looked up by its present name, so a renamed one lost it.<br><sub>December 28, 2026 · `87e8ff4` · `test_kept_entries.py`, BAS-4</sub>
- **A Skill Only the Posting Had.** The first word of a summary was never checked, so "Rust engineer" passed for somebody without Rust.<br><sub>December 27, 2026 · `bd47487` · `test_summary_facts.py`</sub>
- **What Worked Before.** Nothing was learned from the entries of successful resumes. From three on, they decide a tie.<br><sub>December 27, 2026 · `08a7d39`, `5e7017c` · `test_track_record.py`, `test_starting_resumes.py`, `startingResumes.test.tsx`, layout views `startFrom` and `startFromList`, APP-12, APP-13</sub>
- **Entries That No Employer Saw.** A resume remembered entries that a repair had taken off its page.<br><sub>December 27, 2026 · `5e8bcc0`, `ff13221` · `test_kept_entries.py`</sub>
- **Which Entries a Resume Shows.** Only one kind of resume stored its entries, and old ones were taken for empty.<br><sub>December 27, 2026 · `54f14a1`, `2b05302`, `c9b1c56` · `test_kept_entries.py`, `test_shown_skills.py`</sub>
- **Facts Lost in a One-Page Resume.** The model wrote the whole page, and could lose links or dates. It only chooses now, and Python writes.<br><sub>December 27, 2026 · `202b12d`, `da5ca18`, `8512f85`, `4f4a74b` · `test_resume_plan.py`, `test_plan_to_page.py`, `test_entry_choice.py`, `test_summary_facts.py`, EDT-2, EDT-9, EDT-10</sub>
- **Learning Whatever Came of It.** Rejected documents taught new ones as much as successful ones.<br><sub>December 26, 2026 · `6c1c2db` · `test_document_standing.py`, `test_document_corpus.py`</sub>
- **Same Entries When Made Again.** One corrected sentence changed the choice of entries, too. A resume can keep them.<br><sub>December 23, 2026 · `2b4069f` · `test_kept_entries.py`, `keptEntries.test.tsx`, `KeepEntriesChoice.test.tsx`, `useEarlierResume.test.ts`</sub>
- **Results Before Participation.** A resume showed a participation and left out a medal.<br><sub>December 23, 2026 · `5cf6603` · `test_shared_selection.py`, `test_prompts.py`, `SectionModalForms.test.tsx`</sub>
- **A Partial List Says So.** Five of "12+ predictive models" looked like all of them, because "including" was dropped.<br><sub>December 23, 2026 · `1fd0a3d` · `test_prompts.py`</sub>
- **Posting Is Not Proof.** A resume claimed "independent research experience", which only the posting asks for. What a posting wants never describes the person.<br><sub>December 22, 2026 · `2674f69` · `test_prompts.py`</sub>
- **Achievements Told Once.** An achievement was listed although a project or a degree on the page had named it.<br><sub>December 22, 2026 · `94ec713` · `test_shared_selection.py`, `test_prompts.py`</sub>
- **Portuguese Dates in the Master CV.** The Master CV wrote "Dez 2028", the resumes "Dez de 2028".<br><sub>December 22, 2026 · `7f90432` · `test_latex_renderer.py`</sub>
- **Achievements in Every Language.** The first language wrote achievements in the words of the model, the others with their issuer from the database.<br><sub>December 22, 2026 · `92a28e8` · `test_shared_selection.py`, `test_prompts.py`</sub>
- **One Table of Section Titles.** The Master CV and the other resumes named their sections differently. One table has all titles, labels and months.<br><sub>December 22, 2026 · `8c15616` · `test_local_scaffold_and_prompts.py`, `test_latex_renderer.py`, `test_prompts.py`</sub>
- **Source Code Footnote.** "Full source codes" was wrong English.<br><sub>December 22, 2026 · `f9b4bfb` · `test_user_facing_texts.py`, `test_prompts.py`</sub>
- **Master CV Summary Indent.** The summary of the Master CV had no indent.<br><sub>December 22, 2026 · `2b045e5` · `test_latex_renderer.py`</sub>
- **Summary Skills.** A summary named C++, but the list of skills did not.<br><sub>December 22, 2026 · `3107243` · `test_shown_skills.py`</sub>
- **Same-Date Entry Order.** Entries with the same dates came in another order in each language. They follow the English titles.<br><sub>December 22, 2026 · `235a904` · `test_sanitizer.py`, `test_latex_renderer.py`</sub>
- **French Units.** A French line could start with the "%" of "100 %".<br><sub>December 21, 2026 · `1f6b939` · `test_latex_renderer.py`</sub>
- **Master CV Education.** Education in the Master CV said the same thing twice.<br><sub>December 21, 2026 · `601cb37` · `test_latex_renderer.py`</sub>
- **Skills Match the Page.** A resume listed all 41 stored hard skills, although its entries proved only a handful. The app keeps those that the page proves and those a posting names.<br><sub>December 21, 2026 · `32e6403` · `test_shown_skills.py`, `test_shared_selection.py`</sub>
- **Same Entries in Every Language.** Each language chose its own entries, so French could show other projects than English. The model chooses once, and then only translates.<br><sub>December 21, 2026 · `c39ef4a` · `test_shared_selection.py`, `test_latex_renderer.py`</sub>
- **Soft skills on one page.** Soft skills got into one-page resumes from the category `Core Competencies`.<br><sub>December 13, 2026 · `7dfa8f6` · `test_sanitizer.py`</sub>

## Cover letters

Their length, wording and claims.

- **Separate Facts Stay Apart.** One fact was told as the purpose of another. The proofreading sees the stored entries now, and separates them.<br><sub>December 23, 2026 · `ba04479` · `test_letter_editing.py`, `test_prompts.py`</sub>
- **No Tour of the Resume.** A letter described the resume, wrongly. Such a sentence is removed, "the" is added before a university, and the company is named once in the address.<br><sub>December 23, 2026 · `d111ae5` · `test_letter_editing.py`, `test_prompts.py`</sub>
- **Letter Edited Before It Is Compiled.** While writing, the model made new slips. One more call corrects only the wording, and is refused when it changes a fact.<br><sub>December 23, 2026 · `4ebeb97` · `test_letter_editing.py`</sub>
- **A Posting's Tasks Are Not the Candidate's Experience.** Tasks of the posting "matched" a background that has none of them, and a letter had 43 bold phrases.<br><sub>December 23, 2026 · `af667cc` · `test_prompts.py`</sub>
- **Letter Proofreading.** Small slips stayed, such as an opening phrase with the wrong subject. The rules name each kind.<br><sub>December 22, 2026 · `c6e99e6` · `test_prompts.py`</sub>
- **Start Date, Not a Period.** "In July and August" was written for a start in July or August. An availability is a start date, and two months are a choice.<br><sub>December 22, 2026 · `d8b7d5e` · `test_clarification.py`, `clarification.test.ts`, `test_prompts.py`, `App.test.tsx`</sub>
- **Letter Date Printed Once.** The date stood twice.<br><sub>December 22, 2026 · `f929437` · `test_local_scaffold_and_prompts.py`</sub>
- **Letter Sentences and Entry Names.** A sentence had 66 words, and a hackathon became coursework. Sentences have a limit, and entries keep their names.<br><sub>December 22, 2026 · `ddd5a53` · `test_prompts.py`</sub>
- **Target Names as Typed.** Names were put in title case, so "IBM" became "Ibm". They stay as typed.<br><sub>December 22, 2026 · `c141590` · `test_target_context.py`</sub>
- **Cover Letter Motivation and Dates.** The motivation was the size of the firm, and a date that did not fit was hidden in vague words. It comes from the work, and the date is said once.<br><sub>December 22, 2026 · `335c660` · `test_prompts.py`</sub>
- **Cover Letter Focus.** A letter had 633 words, told of twelve entries, and turned teamwork into "I led". Letters have 350 to 450 words, at most 4 entries, and roles as stored.<br><sub>December 22, 2026 · `6f93907` · `test_prompts.py`</sub>
- **Cover Letter Signature.** The model could leave the signature out. It is put back.<br><sub>December 22, 2026 · `f38296c` · `test_local_scaffold_and_prompts.py`</sub>

## LaTeX, pages and PDFs

Compiling, fitting a page, and the preview.

- **Enlarged Document Scrolled Sideways at 640 px.** When scaling a page down to fit a narrow pane, the lightbox rounded DPI up instead of down, pushing an A4 page 4 pixels past a 640 px window (`644` vs `640`), while the layout check could run before the resize settled. Fitting DPI now floors to stay within the pane, and the layout check waits for the lightbox resize and image load to finish.<br><sub>December 31, 2026 · `DocumentLightbox.test.tsx`, layout view `enlarged`</sub>
- **Links of an Enlarged Document Did Nothing.** Links in an enlarged document could not be opened.<br><sub>December 28, 2026 · `2a5d00d` · `Lightbox.test.tsx`, `pdfLinks.test.ts`, PUB-6</sub>
- **Links of a PDF Preview Did Nothing.** The text that can be selected lay above the links, and took every click.<br><sub>December 27, 2026 · `90034b1` · `pdfLinks.test.ts`, `PdfPreview.test.tsx`, EDT-5, EDT-6</sub>
- **A Long Page Rewritten as a Whole.** A page that was too long was rewritten as a whole. The least important is left out, step by step, and named.<br><sub>December 27, 2026 · `2bfdc01` · `test_content_fit.py`, EDT-11</sub>
- **Full Master CV Pages.** A whole entry moved to the next page although most of it still fitted.<br><sub>December 23, 2026 · `0788a38` · `test_latex_renderer.py`, `test_local_scaffold_and_prompts.py`</sub>
- **Page Fit Without the Model.** A page that was a little too long was sent to the model. The app tightens the spacing itself, which was enough for 14 of 15 real documents.<br><sub>December 22, 2026 · `66b1c0e` · `test_layout_fit.py`</sub>
- **Missing Photo or Signature.** Without the photo or signature, the compile stopped, and the paid repair deleted the line. The document is made without it.<br><sub>December 22, 2026 · `9cd480f` · `test_compiler.py`</sub>
- **Whole Compiler Messages.** Error messages were cut after 79 characters.<br><sub>December 22, 2026 · `61776ba` · `test_compiler.py`</sub>
- **PDFs in the Installed App.** The installed app compiled nothing, because LaTeX refuses paths with a folder that starts with a dot. It runs inside the folder of the document.<br><sub>December 22, 2026 · `064c8fc` · `test_compiler.py`</sub>
- **PDF Text.** Text of a PDF preview could not be selected, because its pages are pictures.<br><sub>December 21, 2026 · `708489a` · `Lightbox.test.tsx`, `PdfPreview.test.tsx`, `ArchivedDocumentsView.test.tsx`</sub>
- **Layout of the first documents.** Numbers such as `4,000.00`, wrong indents, dates that did not reach the margin, a last page with one line, a bare `C#`, and a second signature.<br><sub>December 14, 2026 · `a1ba82f` · `test_local_scaffold_and_prompts.py`, `test_company_research.py`, `test_api.py`</sub>
- **Links beside their text.** Links in the PDF preview lay beside their text, and did nothing in the Linux window.<br><sub>December 13, 2026 · `0329cbc` · `pdfLinks.test.ts`, `App.test.tsx`</sub>
- **A compiler log that ended the service.** `pdflatex` output with other characters than UTF-8 ended the service, and a local model that only "thought" gave an empty plan.<br><sub>December 13, 2026 · `350ea57`, `32ec204` · `test_compiler.py`, `test_agents.py`, `App.test.tsx`</sub>
- **Repair and page limit.** Errors and long pages had to be repaired by hand, and everybody had a limit of one page. A model repairs at most twice, and 8 years of full-time work allow two pages.<br><sub>December 13, 2026 · `ea4e9a5` · `test_compiler.py`, `test_api_repair.py`</sub>
- **Clipped photos and bitmap fonts.** Photos were cut off in the preview, and fonts were bitmaps. The photo is made smaller, fonts are vectors, and Poppler draws the preview.<br><sub>December 13, 2026 · `93e2c4f` · `test_compiler.py`, `test_cloudinary.py`, `PdfPreview.test.tsx`</sub>

## Runs, stops and kept work

What happens before, during and after a run, also after a crash.

- **A V.I.E. Was No Contract.** "V.I.E." was not known as a fixed-term contract.<br><sub>December 27, 2026 · `5b84dfe` · `test_earlier_answers.py`</sub>
- **The Same Question Answered Again.** The same questions were asked again without the last answer.<br><sub>December 27, 2026 · `396aba2` · `test_earlier_answers.py`, `StudioComponents.test.tsx`, APP-10</sub>
- **Forms That Kept Nothing.** Entries, Profile Core and a new status were lost after a crash.<br><sub>December 25, 2026 · `9ec9e1e` · `useKeptDraft.test.ts`, `ProfileCoreEditor.test.tsx`, `CareerDatabaseView.test.tsx`, SAF-10, SAF-11</sub>
- **Kept, but Not Said.** The Main Menu did not say that a form was waiting.<br><sub>December 25, 2026 · `9ec9e1e` · `unsavedWork.test.tsx`, TRK-9, SAF-10</sub>
- **What Is Shown Is Kept.** A change was lost when the app closed in the moment it appeared.<br><sub>December 24, 2026 · `aea3ccc` · `useKeptCopy.test.tsx`</sub>
- **Cleared Once Finished.** Details stayed after everything was published, and notes typed after a draft were lost.<br><sub>December 23, 2026 · `e037509` · `clearedInputs.test.tsx`, `finishedInputs.test.ts`, layout views `cleared`, `intakeCleared`</sub>
- **Documents Keep Their Position.** A document was stored under the company that stood in the form at that moment, not the one it was written for.<br><sub>December 23, 2026 · `9a1fbd2` · `documentDetails.test.tsx`</sub>
- **Every Missing PDF at Once.** PDFs had to be compiled one by one after a restart.<br><sub>December 23, 2026 · `7f0346b`, `fa756a8` · `continueRun.test.tsx`, layout view `recompile`</sub>
- **Job Details and Attachments Come Back.** Job details and attachments did not come back after a crash.<br><sub>December 23, 2026 · `dbf10b7`, `ac4b901` · `keptAttachments.test.tsx`, `unsavedWork.test.tsx`, layout view `restored`</sub>
- **A Run Goes On.** After a stop or an error, a run started again from its beginning, and was paid again.<br><sub>December 23, 2026 · `7f0346b`, `d57c93e` · `test_continued_run.py`, `continueRun.test.tsx`, `studioRun.test.ts`, layout view `stopped`</sub>
- **One Stop Button.** Two buttons did the same thing.<br><sub>December 23, 2026 · `5d620cf` · `App.test.tsx`, `StudioComponents.test.tsx`</sub>
- **Unfinished Work Comes Back.** Unpublished documents, notes and drafts lived only in the memory of the window.<br><sub>December 23, 2026 · `e3e4bac` · `unsavedWork.test.tsx`, `storedRecord.test.ts`</sub>
- **Closing Asks First.** Closing during a run lost a paid text without a word.<br><sub>December 23, 2026 · `546fd5d` · `CloseGuard.test.tsx`, `runningWork.test.ts`, `closing.rs` tests</sub>
- **Saves Are Finished, Runs End.** Closing the window gave the service 400 ms, and **Stop** ended a run only on the screen. Saves are finished, and runs really end.<br><sub>December 23, 2026 · `eca01ba` · `test_safe_to_stop.py`, `test_desktop_backend.py`, `backend.rs` tests</sub>
- **No Half Files.** A crash left half a file. Files get their name when they are whole, and external programs have a time limit.<br><sub>December 23, 2026 · `51d5cc6` · `test_safe_files.py`, `test_compiler.py`, `test_media_manager.py`</sub>
- **Whole Database Changes.** Changes of a profile were several writes, and a new Master CV deleted the old one first. Each change is one write, and the new one comes first.<br><sub>December 23, 2026 · `2303aaf` · `test_interrupted_writes.py`</sub>
- **Progress of a Run in Plain Words.** A run showed one technical line, or nothing. It has numbered steps in plain words.<br><sub>December 23, 2026 · `743c28d` · `test_run_progress.py`, `GenerationProgress.test.tsx`, `runProgress.test.ts`, layout view `generating`</sub>
- **An old shortcut.** An old button wrote only the plan.<br><sub>December 17, 2026 · `33ca853` · `App.test.tsx`, `StudioComponents.test.tsx`</sub>
- **The form of a handout.** A handout asked for a role and offered a cover letter, and links had a field of their own. It has five fields now, and only a resume.<br><sub>December 13, 2026 · `84ce93d`, `2480590`, `ab5f6e0` · `test_networking_context.py`, `formValidation.test.ts`, `App.test.tsx`</sub>
- **Typing mistakes in answers.** Typing mistakes such as "5-6 monghts" went to the model as they were.<br><sub>December 13, 2026 · `86d4d00` · `clarification.test.ts`, `test_prompts.py`</sub>
- **One state for four kinds of documents.** Kinds of documents shared one state, and the code and PDF panes were shown before there was anything in them.<br><sub>December 13, 2026 · `32ec204` · `App.test.tsx`</sub>
- **Questions about the duration.** Permanent contracts were asked for a duration, and flexible ones were not asked at all.<br><sub>December 13, 2026 · `9b646a2` · `test_clarification.py`</sub>

## Models, costs and Local Mode

Prompts, the Free Tier, and research.

- **The Same Company Looked Up Again.** Every document about a company paid for a new search. The result is kept for 90 days.<br><sub>December 27, 2026 · `7e2c9f2`, `26c6a7d` · `test_companies.py`, `test_gemini_research.py`, `test_continued_run.py`, APP-9</sub>
- **A new cloud model.** Google replaced Gemini 4 Hydrogen with Gemini Helium, which accepts thinking levels only.<br><sub>December 20, 2026 · `6cd9ef1` · `test_agents.py`</sub>
- **Dates and gaps with the Free Tier.** Only with the Free Tier, the end of the coursework was written as a second date of a degree, and Anglo-Saxon resumes lacked a summary or exact dates.<br><sub>December 14, 2026 · `9bcae89`, `45f4224` · `test_local_scaffold_and_prompts.py`, `test_api_repair.py`, `test_agents.py`, `App.test.tsx`</sub>
- **The Free Tier that did not stay.** After a retry with the Free Tier, the next step went back to the paid account. Errors of the cloud keep their meaning, a period within one month is written once, and repaired LaTeX is escaped.<br><sub>December 14, 2026 · `9499726`, `f46b360` · `test_local_scaffold_and_prompts.py`, `test_api_repair.py`, `App.test.tsx`</sub>
- **Cheaper prompts, and 95% coverage.** Prompts in one language, the head of documents from Python, and less thinking where it does not help. An error in plain text broke the message of the interface. The 95% floor of coverage came with it.<br><sub>December 14, 2026 · `2ad9297` to `3211de1` · `test_agents.py`, `test_ci_scripts.py`, `test_local_scaffold_and_prompts.py`, `client.test.ts`, `StudioComponents.test.tsx`, `App.test.tsx`</sub>
- **A paid account without credit.** When the paid account refused, there was no way on. The Free Tier is offered, and then Local Mode.<br><sub>December 14, 2026 · `2ad9297`, `b803081` · `test_agents.py`, `test_health_probes.py`, `errorDisplay.test.ts`, `App.test.tsx`, `lib.rs`</sub>
- **Local prompts that were cut.** Prompts were longer than the 4,096 tokens of the context and were cut without a word. Languages got mixed, the head of documents was made up, and a model without thinking refused the request.<br><sub>December 14, 2026 · `2ad9297` · `test_local_scaffold_and_prompts.py`, `test_agents.py`, `test_api.py`</sub>

## Publishing, saved documents and downloads

Addresses, files and the archive.

- **Visual Media Could Not Be Deleted.** Uploaded profile photos and signatures could only be replaced, not removed from the app or Cloudinary. Each media card now has a confirmed **Delete** action that removes the cloud file first, clears the stored profile photo link when needed, and removes this computer's copy.<br><sub>January 1, 2027 · `test_media_manager.py`, `test_safe_to_stop.py`, `MediaManagerView.test.tsx`, `accessibility.test.tsx`, layout view `deleteMedia`, MED-5</sub>
- **An Enlarged Document Could Not Be Read.** A page was drawn once in a fixed size and then shrunk to the height of the window, so its letters were small and blurred. It opens as wide as the window allows, can be zoomed, and is drawn exactly as large as it is shown.<br><sub>December 29, 2026 · `40ff184` · `DocumentLightbox.test.tsx`, `test_profile_crud.py`, PUB-6, PUB-12</sub>
- **"Nothing to Download" While Offline.** **Sync from Cloud** said that the cloud was empty when it could not be reached.<br><sub>December 27, 2026 · `67193c1` · `test_media_manager.py`, MED-4</sub>
- **A Website Update That Never Started.** When GitHub refused the update of the website, only the log said so.<br><sub>December 25, 2026 · `6acdb16` · `test_github_deploy.py`, `test_api.py`, `WorkspaceBanners.test.tsx`, `CareerDatabaseView.test.tsx`, PUB-4, PUB-9</sub>
- **Documents by Application Status.** A saved document did not say what became of it.<br><sub>December 24, 2026 · `62c23a2` · `test_applications.py`, `ArchivedDocumentsView.test.tsx`</sub>
- **Five Types of Documents.** Letters were stored as resumes, and old names of types stayed. There are five types.<br><sub>December 24, 2026 · `dde049f` · `test_document_types.py`</sub>
- **"Open PDF" Opens the Published Copy.** **Open PDF** opened a local address, and 49 of 74 records named a wrong folder. Every possible address is tried, the published one first.<br><sub>December 23, 2026 · `a7bb677` · `test_archive_open.py`, `test_cloudinary.py`</sub>
- **Saved Documents Show the Local Day.** The list showed the day in UTC.<br><sub>December 23, 2026 · `792a5d3` · `localTime.test.ts`</sub>
- **Dates of the Computer's Time Zone.** A letter of December 23 had December 22 in its name. Dates follow the time zone of the computer.<br><sub>December 23, 2026 · `c4d0e92` · `test_local_time.py`, `localTime.test.ts`</sub>
- **Public Resume Links.** Each publish gave the public resume a new address, so old links led nowhere. The address is fixed for each language.<br><sub>December 22, 2026 · `3e94d80` · `test_cloudinary.py`, `test_db_client.py`, `test_end_to_end_system.py`, `test_agents.py`</sub>
- **Saved Documents From the Studio.** After saving, the notice led to the PDFs online instead of **Saved Documents**.<br><sub>December 22, 2026 · `b4e4757` · `App.test.tsx`, `listOf.test.ts`</sub>
- **Saving files in one way.** An exported file replaced one with the same name, and "Saved" was said while the browser was still loading.<br><sub>December 21, 2026 · `23e5765` · `test_local_export.py`, `ArchivedDocumentsView.test.tsx`, `App.test.tsx`, `test_media_manager.py`</sub>
- **Downloads.** Documents and media could be opened, but not downloaded.<br><sub>December 20, 2026 · `9ff9efa` · `test_local_downloads.py`, `test_profile_crud.py`, `test_media_manager.py`, `ArchivedDocumentsView.test.tsx`, `MediaManagerView.test.tsx`, `localExport.test.ts`</sub>
- **Visual Media Manager.** The size and date online are shown, with search, filters and pages, instead of details of the local copy.<br><sub>December 20, 2026 · `d7080c0` · `MediaManagerView.test.tsx`, `test_media_manager.py`</sub>
- **Enlarged View.** A click on a document opened its link. It is enlarged in the app, page by page.<br><sub>December 20, 2026 · `d7080c0` · `Lightbox.test.tsx`, `ArchivedDocumentsView.test.tsx`, `test_profile_crud.py`</sub>
- **Archive Scale.** The list loaded the LaTeX of every document, at most 120 of them, and drew them all at once. It has pages now.<br><sub>December 17, 2026 · `7d4d2ef`, `2bce565` · `test_profile_crud.py`, `pagination.test.ts`, `ArchivedDocumentsView.test.tsx`</sub>
- **Visual Media Sizes.** The size shown was that of the copy on the computer, in the wrong unit, instead of the one online.<br><sub>December 17, 2026 · `6770330` · `byteSize.test.ts`, `MediaManagerView.test.tsx`, `test_media_manager.py`</sub>
- **No copy in a folder.** A PDF could not be saved to a folder, neither one nor all of them.<br><sub>December 13, 2026 · `6057d8e` · `test_local_export.py`, `lib.rs`, `localExport.test.ts`, `App.test.tsx`</sub>
- **Saved twice.** Saving a document and then all documents stored it twice, and the message did not say what was saved.<br><sub>December 13, 2026 · `840f838`, `0329cbc` · `test_db_client.py`, `App.test.tsx`</sub>
- **One baseline CV per language.** The baseline CVs were stored several times, under old names or as pictures. One record per language is left.<br><sub>December 13, 2026 · `840f838` · `test_db_client.py`, `test_cloudinary.py`, `test_api.py`</sub>

## Career Database

Entries, their form and their checks.

- **Blank Website, LinkedIn and GitHub Links Stored as Empty Strings.** Clearing or omitting the website, LinkedIn or GitHub link in Profile Core wrote empty strings instead of omitting the keys like Phone. All three are now optional fields omitted when blank.<br><sub>January 1, 2027 · `test_contact_checks.py`, `test_profile_crud.py`, `test_database_update_records.py`, `ProfileCoreEditor.test.tsx`, `baselineImpact.test.ts`, `savedChanges.test.tsx`</sub>
- **A Switch That Changes Nothing.** The website switch of an interest looked as if it did something.<br><sub>December 27, 2026 · `82d4aeb`, `b208bdb` · `SectionModalForms.test.tsx`, `SectionItemCard.test.tsx`, `MultimodalIntakeView.test.tsx`, `accessibility.test.tsx`, layout views `interestWebsite` and `interestCard`, SEC-21</sub>
- **Words Stuck Together.** A space after a bold word was dropped. No stored text was damaged.<br><sub>December 25, 2026 · `6d4085a` · `RichTextEditor.test.tsx`, SEC-2</sub>
- **Cards That Agree With the Resume.** A card did not say that an achievement is only a participation when the app had decided it.<br><sub>December 24, 2026 · `495faff` · `entryChoices.test.ts`, `sectionBrowse.test.ts`, `CareerDatabaseView.test.tsx`, `test_shared_selection.py`</sub>
- **Entries With a Name, Drafts Without Guesses.** Entries were saved without a name, forms chose a level by themselves, and drafts made up months and titles.<br><sub>December 24, 2026 · `f261b40` · `test_entry_checks.py`, `test_career_intake.py`, `SectionItemModal.test.tsx`, `MultimodalIntakeView.test.tsx`, layout view `entryRequired`</sub>
- **Whole Numbers in Range.** Numbers could be negative, huge or decimal, or were changed without a word.<br><sub>December 24, 2026 · `4db420d` · `test_entry_checks.py`, `WholeNumberField.test.tsx`, `SectionItemModal.test.tsx`</sub>
- **Countries From One List.** "UK" and "United Kingdom" were two countries.<br><sub>December 24, 2026 · `6bcba3b` · `test_countries.py`, `countries.test.ts`, `CountrySelect.test.tsx`, layout view `entryCountry`</sub>
- **Dates From a Calendar.** A date was any text, and an end could be before its start.<br><sub>December 24, 2026 · `1fc2936` · `test_entry_checks.py`, `entryChecks.test.ts`, `MonthField.test.tsx`, layout views `entryErrors`, `monthCalendar`</sub>
- **The Country of a Pasted Number.** A pasted `+55` chose the country and also stayed in the number.<br><sub>December 24, 2026 · `26ae602` · `phoneNumbers.test.ts`, `ProfileCoreEditor.test.tsx`</sub>
- **A GitHub Name Is No Address.** Typing only `github` wrote the address of somebody else.<br><sub>December 24, 2026 · `fe2a7ae` · `contact_examples.json`, `ProfileCoreEditor.test.tsx`</sub>
- **A Phone Number by Its Country.** A phone number without its country code reached every document.<br><sub>December 24, 2026 · `5cfd2d6` · `phoneNumbers.test.ts`, `ProfileCoreEditor.test.tsx`, `SelectMenu.test.tsx`, layout view `phoneCountry`</sub>
- **Addresses and Links Are Checked.** Any text was taken for an e-mail address or a link. Both are checked, and stored in one form.<br><sub>December 24, 2026 · `9b8e5c2` · `test_contact_checks.py`, `contactChecks.test.ts`, `ProfileCoreEditor.test.tsx`, `SectionItemModal.test.tsx`, layout view `coreErrors`</sub>
- **Saved Changes Notice.** 34 changed skills gave 34 lines. Changes of one kind are said once, with their count.<br><sub>December 22, 2026 · `4cf64c6` · `savedChanges.test.tsx`</sub>
- **Next Steps After Changes.** The notice after saving repeated itself, said nothing about LinkedIn or GitHub, and did not appear after a deletion.<br><sub>December 20, 2026 · `4fef6f7` · `savedChanges.test.tsx`, `CareerDatabaseView.test.tsx`, `MultimodalIntakeView.test.tsx`, `baselineImpact.test.ts`</sub>
- **Last Database Section.** Coming back opened the section that the Career Intake had linked to.<br><sub>December 20, 2026 · `61b9d61` · `App.test.tsx`</sub>
- **User Settings Plan.** The languages were fixed. The first plan for a view with settings was written, which is on the [roadmap](roadmap.md#next-settings-and-the-first-start).<br><sub>December 17, 2026 · `f71e2f6` · none, a plan</sub>
- **Duplicate Entries.** The same entry could be added again. Names and links are compared first.<br><sub>December 17, 2026 · `de9366b` · `test_entry_similarity.py`, `similarEntries.test.ts`, `DuplicateEntryDialog.test.tsx`</sub>
- **Website Project Cap.** Any number of projects could be shown on the website. The one too many asks which one to hide.<br><sub>December 17, 2026 · `c6a55dc` · `test_website_slots.py`, `websiteSlots.test.ts`</sub>
- **Bullet Editors & Website Panel.** Bullets had no hint about bold and italics, and one website field was outside the website part.<br><sub>December 17, 2026 · `0957698` · `SectionModalForms.test.tsx`, `CareerDatabaseView.test.tsx`</sub>
- **Translation References.** While translating, the text in the main language was not shown.<br><sub>December 17, 2026 · `c1744ed` · `translationReference.test.ts`, `LocalizedFields.test.tsx`</sub>
- **Editing in the Career Database.** Formatted editors, a locked Profile Core, words instead of codes, skills that are added inside entries, levels for languages, icons, and pictures of saved documents.<br><sub>December 15, 2026 · `a19258d`, `12481ce`, `e18dcd7`, `a00d628` · `careerRichText.test.ts`, `RichTextEditor.test.tsx`, `CareerDatabaseView.test.tsx`, `ArchivedDocumentsView.test.tsx`, `test_profile_crud.py`, `client.test.ts`, `App.test.tsx`</sub>
- **The first Career Database.** The first version: every section can be read and changed, saved documents are listed, and the website can be updated.<br><sub>December 15, 2026 · `5912914`, `a2c443c`, `486f9fd` · `test_profile_crud.py`, `CareerDatabaseView.test.tsx`, `client.test.ts`, `App.test.tsx`</sub>

## Career Intake and attachments

Drafts, files and pasted pictures.

- **Ordinary Drafts Looked Like Deletions.** A draft card in Career Intake had a reddish border, almost like a deletion, and **Suggested** had a color although it only informs. Drafts now have an orange edge and say **To review**, **Suggested** is neutral, and only a deletion has a red edge.<br><sub>December 31, 2026 · `edb4bd7` · `MultimodalIntakeView.test.tsx`, `AttachmentChips.test.tsx`, layout views `drafts`, `draftDelete`, `intakeFiles`, `intakeFailedFiles`, INT-4, INT-9</sub>
- **A Long File Was Cut Without a Word.** A long file was cut, and nothing said so.<br><sub>December 28, 2026 · `6e98cac` · `test_attached_files.py`, `test_career_intake.py`, `jobContextAttachments.test.ts`, `AttachmentChips.test.tsx`, layout view `longFile`, INT-19, APP-21</sub>
- **Long Notes Were Cut Without a Word.** Long notes were cut at 18,000 characters. Gemini gets 60,000, and the reply says when that was not enough.<br><sub>December 27, 2026 · `7e10cec` · `test_career_intake.py`</sub>
- **A Missing Education Type.** A draft without an education type was refused, but the message did not say which field was wrong.<br><sub>December 24, 2026 · `d364fd1` · `SectionItemModal.test.tsx`</sub>
- **No Made-Up Links.** A made-up link was kept, and a wrong one made the whole paid draft fail.<br><sub>December 24, 2026 · `a09b29d` · `test_contact_checks.py`, `test_career_intake.py`, `MultimodalIntakeView.test.tsx`, layout view `drafts`</sub>
- **Commit All.** Several entries had to be saved one by one. Saving all of them stops at a question or an error.<br><sub>December 20, 2026 · `de21585` · `MultimodalIntakeView.test.tsx`</sub>
- **Intake Entry Limit.** With more than four sections, only the first four were drafted.<br><sub>December 20, 2026 · `d6a2913` · `test_intake_changes.py`</sub>
- **Intake Reviews.** The question whether sections are up to date got no answer. The model sees a digest of the whole profile now, and always replies.<br><sub>December 20, 2026 · `d6a2913` · `test_intake_changes.py`, `MultimodalIntakeView.test.tsx`</sub>
- **Intake Initiative.** Awards and facts that change the tagline were not drafted. They are now, marked **Suggested**.<br><sub>December 20, 2026 · `d6a2913` · `test_intake_changes.py`, `MultimodalIntakeView.test.tsx`</sub>
- **Attachment Preview.** An attached picture could not be looked at.<br><sub>December 20, 2026 · `f73b9b6` · `AttachmentChips.test.tsx`</sub>
- **Drag-and-Drop.** On Linux, dropped files were shown but not attached, because the web engine does not hand them over.<br><sub>December 20, 2026 · `dc5636d` · `FileDropLayer.test.tsx`, `test_tauri_config.py`</sub>
- **Tagline & About.** The tagline and the About text could not be rewritten.<br><sub>December 17, 2026 · `832db3f` · `test_career_intake.py`, `MultimodalIntakeView.test.tsx`</sub>
- **Intake Updates & Deletes.** Notes could not change or remove an entry.<br><sub>December 17, 2026 · `3600516` · `test_intake_changes.py`, `MultimodalIntakeView.test.tsx`</sub>
- **STAR Scope.** The STAR structure was asked for everywhere. It is optional for achievements, the tagline and About.<br><sub>December 17, 2026 · `14cc618` · `test_career_intake.py`</sub>
- **Multi-Section Intake.** A draft had one section. It can have several, or find them itself.<br><sub>December 17, 2026 · `7c46f17` · `test_career_intake.py`, `MultimodalIntakeView.test.tsx`</sub>
- **Attachment Speed.** Files were read when they were attached, which was slow. They are read when they are needed.<br><sub>December 17, 2026 · `6f443b4` · `useAttachmentList.test.ts`, `jobContextAttachments.test.ts`, `App.test.tsx`</sub>
- **Paste.** `Ctrl+V` pasted the path of a copied file, or nothing.<br><sub>December 17, 2026 · `b28d984` · `localAttachments.test.ts`, `MultimodalIntakeView.test.tsx`</sub>
- **File Drops.** Dropping a file made the whole window open it.<br><sub>December 17, 2026 · `8d92fd9` · `FileDropLayer.test.tsx`, `MultimodalIntakeView.test.tsx`</sub>
- **STAR Drafting.** Bullets had no structure and no results. They follow STAR, numbers are never made up, and missing results are asked for.<br><sub>December 17, 2026 · `6781ad8` · `test_career_intake.py`, `starFollowUps.test.ts`, `MultimodalIntakeView.test.tsx`</sub>
- **Intake Review Editor.** Drafts were reviewed in one text field with raw asterisks. They open in the form of the Career Database now.<br><sub>December 17, 2026 · `5d7fb50`, `269110a` · `providerLabel.test.ts`, `MultimodalIntakeView.test.tsx`</sub>
- **Attachment Previews & Queue.** Nothing showed that a file was being read. Attachments are chips with a state, and are read one after the other.<br><sub>December 17, 2026 · `c14e2e9`, `ebe704d` · `AttachmentChips.test.tsx`, `useContextImportQueue.test.ts`, `MultimodalIntakeView.test.tsx`, `StudioComponents.test.tsx`, `App.test.tsx`</sub>
- **Attachments on Every Desktop.** Files could not be pasted or dropped, and the Linux file dialog hid Markdown files. Only known kinds up to 10 MB are read.<br><sub>December 17, 2026 · `a4dcb09`, `afea723` · `localAttachments.test.ts`, `lib.rs` tests, `test_networking_context.py`, `MultimodalIntakeView.test.tsx`, `StudioComponents.test.tsx`</sub>
- **Intake Draft Persistence.** Notes and attachments were lost when another view was opened.<br><sub>December 17, 2026 · `fa7f95c` · `App.test.tsx`</sub>

## Applications and the match

Stages, postings and what belongs to them.

- **Empty Original Text Fields Stored on Applications.** Saving application details wrote empty strings for `companyResearchOriginal` and `notesOriginal` even when nothing had been translated. Both keys are now omitted when empty and unset if cleared.<br><sub>January 1, 2027 · `test_applications.py`, `test_database_update_records.py`</sub>
- **"Only You Can Tell" Was Blue.** In the reasons of a match, lines that only the person can judge used the blue tone reserved for work that is under way. They are neutral now, with their icon and label.<br><sub>December 31, 2026 · `MatchPart.test.tsx`</sub>
- **Records in Older Forms.** Records kept the form of the version that stored them. A script converts them all.<br><sub>December 27, 2026 · `34e5345`, `73b109b` · `test_database_update.py`, `test_database_update_records.py`, `test_database_update_pages.py`, `test_database_update_files.py`</sub>
- **A Typo Made the Form Out of Date.** A corrected typo made the form out of date for good.<br><sub>December 27, 2026 · `68bf1ae` · `test_outdated_form.py`, `PostingPart.test.tsx`, layout view `applicationFormFits`, TRK-35</sub>
- **An Outdated Form Could Only Be Emptied.** An old form could only be emptied. It can be written again, and a stopped check asks no model any more.<br><sub>December 27, 2026 · `0578528` · `test_outdated_form.py`, `MatchPart.test.tsx`, `ApplicationsView.test.tsx`, TRK-36</sub>
- **A Standard Form About an Older Text.** After the text of a posting was changed, its form and match stayed as if nothing had happened.<br><sub>December 27, 2026 · `aeb88f6` · `test_outdated_form.py`, `PostingPart.test.tsx`, TRK-35</sub>
- **How Well a Position Matches.** Nothing said how well a position fits. A model compares line by line, and Python checks and counts.<br><sub>December 27, 2026 · `9553615`, `7674482`, `881db46` · `test_match_score.py`, `test_named_tools.py`, `test_application_match.py`, `MatchPart.test.tsx`, axe tests, layout views `applicationMatch` and `applicationMatchAgain`, TRK-29 to TRK-33</sub>
- **A Second Application for One Position.** A corrected job title between two saves made a second application.<br><sub>December 26, 2026 · `af1f7b3`, `185b29b` · `test_applications.py`, `applicationFlow.test.tsx`, `studioRun.test.ts`, TRK-20</sub>
- **A Status Stored Twice.** The status was stored next to its history. It is read from there, and how a position was found moved to the application.<br><sub>December 26, 2026 · `96268e3`, `a07ae99`, `368fec3` · `test_applications.py`, `test_older_applications.py`, `ApplicationsView.test.tsx`, TRK-19</sub>
- **Stages in Another Order.** Only one order of stages was known. They can come in any order, and before any document.<br><sub>December 26, 2026 · `16bfa74`, `7816948`, `7b93202`, `9883ba1`, `c5cc0ac`, `98301df` · `test_application_stages.py`, `test_safe_to_stop.py`, `stageTrack.test.ts`, `applicationStatus.test.ts`, `StageOrderDialog.test.tsx`, TRK-21 to TRK-28</sub>
- **A List That Looked Complete.** The list of resumes showed one until the others had arrived, without saying so.<br><sub>December 24, 2026 · `c5e6aae` · `ApplicationsView.test.tsx`</sub>
- **Resumes Told Apart by Language.** The Master CV was listed three times without its language.<br><sub>December 24, 2026 · `345204e` · `ApplicationsView.test.tsx`</sub>
- **Missing Cases.** Some situations had no word, such as a canceled position or an offer under discussion.<br><sub>December 24, 2026 · `345204e` · `test_applications.py`, `applicationStatus.test.ts`</sub>
- **A History That Can Be Corrected.** Only the last step could be taken back.<br><sub>December 24, 2026 · `345204e` · `test_applications.py`, `applicationStatus.test.ts`, `ApplicationsView.test.tsx`, layout view `applicationHistory`</sub>
- **Applications in English.** Postings were kept in many languages and forms. They have one form in English, next to the original.<br><sub>December 24, 2026 · `345204e` · `test_english_texts.py`, `test_applications.py`, `ApplicationsView.test.tsx`, `applicationFlow.test.tsx`</sub>
- **Following an Application.** There was no view for applications.<br><sub>December 24, 2026 · `3255054` · `ApplicationsView.test.tsx`, `applicationFlow.test.tsx`, `applicationStatus.test.ts`, `DayField.test.tsx`, axe tests, layout views</sub>
- **What Happened After Saving.** Nothing recorded what a document was written for. Saving one creates or completes its application.<br><sub>December 24, 2026 · `2dbc167` · `test_applications.py`, `test_safe_to_stop.py`</sub>

## Links and job sites

Which pages and lists are read, and how.

- **Split-Pane Pasted Pages Dropped Lists or Corrupted the Selected Job.** When pasting a full split-pane search page (a list beside one open job, as on Indeed or LinkedIn), an embedded `JobPosting` or long description for the open job hid the list behind it, and a link inside the detail pane overrode the selected job's card with apply buttons and headings. Pasted search pages now keep the list, prefer cards inside the shared list container over an isolated detail pane, and attach structured open-job text only to the matching card.<br><sub>January 1, 2027 · `test_copied_page.py`, `test_page_content.py`</sub>
- **Quoted or Repeated Job Titles and Inconsistent Locations.** Some job titles kept surrounding quotation marks (`"..."`, `« ... »`), repeated the team name after a comma or dash, or carried glued list metadata after `H/F`. Locations varied wildly across sites (all-caps cities with no space after a comma, ISO-3 country codes, duplicate countries, and mixed `;`, `/`, or `,` separators). Titles now strip outer quotes and redundant repeated parts, and locations are formatted uniformly as `City, Country` joined by ` · ` (with natural script formatting and bidirectional isolation for Arabic, Chinese, Japanese, and Korean).<br><sub>January 1, 2027 · `test_job_titles.py`, `test_shown_places.py`, `JobPlaces.test.tsx`</sub>
- **Unseen Jobs Shown as Closed Right Away.** When a look found a brand-new job whose own page answered 404 or 410, it stayed in **Closed** although nobody had ever seen it. Such a job is now removed instead, while jobs that were already seen, saved or added to Applications stay and are marked closed.<br><sub>December 31, 2026 · `test_digest_look.py`, `test_found_jobs.py`</sub>
- **Missing Region Left Unmentioned Without a Country.** When a region was chosen, a job that named no country noted only that the country was not stated. It now names both the country and the region, once only.<br><sub>December 31, 2026 · `test_job_wishes.py`, `jobTexts.test.ts`, DIG-15</sub>
- **One Company Under Many Names.** The filter **Company** had an entry for every spelling, branch and region ("Veolia Eau", "VEOLIA ENVIRONNEMENT"), and names came in capitals, with "- CDD/Stage/Alternance" or an apostrophe at the end. A list with a count in the place of the name made a company called "121 offres". Names are tidied and grouped, and what is no name is not taken for one.<br><sub>December 31, 2026 · `test_company_names.py`, `test_job_harvest.py`, `test_digest_routes.py`</sub>
- **Titles Full of What Stands Next to Them.** Titles repeated the kind of job, the place, the company, "H/F" and the level of study. The card has the title without them, and the details have it as it was published.<br><sub>December 31, 2026 · `test_job_titles.py`, `test_digest_routes.py`</sub>
- **A Date in the Place of a Town.** A card that names no town, but when the job begins, had "Début octobre 2026" as its place. "Le-Plessis-Robinson" with its extra hyphen was no known place.<br><sub>December 31, 2026 · `test_job_harvest.py`, `test_places.py`</sub>
- **Nothing New Before the First Look.** Jobs of a copied page were never counted as **New** as long as no look had been done.<br><sub>December 31, 2026 · `b3a58b8` · `test_digest_routes.py`</sub>
- **Ivory Coast Behind an Apostrophe.** "Côte d'Ivoire" was found with the curved apostrophe of a book, and not with the one of a keyboard. "new-zealand", as addresses of pages write it, was no country either.<br><sub>December 31, 2026 · `test_places.py`</sub>
- **Data Behind a Long Text.** Some pages hand their data over in rows. The row after a long text was never found, and a page with thousands of small rows was given up before its list of jobs came.<br><sub>December 31, 2026 · `1b83d65` · `test_job_data.py`</sub>
- **A List That Ends at 100 Jobs.** A feed of Teamtailor holds at most 100 jobs and does not say that there are more, so the lists of large employers were cut off and counted as whole. They are read in parts.<br><sub>December 31, 2026 · `test_job_boards.py`</sub>
- **"No Connection" With a Connection.** A look that ran out of time before it reached a site said that the computer was offline. It says so only when no site at all could be reached.<br><sub>December 31, 2026 · `test_digest_look.py`</sub>
- **A Few Slow Sites Held Up Every Look.** SpaceX's list of more than 3,600 jobs was read page by page, and one job site took most of the time. Every site is read in a lane of its own next to the others, long lists are asked for only what somebody looks for, and the texts of jobs have a time limit.<br><sub>December 31, 2026 · `test_site_lanes.py`, `test_digest_look.py`, `test_job_harvest.py`</sub>
- **Jobs in the Wrong Country.** "Newport, CA" was read as a town in the United Kingdom, "Leadville, CO" as Colombia, "Nederland" as a town in Texas, "APAC" as a region of Uganda and the department "IT" as Italy, while "Österreich", 東京都 and Москва said nothing. So the Job Digest left jobs out, or showed them for a country they are not in. In the lists of 7,700 employers, some 1,700 of 18,900 places are read in another way now, and half as many say nothing.<br><sub>December 31, 2026 · `test_places.py`</sub>
- **Lists Read Only in Part.** The lists of Teamtailor, Recruitee, Personio, Breezy, Gupy, JOIN, Talentio and Beisen were read from their pages, which show the first jobs only or none, and Lever and Workable without the texts. Each now has its own reader, and a list that ends early says so and closes no job.<br><sub>December 31, 2026 · `33428eb` · `test_job_boards.py`, `test_job_harvest.py`, DIG-1</sub>
- **Quantitative Finance for Everybody.** Without a choice, the Job Digest looked for the work of the first person who used it. It asks now, and a look for nothing is refused.<br><sub>December 31, 2026 · `4be0cce` · `test_digest_api.py`, DIG-8</sub>
- **Buttons Instead of the Titles of Jobs.** A button that repeats the title for people who hear the page ("Voir l'offre : Data Engineer") is longer than the title, so it was taken for it. Buttons to keep a job or to prepare an application count as buttons now, too.<br><sub>December 29, 2026 · `abd3bd4` · `test_page_content.py`, APP-28</sub>
- **A Welcome Page Instead of the Jobs.** Jobs behind "See all openings" were not read.<br><sub>December 29, 2026 · `35be0e5`, `3b14520` · `test_page_content.py`, `test_job_systems.py`, APP-27</sub>
- **Workable's Own Job Search.** Workable's own search was said to need a browser.<br><sub>December 29, 2026 · `6644431` · `test_job_systems.py`, `test_job_data.py`, APP-26</sub>
- **Jobs Behind a Page That Leads Away.** Jobs were lost when the page at Greenhouse led to the employer's own site.<br><sub>December 29, 2026 · `98a6b09` · `test_job_systems.py`, APP-25</sub>
- **A Page That Is No Posting.** A page about a company was used as a posting without a word.<br><sub>December 29, 2026 · `f47a424`, `5938b53` · `test_posting_signs.py`, `test_page_content.py`, `PostingTextField.test.tsx`, APP-23</sub>
- **The Wrong Reason.** A missing company was "no longer there", and an empty list "only for a browser".<br><sub>December 28, 2026 · `8670d32`, `7f944ee` · `test_page_reader.py`, `test_page_content.py`, APP-15</sub>
- **Careers Pages Without Their Jobs.** A page that leaves its jobs to a job system gave only a text about the company.<br><sub>December 28, 2026 · `d028357`, `dd64157` · `test_job_systems.py`, `PastedLinks.test.tsx`, APP-24</sub>
- **Job Systems That Show Nothing.** The pages of seven job systems were only for a browser. The systems are asked themselves.<br><sub>December 28, 2026 · `b45df4b` · `test_job_systems.py`, `test_site_rules.py`, APP-22</sub>
- **Small Employers and Short Titles.** A list with one or two jobs was refused, and a job had the name of its department as its title.<br><sub>December 28, 2026 · `2e50f94` · `test_page_content.py`</sub>
- **Jobs Hidden in the Data of a Page.** Jobs in hidden elements, attributes and packed data were not found.<br><sub>December 28, 2026 · `0416aa8` · `test_job_data.py`, `test_page_content.py`</sub>
- **"All Read" After the First Page.** A list ended at "Next", at a button for more, or before a short last page.<br><sub>December 28, 2026 · `a686f56`, `36f9e64` · `test_page_content.py`, `test_page_reader.py`, APP-19</sub>
- **A List That Was No List.** A list was not recognized when the number of a job is in the middle of its address, and categories were taken for jobs.<br><sub>December 28, 2026 · `1c3be0f` · `test_page_content.py`, APP-19</sub>
- **A List of Jobs Read as One Text.** A list was read as one text, up to its first page and with the names of its filters.<br><sub>December 28, 2026 · `761dc95` · `test_page_content.py`, `test_page_reader.py`, `test_links.py`, `pastedLinks.test.tsx`, APP-19, APP-20, NET-5</sub>
- **The List Instead of the Job.** The address of a selected job at LinkedIn was read as the list around it.<br><sub>December 28, 2026 · `7cc7fd7` · `test_page_reader.py`, `PastedLinks.test.tsx`, APP-18</sub>
- **Handouts Opened Links by Themselves.** A handout opened up to five links without being asked, and used little of each.<br><sub>December 27, 2026 · `7e0fde7` · `test_links.py`, NET-2, NET-4</sub>
- **Pasted Links Were Not Opened.** A link stayed plain text. **Read This Link** reads its page.<br><sub>December 27, 2026 · `1c7c29a`, `7e10cec`, `22a26eb`, `ca1055b` · `test_page_reader.py`, `test_links.py`, `pastedLinks.test.tsx`, `PastedLinks.test.tsx`, `PostingTextField.test.tsx`, INT-17, INT-18, APP-14 to APP-17, TRK-37</sub>

## GitHub and LinkedIn

The profile README, repositories and texts to copy.

- **A Choice That Replaced the Text.** Another language or section replaced edits of the README without asking.<br><sub>December 25, 2026 · `f6d3778` · `GitHubSyncView.test.tsx`, GIT-8</sub>
- **Blank Lines in LinkedIn.** LinkedIn drops the empty lines of plain text. Texts are copied with formatting, too.<br><sub>December 23, 2026 · `5fa9586` · `linkedinStyle.test.ts`, `LinkedInExportView.test.tsx`</sub>
- **LinkedIn Texts in Every Language at Once.** Each language was written by its own call, and could tell other facts.<br><sub>December 23, 2026 · `cf68e7e` · `test_linkedin_drafts.py`, `linkedinDrafts.test.ts`, `LinkedInExportView.test.tsx`</sub>
- **A Degree in Progress in Every Language.** French and Portuguese texts named a degree in progress as if it were finished.<br><sub>December 23, 2026 · `4e02ee0` · `currentStudies.test.ts`, `githubReadme.test.ts`</sub>
- **LinkedIn Texts Are Translations.** Texts were shortened one language at a time, so French lost a project that English kept. The longest language decides for all.<br><sub>December 23, 2026 · `a73aaf2` · `linkedinStyle.test.ts`</sub>
- **Linked Scrolling.** Two versions side by side scrolled apart.<br><sub>December 21, 2026 · `88a9666` · `useSyncedScroll.test.tsx`, `GitHubSyncView.test.tsx`</sub>
- **Badges of Merged Skills.** A skill that names several tools got one badge or none.<br><sub>December 21, 2026 · `739a036` · `techBadges.test.ts`</sub>
- **LinkedIn Filters.** Filters that do not fit a section stayed, so Skills showed 0 of 42 blocks.<br><sub>December 21, 2026 · `91387fd` · `linkedinBrowse.test.ts`, `LinkedInExportView.test.tsx`</sub>
- **README Versions.** The suggested README and the one on GitHub could not be compared.<br><sub>December 21, 2026 · `ef0525c` · `GitHubSyncView.test.tsx`</sub>
- **README Preview.** The README could only be read as Markdown. A cleaned preview shows it, and badges load on request.<br><sub>December 20, 2026 · `283f43b` · `readmePreview.test.ts`, `GitHubSyncView.test.tsx`, `test_tauri_config.py`</sub>
- **LinkedIn Post Copy.** A copied post keeps its bold and italics (tried by the owner), so the option of special letters, which screen readers read badly, was removed.<br><sub>December 20, 2026 · `e4aa2d7` · `LinkedInExportView.test.tsx`</sub>
- **LinkedIn Sections.** Pills for the sections repeated the filter of the list.<br><sub>December 20, 2026 · `5112e88` · `LinkedInExportView.test.tsx`</sub>
- **LinkedIn Drafts & Posts.** Posts were one plain text per language. They have one block per language, links once, and numbers without a source are marked.<br><sub>December 20, 2026 · `1a02064` · `test_linkedin_drafts.py`, `test_fact_checks.py`, `linkedinDrafts.test.ts`, `linkedinPosts.test.ts`, `LinkedInExportView.test.tsx`</sub>
- **LinkedIn Style & Browsing.** Texts repeated each other, and skills were hidden in them. They follow the style of the owner, with skills to copy one by one.<br><sub>December 20, 2026 · `2f28972` · `linkedinStyle.test.ts`, `linkedinExport.test.ts`, `linkedinBrowse.test.ts`, `linkedinMedia.test.ts`, `LinkedInExportView.test.tsx`</sub>
- **Repository Details.** Descriptions of repositories copied the career entry. They are about the product now, and applied one by one. A renamed repository keeps its project.<br><sub>December 20, 2026 · `086298f` · `test_repository_suggestions.py`, `test_github_profile.py`, `repositoryDetails.test.ts`, `GitHubSyncView.test.tsx`</sub>
- **GitHub Profile README.** The README was a plain list. It has a greeting, badges, projects and a closing line, and a second degree only when the profile names it.<br><sub>December 20, 2026 · `222b19f` · `githubReadme.test.ts`, `techBadges.test.ts`, `GitHubSyncView.test.tsx`</sub>
- **LinkedIn texts to copy.** There was no help for LinkedIn. Texts are copied, compared with its limits, and marked when they change.<br><sub>December 17, 2026 · `699dc7b` · `linkedinExport.test.ts`, `wordDiff.test.ts`, `LinkedInExportView.test.tsx`</sub>
- **GitHub Export.** There was no way to publish a profile README. Only the marked part is replaced, after a confirmation.<br><sub>December 17, 2026 · `2d72248` · `test_github_profile.py`, `githubReadme.test.ts`, `GitHubSyncView.test.tsx`</sub>
- **GitHub Import.** Repositories had to be described by hand.<br><sub>December 17, 2026 · `dcea036` · `test_github_profile.py`, `GitHubImportDialog.test.tsx`</sub>

## Window, lists and texts

What every view shares.

- **Programmatic Resizes Ignored Minimum Window Size on Windows.** On Windows, `tao` handled `WM_WINDOWPOSCHANGING` without calling `DefWindowProcW`, so `SetWindowPos` could shrink the window below `480 × 480` (down to `0 × 0` client area, freezing WebView2's reported viewport in NAV-5). A Windows window subclass now passes resizing messages to `DefWindowProcW` so `WM_GETMINMAXINFO` enforces the minimum size.<br><sub>January 1, 2027 · `window_size.rs`, NAV-5</sub>
- **Views Scrolled Past the Bottom of the Window.** Hidden screen-reader labels inside scrollable panes (including LinkedIn, Career Database sections, and the Main Menu) were positioned against the outer document instead of their scroll container, letting the whole app window scroll past its bottom edge. The root shell and scrollable containers now contain positioned descendants, outer document overflow is locked, and the layout check verifies page height across every view and window size.<br><sub>January 1, 2027 · `check:layout`</sub>
- **Missing Thousands Separators in Service Counts.** Counts formatted by the service omitted the comma for thousands while the interface included it (`13,600`). Both now format thousands the same way.<br><sub>December 31, 2026 · `test_user_facing_texts.py`, `test_digest_look.py`, `countOf.test.ts`</sub>
- **Dialog Close Button Wrapped Onto Its Own Line.** At a width of 320 pixels, the title block of a dialog left no room for the close button, forcing it onto a line of its own. Title and close button now share the first line, and long titles wrap.<br><sub>December 31, 2026 · `DialogFrame.test.tsx`, `check:layout`</sub>
- **Notices That Only Inform Were Blue.** Notices about kept work, saved files and texts that are not in English used blue, which means that something is under way. They are neutral now, with an icon that stays beside its text.<br><sub>December 31, 2026 · `dbdc356` · `notices.test.tsx`, layout views `restored`, `unsavedForms`, `entryTitle`, `coreRestored`, `applicationNote`</sub>
- **System Diagnostics Showed Raw Codes.** System Diagnostics displayed raw codes such as `DEGRADED` and `UNCONFIGURED`. Each part now says **Ready**, **Needs attention**, **Not working** or **Not set up** in a pill with an icon.<br><sub>December 31, 2026 · `dbdc356` · `StudioComponents.test.tsx`, layout view `diagnostics`, INS-2</sub>
- **A Sentence Squeezed Beside a Button.** In a narrow window, the sentence beside **Commit All to Database** had room for a few letters per line. It takes a line of its own now.<br><sub>December 31, 2026 · `694f08a` · layout views `drafts` and `draftSkills`, in their pictures at 320 px</sub>
- **A Lost Connection to Gemini in Technical Words.** The message named the exception of a library.<br><sub>December 27, 2026 · `a4655f0` · `test_http_errors.py`, ERR-1</sub>
- **Diagnostics in Technical Words.** System Diagnostics showed names of errors and settings.<br><sub>December 27, 2026 · `8c76d9b` · `test_health_probes.py`, `test_github_deploy.py`, INS-2, INS-5</sub>
- **Filters Without Their Order.** 14 lists could be filtered by something that they could not be sorted by.<br><sub>December 27, 2026 · `dff8535` · `browseMenus.test.ts`, SEC-7, PUB-10</sub>
- **Technical Words in an Error.** A message showed the words of a parser.<br><sub>December 27, 2026 · `9553615` · `test_match_score.py`</sub>
- **A Window That Could Be Scrolled Away.** Hidden texts let the whole window scroll.<br><sub>December 27, 2026 · `7674482` · `check:layout`</sub>
- **A Lost Connection in Technical Words.** Without the internet, messages showed names of errors and servers.<br><sub>December 25, 2026 · `a380262` · `test_http_errors.py`, `errorDisplay.test.ts`, ERR-1</sub>
- **One Line of Filters.** Counts stood in different places, and filters broke into two lines.<br><sub>December 25, 2026 · `c06987d` · `BrowseBar.test.tsx`, `check:layout`, PUB-11</sub>
- **An Empty Section Says So.** An empty section said that nothing matched.<br><sub>December 24, 2026 · `522d529` · `CareerDatabaseView.test.tsx`</sub>
- **A Choice Undone by Leaving a Field.** In WebKit, a choice from a list wrote old values back into the field that was left.<br><sub>December 24, 2026 · `345204e` · `ApplicationsView.test.tsx`</sub>
- **Sorting Next to the Title.** The order shared a box with the filters, and Saved Documents had filters of its own.<br><sub>December 24, 2026 · `62c23a2` · `ArchivedDocumentsView.test.tsx`, `CareerDatabaseView.test.tsx`, `MediaManagerView.test.tsx`, layout views `documentFilters`, `achievements`</sub>
- **One Kind of List.** One field had the suggestions of the system, and a model could add a second group with the same name.<br><sub>December 24, 2026 · `b168782` · `SectionItemModal.test.tsx`, `entryChecks.test.ts`, `test_entry_checks.py`, `test_career_intake.py`, axe test, layout view `skillGroupFrench`</sub>
- **Lists in the Language That Is Shown.** Lists kept their English names in French and Portuguese forms.<br><sub>December 24, 2026 · `ac7c392` · `entryChoices.test.ts`, `countries.test.ts`, `CountrySelect.test.tsx`, `SectionItemModal.test.tsx`, `sectionBrowse.test.ts`</sub>
- **Undo in Every Field.** Undo and redo did nothing in plain fields on Linux.<br><sub>December 24, 2026 · `592cfd8` · `fieldHistory.test.tsx`</sub>
- **Studio Document Tabs.** There were two ways to switch documents, and one of them only looked like it.<br><sub>December 22, 2026 · `9660103` · `DocumentSwitcher.test.tsx`, `App.test.tsx`, `accessibility.test.tsx`, layout scene `letter`</sub>
- **Split View Heights.** Beside its PDF, the code made both panes five pages tall.<br><sub>December 22, 2026 · `f30e1a7` · `PdfPreview.test.tsx`, `App.test.tsx`, `check:layout`</sub>
- **Current Page Number.** The number of the open page could not be read in the light theme.<br><sub>December 22, 2026 · `5998aa3` · `PdfPreview.test.tsx`</sub>
- **English Texts.** Texts had "error(s)", words translated literally, places such as "on the left", and two kinds of spelling. All were read against the list in [Contributing](../CONTRIBUTING.md#correct-english).<br><sub>December 21, 2026 · `c0b7a43` · `test_user_facing_texts.py`, `countOf.test.ts`</sub>
- **Window Sizes.** In narrow and short windows, buttons covered each other and results were cut off.<br><sub>December 21, 2026 · `b06fa72` · `CareerDatabaseView.test.tsx`, `PdfPreview.test.tsx`, `test_tauri_config.py`, `check:layout`</sub>
- **Main Menu.** Saved Documents had two buttons, and other views none. There is one way into each part.<br><sub>December 21, 2026 · `fd8c6dc` · `MainMenuHome.test.tsx`, `check:layout`</sub>
- **Wording of the interface.** Messages named databases and addresses, and links did nothing in a browser tab.<br><sub>December 20, 2026 · `283bed0` · `App.test.tsx`, `ProfileCoreEditor.test.tsx`, `StudioComponents.test.tsx`, `PdfPreview.test.tsx`</sub>
- **Formatting After Emojis.** Bold and italics after an emoji landed a few letters off.<br><sub>December 20, 2026 · `04adb5c` · `careerRichText.test.ts`</sub>
- **Plain Setup Messages.** Messages about the setup named settings of the `.env` file. They say what is missing and point to the README.<br><sub>December 20, 2026 · `4cbef64` · `test_user_facing_texts.py`, `errorDisplay.test.ts`, `GitHubSyncView.test.tsx`</sub>
- **Saved Banner.** The button that closes a notice slipped below a long text.<br><sub>December 20, 2026 · `d6a2913` · `MultimodalIntakeView.test.tsx`</sub>
- **Shared Browsing.** Filters, orders and pages worked for one kind of list only. One module serves all of them.<br><sub>December 20, 2026 · `d7080c0` · `sectionBrowse.test.ts`, `MediaManagerView.test.tsx`</sub>
- **External Links.** Plain links did nothing in the desktop window.<br><sub>December 20, 2026 · `01566e5` · `useExternalLinks.test.tsx`</sub>
- **Chat Box Shortcuts.** The chat-like boxes had no undo, and could not be sent with the keyboard.<br><sub>December 17, 2026 · `950c4fc` · `useTextHistory.test.tsx`</sub>
- **Section Browsing.** The nine sections had no filters, no order and no pages.<br><sub>December 17, 2026 · `5afaf12` · `sectionBrowse.test.ts`, `CareerDatabaseView.test.tsx`</sub>
- **Translation Alignment.** Fields side by side were not aligned when only one showed its text in the main language.<br><sub>December 17, 2026 · `c678d7d` · `SectionModalForms.test.tsx`</sub>
- **Dropdowns & Cursors.** The system's own lists looked different everywhere, and labels had the cursor for text.<br><sub>December 17, 2026 · `54a3d01` · `SelectMenu.test.tsx`</sub>
- **Header Centering.** The switch between views was not in the middle.<br><sub>December 17, 2026 · `493a6c4` · `App.test.tsx`</sub>
- **User-Facing Copy.** Subtitles named database fields and folders.<br><sub>December 17, 2026 · `bc20f05` · `ProfileCoreEditor.test.tsx`, `MediaManagerView.test.tsx`, `ArchivedDocumentsView.test.tsx`, `CareerDatabaseView.test.tsx`</sub>
- **Cursors.** The cursor was an arrow while text was selected.<br><sub>December 17, 2026 · `9e8ae9d` · `CareerDatabaseView.test.tsx`, `MultimodalIntakeView.test.tsx`</sub>
- **Page-Cap Wording.** The page limit used the unclear short form "YoE".<br><sub>December 17, 2026 · `7e2acfd` · `ProfileCoreEditor.test.tsx`</sub>
- **Rich Clipboard.** Bold and italics were lost when a text was copied and pasted.<br><sub>December 17, 2026 · `8e71a5d` · `richClipboard.test.ts`, `RichTextEditor.test.tsx`</sub>
- **Undo / Redo.** Undo and redo did nothing in formatted fields.<br><sub>December 17, 2026 · `8a4e8dc` · `editHistory.test.ts`, `RichTextEditor.test.tsx`</sub>
- **Profile Core Layout.** The contents of the cards were not centered, and the address of the photo was shown as raw text.<br><sub>December 17, 2026 · `087813a`, `b7c101d` · `ProfileCoreEditor.test.tsx`, `displayLinks.test.ts`</sub>
- **Errors as raw data.** An error of the cloud was shown as raw data, with nothing to do about it.<br><sub>December 13, 2026 · `99c111f` · `errorDisplay.test.ts`, `App.test.tsx`</sub>
- **Links in the plan.** Links with bold titles showed their `**`, and long addresses were cut off.<br><sub>December 13, 2026 · `3f43e90` · `blueprintMarkdown.test.ts`, `App.test.tsx`</sub>
- **Text that could not be selected.** Headers, states and texts could not be selected, and the cursor did not say what can be clicked.<br><sub>December 13, 2026 · `86d4d00` · `App.test.tsx`</sub>

## Accessibility

Keyboard, contrast and screen readers.

- **Color as the Only Sign.** Only green said that a language had a text, and only red that a skill was linked. Both have a check now, and each state in Career Intake and the Document Studio has an icon.<br><sub>December 31, 2026 · `0687053`, `7d11ebf`, `694f08a` · `SectionModalForms.test.tsx`, `StudioComponents.test.tsx`, `PdfPreview.test.tsx`, SEC-3, EDT-8, INT-9</sub>
- **The Focus Lost After a Deletion.** The button that asked for a deletion disappeared with the answer, and the keyboard went on at the top of the page. A dialog asks now, and gives the focus back to the button, or to the title of the list once the entry is gone.<br><sub>December 31, 2026 · `b7f193b`, `ce6b2a4` · `CareerDatabaseView.test.tsx`, `ArchivedDocumentsView.test.tsx`, SEC-8, PUB-8</sub>
- **A Shortcut Lost Behind a Closed Dialog.** A shortcut pressed right after a dialog closed did nothing.<br><sub>December 25, 2026 · `728df25` · `useDialog.test.tsx`</sub>
- **Labels of Each Drafted Entry.** The labels of a second draft led to the fields of the first.<br><sub>December 24, 2026 · `fc7105a` · `MultimodalIntakeView.test.tsx`</sub>
- **Heading of the Failure Notice.** The notice about a failure skipped a level of headings.<br><sub>December 23, 2026 · `4cf8fef` · `accessibility.test.tsx`</sub>
- **Accessibility: LaTeX Editor.** The LaTeX editor had no spoken name, and its line numbers were too pale.<br><sub>December 21, 2026 · `8c813de` · `StudioComponents.test.tsx`, `PdfPreview.test.tsx`</sub>
- **README Headings.** The README skipped a level of headings, and its badges had underlined gaps.<br><sub>December 21, 2026 · `84beb82` · `githubReadme.test.ts`, `GitHubSyncView.test.tsx`</sub>
- **Accessibility: Real browser.** The spoken name of a button differed from its text, a stray space could switch the shortcuts off, and the title ran under the menu at 200%.<br><sub>December 20, 2026 · `6ee7d51` · `useDialog.test.tsx`</sub>
- **Accessibility: Screen readers.** French and Portuguese texts were read out as English, and messages were not announced.<br><sub>December 20, 2026 · `b761af9` · `accessibility.test.tsx`</sub>
- **Accessibility: Keyboard.** Views could hardly be switched with the keyboard, and tabs ignored the arrow keys. Shortcuts, a skip link and page titles were added.<br><sub>December 20, 2026 · `a28cb53` · `useAppNavigation.test.tsx`, `tabListKeys.test.tsx`</sub>
- **Accessibility: Dialogs.** Five dialogs left the focus on the page behind them, and two open ones reacted to the same key. One hook handles them all, and **Esc** asks before it drops changes.<br><sub>December 20, 2026 · `8c38a0b` · `useDialog.test.tsx`, `SectionItemModal.test.tsx`</sub>
- **Accessibility: Colors.** Text was too pale on dark surfaces (2.2:1), and the focus was hard to see. Both themes have colors of at least 4.5:1, and one focus ring.<br><sub>December 20, 2026 · `d066ad0` · `theme.test.ts`</sub>

## Security and privacy

Who may ask what, and what leaves the computer.

- **The Company Search Got Unmasked Text.** A search for a company got the start of the posting with contact data in it.<br><sub>December 27, 2026 · `11a4c81` · `test_gemini_research.py`, `test_links.py`</sub>
- **A Site Could Change Its Address After the Check.** The name of a site was looked up twice, so it could lead elsewhere after the check. The connection goes to the checked address.<br><sub>December 27, 2026 · `d56087d` · `test_page_reader.py`, `test_app_check_internet.py`</sub>
- **A Strategy Learned From Everybody.** The preview of the strategy read the documents of every person in the database.<br><sub>December 26, 2026 · `d8619b3` · `test_document_corpus.py`</sub>
- **Security: Dependencies.** The MongoDB driver, its DNS library and the list of certificates had known weaknesses, and were updated.<br><sub>December 20, 2026 · `d9f60ab` · `npm audit`, `pip-audit` and `cargo audit` by hand</sub>
- **Privacy Guard.** Nothing kept a key out of this public repository. A test looks through every tracked file.<br><sub>December 20, 2026 · `49a86fd` · `test_repository_privacy.py`</sub>
- **Desktop Window Policy.** The content policy of the window also forbids plug-ins, forms and embedding, and a file with a false extension is not read.<br><sub>December 20, 2026 · `59b06a7` · `test_tauri_config.py`, `lib.rs` tests</sub>
- **Credentials in Errors.** An error could show a connection string or a key. Both are blanked out.<br><sub>December 20, 2026 · `5f465de` · `test_http_errors.py`</sub>
- **Event Page Redirects.** Redirects were followed first and checked afterwards, so a page could lead to this computer or its network. Every step is checked first.<br><sub>December 20, 2026 · `261d84d` · `test_networking_context.py`</sub>
- **LaTeX Confinement.** LaTeX could read any file of the computer and run commands, and an endless document blocked the app. It reads its own folder only, runs nothing, and ends after two minutes.<br><sub>December 20, 2026 · `fe77df2` · `test_compiler.py`</sub>
- **Local API Access.** Any website open on the same computer could ask the service, and even read the profile (DNS rebinding). Only requests of the app to this computer are answered.<br><sub>December 20, 2026 · `5138142` · `test_local_access.py`</sub>

## Installing and settings

The installed app and its settings file.

- **The Old Name of the Program.** The installed program still had the old name of the project.<br><sub>December 24, 2026 · `4961257` · `test_tauri_config.py`</sub>
- **Settings Behind "#"** Diagnostics said only "not configured" about such a line, and not how to fix it.<br><sub>December 22, 2026 · `afaa2fc` · `test_health_probes.py`</sub>
- **Pasted Settings Values.** Values pasted after a `#` were ignored. Settings to fill in are lines without it.<br><sub>December 22, 2026 · `80a786e` · `test_desktop_settings.py`</sub>
- **Settings File Before Reuse.** With another service already running, no settings file was written.<br><sub>December 22, 2026 · `ebb7ede` · `backend.rs`</sub>
- **Settings File.** The settings file did not say that Cloudinary holds the photo and signature.<br><sub>December 22, 2026 · `9ebfa7f` · `test_desktop_settings.py`</sub>

## Tests, CI and code

The checks themselves.

- **Installer Window Shrink Matched Any Process or Hidden Window.** On Windows, `make_smallest` passed every running process to `shrink_window` and ignored window visibility, maximized state, and `SetWindowPos` failures. It now targets only visible `career-architect` windows, restores maximized windows first, and fails with the Windows error code if resizing is refused.<br><sub>January 1, 2027 · `test_installer_systems.py`, NAV-5</sub>
- **Looking for the Focus Too Early.** Three tests looked for the focus as soon as a dialog was gone. It moves a moment later, so they failed now and then on a busy computer.<br><sub>December 31, 2026 · `b2e8fed` · `CareerDatabaseView.test.tsx`, `ArchivedDocumentsView.test.tsx`, `ApplicationsView.test.tsx`</sub>
- **The Wrong Window Made Small.** On Windows, the installer test resized an invisible window of the framework instead of the app, and NAV-5 failed. It looks for the window with the name of the app now.<br><sub>December 30, 2026 · `test_installer_systems.py`, NAV-5</sub>
- **Counting Before the Page Was There.** Two app tests counted the entries of a section right after opening it. On a slow computer of GitHub, the profile was not there yet, so they expected none. Opening a section waits for the profile now.<br><sub>December 30, 2026 · LIN-5, SEC-7</sub>
- **Manual Tests a Program Can Do.** A program does 177 of 190 tests, and the guide says what it does not see.<br><sub>December 27, 2026 · `8d0bcaa`, `c87c77b`, `d19558e`, `bc5ddc9`, `d82d5f4` · `test_app_check_internet.py`, `test_app_tests_guide.py`, `check:app`</sub>
- **One Module About Seven Things.** A module of 1,207 lines became seven.<br><sub>December 27, 2026 · `56ecdea` · `test_company_research.py`, `test_gemini_research.py`, `test_companies.py`</sub>
- **Folders That Pylint Skipped.** Four folders of `src` were no packages, so Pylint left them out without a word.<br><sub>December 27, 2026 · `291b8ce`, `ad0cffe`, `3647fea`, `560e298` · `test_python_packages.py`</sub>
- **A Badge That Left Tests Out.** The badge counted three kinds of tests only, and a step that failed early hid the rest. Everything is counted, and missing results are named.<br><sub>December 26, 2026 · `44631f6` · `test_ci_scripts.py`, `check:app`, `check:layout`</sub>
- **Two Thirds of the Manual Tests Still by Hand.** `check:app` does 132 of 171 tests, in up to four windows at once.<br><sub>December 25, 2026 · `d5d5163` · `test_app_tests_guide.py`, `check:app`</sub>
- **Manual Tests by Hand Only.** `check:app` does the first 51 tests.<br><sub>December 24, 2026 · `8c5d182` · `test_app_tests_guide.py`, `check:app`</sub>
- **Documents Shared Through Links.** A tool replaced two linked documents outside Git with copies.<br><sub>December 24, 2026 · `55984ca` · `test_prompts.py`</sub>
- **Stalled Package Download.** A stalled download made CI wait for 18 minutes. It is stopped and tried again.<br><sub>December 22, 2026 · `53be278` · `test_ci_scripts.py`</sub>
- **Tests and the Running App.** Tests of the interface could reach the running app, and might have changed real data. Any network call is refused.<br><sub>December 22, 2026 · `8c3867e` · `src/test/setup.ts`, `CareerDatabaseView.test.tsx`</sub>
- **A module that was too long.** A test module was longer than Pylint allows.<br><sub>December 22, 2026 · `0adfb28` · Pylint in CI</sub>
- **Layout Check.** Nothing measured whether a view fits. `check:layout` found 344 problems in 8 views, and none after the fix above.<br><sub>December 21, 2026 · `b06fa72` · `frontend/scripts/check-layout.mjs`</sub>
- **One frame for dialogs.** Seven dialogs repeated their frame.<br><sub>December 20, 2026 · `f292a99` · `accessibility.test.tsx`</sub>
- **Release Polish.** Code that was there several times was brought together.<br><sub>December 17, 2026 · `d90991a` · the whole test suite</sub>
- **Test Stability.** Long tests of the interface ran into their time limit when coverage was measured.<br><sub>December 17, 2026 · `527daa6` · `frontend/vite.config.ts`</sub>
- **CI fails on duplicate code.** Pylint found the same code twice, and the coverage of the interface was below 95%.<br><sub>December 17, 2026 · `92b8609` · `tests/shared_fixtures.py`, `client.test.ts`, `ProfileCoreEditor.test.tsx`, `MultimodalIntakeView.test.tsx`</sub>
- **Releases on three systems.** The font `lmodern` was missing in CI, and three systems each made a draft of the release at the same time.<br><sub>December 13, 2026 · `v1.0.0` · `ci.yml`, `release.yml`, `tauri.conf.json`, `run-tauri.mjs`</sub>
- **Badges and coverage in CI.** Badges, coverage and the check of the bundle were added.<br><sub>December 13, 2026 · `cf14c05`, `4dea549` · `test_ci_scripts.py`, `App.test.tsx`</sub>
- **White page of the website.** The portfolio website stayed white after a build, because two parts of its bundle needed each other. That was in its own repository; the check for such a circle was added here (`cf14c05`).<br><sub>December 13, 2026 · `cf14c05` · `verify-bundle.mjs`</sub>

## Root causes worth knowing

The first bugs taught things about the tools that are easy to forget.

<details>
<summary><strong>LaTeX and PDFs</strong></summary>

- **Clipped previews:** photos of about 3,812 × 3,812 pixels and Type 3 bitmap fonts were too much for the canvas of WebKitGTK. `ensure_vector_fonts()` loads `lmodern`, `optimize_cached_profile_photo()` makes copies of 600 and 1,000 pixels, and Poppler draws the pages.
- **`pdflatex` and `pdfinfo` do not always write UTF-8,** so their output is read with replacement characters.
- **`lmodern` is not installed by TeX Live alone** on Debian with `--no-install-recommends`, so CI and the packages name it.
- **Links in a preview:** `pdfjs-dist` 6 has no `convertToViewportRectangle` any more. `pdfLinks.ts` calculates their place with `viewport.transform`.
- **Dots in a path:** `openin_any=p` refuses every folder whose name starts with a dot, such as `~/.local/share`.
- **Look of all documents:** `SEEKING …` belongs only to a networking handout, so a targeted resume always says `strategy: 'targeted_resume'`. A posting with the words "career fair" once changed the kind of the document. Start dates are left out of education.

</details>

<details>
<summary><strong>Models</strong></summary>

- **A prompt that is longer than the context** is cut at its beginning by Ollama, without a word. The local budget is therefore calculated before the call.
- **A local model that "thinks"** can use its whole answer for it. An unfinished `<think>` is removed, and the call is made once more without thinking.
- **Gemini models differ:** some take a `thinking_budget`, newer ones only a `thinking_level`.
- **Rules about the duration of a contract** must not react to "early-stage", "mentor interns" or years of experience.

</details>

<details>
<summary><strong>Database and publishing</strong></summary>

- **`professionalId` exists as text and as `ObjectId`** in older records, so both are looked for.
- **Baseline documents** had names with a year and were partly uploaded as pictures. One canonical name for each language is left.
- **Saving twice is safe,** because a document is known by its person and the address of its PDF.
- **The white page of the website** came from `manualChunks` of Vite: `vendor-react` and `vendor-i18n` imported each other. `verify-bundle.mjs` refuses such a circle here.

</details>

<details>
<summary><strong>Desktop window and releases</strong></summary>

- **`target="_blank"` does nothing in WebKitGTK.** Every link goes through one handler that opens the system browser.
- **The commands of Tauri** need `"cwd": "../frontend"` in `tauri.conf.json`. `run-tauri.mjs` starts the command line of Tauri with the Node.js that is running, and keeps the `Path` of Windows whatever its case.
- **Three builds, one release:** a job before them makes the draft, and a job after them publishes it once all have succeeded.
- **The AppImage on Ubuntu 24.04** needs `NO_STRIP=true`, `APPIMAGE_EXTRACT_AND_RUN=1`, `libfuse2t64` and `xdg-utils`.
- **Pyright in CI** needs `--pythonpath`, because there is no `.venv`.

</details>

## The longer texts

Until December 29, 2026, this page told each bug at greater length. That version is still in Git:

```bash
git show 7ad5f82:BACKLOG_FIXES.md
```
