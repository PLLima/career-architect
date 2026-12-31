/** The Job Digest, by number. Its lists are invented: `tests/app_check_employers.py`. */
const RESEARCH = 'TEST Quantitative Research Intern';
const TRADING = 'TEST Quantitative Trading Intern';
/** Its list names no country. */
const ROBOTICS = 'TEST Quantitative Robotics Intern';
const FOUND = [ROBOTICS, TRADING, RESEARCH];
/** What a look asks for at the invented sites, in any order. */
const LISTS = ['/v1/boards/test-trading/jobs', '/v0/postings/test-robotics?mode=json&skip=0&limit=400', '/jobs', '/not-there'];
/** Between two questions to a site the app waits a second. */
const LOOK_MS = 40_000;
/** How the text of every job of the first two lists begins. */
const DUTIES = 'You will test the strategies of a trading desk';
const COPIED = 'TEST Quantitative Copied Intern';
const LINKEDIN = 'https://www.linkedin.com/jobs/view';
/** A new job, one that does not fit, and one that a list has, too. */
const COPIED_PAGE = [
  [COPIED, 'TEST Copied Company', 'Lyon, France'],
  ['TEST Marketing Copied Intern', 'TEST Copied Company', 'Lyon, France'],
  [RESEARCH, 'TEST Trading', 'Paris, France'],
]
  .map(
    ([title, company, place], index) =>
      `<li><img src="https://tracker.invalid/x.png"><h3><a href="${LINKEDIN}/420${index}/">${title}</a></h3>` +
      `<p>${company}</p><p>${place}</p></li>`,
  )
  .join('');

const panel = (app) => app.page.getByRole('region', { name: 'Look for jobs', exact: true });
const job = (app, title) => app.page.getByRole('article', { name: title });
const inJob = (app, title, action) => app.button(action, true, job(app, title));
const titles = (app) =>
  app.page.getByRole('article').getByRole('heading', { level: 3 }).allInnerTexts();
const part = (app, name) =>
  app.button(
    new RegExp(`${name}$`),
    false,
    app.page.getByRole('group', { name: 'Show jobs by where they stand' }),
  );
const list = (app, name) =>
  app.page.getByRole('listitem').filter({ has: app.page.getByRole('checkbox', { name }) });
const opened = async (app) => (await app.service.ask('/api/check/visits')).map(({ path }) => path);

const openDigest = async (app) => {
  await app.goTo(6);
  await panel(app).waitFor();
};
const openTab = (app, name) => app.page.getByRole('tab', { name }).click();
const seesEnd = (app, text) =>
  panel(app).getByText(text, { exact: true }).waitFor({ timeout: LOOK_MS });

/** Says what the invented person looks for, who has no focus area that says it. */
async function choose(app) {
  await app.button('Choose What You Look For').click();
  const dialog = app.page.getByRole('dialog', { name: 'What You Look For' });
  await dialog.getByRole('radio', { name: /^Choose myself/ }).first().check();
  await dialog.getByRole('checkbox', { name: 'Quantitative Finance' }).check();
  await app.button('Save Choices', true, dialog).click();
  await dialog.waitFor({ state: 'hidden' });
}

