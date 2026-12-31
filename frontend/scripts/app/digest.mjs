/** The Job Digest, by number. Its lists are invented: `tests/app_check_employers.py`. */
const RESEARCH = 'TEST Quantitative Research';
const TRADING = 'TEST Quantitative Trading';
/** Its list names no country. */
const ROBOTICS = 'TEST Quantitative Robotics';
const FOUND = [ROBOTICS, TRADING, RESEARCH];
/** The end of all their titles, which a card can leave out, because it says the kind of job. */
const KIND = ' Intern';
/** What a look asks for at the invented sites, in any order. */
const LISTS = ['/v1/boards/test-trading/jobs', '/v0/postings/test-robotics?mode=json&skip=0&limit=400', '/jobs', '/not-there'];
/** Between two questions to a site the app waits a second. */
const LOOK_MS = 40_000;
/** How the text of every job of the first two lists begins. */
const DUTIES = 'You will test the strategies of a trading desk';
const COPIED = 'TEST Quantitative Copied';
const LINKEDIN = 'https://www.linkedin.com/jobs/view';
/** A new job, one that does not fit, and one that a list has, too. */
const COPIED_PAGE = [
  [`${COPIED}${KIND}`, 'TEST Copied Company', 'Lyon, France'],
  ['TEST Marketing Copied Intern', 'TEST Copied Company', 'Lyon, France'],
  [`${RESEARCH}${KIND}`, 'TEST Trading', 'Paris, France'],
];
/** As job sites write them, with everything that the card says elsewhere. */
const LONG_TITLE = 'Internship - TEST Quantitative Developer - Lyon, France - TEST COPIED GROUP (m/f/d)';
const asPage = (jobs) =>
  `<ul>${jobs
    .map(
      ([title, company, place], index) =>
        `<li><img src="https://tracker.invalid/x.png"><h3><a href="${LINKEDIN}/420${index}/">${title}</a></h3>` +
        `<p>${company}</p><p>${place}</p></li>`,
    )
    .join('')}</ul>`;

const panel = (app) => app.page.getByRole('region', { name: 'Look for jobs', exact: true });
const job = (app, title) => app.page.getByRole('article', { name: title });
const inJob = (app, title, action) => app.button(action, true, job(app, title));
const titles = async (app) => {
  const all = app.page.getByRole('article').getByRole('heading', { level: 3 });
  return (await all.allInnerTexts()).map((title) => title.replace(KIND, ''));
};
const part = (app, name) =>
  app.button(
    new RegExp(`${name}$`),
    false,
    app.page.getByRole('group', { name: 'Show jobs by where they stand' }),
  );
/** A list of jobs, which can stand in the chapter of its sector. */
const list = (app, name) =>
  app.page.getByRole('listitem').filter({ has: app.page.getByRole('checkbox', { name }) }).last();
const opened = async (app) => (await app.service.ask('/api/check/visits')).map(({ path }) => path);

const openDigest = async (app) => {
  await app.goTo(6);
  await panel(app).waitFor();
};
const openTab = (app, name) => app.page.getByRole('tab', { name }).click();
const seesEnd = (app, text) =>
  panel(app).getByText(text, { exact: true }).waitFor({ timeout: LOOK_MS });

const form = (app) => app.page.getByRole('form', { name: 'What You Look For' });
const openForm = async (app) => {
  await openTab(app, 'What You Look For');
  await form(app).waitFor();
};
const save = async (app) => {
  await app.button('Save Choices').click();
  await app.sees('Everything is saved.');
};
/** Chooses the field of work that the invented jobs belong to. */
async function chooseField(app) {
  const fields = form(app).getByRole('group', { name: 'Fields of work', exact: true });
  await fields.getByRole('radio', { name: /^Choose myself/ }).check();
  await fields.getByRole('searchbox', { name: 'Search fields of work' }).fill('quant');
  await fields.getByRole('checkbox', { name: 'Quantitative Finance' }).check();
}
const addCountry = async (app, name) => {
  await app.button('Countries: ', false, form(app)).click();
  await app.page.getByRole('option', { name, exact: true }).click();
};

