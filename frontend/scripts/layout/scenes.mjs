import { runningEvents } from './data.mjs';
import { makeDigestScenes } from './digestScenes.mjs';

/** The views of the app, each opened the way a user would. */
const WIDE = { width: 1440, height: 900 };
/** Where the Studio shows its settings and its results one at a time. */
const COMPACT_BELOW = 1024;
const RESULTS = ['generating', 'result', 'letter', 'blueprint', 'editor', 'pdf', 'recompile'];
const SETTINGS = [
  'studio',
  'startFrom',
  'baseline',
  'baselineKept',
  'network',
  'stopped',
  'cleared',
  'links',
];

export function makeScenes(page, address) {
  const button = (name, exact) => page.getByRole('button', { name, exact });
  const sections = () => page.getByRole('navigation', { name: 'Database sections' });
  const tab = (name) => page.getByRole('tab', { name });
  const goTo = (view) => page.keyboard.press(`Alt+${view}`);
  const openSection = async (name) => {
    await goTo(3);
    await sections().getByRole('button', { name }).click();
  };
  const editFirst = async (section) => {
    await openSection(section);
    await button(/^Edit /).first().click();
    await page.getByRole('dialog').waitFor();
  };
  const detailsOf = async (section, index) => {
    await openSection(section);
    await button('Details', true).nth(index).click();
    await page.getByRole('heading', { name: 'Website settings' }).waitFor();
  };
  const fillJob = async (posting) => {
    await goTo(2);
    await page.getByLabel(/Job Title/).fill('Simulation Engineer');
    await page.getByLabel(/^Company/).fill('Acme Aerospace Research');
    await button(/^Country: /).click();
    await page.getByRole('option', { name: 'France', exact: true }).click();
    await page.getByLabel(/Job Description/).first().fill(posting);
    await button(/^Generate Resume/).click();
  };
  const generate = async () => {
    await fillJob('Rust and C++ simulation. '.repeat(20));
    await page.getByRole('region', { name: 'PDF pages' }).waitFor();
  };

  /** Links that were read, could not be read and are being read, and more than are offered. */
  const LINKS = [
    'https://careers.example/en/jobs/simulation-engineer-for-real-time-orbital-mechanics-2027',
    'https://intranet.example/login?next=/jobs/simulation-engineer',
    'https://slow.example/jobs/7',
    ...[1, 2, 3, 4, 5, 6].map((number) => `https://other.example/${'very-'.repeat(12)}long/${number}`),
  ].join('\n');
  const LISTS = [
    'https://careers.example/en/jobs/search?field=engineering&contract=internship&country=france',
    'https://www.linkedin.com/jobs/collections/recommended/?currentJobId=4242424242&discover=true',
    'https://company.example/en/students/internships-apprenticeships-and-graduate-programmes-2027',
  ].join('\n');
  const readLinks = async (onceRead = () => button(/^Show Text/).click()) => {
    await page.evaluate(() => {
      const answer = window.fetch;
      window.fetch = (input, init) =>
        String(init?.body).includes('slow.example') && String(input).endsWith('/api/links/read')
          ? new Promise(() => undefined)
          : answer(input, init);
    });
    await button(/^Read This Link: careers/).click();
    await onceRead();
    await button(/^Read This Link: intranet/).click();
    await button(/^Try Again/).waitFor();
    await button(/^Read This Link: slow/).click();
    await button(/^Stop: slow/).scrollIntoViewIfNeeded();
  };

  /** The Main Menu is there, and with it the keyboard shortcuts. */
  const ready = () => page.getByRole('heading', { name: 'Ada Lovelace' }).waitFor();
  const restart = async () => {
    await page.reload();
    await ready();
  };

  const scenes = {
    home: () => goTo(1),
    diagnostics: async () => {
      await goTo(1);
      await button(/Inspect system diagnostics/).click();
    },
    // In the desktop app the diagnostics also offer the settings folder.
    diagnosticsDesktop: async () => {
      await page.evaluate(() => {
        window.__TAURI_INTERNALS__ = { invoke: async () => null };
      });
      await goTo(1);
      await button(/Inspect system diagnostics/).click();
      await button('Open settings folder').waitFor();
    },
    shortcuts: async () => {
      await goTo(1);
      await button('Keyboard shortcuts').click();
    },
    studio: () => goTo(2),
    // The entries of an earlier resume, the one with the longest names.
    startFromList: async () => {
      await goTo(2);
      await button('Entries: ').click();
      await page.getByRole('option', { name: /^Data Engineer/ }).waitFor();
    },
    startFrom: async () => {
      await scenes.startFromList();
      await page.getByRole('option', { name: /12 entries deleted since$/ }).click();
      await page.getByText(/The new resume shows the same entries/).scrollIntoViewIfNeeded();
    },
    baseline: async () => {
      await goTo(2);
      await button('Baseline CVs').click();
      await page.getByRole('group', { name: 'Entries' }).waitFor();
    },
    baselineKept: async () => {
      await goTo(2);
      await button('Baseline CVs').click();
      await page.getByRole('radio', { name: 'Keep the same entries' }).check();
      await page.getByText('5 entries kept').click();
    },
    links: async () => {
      await goTo(2);
      await page.getByLabel(/Job Description/).first().fill(LINKS);
      await readLinks();
    },
    // The list of a search, read for one job and for a handout, a job on its own page, and a
    // page that is neither.
    listLinks: async () => {
      await goTo(2);
      await page.getByLabel(/Job Description/).first().fill(LISTS);
      await button(/^Read This Link: linkedin/).click();
      await page.getByText(/^Read on the page of the job itself/).waitFor();
      await button(/^Read This Link: company/).click();
      await page.getByText(/^This page does not look like the posting/).waitFor();
      await button(/^Read This Link: careers/).click();
      await page.getByText(/^This page is a list of/).scrollIntoViewIfNeeded();
    },
    // A file that is longer than what is used of it, with a name without a space.
    longFile: async () => {
      await goTo(2);
      await page.getByLabel('Attach job description files, PDFs, or screenshots').setInputFiles({
        name: `${'brochure-of-the-company-'.repeat(5)}2027.pdf`,
        mimeType: 'application/pdf',
        buffer: Buffer.from('%PDF-1.4'),
      });
      await fillJob('Rust and C++ simulation.');
      await page.getByText(/is long: only its first/).scrollIntoViewIfNeeded();
    },
    network: async () => {
      await goTo(2);
      await button(/Networking Handout/).click();
    },
    networkLinks: async () => {
      await scenes.listLinks();
      await button(/Networking Handout/).click();
      await page.getByText(/^Only the first/).scrollIntoViewIfNeeded();
    },
    clarifications: async () => {
      await fillJob('ask me');
      await page.getByRole('dialog').waitFor();
    },
    // A run that never ends: a letter being planned after a resume that needed a repair.
    generating: async () => {
      await page.evaluate((events) => {
        const answer = window.fetch;
        window.fetch = (input, init) =>
          String(input).includes('/api/pipeline/stream')
            ? Promise.resolve(
                new Response(
                  new ReadableStream({
                    start: (body) => body.enqueue(new TextEncoder().encode(events)),
                  }),
                  { headers: { 'Content-Type': 'text/event-stream' } },
                ),
              )
            : answer(input, init);
      }, runningEvents());
      await fillJob('Rust and C++ simulation. '.repeat(20));
      await page.getByRole('progressbar', { name: 'Progress' }).waitFor();
    },
    // Stopped halfway: the settings offer to go on.
    stopped: async () => {
      await scenes.generating();
      await button('Stop', true).click();
      await button(/^Continue \(/).waitFor();
    },
    // Emptied, with the offer to bring everything back.
    cleared: async () => {
      await scenes.stopped();
      await button(/^Clear all job details/).click();
      await button(/^Undo/).waitFor();
      await button(/Networking Handout/).click();
    },
    // The app was closed before the documents were published and the notes were used.
    restored: async () => {
      await goTo(4);
      await page.getByPlaceholder(/^Example:/).fill('Built a simulator');
      await page
        .getByLabel('Attach images, PDFs or notes')
        .setInputFiles({ name: 'award.md', mimeType: 'text/markdown', buffer: Buffer.from('1st') });
      await generate();
      await page.waitForFunction(() => localStorage.getItem('career-architect:unsaved-documents:v1'));
      await restart();
      await page.getByTestId('restored-studio').waitFor();
      await page.getByText('Your notes and 1 attachment').waitFor();
    },
    // The same, and two forms that were not saved either: every notice at once.
    unsavedForms: async () => {
      await scenes.applicationNote();
      await restart();
      await scenes.entryTitle();
      await restart();
      await scenes.restored();
      await page.getByTestId('unsaved-applications').waitFor();
      await page.getByTestId('unsaved-database').waitFor();
    },
    // Its documents have no PDF yet.
    recompile: async () => {
      await scenes.restored();
      await button('Open Document Studio').click();
      await button('Recompile Both').waitFor();
    },
    // The desktop window asks before it closes over a run.
    closing: async () => {
      await page.addInitScript(() => {
        if (!sessionStorage.getItem('desktop')) {
          return;
        }
        const callbacks = [];
        window.__TAURI_INTERNALS__ = {
          invoke: async () => null,
          transformCallback: (callback) => callbacks.push(callback),
        };
        window.requestClose = () => callbacks.forEach((callback) => callback({ payload: null }));
      });
      await page.evaluate(() => sessionStorage.setItem('desktop', 'yes'));
      await restart();
      await page.evaluate(() => sessionStorage.removeItem('desktop'));
      await scenes.generating();
      await page.evaluate(() => window.requestClose());
      await page.getByRole('alertdialog').waitFor();
    },
    result: generate,
    letter: async () => {
      await generate();
      await tab(/^Cover Letter/).click();
    },
    blueprint: async () => {
      await generate();
      await button(/^1\. Blueprint/).click();
    },
    editor: async () => {
      await generate();
      await button('Editor only').click();
    },
    pdf: async () => {
      await generate();
      await button('Preview only').click();
    },
    core: () => openSection('Profile Core'),
    coreForm: async () => {
      await openSection('Profile Core');
      await button('Edit Profile Core').click();
    },
    // Every checked field is wrong, and says so.
    coreErrors: async () => {
      await scenes.coreForm();
      for (const label of ['Email *', 'Phone (Optional)', 'Website', 'LinkedIn URL', 'GitHub URL']) {
        await page.getByLabel(label, { exact: true }).fill('not a real one');
      }
      await button('Save Core Profile').click();
      await page.getByRole('alert').nth(4).waitFor();
    },
    phoneCountry: async () => {
      await scenes.coreForm();
      await button(/^Country of the phone number/).click();
      await page.getByRole('option', { name: /^France/ }).waitFor();
    },
    media: () => openSection('Visual Media'),
    deleteMedia: async () => {
      await openSection('Visual Media');
      await button('Delete Profile Photo (High-Res)', true).click();
      await page.getByRole('alertdialog').waitFor();
    },
    projects: () => openSection(/^Projects/),
    skills: () => openSection(/^Skills/),
    achievements: () => openSection(/^Achievements/),
    experiences: () => openSection(/^Experiences/),
    education: () => openSection(/^Education/),
    focusAreas: () => openSection(/^Focus Areas/),
    languages: () => openSection(/^Languages/),
    volunteering: () => openSection(/^Volunteering/),
    // An entry with everything it can show, and one that lacks its texts in other languages.
    entryDetails: () => detailsOf(/^Experiences/, 0),
    entryGaps: async () => {
      await detailsOf(/^Projects/, 2);
      await page.getByRole('heading', { name: 'Still to complete' }).scrollIntoViewIfNeeded();
    },
    skillDetails: () => detailsOf(/^Skills/, 0),
    deleteEntry: async () => {
      await detailsOf(/^Skills/, 0);
      await button('Delete', true).click();
      await page.getByRole('alertdialog').waitFor();
    },
    projectForm: () => editFirst(/^Projects/),
    educationForm: () => editFirst(/^Education/),
    focusAreaForm: () => editFirst(/^Focus Areas/),
    // The website switch with a note next to it.
    interestWebsite: async () => {
      await editFirst(/^Interests/);
      await button(/Portfolio Website/).click();
      await page.getByText(/^Interests are not shown on the website/).scrollIntoViewIfNeeded();
    },
    // The same note in the card.
    interestCard: async () => {
      await detailsOf(/^Interests/, 0);
      await page.getByText(/Interests are not shown on the website/).scrollIntoViewIfNeeded();
    },
    // Left without saving, and open again with what was typed.
    entryTitle: async () => {
      await editFirst(/^Interests/);
      await page.getByRole('dialog').getByRole('textbox').first().fill('Chess and Go');
      await restart();
      await button('Open Career Database').click();
      await page.getByText('Your changes from last time are back.').waitFor();
    },
    coreRestored: async () => {
      await scenes.coreForm();
      await page.getByLabel('Full Name *', { exact: true }).fill('Ada King');
      await restart();
      await button('Open Career Database').click();
      await page.getByText('Your changes from last time are back.').waitFor();
    },
    // Dates that cannot be, and the months to choose from.
    entryErrors: async () => {
      await scenes.educationForm();
      await page.getByRole('textbox', { name: /^Start Date/ }).fill('2025-13');
      await page.getByRole('textbox', { name: /^Coursework End/ }).fill('soon');
      await button('Save Changes').click();
      await page.getByRole('alert').nth(1).waitFor();
    },
    // A new entry without anything in it, in the form with the most kinds of fields.
    entryRequired: async () => {
      await openSection(/^Languages/);
      await button('Add Language').click();
      await page.getByLabel('Framework / Standard').click();
      await page.getByRole('option', { name: 'Custom Framework' }).click();
      await button(/Portfolio Website/).click();
      await page.getByRole('spinbutton', { name: 'Display Order' }).fill('1.5');
      await button('Create Entry').click();
      await page.getByRole('alert').nth(3).waitFor();
    },
    entryCountry: async () => {
      await scenes.educationForm();
      await button(/^Country: /).click();
      await page.getByRole('option', { name: 'France', exact: true }).waitFor();
    },
    // The longest names of the choices, and a list that takes a new one.
    skillGroupFrench: async () => {
      await editFirst(/^Skills/);
      await page
        .getByRole('group', { name: 'Modal language' })
        .getByRole('button', { name: /^fr$/i })
        .click();
      await button(/^Sub-Category: /).click();
      await page.keyboard.type('outils de robotique');
      await page.getByRole('option', { name: /^Add “/ }).waitFor();
    },
    monthCalendar: async () => {
      await scenes.educationForm();
      await button('Choose the start date').click();
      await page.getByRole('dialog', { name: 'Choose the start date' }).waitFor();
    },
    documentList: async () => {
      await openSection(/^Saved Documents/);
      await button('List', true).click();
    },
    documentFilters: async () => {
      await openSection(/^Saved Documents/);
      await button('More filters').click();
      await button('Choose a day: Saved from').click();
      await page.getByRole('dialog', { name: 'Choose a day: Saved from' }).waitFor();
    },
    documentCards: async () => {
      await openSection(/^Saved Documents/);
      await button('Cards', true).click();
    },
    deleteDocument: async () => {
      await openSection(/^Saved Documents/);
      await button(/^Delete /).nth(2).click();
      await page.getByRole('alertdialog').waitFor();
    },
    enlarged: async () => {
      await scenes.documentCards();
      await button(/^Enlarge /).first().click();
    },
    // From the list, and larger than the window in both directions.
    enlargedZoomed: async () => {
      await openSection(/^Saved Documents/);
      await button(/^Preview: /).first().click();
      const zoomIn = button('Zoom in PDF');
      while (await zoomIn.isEnabled()) {
        await zoomIn.click();
      }
    },
    readme: async () => {
      await openSection('GitHub');
      await tab('Side by side').click();
    },
    // Its own words, and the question before a choice that would replace them.
    readmeEdited: async () => {
      await openSection('GitHub');
      const text = page.getByRole('textbox', { name: 'README to publish' });
      await text.and(page.locator(':not([readonly])')).fill('# Written by hand');
      await page
        .getByRole('group', { name: 'README sections' })
        .getByRole('button')
        .first()
        .click();
      await page.getByRole('alertdialog').waitFor();
    },
    readmePreview: async () => {
      await scenes.readme();
      await button('Preview', true).click();
    },
    repositories: async () => {
      await openSection('GitHub');
      await button(/analytical-engine-simulator-1\b/).first().click();
      await button('Suggest improvements').first().click();
      await button('Suggest again').first().waitFor();
    },
    linkedin: () => openSection('LinkedIn'),
    linkedinWritten: async () => {
      await openSection('LinkedIn');
      await button(/^Write with AI in all languages/).first().click();
      await page.getByText('Written by AI').first().waitFor();
    },
    post: async () => {
      await openSection('LinkedIn');
      await tab('Announcement post').click();
    },
    applications: () => goTo(5),
    applicationsNone: async () => {
      await page.evaluate(() => {
        const answer = window.fetch;
        window.fetch = (input, init) =>
          String(input).endsWith('/api/applications')
            ? Promise.resolve(Response.json({ applications: [] }))
            : answer(input, init);
      });
      await goTo(5);
      await page.getByText(/^No applications yet/).waitFor();
    },
    // What is missing, in the form with all its fields.
    applicationAdd: async () => {
      await goTo(5);
      await button('Add Application').click();
      const form = page.getByRole('dialog', { name: 'Add Application' });
      await form.getByRole('combobox', { name: 'Found through' }).click();
      await page.getByRole('option', { name: 'An event' }).click();
      await button('Save Application').click();
      await page.getByRole('alert').nth(2).waitFor();
    },
    applicationTwice: async () => {
      await goTo(5);
      await button('Add Application').click();
      const form = page.getByRole('dialog', { name: 'Add Application' });
      await form.getByLabel('Job title').fill('Quant Intern');
      await form.getByLabel('Company').fill('Acme');
      await form.getByRole('button', { name: /^Country: / }).click();
      await page.getByRole('option', { name: 'France', exact: true }).click();
      await button('Save Application').click();
      await page.getByRole('alert').waitFor();
    },
    applicationDetails: async () => {
      await goTo(5);
      await button('Details', true).first().click();
      await page.getByRole('list', { name: 'Stages' }).waitFor();
    },
    // The longest row of stages, with an offer that is not final yet.
    applicationChecks: async () => {
      await goTo(5);
      await page
        .getByRole('article')
        .filter({ hasText: 'Checks to complete' })
        .getByRole('button', { name: 'Details', exact: true })
        .first()
        .click();
      await page.getByRole('list', { name: 'Stages' }).scrollIntoViewIfNeeded();
    },
    applicationMatch: async () => {
      await goTo(5);
      await button(/^Good match · 72%, but 2 conditions do not fit/).click();
      await button('Show Why', true).waitFor();
    },
    // Every kind of line with its reason, two conditions that do not fit included.
    applicationMatchWhy: async () => {
      await scenes.applicationMatch();
      await button('Show Why', true).click();
      await button('2 more lines: What they ask for').click();
      await page.getByText('17.5 of 24 points').waitFor();
    },
    // Worked out without AI, with every reason and note.
    applicationFirstFit: async () => {
      await goTo(5);
      await button(/^Good fit · 58% \(without AI\)/).click();
      await button('Show Why', true).click();
      await page.getByText('It is worked out as in the Job Digest').scrollIntoViewIfNeeded();
    },
    applicationMatchNoText: async () => {
      await goTo(5);
      await button(/^No match score: no job description/).first().click();
      await page.getByText('because the job posting has no text').waitFor();
    },
    applicationMatchNoPosting: async () => {
      await goTo(5);
      await button(/^No match score: no job posting/).first().click();
      await page.getByText('There was no job posting, so there is nothing').waitFor();
    },
    // Without a number, out of date, and checked again without an end.
    applicationMatchAgain: async () => {
      await page.evaluate(() => {
        const answer = window.fetch;
        window.fetch = (input, init) =>
          String(input).endsWith('/match') ? new Promise(() => undefined) : answer(input, init);
      });
      await goTo(5);
      await page
        .getByRole('article', { name: 'Quant Intern' })
        .first()
        .getByRole('button', { name: 'Details', exact: true })
        .click();
      await button('Show Why', true).click();
      await button('Check Again').click();
      await page.getByText('Checking the match...').scrollIntoViewIfNeeded();
    },
    // Out of date together with its match.
    applicationFormOutdated: async () => {
      await goTo(5);
      await page
        .getByRole('article', { name: 'Quant Intern' })
        .first()
        .getByRole('button', { name: 'Details', exact: true })
        .click();
      await page.getByText('This standard form is out of date').scrollIntoViewIfNeeded();
    },
    applicationFormConfirm: async () => {
      await scenes.applicationFormOutdated();
      await button('Write It Again with AI').click();
      await page.getByRole('alertdialog').waitFor();
    },
    applicationFormFits: async () => {
      await scenes.applicationFormOutdated();
      await button('It Still Fits').click();
      await page.getByRole('alertdialog').waitFor();
    },
    // Written again without an end.
    applicationFormAgain: async () => {
      await page.evaluate(() => {
        const answer = window.fetch;
        window.fetch = (input, init) =>
          String(input).endsWith('/suggestions')
            ? new Promise(() => undefined)
            : answer(input, init);
      });
      await scenes.applicationFormConfirm();
      await button('Write It Again', true).click();
      await page.getByText('Writing the standard form again...').scrollIntoViewIfNeeded();
    },
    applicationOriginal: async () => {
      await scenes.applicationDetails();
      await button('Original text: Job posting').click();
      await page.getByRole('region', { name: 'Original text: Job posting' }).waitFor();
    },
    applicationFilters: async () => {
      await goTo(5);
      await button(/Waiting for an answer$/).click();
      await button('More filters').click();
      await page.getByLabel('Applied from', { exact: true }).fill('soon');
      await page.getByLabel('Applied until', { exact: true }).focus();
      await page.getByRole('alert').waitFor();
    },
    // Applying asks the most, and one of the answers cannot be.
    applicationStatus: async () => {
      await goTo(5);
      await button('Update Status').first().click();
      await page.getByRole('radio', { name: /^I applied/ }).check();
      await page.getByLabel('Day (optional)').fill('soon');
      await button('Save Status').click();
      await page.getByRole('alert').waitFor();
    },
    // The most choices there are.
    applicationSteps: async () => {
      await goTo(5);
      await page
        .getByRole('article')
        .filter({ hasText: 'Awaiting the interview result' })
        .getByRole('button', { name: 'Update Status' })
        .first()
        .click();
      await page.getByRole('group', { name: 'It ends here' }).waitFor();
    },
    // Every common order with its icons.
    applicationOrder: async () => {
      await scenes.applicationChecks();
      await button('Change the order').click();
      await page.getByRole('dialog', { name: 'Change the Order' }).waitFor();
    },
    applicationOwnOrder: async () => {
      await scenes.applicationOrder();
      await page.getByRole('radio', { name: 'Your own order' }).check();
      await button('Remove Test').click();
      await button('Add Checks').scrollIntoViewIfNeeded();
    },
    dayCalendar: async () => {
      await goTo(5);
      await button('Update Status').first().click();
      await button('Choose the day').click();
      await page.getByRole('dialog', { name: 'Choose the day' }).waitFor();
    },
    applicationForm: async () => {
      await scenes.applicationDetails();
      await button('Edit Application').click();
      await button('Add Question').click();
      await button('Save Application').click();
      await page.getByRole('alert').nth(1).waitFor();
    },
    // Left without saving, and open again with what was typed.
    applicationNote: async () => {
      await scenes.applicationDetails();
      await button('Edit Application').click();
      await page.getByLabel('Notes (optional)').fill('Ask about the date.');
      await restart();
      await button('Open Applications').click();
      await page.getByText('Your changes from last time are back.').waitFor();
    },
    applicationHistory: async () => {
      await scenes.applicationDetails();
      await button('Edit Application').click();
      await button('Status History').click();
      await button('Add Step').click();
      await button('Save Application').click();
      await page.getByRole('alert').first().waitFor();
    },
    postingForm: async () => {
      await scenes.applicationDetails();
      await button('Edit Job Posting').click();
      await button('Standard Form').click();
      await page.getByRole('textbox', { name: 'Job title' }).fill('');
      await button('Save Job Posting').click();
      await page.getByRole('alert').waitFor();
    },
    // The posting of an event, whose text is only context.
    postingFormContext: async () => {
      await scenes.applicationMatchNoPosting();
      await button('Edit Job Posting').first().click();
      await page.getByText('so this text is only kept as context').scrollIntoViewIfNeeded();
    },
    postingLinks: async () => {
      await scenes.applicationDetails();
      await button('Edit Job Posting').click();
      await page.getByRole('textbox', { name: 'Original text' }).fill(LINKS);
      await readLinks(() => page.getByText(/characters are in the field/).waitFor());
    },
    applicationDelete: async () => {
      await scenes.applicationDetails();
      await button('Delete', true).click();
      await page.getByRole('alertdialog').waitFor();
    },
    intake: () => goTo(4),
    intakeLinks: async () => {
      await goTo(4);
      await page
        .getByPlaceholder(/^Example:/)
        .fill(`https://github.com/ada/analytical-engine-simulator-1\n${LINKS}`);
      await readLinks();
    },
    // A repository of somebody else, from a link in the notes.
    githubLink: async () => {
      await goTo(4);
      await page
        .getByPlaceholder(/^Example:/)
        .fill('https://github.com/grace-hopper-research/compiler-for-real-time-simulation');
      await button(/^Import from GitHub: /).click();
      await page.getByText('From the link in your notes').waitFor();
    },
    intakeCleared: async () => {
      await goTo(4);
      await page.getByPlaceholder(/^Example:/).fill('Built a simulator');
      await button(/^Clear all notes/).click();
      await button(/^Undo/).waitFor();
    },
    // One file of each kind.
    intakeFiles: async () => {
      await goTo(4);
      const files = ['certificate.pdf', 'notes.md', 'simulator.cpp', 'results.csv', 'a-text-with-a-very-long-name-that-does-not-fit.txt'];
      await page
        .getByLabel('Attach images, PDFs or notes')
        .setInputFiles(files.map((name) => ({ name, mimeType: '', buffer: Buffer.from('Built a simulator') })));
      await button('Remove certificate.pdf').waitFor();
    },
    // Files and pictures that could not be read, next to each other.
    intakeFailedFiles: async () => {
      await goTo(4);
      await page.evaluate(() => {
        FileReader.prototype.readAsDataURL = function () {
          this.onerror?.(new ProgressEvent('error'));
        };
      });
      const picture = Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
        'base64',
      );
      await page.getByLabel('Attach images, PDFs or notes').setInputFiles([
        { name: 'offer.png', mimeType: 'image/png', buffer: picture },
        { name: 'award.png', mimeType: 'image/png', buffer: picture },
        ...['certificate.pdf', 'a-certificate-with-a-very-long-name-that-does-not-fit.pdf'].map(
          (name) => ({ name, mimeType: 'application/pdf', buffer: Buffer.from('%PDF') }),
        ),
      ]);
      await button(/^Draft Entry/).click();
      await button('Retry certificate.pdf').waitFor();
    },
    drafts: async () => {
      await goTo(4);
      await page.getByPlaceholder(/^Example:/).fill('Built a simulator');
      await button(/^Draft Entry/).click();
      await button('Raw JSON').first().waitFor();
      // One of them comes with a link nothing confirms.
      await page.getByTestId('intake-left-out-link').scrollIntoViewIfNeeded();
    },
    draftSkills: async () => {
      await scenes.drafts();
      await page.getByText('Suggested New Skills to Create & Link').scrollIntoViewIfNeeded();
    },
    draftDelete: async () => {
      await scenes.drafts();
      await button('Delete from Career Database').scrollIntoViewIfNeeded();
    },
    githubImport: async () => {
      await goTo(4);
      await button('Import from GitHub').click();
      await page.getByText('analytical-engine-simulator-0').waitFor();
    },
    ...makeDigestScenes({ page, button, tab, goTo, restart }),
  };

  return {
    names: Object.keys(scenes),
    async open(name) {
      await page.setViewportSize(WIDE);
      // The app keeps unsaved work: start without what the last scene left.
      if (page.url().startsWith(address)) {
        await page.evaluate(() => {
          localStorage.clear();
          indexedDB.deleteDatabase('career-architect');
        });
      }
      await page.goto(address);
      await ready();
      await scenes[name]();
    },
    async resize(name, width, height) {
      await page.setViewportSize({ width, height });
      if (width < COMPACT_BELOW && [...RESULTS, ...SETTINGS].includes(name)) {
        await tab(RESULTS.includes(name) ? 'Workspace' : 'Configure').click();
      }
      // The end of the form, which a smaller window leaves out of view.
      if (name.startsWith('startFrom')) {
        await button('Entries: ').scrollIntoViewIfNeeded();
      }
      await page.waitForTimeout(150);
      // A PDF or enlarged document is sized again for its pane's new width once resizing settles.
      await page
        .waitForFunction(
          () => {
            const pdf = document.querySelector('[aria-label="PDF pages"]');
            const pdfReady =
              !pdf || (!pdf.classList.contains('cursor-progress') && pdf.scrollWidth <= pdf.clientWidth);
            const lightbox = document.querySelector('[data-testid="lightbox-pane"]');
            const img = lightbox?.querySelector('img');
            const lightboxReady =
              !lightbox ||
              (Number(lightbox.dataset.fittedWidth) === lightbox.clientWidth &&
                (!img || (img.complete && img.naturalWidth > 0)));
            return pdfReady && lightboxReady;
          },
          undefined,
          { timeout: 4000 },
        )
        .catch(() => undefined);
    },
  };
}

makeScenes.names = makeScenes().names;
