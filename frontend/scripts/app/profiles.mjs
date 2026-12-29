/** "15. GitHub (GIT)" and "16. LinkedIn (LIN)" of docs/app-tests.md, by number. */
const NOTICE = 'This text has your own edits, which stay until you publish or discard them.';

const readme = (app) => app.page.getByRole('textbox', { name: 'README to publish' });
const readmeText = (app) => readme(app).inputValue();
const onGitHub = (app) => app.service.ask('/api/check/github');
const readmeSection = (app, name) =>
  app.button(name, true, app.page.getByRole('group', { name: 'README sections' }));

/** Opens GitHub once the README there has been read. */
async function openGitHub(app) {
  await app.openSection('GitHub');
  await readme(app).and(app.page.locator(':not([readonly])')).waitFor();
}

/** Opens the details of a repository. */
async function openRepository(app, name) {
  await openGitHub(app);
  await app.button(new RegExp(`^${name}`)).click();
  return app.page.getByRole('listitem').filter({ has: app.page.getByRole('heading', { name }) });
}

const block = (app, name) => app.page.getByRole('article', { name });
const search = (app, what) => app.page.getByPlaceholder(`Search ${what}`);
const INTRO = /^Headline & About/;
const written = (app) => app.page.getByText('Written by AI');

/** Has the headline and the About written, and waits for them. */
async function writeIntro(app) {
  await app.openSection('LinkedIn');
  await app.button(/^Write with AI in all languages/, false, block(app, INTRO)).click();
  await written(app).first().waitFor();
}

/** Has a post about the first entry written. */
async function writePost(app) {
  await app.openSection('LinkedIn');
  await app.page.getByRole('tab', { name: 'Announcement post' }).click();
  await app.page.getByPlaceholder(/^Teammates/).fill('Thank the course.');
  await app.button(/^Write with AI/).click();
  const post = app.page.getByRole('textbox', { name: 'Post draft' });
  await app.expect(
    'The written post',
    async () => (await post.innerText()).includes('A small team, one working model.'),
    true,
  );
  return post;
}

