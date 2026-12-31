/** What docs/app-tests.md does with the settings file and the connection (INS and ERR). */
const JOB = { role: 'Rocket Engineer', company: 'TEST Example Robotics' };
const WRONG_KEY = 'AIza-check-mistyped-key';
const FREE_KEY = 'AIza-check-free-tier';

const problem = (app) => app.page.getByTestId('system-diagnostics-trigger');
const diagnostics = (app) => app.page.getByRole('dialog', { name: 'System Diagnostics' });
const errorBanner = (app) => app.page.getByTestId('error-alert-banner');
const documentTabs = (app) => app.page.getByRole('tablist', { name: 'Documents' });

/** What only the settings file should hold, and what only a developer can read. */
const NOT_FOR_PEOPLE =
  /mongodb:|127\.0\.0\.1|localhost|https?:|check-password|AIza|degraded|unconfigured|[A-Z]+_[A-Z]+|\w+(Error|Exception)\b|Errno|\bURI\b/;

/** Fails when a text shows a setting, a key, an address or the name of an error. */
const isForPeople = (app, what, text) =>
  app.expect(what, async () => NOT_FOR_PEOPLE.exec(text)?.[0] ?? null, null);

/** Generates without an answer to the questions, until the run ends. */
async function run(app) {
  await app.button(/^Generate /).click();
  await app.button('Skip & Generate').click();
}

export const settingsTests = {
  'INS-2': async (app) => {
    await app.startWith({ MONGODB_URI: '', GEMINI_API_KEY: '' }, app.openInWindow);
    await app.expect('The view', () => app.page.title(), 'Main Menu · Career Architect');
    await problem(app).click();
    await app.sees('The database connection is not set up.', diagnostics(app));
    await app.sees('Not set up (Cloud Mode needs it).', diagnostics(app));
    for (const state of ['Not working', 'Not set up', 'Ready']) {
      await app.sees(diagnostics(app).getByText(state, { exact: true }));
    }
    await app.sees('fill in the settings file, save it, and restart', diagnostics(app));
    await isForPeople(app, 'The diagnostics', await diagnostics(app).innerText());
  },
  'INS-3': async (app) => {
    await app.startWith({ MONGODB_URI: '' }, app.openInWindow);
    await problem(app).click();
    await app.button('Open settings folder').click();
    await app.expect(
      'The folders the system was asked to open',
      async () => (await app.askedOfSystem('open_settings_folder')).length,
      1,
    );
    await app.expect('The problems', () => diagnostics(app).getByRole('alert').count(), 0);
  },
  'INS-4': async (app) => {
    await app.startWith({ MONGODB_URI: '', GEMINI_API_KEY: '' });
    await app.sees(problem(app));
    await app.expect('Whose app it is', () => app.page.getByText('Ada Lovelace').count(), 0);
    await app.startWith({});
    const menu = app.page.getByTestId('main-menu-home');
    await app.sees(menu.getByRole('heading', { name: 'Ada Lovelace' }));
    for (const [section, entries] of [['Projects', 2], ['Skills', 4], ['Interests', 1]]) {
      await app.sees(app.button(new RegExp(`^${section}\\D*${entries}\\b`), false, menu));
    }
    for (const view of [1, 2]) {
      await app.goTo(view);
      await app.expect('The problems in the header', () => problem(app).count(), 0);
    }
  },
  'INS-5': async (app) => {
    const checkAgain = app.button('Check the connections again');
    await app.goTo(2);
    await app.expect('The problems with a connection', () => problem(app).count(), 0);
    // A document that cannot be written has the connections checked, too.
    await app.conditions({ offline: true });
    await app.describeJob(JOB);
    await run(app);
    await problem(app).click();
    await app.sees('Your Career Database could not be reached.', diagnostics(app));
    await app.sees('Gemini could not be reached.', diagnostics(app));
    await isForPeople(app, 'The diagnostics', await diagnostics(app).innerText());
    await app.page.keyboard.press('Escape');
    await checkAgain.click();
    await app.expect('While it is checked', () => checkAgain.isEnabled(), true);
    await app.sees(problem(app));
    await app.conditions({});
    await checkAgain.click();
    await problem(app).waitFor({ state: 'hidden' });
  },
  'ERR-2': async (app) => {
    await app.startWith({ GEMINI_API_KEY: WRONG_KEY });
    await app.describeJob(JOB);
    await run(app);
    const error = errorBanner(app);
    await app.sees('API key not valid.', error);
    await app.sees('Check your Cloud API key, or switch to Local Mode.', error);
    await app.sees(app.button('Switch to Local Mode', false, error));
    await app.button('Technical details', false, error).click();
    await app.sees(error.getByRole('region', { name: 'Error details' }));
    await problem(app).click();
    await app.sees(diagnostics(app));
    const shown = await app.page.locator('body').innerText();
    await app.expect('The key on the screen', async () => shown.includes(WRONG_KEY), false);
    await app.startWith({});
    await app.goTo(2);
    await app.button('Continue (1 left)').click();
    await app.button(/^Save & Publish/).and(app.page.locator(':enabled')).waitFor({ timeout: 40_000 });
  },
  'ERR-3': async (app) => {
    await app.startWith({ GEMINI_FREE_API_KEY: FREE_KEY });
    await app.describeJob({ ...JOB, withLetter: true });
    await app.conditions({ credit_ends_at: 'Write a cover_letter.' });
    await run(app);
    const error = errorBanner(app);
    await app.sees('Your project has exceeded its monthly spending cap.', error);
    await app.sees('may use prompts and outputs to improve Google models', error);
    await app.sees(documentTabs(app).getByRole('tab', { name: /^Resume, ready/ }));
    const asked = () => app.service.ask('/api/check/asked');
    const before = (await asked()).length;
    const usedTheOtherKey = async () => (await asked()).some(({ tier }) => tier === 'free');
    await app.expect('Asked with the other key', usedTheOtherKey, false);
    await app.button('Retry with Gemini Free Tier', false, error).click();
    await app.button('Save & Publish Both').and(app.page.locator(':enabled')).waitFor({ timeout: 40_000 });
    const after = (await asked()).slice(before);
    await app.expect(
      'What was asked again',
      async () => after.map(({ tier, text }) => [tier, /^Write a resume\./.test(text)]),
      after.map(() => ['free', false]),
    );
    await app.expect('Something was asked again', async () => after.length > 0, true);
  },
};