/** Says what the invented person looks for, who has no focus area that says it. */
async function choose(app) {
  await app.button('Choose What You Look For').click();
  await form(app).waitFor();
  await chooseField(app);
  await save(app);
  await openTab(app, 'Found Jobs');
}

/** Opens the Job Digest for the first time, and has it look for jobs. */
async function look(app) {
  await openDigest(app);
  await choose(app);
  await app.button('Look for Jobs').click();
  await seesEnd(app, '3 new jobs today');
}

const openWhere = async (app) => {
  await app.button('Where and When to Look').click();
  await app.sees(app.page.getByRole('heading', { name: 'Where and When to Look' }));
  await app.sees(app.page.getByRole('list', { name: 'Sectors' }));
};
const sector = (app, name) => app.button(new RegExp(`^${name}`), false, app.page.getByRole('list', { name: 'Sectors' }));

export const digestTests = {
  'DIG-1': async (app) => {
    await app.button(/^Job Digest/, false, app.page.getByTestId('main-menu-home')).click();
    await app.sees('Find open jobs that fit you', panel(app));
    await app.sees(/Nothing about you is sent to these sites\./, panel(app));
    // Long enough for a look that nobody asked for.
    await app.page.waitForTimeout(1000);
    await app.expect('The pages that were opened', () => opened(app), []);
    await app.sees('First, say what you look for', panel(app));
    await app.expect('A look for nothing', () => app.button('Look for Jobs').count(), 0);
    await choose(app);
    await app.expect('What was offered instead', () => app.button('Choose What You Look For').count(), 0);
    await app.button('Look for Jobs').click();
    await app.sees('Step 1 of 2: reading the lists', panel(app));
    await app.sees(/^\d of 4 lists read$/, panel(app));
    await app.sees(app.button('Stop', true, panel(app)));
    await seesEnd(app, '3 new jobs today');
    await app.sees(/^The last look was today at /, panel(app));
    await app.expect('The jobs', () => titles(app).then((all) => all.sort()), [...FOUND].sort());
    const asked = await opened(app);
    await app.expect('The lists', async () => LISTS.filter((path) => !asked.includes(path)), []);
    for (const { headers } of await app.service.ask('/api/check/visits')) {
      const told = ['cookie', 'referer', 'origin', 'authorization', 'from'].filter((name) => headers[name]);
      await app.expect('What the sites were told', async () => told, []);
    }
    await app.goTo(1);
    await app.sees(/^Last look today at /);
  },
  // Stopped and gone on with, and left for another view and the desktop window.
  'DIG-2': async (app) => {
    await app.openInWindow();
    await openDigest(app);
    await choose(app);
    await app.button('Look for Jobs').click();
    await app.goTo(5);
    await app.closeWindow();
    const question = app.page.getByRole('alertdialog');
    await app.sees('Looking for jobs', question);
    await app.button('Keep it open', true, question).click();
    await openDigest(app);
    await app.button('Stop', true, panel(app)).click();
    await app.sees(/Not every list has been read yet: Go On reads the rest\./, panel(app));
    await app.button('Go On', true, panel(app)).click();
    await app.sees(app.button('Stop', true, panel(app)));
    // Closed in the middle, without a word.
    await app.restart();
    await openDigest(app);
    await app.sees(/Not every list has been read yet: Go On reads the rest\./, panel(app));
    await app.button('Go On', true, panel(app)).click();
    await seesEnd(app, '3 new jobs today');
    await app.expect('The jobs', () => titles(app).then((all) => all.sort()), [...FOUND].sort());
    // As often as somebody wants, and no job is there twice.
    for (const _ of ['second', 'third']) {
      await app.button('Look Again', true, panel(app)).click();
      await app.sees(app.button('Stop', true, panel(app)));
      await app.button('Look Again', true, panel(app)).waitFor({ timeout: LOOK_MS });
    }
    await app.expect('The number of jobs', () => titles(app).then(({ length }) => length), 3);
  },
  'DIG-3': async (app) => {
    await look(app);
    await app.service.aDayLater();
    await app.goTo(1);
    await openDigest(app);
    await app.sees(/^This started by itself, because you opened the Job Digest /, panel(app));
    await panel(app).getByText(/^The last look was today /).waitFor({ timeout: LOOK_MS });
    await openWhere(app);
    const daily = app.page.getByRole('checkbox', { name: /^Look for jobs once a day by itself/ });
    await daily.uncheck();
    // It is stored at once.
    await app.expect(
      'The setting',
      async () => (await app.service.ask('/api/digest')).look.starts_by_itself,
      false,
    );
    await app.button('Back to Job Digest').click();
    await app.expectFocus('The button that led there', app.button('Where and When to Look'));
    await app.service.aDayLater();
    await app.goTo(1);
    await openDigest(app);
    await app.sees(app.button('Look for Jobs'));
    await app.expect('A look', () => app.button('Stop', true, panel(app)).count(), 0);
  },
  'DIG-4': async (app) => {
    await look(app);
    await inJob(app, RESEARCH, 'Details').click();
    await app.sees('Tools and skills', job(app, RESEARCH));
    await app.sees('Python', job(app, RESEARCH));
    await app.sees('6 months', job(app, RESEARCH));
    await inJob(app, RESEARCH, 'Details').click();
    await app.seesNo('Tools and skills', job(app, RESEARCH));
    await app.choose('Country', 'France');
    await app.expect('The jobs in France', () => titles(app), [RESEARCH]);
    await app.button('Clear filters').click();
    await app.page.getByRole('searchbox', { name: 'Search' }).fill('london');
    await app.expect('The jobs that were searched for', () => titles(app), [TRADING]);
    await app.button('Clear filters').click();
    await app.choose('Sort by', 'Job title');
    await app.expect('The jobs by their title', () => titles(app), [RESEARCH, ROBOTICS, TRADING]);
    await app.choose('Sort by', 'Company');
    await app.expect('The first by its company', async () => (await titles(app))[0], ROBOTICS);
    // Only its text says what can rule somebody out.
    await inJob(app, TRADING, 'Read the Posting').click();
    const dialog = app.page.getByRole('dialog', { name: TRADING });
    await app.sees('What you would do', dialog);
    await dialog.getByRole('tab', { name: 'Original Text' }).click();
    await app.sees(new RegExp(`^${DUTIES}`), dialog);
    await app.button('Close', true, dialog).click();
    await app.sees('Asks for a PhD, or for studies that lead to one.', job(app, TRADING));
  },
  'DIG-5': async (app) => {
    await look(app);
    await inJob(app, TRADING, 'Not for Me').click();
    await app.sees(/marked as not for you\.$/, job(app, TRADING));
    await inJob(app, TRADING, 'Undo').click();
    await inJob(app, TRADING, 'Not for Me').click();
    await inJob(app, RESEARCH, 'Save').click();
    await app.sees(inJob(app, RESEARCH, 'Remove from Saved'));
    await app.restart();
    await openDigest(app);
    await app.expect('The open jobs', () => titles(app).then((all) => all.sort()), [ROBOTICS, RESEARCH].sort());
    await part(app, 'Saved').click();
    await app.expect('The saved jobs', () => titles(app), [RESEARCH]);
    await part(app, 'Not for me').click();
    await app.expect('Those that were put aside', () => titles(app), [TRADING]);
    await app.sees(/are deleted 60 days after the app last saw them/);
    await inJob(app, TRADING, 'Show Again').click();
    await part(app, 'Open jobs').click();
    await app.expect('The number of open jobs', () => titles(app).then(({ length }) => length), 3);
  },
  'DIG-6': async (app) => {
    await look(app);
    await inJob(app, RESEARCH, 'Details').click();
    await inJob(app, RESEARCH, 'Add to Applications').click();
    await inJob(app, RESEARCH, 'Open Application').click();
    await app.sees('TEST Trading', app.application(RESEARCH));
    await app.sees('Job Digest', app.application(RESEARCH));
    await app.button('Edit Job Posting').first().click();
    const posting = app.page.getByRole('dialog', { name: 'Edit Job Posting' });
    await app.expect(
      'The text of the posting',
      async () =>
        (await app.field('Original text (optional)', posting).inputValue()).includes(DUTIES),
      true,
    );
    await app.page.keyboard.press('Escape');
    await openDigest(app);
    // Its list says no country.
    await inJob(app, ROBOTICS, 'Details').click();
    await inJob(app, ROBOTICS, 'Add to Applications').click();
    const dialog = app.page.getByRole('dialog', { name: 'Add to Applications' });
    await app.button('Add Application', true, dialog).click();
    await app.sees('Choose a country from the list.', dialog);
    await app.choose('Country', 'France', dialog);
    await app.button('Add Application', true, dialog).click();
    await dialog.waitFor({ state: 'hidden' });
    await app.sees(inJob(app, ROBOTICS, 'Open Application'));
    await app.openApplications();
    await app.expect('The applications', () => app.page.getByRole('article').count(), 2);
  },
  'DIG-7': async (app) => {
    await look(app);
    // The next steps also stand below the posting.
    await inJob(app, RESEARCH, 'Read the Posting').click();
    await app.button('Write a Resume', true, app.page.getByRole('dialog', { name: RESEARCH })).click();
    const { page } = app;
    await app.expect(
      'The job title',
      async () => (await page.getByLabel(/Job Title/).inputValue()).startsWith(RESEARCH),
      true,
    );
    await app.expect('The company', () => page.getByLabel(/^Company/).inputValue(), 'TEST Trading');
    await app.sees(app.button(/France/, false));
    const posting = page.getByLabel(/Job Description/).first();
    await app.expect(
      'The posting',
      async () => (await posting.inputValue()).includes(DUTIES),
      true,
    );
    await app.openApplications();
    await app.sees('Not applied yet', app.application(RESEARCH));
  },
  'DIG-8': async (app) => {
    await openDigest(app);
    await openForm(app);
    const never = form(app).getByRole('textbox', { name: 'Words that never fit' });
    const entered = async () => {
      const all = form(app).getByRole('list', { name: 'Entered: Words that never fit' });
      return (await all.getByRole('listitem').allInnerTexts()).map((word) => word.trim());
    };
    await form(app)
      .getByRole('group', { name: 'Fields of work', exact: true })
      .getByRole('radio', { name: /^Choose myself/ })
      .check();
    await app.button('More', false, form(app)).click();
    await app.field('Amount', form(app)).fill('1200,50');
    await app.button('Save Choices').click();
    await app.sees('Choose at least one field of work, or enter a word that always fits.', form(app));
    await app.sees(form(app).getByRole('textbox', { name: 'Amount', description: /whole number/ }));
    await app.sees('Your changes are not saved yet.');
    await app.field('Amount', form(app)).fill('');
    await chooseField(app);
    // A comma and Enter end a word, and what is left of it is a pill, too, once the field is left.
    await never.pressSequentially('trading, sales');
    await never.press('Enter');
    await app.expect('The words', entered, ['trading', 'sales']);
    await app.button('Remove sales', true, form(app)).click();
    await never.fill('sales');
    await addCountry(app, 'France');
    await app.restart();
    await app.sees(/^Your changes to what you look for are kept/, app.page.getByTestId('unsaved-digest'));
    await app.button('Open Job Digest').click();
    await app.sees(/^Your changes from last time are back\./, form(app));
    await app.expect('The words', entered, ['trading', 'sales']);
    await app.sees(/the whole country/, form(app));
    await save(app);
    await app.sees('You look for internships in Quantitative Finance, in France.');
    await openTab(app, 'Found Jobs');
    await app.button('Look for Jobs').click();
    // The third one does not say where it is.
    await seesEnd(app, '2 new jobs today');
    await app.expect('The jobs', () => titles(app).then((all) => all.sort()), [ROBOTICS, RESEARCH].sort());
    await app.sees(/^Not stated: the country/, job(app, ROBOTICS));
  },
  'DIG-9': async (app) => {
    await look(app);
    await openWhere(app);
    await sector(app, 'Trading and investment').click();
    await app.sees(/^Read on .*: 4 jobs, 2 fit\.$/, list(app, 'TEST Trading'));
    await sector(app, 'Software and internet').click();
    await app.sees('There is no list at this address any more.', list(app, 'TEST Gone'));
    await sector(app, 'Job sites with many employers').click();
    await app.button(/^\d jobs left out here$/, false, list(app, 'TEST Internships')).click();
    await app.sees('TEST Control Software Intern 1', list(app, 'TEST Internships'));
    await app.sees('Another field of work', list(app, 'TEST Internships'));
    await list(app, 'TEST Gone').getByRole('checkbox').uncheck();
    // The one switch of a sector.
    await app.page.getByRole('checkbox', { name: 'Use the lists of Trading and investment' }).uncheck();
    await app.sees('2 of 4 lists shown here are in use');
    await app.restart();
    await openDigest(app);
    await openWhere(app);
    await app.choose('Sort by', 'Name');
    for (const [name, isOn] of [['TEST Gone', false], ['TEST Trading', false], ['TEST Robotics', true]]) {
      await app.expect(name, () => list(app, name).getByRole('checkbox').isChecked(), isOn);
    }
    // All of them, and back to exactly what was there.
    await app.button('Use None').click();
    await app.sees('0 of 4 lists shown here are in use');
    await app.button('Undo').click();
    await app.sees('2 of 4 lists shown here are in use');
  },
  'DIG-10': async (app) => {
    await openDigest(app);
    await choose(app);
    await openWhere(app);
    await app.button('Add a List').click();
    const dialog = app.page.getByRole('dialog', { name: 'Add a List' });
    const address = app.field('Web address', dialog);
    for (const [entered, problem] of [
      ['careers', /address/],
      ['https://pages.invalid/jobs', /^This list is there already: “TEST Internships”\.$/],
      ['https://pages.invalid/rocket', /no list of jobs/],
    ]) {
      await address.fill(entered);
      await app.button('Check This List', true, dialog).click();
      await app.sees(dialog.getByRole('alert').filter({ hasText: problem }));
      await app.expect('The address', () => address.inputValue(), entered);
    }
    await address.fill('https://pages.invalid/offres');
    await app.button('Check This List', true, dialog).click();
    await dialog.getByText('The list has 3 jobs, and a look reads all of them.').waitFor({ timeout: LOOK_MS });
    await app.sees('TEST Stage Robotique', dialog);
    // Nothing is stored before somebody says so.
    const own = async () =>
      (await app.service.ask('/api/digest/sources')).sources.filter((one) => one.sector === 'own').length;
    await app.expect('The lists of the person', own, 0);
    await app.field('Name (optional)', dialog).fill('TEST My List');
    await app.button('Add List', true, dialog).click();
    await dialog.waitFor({ state: 'hidden', timeout: LOOK_MS });
    await sector(app, 'Added by you').click();
    await app.button('Remove', true, list(app, 'TEST My List')).click();
    await app.confirm('Remove List');
    await list(app, 'TEST My List').waitFor({ state: 'hidden' });
    await app.expect('The lists of the person', own, 0);
  },
  'DIG-11': async (app) => {
    await look(app);
    await openTab(app, 'Searches to Open Yourself');
    await app.sees(app.page.getByRole('link', { name: /^Open Search: .*LinkedIn/ }));
    await app.button('Paste a Copied Page').click();
    const dialog = app.page.getByRole('dialog', { name: 'Paste a Copied Page' });
    const field = dialog.getByRole('textbox', { name: 'Copied page' });
    await field.focus();
    await app.pasteText('', 'Only text');
    await app.sees(/^This is only text, without the links of the jobs\./, dialog);
    await app.pasteText(asPage(COPIED_PAGE), 'TEST');
    await app.expect('The field', () => field.inputValue(), '');
    await app.sees('LinkedIn', dialog);
    await app.button('Find Jobs', true, dialog).click();
    await app.sees(/^3 jobs were read: 1 new, 1 found before, and 1 left out/, dialog);
    await app.button('Show 1 New Job', true, dialog).click();
    await app.expect('The new jobs', async () => (await titles(app)).includes(COPIED), true);
    await app.sees('TEST Copied Company', job(app, COPIED));
  },
  'DIG-12': async (app) => {
    await openDigest(app);
    await choose(app);
    await app.conditions({ offline: true });
    await app.button('Look for Jobs').click();
    await app.sees(/^None of the sites could be reached\./, panel(app).getByRole('alert'));
    await app.conditions({});
    await app.button('Go On', true, panel(app)).click();
    await seesEnd(app, '3 new jobs today');
  },
  // One region of a country, a detail that a job does not state, and one that hides a job.
  'DIG-15': async (app) => {
    await openDigest(app);
    await openForm(app);
    await chooseField(app);
    await addCountry(app, 'France');
    await app.button('Regions of France: ', false, form(app)).click();
    await app.page.getByRole('option', { name: 'Île-de-France', exact: true }).click();
    await app.sees(app.button('Remove Île-de-France, France', true, form(app)));
    await app.button('More', false, form(app)).click();
    await app.field('At most', form(app)).fill('4');
    await save(app);
    await openTab(app, 'Found Jobs');
    await app.button('Look for Jobs').click();
    await seesEnd(app, '1 new job today');
    await app.expect('The jobs', () => titles(app), [ROBOTICS]);
    await app.sees('Not stated: the country, the region, and the length.', job(app, ROBOTICS));
    await app.sees('1 found job is hidden by a detail of what you look for:');
    await app.button(/^Length/, false, app.page.getByRole('list', { name: 'Change what hides jobs' })).click();
    await app.expectFocus('The field of the detail', app.field('At least', form(app)));
    await app.field('At most', form(app)).fill('');
    await save(app);
    await openTab(app, 'Found Jobs');
    await app.expect('The jobs', () => titles(app).then((all) => all.sort()), [RESEARCH, ROBOTICS].sort());
    await app.expect('Hidden jobs', () => app.page.getByText(/hidden by a detail/).count(), 0);
  },
  // Changes that are not saved yet do not count, are never lost, and can be given up.
  'DIG-16': async (app) => {
    await look(app);
    await openForm(app);
    const never = form(app).getByRole('textbox', { name: 'Words that never fit' });
    await never.fill('robotics');
    await openTab(app, 'Found Jobs');
    await app.sees(/^You changed what you look for, but did not save it yet\./);
    await app.expect('The number of jobs', () => titles(app).then(({ length }) => length), 3);
    await app.button('Go to the Changes').click();
    await app.sees('Your changes are not saved yet.');
    await app.button('Discard Changes').click();
    await app.confirm('Discard');
    await app.sees('Everything is saved.');
    await app.expect('The words', () => app.button('Remove robotics').count(), 0);
    await never.fill('robotics');
    await save(app);
    // It counts at once, without another look.
    await openTab(app, 'Found Jobs');
    await app.expect('The jobs', () => titles(app).then((all) => all.sort()), [RESEARCH, TRADING].sort());
  },
  // Among many lists: a search, the parts, a list with a problem, and how much a look reads.
  'DIG-17': async (app) => {
    await openDigest(app);
    await openForm(app);
    await chooseField(app);
    await addCountry(app, 'Japan');
    await save(app);
    await openWhere(app);
    await app.sees(/Of the 4 lists in use, 3 fit your countries and fields of work: the next look reads these,/);
    const everything = app.page.getByRole('checkbox', { name: /^Read every list in use/ });
    await everything.check();
    await app.sees(/The next look reads all 4 lists in use\.$/);
    await everything.uncheck();
    await app.button('Back to Job Digest').click();
    await app.button('Look for Jobs').click();
    await seesEnd(app, '1 new job today');
    await app.sees(/ 1 list could not be read, or only in part\./, panel(app));
    await app.button('Show Why', true, panel(app)).click();
    await app.sees('There is no list at this address any more.', list(app, 'TEST Gone'));
    await app.expect('The lists with a problem', () => app.page.getByRole('checkbox', { name: /^TEST/ }).count(), 1);
    await app.button('Check Again', true, list(app, 'TEST Gone')).click();
    await app.sees(app.button('Check Again', true, list(app, 'TEST Gone')));
    await app.button(/All lists$/, false).click();
    await app.page.getByRole('searchbox', { name: 'Search' }).fill('robotics');
    await app.expect('The lists that were searched for', () => app.page.getByRole('checkbox', { name: /^TEST/ }).count(), 1);
  },
  // Names as job sites write them.
  'DIG-18': async (app) => {
    await openDigest(app);
    await choose(app);
    await openTab(app, 'Searches to Open Yourself');
    await app.button('Paste a Copied Page').click();
    const dialog = app.page.getByRole('dialog', { name: 'Paste a Copied Page' });
    await dialog.getByRole('textbox', { name: 'Copied page' }).focus();
    await app.pasteText(
      asPage([
        [LONG_TITLE, 'TEST COPIED GROUP', 'Lyon, France'],
        [`${COPIED}${KIND}`, 'TEST Copied Group', 'Lyon, France'],
        ['TEST Marketing Copied Intern', 'TEST Copied Group', 'Lyon, France'],
      ]),
      'TEST',
    );
    await app.button('Find Jobs', true, dialog).click();
    await app.button('Show 2 New Jobs', true, dialog).click();
    const title = 'TEST Quantitative Developer';
    await app.expect('The titles', () => titles(app).then((all) => all.sort()), [COPIED, title]);
    await inJob(app, title, 'Details').click();
    await app.sees('As published', job(app, title));
    await app.sees(LONG_TITLE, job(app, title));
    await inJob(app, title, 'Add to Applications').click();
    // Nobody reads the page of this job, which only a browser may open.
    await inJob(app, title, 'Go On Without the Text').click();
    await inJob(app, title, 'Open Application').click();
    const role = await app.application(title).getByRole('heading', { level: 3 }).innerText();
    await app.expect('The kind of job in the title', async () => /^Internship/.test(role), true);
    await app.expect('The place in the title', async () => role.includes('Lyon'), false);
  },
  // The sites that a person opens: what fits first, and every other one on request.
  'DIG-19': async (app) => {
    await openDigest(app);
    await choose(app);
    await openTab(app, 'Searches to Open Yourself');
    const parts = app.page.getByRole('group', { name: 'Show sites by whether they fit' });
    const [wanted, all] = [app.button(/Fit what you look for$/, false, parts), app.button(/All sites$/, false, parts)];
    const count = async (tile) => Number.parseInt((await tile.innerText()).replace(',', ''), 10);
    await wanted.waitFor();
    const [some, every] = [await count(wanted), await count(all)];
    await app.expect('More sites than those that fit', async () => every > some && some > 0, true);
    await all.click();
    await app.page.getByRole('searchbox', { name: 'Search' }).fill('linkedin');
    await app.sees(app.page.getByRole('article', { name: /LinkedIn/ }));
    await app.button('Clear filters').click();
    await app.choose('Sort by', 'Name');
    await app.sees(app.page.getByRole('article'));
    // Only a person opens them.
    await app.expect('The pages that were opened', () => opened(app), []);
  },
};