export const profileTests = {
  'GIT-1': async (app) => {
    await openGitHub(app);
    const has = (text) => async () => (await readmeText(app)).includes(text);
    await app.expect('A project in English', has('Aircraft Corrosion Risk Model'), true);
    await app.expect('The English projects', has('Featured Projects'), true);
    const picker = app.page.getByText(/^Projects to feature/).first();
    await picker.click();
    const projects = app.page.getByRole('group', { name: 'Projects to feature' });
    await app.button('Aircraft Corrosion Risk Model', true, projects).click();
    await app.expect('The project left out', has('Aircraft Corrosion Risk Model'), false);
    await readmeSection(app, 'Featured Projects').click();
    await app.expect('The section left out', has('UK Energy Forecasting'), false);
    const english = await readmeText(app);
    await app.showLanguage('FR', app.page.getByRole('group', { name: 'Language of the profile README' }));
    await app.expect('In French', async () => (await readmeText(app)) === english, false);
    await app.expect('The French About', has('À propos'), true);
  },
  'GIT-2': async (app) => {
    await openGitHub(app);
    const current = app.page.getByRole('region', { name: 'Current README on GitHub' });
    await app.page.getByRole('tab', { name: 'Current on GitHub' }).click();
    await app.sees('These are my own words.', current);
    await app.page.getByRole('tab', { name: 'Side by side' }).click();
    await app.sees(current);
    await app.sees(readme(app));
    await app.button('Preview', true).click();
    const preview = (name) => app.page.getByRole('region', { name });
    const suggested = preview('Preview of the README to publish');
    await app.sees('These are my own words.', preview('Preview of the current README on GitHub'));
    // A picture of another site would be asked for here, and that fails every test.
    await app.sees(app.button('Load badges'));
    await app.expect('Pictures from the internet', () => suggested.locator('img[src^="http"]').count(), 0);
  },
  'GIT-3': async (app) => {
    await openGitHub(app);
    const suggestion = await readmeText(app);
    await readme(app).fill('# Written by hand');
    await app.button('Copy Markdown').click();
    const { text } = await app.copied();
    await app.expect('What was copied', async () => text, '# Written by hand');
    await app.button('Discard my edits').click();
    await app.expect('The suggested text', async () => (await readmeText(app)) === suggestion, true);
  },
  'GIT-4': async (app) => {
    await openGitHub(app);
    const before = (await onGitHub(app)).readme;
    const publish = async (what) => {
      await app.button('Publish to GitHub').click();
      await app.sees(app.page.getByRole('alertdialog'));
      const unchanged = (await onGitHub(app)).readme;
      await app.expect('Before the answer', async () => (await onGitHub(app)).readme, unchanged);
      await app.button(/^(Publish|Replace)/, false, app.page.getByRole('alertdialog')).click();
      await app.sees('Published your profile README.');
      await app.expect(what, async () => (await onGitHub(app)).readme === unchanged, false);
    };
    const own = 'My words above.\n\n';
    await publish('The first publication');
    const { readme: made } = await onGitHub(app);
    await app.expect('Something else than before', async () => made === before, false);
    // Words of the person around the part of the app stay.
    await readme(app).fill(`${own}${made}`);
    await publish('The words around it');
    await readmeSection(app, 'About Me').click();
    await publish('Without a section');
    const { readme: last } = await onGitHub(app);
    await app.expect('The own words', async () => last.startsWith(own), true);
    await app.expect('The section left out', async () => last.includes('## About Me'), false);
  },
  'GIT-5': async (app) => {
    await openGitHub(app);
    await app.sees('Repositories (3)');
    await search(app, 'repositories').fill('rocket');
    await app.sees('Repositories (1)');
    await app.button('Clear filters').click();
    await app.choose('Type', 'Forks');
    await app.sees('Repositories (1)');
    await app.button('Clear filters').click();
    await app.button(/^rocket-simulator/).click();
    await app.button('Suggest improvements').click();
    const description = app.field('Description').and(app.page.locator(':visible'));
    await app.expect(
      'The suggestion',
      () => description.inputValue(),
      'Rocket engine simulator (Python) for students.',
    );
    await app.sees('It says what the project is and for whom.');
    await app.expect(
      'The invented website',
      async () => (await app.page.getByRole('main').innerText()).includes('invented.example'),
      false,
    );
  },
  'GIT-6': async (app) => {
    await openRepository(app, 'rocket-simulator');
    await app.button('Suggest improvements').click();
    const pick = (field) => app.page.getByRole('checkbox', { name: `Apply the new ${field}` });
    await app.sees(pick('name').and(app.page.locator(':enabled')));
    await app.expect('The new name is picked', () => pick('name').isChecked(), false);
    await pick('topics').uncheck();
    await pick('description').check();
    await app.button('Update on GitHub').click();
    await app.sees(app.page.getByRole('alertdialog'));
    const stored = async () => (await onGitHub(app)).repositories['rocket-simulator'];
    await app.expect('Before the answer', async () => (await stored()).description, 'My rocket.');
    await app.button(/^Update/, false, app.page.getByRole('alertdialog')).click();
    await app.sees('Updated rocket-simulator on GitHub.');
    const { name, description, topics, homepage } = await stored();
    await app.expect('What changed', async () => [name, description, topics, homepage], [
      'rocket-simulator',
      'Rocket engine simulator (Python) for students.',
      [],
      '',
    ]);
  },
  'GIT-7': async (app) => {
    await openRepository(app, 'rocket-simulator');
    const website = app.field('Website').and(app.page.locator(':visible'));
    const update = app.button('Update on GitHub');
    await website.fill('my site');
    await website.press('Tab');
    await app.sees(app.page.getByRole('alert'));
    await app.expect('The website', () => website.inputValue(), 'my site');
    await website.fill('example.com');
    await website.press('Tab');
    await update.click();
    await app.sees('https://example.com', app.page.getByRole('alertdialog'));
    await app.confirm('Cancel');
    await app.expect(
      'On GitHub',
      async () => (await onGitHub(app)).repositories['rocket-simulator'].homepage,
      '',
    );
  },
  'GIT-8': async (app) => {
    await openGitHub(app);
    await readme(app).fill('# Written by hand');
    await app.sees(NOTICE);
    await app.openSection('LinkedIn');
    await app.restart();
    await openGitHub(app);
    await app.expect('The text', () => readmeText(app), '# Written by hand');
    await app.sees(NOTICE);
    await readmeSection(app, 'About Me').click();
    await app.sees('Discard your edits?', app.page.getByRole('alertdialog'));
    await app.confirm('Cancel');
    await app.expect('The text', () => readmeText(app), '# Written by hand');
    await readmeSection(app, 'About Me').click();
    await app.confirm('Discard');
    await app.expect('The new text', async () => (await readmeText(app)) === '# Written by hand', false);
    await app.seesNo(NOTICE);
  },
  'LIN-1': async (app) => {
    await writeIntro(app);
    const about = block(app, INTRO);
    await app.button('Copy About', true, about).click();
    const { text } = await app.copied();
    await app.expect('Empty lines between the sections', async () => /\S\n\n\S/.test(text), true);
    await app.expect('Its length', async () => text.length > 0 && text.length <= 2600, true);
    await app.sees(app.button('Copied About', true, about));
  },
  'LIN-2': async (app) => {
    await app.openSection('LinkedIn');
    const skills = block(app, /^Skills/);
    await app.button('Copy skill Python', true, skills).click();
    const one = await app.copied();
    await app.expect('One skill', async () => one.text, 'Python');
    await app.button('Copy all', false, skills).click();
    const { text } = await app.copied();
    const names = ['Python', 'C#', 'React'];
    await app.expect('Skills left out', async () => names.filter((name) => !text.includes(name)), []);
  },
  'LIN-3': async (app) => {
    await app.openSection('LinkedIn');
    const project = () => block(app, /UK Energy Forecasting/);
    await search(app, 'blocks').fill('energy');
    for (const copy of await app.button(/^Cop(y|ied) (?!skill|all)/, false, project()).all()) {
      await copy.click();
    }
    await app.openSection(/^Projects/);
    await app.button('Edit UK Energy Forecasting').click();
    const form = await app.entryForm();
    const bullet = form.getByRole('textbox', { name: /^Detailed Bullets/ }).first();
    await bullet.click();
    await app.page.keyboard.press('ControlOrMeta+End');
    await app.page.keyboard.type(' Twice.');
    await app.button('Save Changes').click();
    await form.waitFor({ state: 'hidden' });
    await app.openSection('LinkedIn');
    await search(app, 'blocks').fill('energy');
    await app.sees('Changed since last copy', project());
    await app.button('Show changes', false, project()).first().click();
    await app.sees('Twice.', project().getByTestId('linkedin-diff').locator('ins'));
  },
  'LIN-4': async (app) => {
    await writeIntro(app);
    const about = block(app, INTRO);
    const languages = app.page.getByRole('group', { name: 'Language of the LinkedIn export' });
    for (const [language, headline, text] of [
      ['EN', 'Engineer @ CentraleSupélec', 'I build simulators that engineers trust.'],
      ['FR', 'Ingénieure @ CentraleSupélec', 'Je conçois des simulateurs fiables.'],
      ['PT-BR', 'Engenheira @ CentraleSupélec', 'Eu construo simuladores confiáveis.'],
    ]) {
      await app.showLanguage(language, languages);
      await app.sees(headline, about);
      await app.sees(text, about);
      await app.expect('Over a limit', () => about.getByText('over LinkedIn’s limit').count(), 0);
    }
    const back = app.button(/^Use my Career Database text in all languages/, false, about);
    while (await back.count()) {
      await back.first().click();
    }
    await app.expect('Written by AI', () => written(app).count(), 0);
    await app.seesNo('Eu construo simuladores confiáveis.');
  },
  'LIN-5': async (app) => {
    await app.openSection('LinkedIn');
    const blocks = () => app.page.getByRole('article').count();
    const all = await blocks();
    await app.choose('Section', 'Projects');
    await app.expect('The projects', blocks, 2);
    await app.sees('Blocks (2)');
    await search(app, 'blocks').fill('energy');
    await app.expect('Found', blocks, 1);
    await app.button('Clear filters').click();
    await app.expect('Every block', blocks, all);
    const sort = app.page.getByRole('combobox', { name: 'Sort by' });
    await app.sees(sort);
    const box = app.page.getByTestId('browse-bar');
    await app.expect('Sorting in the box', () => box.getByText('Sort by').count(), 0);
  },
  'LIN-6': async (app) => {
    const post = await writePost(app);
    await app.sees('one working model', post);
    await app.button('Copy post', true).click();
    const { text, html } = await app.copied();
    await app.expect('The bold word', async () => html.includes('<strong>calibrated</strong>'), true);
    await app.expect('Marks in the plain text', async () => /\*\w/.test(text), false);
  },
  'LIN-7': async (app) => {
    await writeIntro(app);
    await writePost(app);
    await app.restart();
    await app.openSection('LinkedIn');
    await app.sees('I build simulators that engineers trust.');
    await app.page.getByRole('tab', { name: 'Announcement post' }).click();
    await app.sees('A small team, one working model.');
    await app.expect(
      'The notes',
      () => app.page.getByPlaceholder(/^Teammates/).inputValue(),
      'Thank the course.',
    );
  },
  'LIN-8': async (app) => {
    await app.openSection('LinkedIn');
    await app.page.getByRole('tab', { name: 'Announcement post' }).click();
    const links = app.page.getByLabel(/^Links at the end/);
    await links.fill('https://example');
    await links.blur();
    await app.sees('Not a web address: https://example');
    await links.fill('https://example.com');
    await links.blur();
    await app.seesNo(/^Not a web address/);
  },
};
