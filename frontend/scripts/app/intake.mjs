/** "6. Career Intake (INT)" of docs/app-tests.md, and what is cleared there, by number. */
import { LONG_PDF_FILE, NOTES_FILE, PDF_FILE, SCREENSHOT, WRONG_FILE } from './files.mjs';

const PROJECT = 'TEST Rocket Simulator';
const notesField = (app) => app.page.getByPlaceholder(/^Example:/);
const chip = (app, name) => app.button(`Remove ${name}`, true);
const cards = (app) => app.page.getByTestId('intake-draft-review');
const nameIn = (card) => card.getByRole('textbox', { name: /^Project Name/ });
const linkIn = (app, card) => app.field('Project / Repository URL', card);
const storedNames = async (app, section = 'projects', key = 'name') =>
  (await app.profile())[section].map((entry) => entry[key].en);

/** Has entries drafted from notes, and waits for the first card. */
async function draft(app, notes, { target, card = cards(app) } = {}) {
  await app.goTo(4);
  if (target) {
    await app.button(target, true).click();
  }
  await notesField(app).fill(notes);
  await app.button('Draft Entry').click();
  await card.first().waitFor();
  return card.first();
}

const notice = (app) => app.page.getByTestId('intake-commit-banner');

export const intakeTests = {
  'INT-1': async (app) => {
    await app.goTo(4);
    const clear = app.button(/^Clear all notes and attachments/);
    await app.expect('Clear All without notes', () => clear.count(), 0);
    await notesField(app).fill('TEST: I built a rocket simulator.');
    await app.sees(clear);
  },
  'INT-2': async (app) => {
    await app.goTo(4);
    await app.drop([PDF_FILE, NOTES_FILE], () => app.sees('Drop files here'));
    await app.seesNo('Drop files here');
    for (const [file, kind] of [[PDF_FILE, 'PDF'], [NOTES_FILE, 'MD']]) {
      const item = app.page.getByRole('listitem').filter({ has: chip(app, file.name) });
      await app.sees(file.name, item);
      await app.sees(kind, item);
      await app.sees(/\d+ B/, item);
    }
  },
  'INT-3': async (app) => {
    await app.goTo(4);
    await notesField(app).click();
    await app.paste([SCREENSHOT]);
    await app.button(/^Enlarge /).click();
    const large = app.page.getByRole('dialog');
    await app.sees(large);
    await app.page.keyboard.press('Escape');
    await large.waitFor({ state: 'hidden' });
    await notesField(app).click();
    await app.paste([NOTES_FILE]);
    await app.sees(chip(app, NOTES_FILE.name));
    await app.expect('The attachments', () => app.button(/^Remove /).count(), 2);
  },
  'INT-4': async (app) => {
    await app.goTo(4);
    await app.page.getByLabel('Attach images, PDFs or notes').setInputFiles([PDF_FILE, NOTES_FILE]);
    const card = await draft(app, 'TEST: I built a rocket simulator.');
    await app.expect('The cards', () => cards(app).count(), 1);
    await app.sees(card.getByText('To review', { exact: true }));
    const brief = card.getByRole('textbox', { name: /^Brief Description/ });
    for (const [language, text] of [
      ['EN', 'A simulator of a small rocket.'],
      ['FR', 'Un simulateur de petite fusée.'],
      ['PT-BR', 'Um simulador de um pequeno foguete.'],
    ]) {
      await app.showLanguage(language, card);
      await app.expect(language, async () => (await brief.innerText()).trim(), text);
    }
    await app.sees('I drafted one project.', app.page.getByLabel('Assistant reply'));
  },
  'INT-5': async (app) => {
    await app.goTo(4);
    await notesField(app).fill('TEST: my notes');
    await app.drop([NOTES_FILE]);
    await app.sees(chip(app, NOTES_FILE.name));
    await app.drop([WRONG_FILE]);
    await app.sees(new RegExp(WRONG_FILE.name), app.page.getByRole('alert'));
    await app.expect('The attachments', () => app.button(/^Remove /).count(), 1);
    await app.expect('The notes', () => notesField(app).inputValue(), 'TEST: my notes');
  },
  'INT-6': async (app) => {
    const card = await draft(app, 'TEST: I built a rocket simulator.');
    await nameIn(card).fill(`${PROJECT} 2`);
    await app.sees('How exact was the simulation?', card);
    await app.button('Answer in notes', false, card).click();
    await app.expect(
      'The question in the notes',
      async () => (await notesField(app).inputValue()).includes('How exact was the simulation?'),
      true,
    );
    await app.expect('The changed name', () => nameIn(card).inputValue(), `${PROJECT} 2`);
  },
  'INT-7': async (app) => {
    const card = await draft(app, 'TEST: I built a rocket simulator.');
    await card.getByRole('checkbox', { name: /TEST Ansys/ }).uncheck();
    await app.button('Raw JSON', false, card).click();
    await app.expect(
      'The entry as JSON',
      async () => JSON.parse(await card.getByLabel(/^Raw Entry JSON/).inputValue()).name.en,
      PROJECT,
    );
    await app.button('Commit to Career Database').click();
    await notice(app).waitFor();
    const profile = await app.profile();
    const project = profile.projects.find(({ name }) => name.en === PROJECT);
    const linked = project.techStackRefs.map(
      (id) => profile.skills.find((skill) => skill._id === id).name.en,
    );
    await app.expect('Its skills', async () => linked.sort(), ['Python', 'TEST Simulink']);
    await app.expect(
      'The skill turned off',
      async () => profile.skills.some(({ name }) => name.en === 'TEST Ansys'),
      false,
    );
  },
  'INT-8': async (app) => {
    await draft(app, 'TEST: my rocket simulator won a prize.');
    await app.expect('The cards', () => cards(app).count(), 2);
    await app.button('Commit All to Database (2)').click();
    await notice(app).waitFor();
    await app.expect('The drafts left', () => cards(app).count(), 0);
    await app.expect('The project', async () => (await storedNames(app)).includes(PROJECT), true);
    const events = await storedNames(app, 'achievements', 'event');
    await app.expect('The prize', async () => events.includes('TEST Rocket Contest'), true);
  },
  'INT-9': async (app) => {
    const ends = async () =>
      (await app.profile()).projects.find(({ _id }) => _id === 'proj-2').timeline.endDate;
    const card = await draft(app, 'Please change the end date of my energy project to 2026-03.');
    await app.sees('UK Energy Forecasting', card);
    await app.sees(card.getByText('Update', { exact: true }));
    await app.expect('The new end', () => app.field('End Date (YYYY-MM)', card).inputValue(), '2026-03');
    await app.expect('What is stored before', ends, '2026-01');
    await app.button('Update in Career Database').click();
    await app.expect('What is stored after', ends, '2026-03');
    const removal = app.page.getByTestId('intake-delete-review');
    await draft(app, 'Please delete my interest in chess.', { card: removal });
    await app.sees('Remove “Chess” from Interests?', removal);
    await app.sees(removal.getByText('Delete', { exact: true }));
    const interests = async () => (await app.profile()).interests.length;
    await app.expect('The interests before', interests, 1);
    await app.button('Delete from Career Database').click();
    await app.expect('The interests after', interests, 0);
  },
  'INT-10': async (app) => {
    const reply = app.page.getByLabel('Assistant reply');
    await draft(app, 'Are my projects up to date with the rest of my profile?', { card: reply });
    await app.sees('nothing needs to change', reply);
    await app.expect('The cards', () => cards(app).count(), 0);
  },
  'INT-11': async (app) => {
    const before = JSON.stringify(await app.profile());
    const card = await draft(app, 'Write a shorter tagline.', {
      target: 'Tagline & About',
      card: app.page.getByTestId('intake-core-review'),
    });
    const tagline = card.getByRole('textbox', { name: /^Tagline/ });
    for (const [language, text] of [
      ['EN', 'TEST simulator engineer'],
      ['FR', 'TEST ingénieure en simulation'],
      ['PT-BR', 'TEST engenheira de simulação'],
    ]) {
      await app.showLanguage(language, card);
      await app.expect(language, async () => (await tagline.inputValue()).trim(), text);
    }
    await app.button('Discard Draft').click();
    await card.waitFor({ state: 'hidden' });
    await app.expect('The profile', async () => JSON.stringify(await app.profile()), before);
  },
  'INT-12': async (app) => {
    await app.goTo(4);
    await app.button('Import from GitHub').click();
    const dialog = app.page.getByTestId('github-import-dialog');
    const found = dialog.getByRole('checkbox', { name: /^(?!Show forks)/ });
    const repositories = () => found.count();
    await app.sees('In Career Database · Aircraft Corrosion Risk Model', dialog);
    await app.expect('Without the forks', repositories, 2);
    await dialog.getByRole('checkbox', { name: /^Show forks/ }).check();
    await app.expect('With the forks', repositories, 3);
    await dialog.getByRole('searchbox').fill('rocket');
    await app.expect('Found', repositories, 1);
    await found.check();
    await app.button('Attach repository').click();
    await dialog.waitFor({ state: 'hidden' });
    await app.sees(app.button(/^Remove .*rocket-simulator.*\.md$/));
    await app.button('Draft Entry').click();
    await cards(app).waitFor();
  },
  'INT-13': async (app) => {
    const card = await draft(app, 'TEST: my rocket is at example.com/rocket.');
    const link = linkIn(app, card);
    await app.expect('The link', () => link.inputValue(), 'https://example.com/rocket');
    await link.fill('not a link');
    await app.button('Commit to Career Database').click();
    await app.sees(card.getByRole('alert'));
    await app.expect('The link', () => link.inputValue(), 'not a link');
    await app.expect('The projects', async () => (await storedNames(app)).length, 2);
    await app.button('Discard Draft').click();
    await app.expect('The cards', () => cards(app).count(), 0);
  },
  'INT-14': async (app) => {
    const card = await draft(
      app,
      'TEST: I built a rocket simulator. Fill in the link of its repository, too.',
    );
    await app.expect('The link', () => linkIn(app, card).inputValue(), '');
    const apart = card.getByTestId('intake-left-out-link');
    await app.sees('github.com/ada/made-up', apart);
    await app.sees(apart.getByText('Open Link'));
    await app.button('Use This Link', true, apart).click();
    await app.expect('The link', () => linkIn(app, card).inputValue(), 'https://github.com/ada/made-up');
    await app.button('Discard Draft').click();
    await app.expect('The cards', () => cards(app).count(), 0);
  },
  'INT-15': async (app) => {
    await draft(app, 'TEST: I built two projects.');
    await app.expect('The cards', () => cards(app).count(), 2);
    const second = cards(app).nth(1);
    await second.getByText(/^Project Name/).first().click();
    await app.expectFocus('The name in the second card', nameIn(second));
    for (const left of [1, 0]) {
      await app.button('Discard Draft', false, cards(app).first()).click();
      await app.expect('The cards', () => cards(app).count(), left);
    }
  },
  'INT-16': async (app) => {
    const card = await draft(app, 'TEST: in 2025 I built a small rocket simulator.');
    const start = app.field('Start Date (YYYY-MM) *', card);
    await app.expect('The start', () => start.inputValue(), '2025');
    await app.sees(card.getByRole('alert'));
    await app.button('Commit to Career Database').click();
    await app.expectFocus('The start', start);
    await start.fill('2025-09');
    await app.button('Commit to Career Database').click();
    await app.expectFocus('The end', app.field('End Date (YYYY-MM)', card));
    await app.expect('The projects', async () => (await storedNames(app)).length, 2);
    await app.button('Discard Draft').click();
  },
  'INT-19': async (app) => {
    await app.goTo(4);
    const files = [NOTES_FILE, LONG_PDF_FILE];
    await app.page.getByLabel('Attach images, PDFs or notes').setInputFiles(files);
    await draft(app, 'TEST: I built a rocket simulator.');
    const reply = app.page.getByLabel('Assistant reply');
    await app.sees(
      /“brochure\.pdf” is long: only its first 16,000 of [\d,]+ characters were used\. Paste what is missing/,
      reply,
    );
    await app.expect('The files it names', async () => (await reply.innerText()).includes('notes.md'), false);
    await app.button('Discard Draft').click();
  },
  'CLR-9': async (app) => {
    await app.goTo(4);
    await app.page.getByLabel('Attach images, PDFs or notes').setInputFiles(NOTES_FILE);
    const notes = 'TEST: I built two projects.';
    await draft(app, notes);
    await app.button('Commit to Career Database', false, cards(app).first()).click();
    await notice(app).waitFor();
    await app.expect('The cards', () => cards(app).count(), 1);
    await app.expect('The notes', () => notesField(app).inputValue(), notes);
    await app.page.waitForTimeout(2000);
    await app.restart();
    await app.goTo(4);
    await app.expect('The cards after the restart', () => cards(app).count(), 1);
    await app.expect('The notes after it', () => notesField(app).inputValue(), notes);
    await app.sees(chip(app, NOTES_FILE.name));
    await app.button('Discard Draft').click();
    await app.expect('The notes at the end', () => notesField(app).inputValue(), '');
    await app.expect('The files at the end', () => chip(app, NOTES_FILE.name).count(), 0);
  },
  'CLR-10': async (app) => {
    await app.goTo(4);
    await app.page.getByLabel('Attach images, PDFs or notes').setInputFiles(NOTES_FILE);
    await draft(app, 'TEST: I built a rocket simulator.');
    const longer = 'TEST: I built a rocket simulator. It has two engines.';
    await notesField(app).fill(longer);
    await app.button('Commit to Career Database').click();
    await notice(app).waitFor();
    await app.expect('The notes', () => notesField(app).inputValue(), longer);
    await app.sees(chip(app, NOTES_FILE.name));
  },
};
