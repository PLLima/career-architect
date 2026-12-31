/** Sections 7 to 12 of docs/app-tests.md, from a job application to Saved Documents. */
import { dayFromToday } from './driver.mjs';
import { NOTES_FILE } from './files.mjs';

const JOB = { role: 'Software Engineering Intern', company: 'TEST Example Robotics' };

/** The job details as they are in the form. */
const readJob = async ({ page, button }) => [
  await page.getByLabel(/Job Title/).inputValue(),
  await page.getByLabel(/^Company/).inputValue(),
  (await page.getByRole('button', { name: /^Country: / }).innerText()).trim(),
  (await page.getByLabel(/Job Description/).first().inputValue()) !== '',
  await button(/^Remove .*notes\.md/).count(),
];

async function openSavedDocuments(app) {
  await app.openSection(/^Saved Documents/);
  await app.page.getByRole('heading', { name: 'Saved Documents Archive' }).waitFor();
}

const titlesOf = (app) =>
  app.page
    .getByTestId('archive-list-view')
    .getByRole('link', { name: /^Open PDF: / })
    .evaluateAll((links) => links.map((link) => link.ariaLabel.replace('Open PDF: ', '')));

export const documentTests = {
  'APP-8': async (app) => {
    await app.goTo(2);
    await app.button('Country: ').click();
    await app.page.keyboard.type('nowhere');
    await app.sees('No matches');
    await app.page.keyboard.press('Escape');
    await app.seesNo('No matches');
    await app.expect('The view', () => app.page.title(), 'Document Studio · Career Architect');
    await app.button('Country: ').click();
    await app.page.keyboard.type('braz');
    await app.page.keyboard.press('Enter');
    await app.sees(app.button('Country: Brazil'));
  },
  'NET-1': async (app) => {
    await app.goTo(2);
    await app.button(/^Networking Handout/).click();
    await app.sees(app.page.getByLabel(/^Event \/ Occasion/));
    await app.expect('The letter', () => app.button('Cover Letter', true).count(), 0);
    await app.expect(
      'The required fields',
      () => app.page.locator('[aria-label="Document settings"] input[required]').count(),
      1,
    );
  },
  'NET-3': async (app) => {
    await app.describeJob(JOB);
    await app.generate();
    await app.button(/^Networking Handout/).click();
    await app.expect('Documents of the handout', () => app.button(/^Save & Publish/).count(), 0);
    await app.button(/^Networking Handout/).click();
    await app.sees(app.button(/^Save & Publish/));
  },
  'BAS-1': async (app) => {
    await app.chooseBaseline('Master Reference CV');
    await app.generate();
    await app.sees(app.button('Save & Publish All (3)'));
    const pages = app.page.getByRole('region', { name: 'PDF pages' });
    for (const entry of [
      'CentraleSupélec',
      'Alliance Française',
      'Acme Systems',
      'Aircraft Corrosion Risk Model',
      'UK Energy Forecasting',
      'Student Outreach',
      'BRAFITEC Excellence Scholarship',
      'Airbus & IBM Hackathon',
      'Chess',
    ]) {
      await app.expect(
        `${entry} in the PDF`,
        async () => (await pages.innerText()).replace(/\s+/g, ' ').includes(entry),
        true,
      );
    }
  },
  'PUB-3': async (app) => {
    await app.describeJob(JOB);
    await app.generate();
    await app.button(/^Save & Publish/).click();
    await app.sees('Saved Resume to Saved Documents.');
    await app.sees('Not published online: Resume.');
    // Leaving empties the Studio, its notice included, so TRK-1 follows the other button.
    await app.sees(app.button('Open Application'));
    await app.button('Open Resumes & CVs').click();
    await app.expect('The saved documents', () => titlesOf(app), [JOB.role]);
  },
  'PUB-5': async (app) => {
    const { save, aDayLater } = app.service;
    await save({ document_type: 'cover_letter', role: 'Letter One' });
    await save({ document_type: 'resume', role: 'Old Resume', company: 'TEST Alpha', language: 'fr' });
    await aDayLater();
    await save({ document_type: 'resume', role: 'New Resume', company: 'TEST Beta' });
    await save({
      document_type: 'resume',
      role: 'master-cv',
      company: 'none',
      country: 'none',
      strategy: 'master_cv',
    });
    await app.restart();
    await openSavedDocuments(app);
    const count = async () => (await titlesOf(app)).length;
    await app.expect('The resumes', count, 3);
    await app.page.getByRole('tab', { name: /^Cover Letters/ }).click();
    await app.expect('The letters', () => titlesOf(app), ['Letter One']);
    await app.page.getByRole('tab', { name: /^Resumes & CVs/ }).click();
    await app.button('Cards', true).click();
    const pictures = app.page.getByTestId('archive-cards-view').getByRole('img');
    await app.expect('The pages shown', () => pictures.count(), 3);
    await app.expect(
      'The pictures of the pages',
      () => pictures.evaluateAll((all) => all.every((image) => image.naturalWidth > 0)),
      true,
    );
    await app.button('List', true).click();
    await app.field('Search').fill('beta');
    await app.expect('The search', () => titlesOf(app), ['New Resume']);
    await app.button('Clear filters').click();
    for (const [filter, value, expected] of [
      ['Type', 'Master CV', 1],
      ['Type', 'Targeted ATS Resume', 2],
      ['Language', 'French', 1],
      ['Company', 'TEST Alpha', 1],
    ]) {
      await app.choose(filter, value);
      await app.expect(`${filter}: ${value}`, count, expected);
      await app.button('Clear filters').click();
    }
    await app.button('More filters').click();
    await app.button('Choose a day: Saved from').click();
    const calendar = app.page.getByRole('dialog', { name: 'Choose a day: Saved from' });
    await calendar.waitFor();
    await app.page.keyboard.press('Enter');
    await app.expect('Saved from', () => app.field('Saved from').inputValue(), dayFromToday(0));
    await app.expect('Saved today', count, 2);
    await app.field('Saved until').fill('soon');
    await app.field('Saved until').blur();
    await app.sees('Enter a day, such as 2026-09-30.');
    await app.expect('With a wrong day', count, 2);
    await app.button('Clear filters').click();
    await app.choose('Sort by', 'Title');
    const sorted = await titlesOf(app);
    await app.button('Sort ascending').click();
    await app.expect('Sorted the other way', () => titlesOf(app), sorted.toReversed());
  },
  'PUB-8': async (app) => {
    const online = async () => (await app.service.ask('/api/check/online')).length;
    await app.conditions({ storage_set_up: true });
    await app.addApplication();
    await app.expect('The documents online', online, 2);
    await app.restart();
    await openSavedDocuments(app);
    await app.button('Delete Simulation Engineer').click();
    await app.confirm('Cancel');
    await app.expectFocus('The button', app.button('Delete Simulation Engineer'));
    await app.button('Delete Simulation Engineer').click();
    await app.expect('Before confirming', () => titlesOf(app), ['Simulation Engineer']);
    await app.confirm('Delete Resume');
    await app.sees('No saved resumes yet.');
    await app.expect('The documents still online', online, 1);
    await app.openApplications();
    await app.sees('Resume deleted', app.application());
    await app.sees('Open Cover Letter', app.application());
  },
  'PUB-10': async (app) => {
    await app.addApplication();
    await app.service.save({
      document_type: 'resume',
      role: 'master-cv',
      company: 'none',
      country: 'none',
      strategy: 'master_cv',
    });
    await app.restart();
    await openSavedDocuments(app);
    await app.choose('Application status', 'No application');
    await app.expect('Without an application', async () => (await titlesOf(app)).length, 1);
    await app.expect('With one', async () => (await titlesOf(app)).includes('Simulation Engineer'), false);
    await app.choose('Application status', 'Not applied yet');
    await app.expect('Not applied yet', () => titlesOf(app), ['Simulation Engineer']);
    await app.button('Clear filters').click();
    await app.choose('Sort by', 'Application status');
    for (const direction of ['Sort descending', 'Sort ascending']) {
      const [first] = await titlesOf(app);
      await app.expect('The one without an application is last', () => first, 'Simulation Engineer');
      await app.button(direction).click();
    }
    await app.openApplications();
    await app.updateStatus('I applied');
    await openSavedDocuments(app);
    const list = app.page.getByTestId('archive-list-view');
    await app.sees('Sent, awaiting an answer', list);
    await app.button('Cards', true).click();
    await app.sees('Sent, awaiting an answer', app.page.getByTestId('archive-cards-view'));
    await app.page.getByRole('tab', { name: /^Cover Letters/ }).click();
    await app.sees('Sent, awaiting an answer', app.page.getByTestId('archive-cards-view'));
  },
  'CLR-1': async (app) => {
    await app.describeJob(JOB);
    await app.page.getByLabel(/^Attach job description files/).setInputFiles(NOTES_FILE);
    const filled = [JOB.role, JOB.company, 'France', true, 1];
    await app.expect('What was typed', () => readJob(app), filled);
    await app.button(/^Clear all /).click();
    await app.expect('After clearing', async () => (await readJob(app)).slice(0, 2), ['', '']);
    await app.expect('The attachment', () => app.button(/^Remove .*notes\.md/).count(), 0);
    await app.button(/^Undo/).click();
    await app.expect('After undoing', () => readJob(app), filled);
  },
  'CLR-3': async (app) => {
    await app.describeJob(JOB);
    await app.generate();
    await app.button(/^Save & Publish/).click();
    await app.sees('Saved Resume to Saved Documents.');
    await app.expect('While it is looked at', async () => (await readJob(app))[0], JOB.role);
    await app.goTo(1);
    await app.goTo(2);
    await app.sees('Cleared after publishing');
    await app.expect('After coming back', async () => (await readJob(app))[0], '');
    await app.expect('The document', () => app.button(/^Save & Publish/).count(), 0);
    await openSavedDocuments(app);
    await app.expect('The saved documents', () => titlesOf(app), [JOB.role]);
  },
  'CLR-4': async (app) => {
    await documentTests['CLR-3'](app);
    await app.goTo(2);
    await app.button(/^Undo/).click();
    for (const again of [false, true]) {
      if (again) {
        await app.goTo(1);
        await app.goTo(2);
      }
      await app.expect('The details', async () => (await readJob(app))[0], JOB.role);
      await app.sees(app.button(/^Save & Publish/));
    }
  },
  'CLR-5': async (app) => {
    await documentTests['CLR-3'](app);
    await app.goTo(2);
    await app.button(/^Undo/).click();
    await app.page.getByLabel(/Job Description/).first().fill('Another posting.');
    await app.goTo(1);
    await app.goTo(2);
    await app.expect(
      'The new text',
      () => app.page.getByLabel(/Job Description/).first().inputValue(),
      'Another posting.',
    );
  },
  'CLR-7': async (app) => {
    await app.describeJob(JOB);
    await app.generate();
    await app.button(/^Clear all /).click();
    await app.sees(app.button(/^Save & Publish/));
    await app.button(/^Save & Publish/).click();
    await app.sees('Saved Resume to Saved Documents.');
    await openSavedDocuments(app);
    const saved = app.page.getByRole('article', { name: JOB.role, exact: true });
    for (const fact of [JOB.company, 'France', `Saved ${dayFromToday(0)}`]) {
      await app.sees(fact, saved);
    }
  },
  'CLR-8': async (app) => {
    await app.goTo(2);
    await app.button(/^Networking Handout/).click();
    const event = app.page.getByLabel(/^Event \/ Occasion/);
    await event.fill('Forum TEST 2026');
    await app.button(/^Clear all /).click();
    await app.expect('The event', () => event.inputValue(), '');
    await app.button(/^Undo/).click();
    await app.expect('The event', () => event.inputValue(), 'Forum TEST 2026');
    await app.goTo(4);
    const notes = app.page.getByPlaceholder(/^Example:/);
    await notes.fill('TEST notes');
    await app.page.getByLabel('Attach images, PDFs or notes').setInputFiles(NOTES_FILE);
    const target = app.button('Projects', true);
    await target.click();
    const state = async () => [
      await notes.inputValue(),
      await app.button(/^Remove .*notes\.md/).count(),
      await target.getAttribute('aria-pressed'),
    ];
    const filled = ['TEST notes', 1, 'true'];
    await app.expect('The intake', state, filled);
    await app.button(/^Clear all /).click();
    await app.expect('After clearing', state, ['', 0, 'false']);
    await app.button(/^Undo/).click();
    await app.expect('After undoing', state, filled);
  },
  'PUB-11': async (app) => {
    const { save, aDayLater } = app.service;
    const languages = ['en', 'fr', 'pt-br'];
    for (const [index, country] of ['France', 'Germany', 'Brazil'].entries()) {
      await save({
        document_type: 'resume',
        role: `Resume ${index}`,
        company: `TEST ${country}`,
        country,
        language: languages[index],
      });
      await aDayLater();
    }
    await app.restart();
    await openSavedDocuments(app);
    const more = app.button('More filters');
    const less = app.button('Fewer filters');
    const lines = async () => (await app.filterLines()).length;
    const everything = ['Search', 'Language', 'Company', 'Country', 'Saved from', 'Saved until'];

    await app.resize(2400);
    await app.expect('A wide window', app.filterLines, [everything]);
    await app.expect('More filters', () => more.count(), 0);
    let fields = everything.length;
    for (const width of [1280, 1000, 420]) {
      await app.resize(width);
      await more.waitFor();
      await app.expect(`The lines at ${width} px`, lines, 1);
      const now = (await app.filterLines())[0].length;
      if (now >= fields) {
        throw new Error(`${now} fields at ${width} px, which is not fewer than ${fields}`);
      }
      fields = now;
    }
    // Every filter is one click away, and the one in use comes along when the others go.
    await more.click();
    await app.expect('Every filter', async () => (await app.filterLines()).flat(), everything);
    await app.choose('Country', 'Germany');
    await less.click();
    await app.expect('The filter in use', async () => (await app.filterLines()).flat(), [
      ...(fields > 1 ? ['Search'] : []),
      'Country',
    ]);
    await app.expect('The list', () => titlesOf(app), ['Resume 1']);
    // The number of entries starts where the fields start, with many of them and with one.
    const starts = () =>
      app.page.getByTestId('browse-bar').evaluate((bar) => {
        const left = (node) => Math.round(node.getBoundingClientRect().left);
        return left(bar.querySelector('[role=status]')) - left(bar.querySelector('label'));
      });
    await app.expect('The number of entries', starts, 0);
    await app.resize(1280);
    for (const section of ['Languages', 'Volunteering', 'Skills']) {
      await app.openSection(new RegExp(`^${section}`));
      if (await app.page.getByTestId('browse-bar').count()) {
        await app.expect(`The number of entries in ${section}`, starts, 0);
      }
    }
  },
};