/** Opens the Job Digest for the first time, and has it look for jobs. */
async function look(app) {
  await openDigest(app);
  await choose(app);
  await app.button('Look for Jobs').click();
  await seesEnd(app, '3 new jobs today');
}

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
    // Going on was no second look.
    await app.button('Look Again', true, panel(app)).click();
    await app.sees(app.button('Stop', true, panel(app)));
    await panel(app)
      .getByText(/^The last look was today at .* the next one is possible tomorrow\.$/)
      .waitFor({ timeout: LOOK_MS });
    await app.expect('Another look', () => app.button('Look Again').count(), 0);
    await app.expect('The number of jobs', () => titles(app).then(({ length }) => length), 3);
  },
  'DIG-3': async (app) => {
    await look(app);
    await app.service.aDayLater();
    await app.goTo(1);
    await openDigest(app);
    await app.sees(/^This started by itself, because you opened the Job Digest /, panel(app));
    await panel(app).getByText(/^The last look was today /).waitFor({ timeout: LOOK_MS });
    await app.button('What You Look For').click();
    await app.page.getByRole('checkbox', { name: /^Look for jobs once a day by itself/ }).uncheck();
    await app.button('Save Choices').click();
    await app.page.getByRole('dialog').waitFor({ state: 'hidden' });
    await app.service.aDayLater();
    await app.goTo(1);
    await openDigest(app);
    await app.sees(app.button('Look for Jobs'));
    await app.expect('A look', () => app.button('Stop', true, panel(app)).count(), 0);
  },
  'DIG-4': async (app) => {
    await look(app);
    await inJob(app, RESEARCH, 'Show Why').click();
    await app.sees('Tools and skills', job(app, RESEARCH));
    await app.sees('Python', job(app, RESEARCH));
    await inJob(app, RESEARCH, 'Hide Why').click();
    await app.choose('Country', 'France');
    await app.expect('The jobs in France', () => titles(app), [RESEARCH]);
    await app.button('Clear filters').click();
    await app.page.getByRole('searchbox', { name: 'Search' }).fill('london');
    await app.expect('The jobs that were searched for', () => titles(app), [TRADING]);
    await app.button('Clear filters').click();
    await app.choose('Sort by', 'Job title');
    await app.expect('The jobs by their title', () => titles(app), [RESEARCH, ROBOTICS, TRADING]);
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
    await inJob(app, RESEARCH, 'Write a Resume').click();
    const { page } = app;
    await app.expect('The job title', () => page.getByLabel(/Job Title/).inputValue(), RESEARCH);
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
    const dialog = app.page.getByRole('dialog', { name: 'What You Look For' });
    const never = dialog.getByLabel(/^Words that never fit/);
    await app.button('What You Look For', true).click();
    await dialog
      .getByRole('group', { name: 'Fields of work', exact: true })
      .getByRole('radio', { name: /^Choose myself/ })
      .check();
    await dialog.getByRole('checkbox', { name: 'Quantitative Finance' }).uncheck();
    await never.fill('trading, sales');
    await app.button('Save Choices').click();
    await app.sees('Choose at least one field of work, or enter a word that always fits.', dialog);
    await app.sees(/^Line 1: write each word or expression on a line of its own/, dialog);
    await dialog.getByRole('checkbox', { name: 'Quantitative Finance' }).check();
    await never.fill('trading\nsales');
    await app.restart();
    await app.sees(/^Your changes to what you look for are kept/, app.page.getByTestId('unsaved-digest'));
    await app.button('Open Job Digest').click();
    await app.sees('Your changes from last time are back.', dialog);
    await app.expect('The words', () => never.inputValue(), 'trading\nsales');
    await app.button('Countries: ', false, dialog).click();
    await app.page.getByRole('option', { name: 'France', exact: true }).click();
    await app.button('Save Choices').click();
    await dialog.waitFor({ state: 'hidden' });
    await app.sees('You look for internships in Quantitative Finance, in France.');
    await app.button('Look for Jobs').click();
    // The third one does not say where it is.
    await seesEnd(app, '2 new jobs today');
    await app.expect('The jobs', () => titles(app).then((all) => all.sort()), [ROBOTICS, RESEARCH].sort());
  },
  'DIG-9': async (app) => {
    await look(app);
    await openTab(app, 'Where to Look');
    await app.sees(/^Read on .*: 4 jobs, 2 fit\.$/, list(app, 'TEST Trading'));
    await app.sees('There is no list at this address any more.', list(app, 'TEST Gone'));
    await app.button(/^\d jobs left out here$/, false, list(app, 'TEST Internships')).click();
    await app.sees('TEST Control Software Intern 1', list(app, 'TEST Internships'));
    await app.sees('Another field of work', list(app, 'TEST Internships'));
    await list(app, 'TEST Gone').getByRole('checkbox').uncheck();
    const group = app.page.getByRole('region', { name: /^Trading and investment/ });
    await app.button('Use None', true, group).click();
    await app.sees(/0 of 1 in use/, group);
    await app.restart();
    await openDigest(app);
    await openTab(app, 'Where to Look');
    for (const [name, isOn] of [['TEST Gone', false], ['TEST Trading', false], ['TEST Robotics', true]]) {
      await app.expect(name, () => list(app, name).getByRole('checkbox').isChecked(), isOn);
    }
  },
  'DIG-10': async (app) => {
    await openDigest(app);
    await openTab(app, 'Where to Look');
    await app.button('Add a List').click();
    const dialog = app.page.getByRole('dialog', { name: 'Add a List' });
    const address = app.field('Web address', dialog);
    for (const [entered, problem] of [
      ['careers', /address/],
      ['https://pages.invalid/jobs', /^This list is there already: “TEST Internships”\.$/],
      ['https://pages.invalid/rocket', /no list of jobs/],
    ]) {
      await address.fill(entered);
      await app.button('Add List', true, dialog).click();
      await app.sees(dialog.getByRole('alert').filter({ hasText: problem }));
      await app.expect('The address', () => address.inputValue(), entered);
    }
    await address.fill('https://pages.invalid/offres');
    await app.field('Name (optional)', dialog).fill('TEST My List');
    await app.button('Add List', true, dialog).click();
    await dialog.waitFor({ state: 'hidden', timeout: LOOK_MS });
    await app.sees('Not read yet.', list(app, 'TEST My List'));
    await app.button('Remove', true, list(app, 'TEST My List')).click();
    await app.confirm('Remove List');
    await list(app, 'TEST My List').waitFor({ state: 'hidden' });
  },
  'DIG-11': async (app) => {
    await look(app);
    await openTab(app, 'Searches to Open Yourself');
    const links = app.page.getByRole('link', { name: /^Open Search: Quantitative Finance/ });
    await app.sees(links);
    await app.button('Paste a Copied Page').click();
    const dialog = app.page.getByRole('dialog', { name: 'Paste a Copied Page' });
    const field = dialog.getByRole('textbox', { name: 'Copied page' });
    await field.focus();
    await app.pasteText('', 'Only text');
    await app.sees(/^This is only text, without the links of the jobs\./, dialog);
    await app.pasteText(`<ul>${COPIED_PAGE}</ul>`, 'TEST');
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
};
