/** The rest of "4. Career sections (SEC)" of docs/app-tests.md: what an entry is made of. */

const PROJECT = 'TEST Rocket Simulator';
/** What a filled language is called where its text is written. */
const LANGUAGES = { FR: 'French', 'PT-BR': 'Portuguese (Brazil)' };
const named = (scope, label) => scope.getByRole('textbox', { name: new RegExp(`^${label}`) });
const create = (app) => app.button('Create Entry').click();
const saved = (app) => app.page.getByRole('region', { name: 'Saved changes' });
const projectCalled = async (app, name) =>
  (await app.profile()).projects.filter((project) => project.name.en === name);

/** A new project with what it cannot be saved without. */
async function fillProject(app, name = PROJECT) {
  const form = await app.openForm('Projects', 'Project');
  await named(form, 'Project Name').fill(name);
  await app.field('Start Date (YYYY-MM) *', form).fill('2025-09');
  await app.field('End Date (YYYY-MM)', form).fill('2025-12');
  return form;
}

async function saveProject(app, name) {
  const form = await fillProject(app, name);
  await create(app);
  await form.waitFor({ state: 'hidden' });
  return app.button(`Edit ${name ?? PROJECT}`);
}

/** Opens the form for a skill from inside a project. */
async function newSkill(app) {
  const project = await app.openForm('Projects', 'Project');
  await app.button('New Skill', false, project).click();
  const skill = app.page.getByRole('dialog', { name: 'Add Skill' });
  await skill.waitFor();
  return skill;
}

/** Opens a list and reads what it offers. */
async function offers(app, label, scope) {
  const list = scope.getByRole('combobox', { name: label, exact: true });
  await list.or(app.button(`${label}: `, false, scope)).first().click();
  const options = app.page.getByRole('option');
  await options.first().waitFor();
  const names = (await options.allInnerTexts()).map((text) => text.trim());
  await app.page.keyboard.press('Escape');
  return names;
}

export const entryTests = {
  'SEC-2': async (app) => {
    await app.openSection(/^Projects/);
    await app.button('Edit UK Energy Forecasting').click();
    const form = await app.entryForm();
    const bullet = named(form, 'Detailed Bullets').first();
    const { keyboard } = app.page;
    const html = () => bullet.evaluate((node) => node.innerHTML);
    const words = () => bullet.innerText().then((text) => text.replaceAll('\u200B', '').trim());
    await bullet.click();
    await keyboard.press('ControlOrMeta+a');
    await keyboard.type('Fast');
    await keyboard.press('ControlOrMeta+a');
    await keyboard.press('ControlOrMeta+b');
    await app.expect('A bold word', async () => /<strong>Fast</.test(await html()), true);
    await keyboard.press('End');
    await keyboard.type(' exact');
    await keyboard.press('ControlOrMeta+Shift+ArrowLeft');
    await keyboard.press('ControlOrMeta+i');
    await app.expect('An italic word', async () => /<em>exact</.test(await html()), true);
    await keyboard.press('End');
    // Written with its marks, the spaces around them stay.
    await keyboard.type(' in *Python* and **C++** daily');
    const written = 'Fast exact in Python and C++ daily';
    await app.expect('The words', words, written);
    await keyboard.press('ControlOrMeta+z');
    await app.expect('After undoing', words, written.replace(' daily', ''));
    await keyboard.press('ControlOrMeta+Shift+z');
    await app.expect('After redoing', words, written);
    await keyboard.press('ControlOrMeta+a');
    await app.pasteText(
      '<h1 style="color:red">Pasted <b>bold</b> <i>slanted</i> <u>text</u></h1>',
      'Pasted bold slanted text',
    );
    await app.expect('The pasted words', words, 'Pasted bold slanted text');
    await app.expect(
      'What is left of the formatting',
      async () => {
        const left = await html();
        return [/<strong>/, /<em>/, /<h1|<u\b|red/].map((kind) => kind.test(left));
      },
      [true, true, false],
    );
  },
  'SEC-3': async (app) => {
    const form = await fillProject(app);
    const brief = named(form, 'Brief Description');
    await brief.fill('Simulates a launch.');
    for (const [language, text] of [['FR', 'Simule un lancement.'], ['PT-BR', 'Simula um lançamento.']]) {
      await app.showLanguage(language, form);
      await app.sees('Simulates a launch.', form);
      const mark = form.getByRole('img', { name: `${LANGUAGES[language]}: filled` });
      const filled = await mark.count();
      await brief.fill(text);
      await app.expect('The texts with a check in this language', () => mark.count(), filled + 1);
      await app.sees('Simulates a launch.', form);
    }
    await create(app);
    await form.waitFor({ state: 'hidden' });
    await app.expect('The texts', async () => (await projectCalled(app, PROJECT))[0].briefDescription, {
      en: 'Simulates a launch.',
      fr: 'Simule un lancement.',
      'pt-br': 'Simula um lançamento.',
    });
  },
  'SEC-4': async (app) => {
    const form = await fillProject(app);
    await app.button('Python', true, form).click();
    await app.button('New Skill', false, form).click();
    const skill = app.page.getByRole('dialog', { name: 'Add Skill' });
    await named(skill, 'Skill Name').fill('TEST Skill');
    await app.choose('Sub-Category', 'Languages', skill);
    await app.button('Create Entry', false, skill).click();
    await skill.waitFor({ state: 'hidden' });
    await app.sees('Linked Tech Stack Skills (2 selected)', form);
    await create(app);
    await form.waitFor({ state: 'hidden' });
    const linked = async () => (await projectCalled(app, PROJECT))[0].techStackRefs.length;
    await app.expect('The linked skills', linked, 2);
    await app.openSection(/^Skills/);
    await app.deleteEntry('TEST Skill', 'Skill');
    await app.sees(/unlinked/i, saved(app));
    await app.expect('The linked skills', linked, 1);
  },
  'SEC-5': async (app) => {
    await saveProject(app);
    const dialog = app.page.getByTestId('duplicate-entry-dialog');
    const form = await fillProject(app);
    await create(app);
    await app.sees('Already in Projects', dialog);
    await app.button('OK', true, dialog).click();
    await named(form, 'Project Name').fill(`${PROJECT}s`);
    await create(app);
    await app.sees('A similar entry is already in Projects', dialog);
    await app.sees(app.button('Review & update it', false, dialog));
    await app.expect('Before the choice', async () => (await app.profile()).projects.length, 3);
    await app.button('Add as new', false, dialog).click();
    await form.waitFor({ state: 'hidden' });
    await app.expect('After it', async () => (await app.profile()).projects.length, 4);
  },
  'SEC-6': async (app) => {
    // One project may be shown, and one is.
    const profile = await app.profile();
    const { _id, name } = profile.projects[0];
    await app.openSection('Profile Core');
    await app.button('Edit Profile Core').click();
    await app.field('Projects Shown on Website (max)').fill('1');
    await app.field('Profile Picture Path').fill('');
    await app.button('Save Core Profile').click();
    await app.sees(app.button('Edit Profile Core'));
    const show = async (title, isNew) => {
      const form = isNew ? await fillProject(app, title) : await app.entryForm();
      await app.button(/Portfolio Website/, false, form).click();
      await form.getByLabel('Show on website (pllima.com)').setChecked(true);
      await app.button(isNew ? 'Create Entry' : 'Save Changes').click();
      return form;
    };
    const shown = async () =>
      (await app.profile()).projects
        .filter(({ metadata }) => metadata.showOnWebsite)
        .map((project) => project.name.en);
    await app.openSection(/^Projects/);
    await app.button(`Edit ${name.en}`).click();
    const first = await show();
    const dialog = app.page.getByTestId('website-slot-dialog');
    await dialog.or(app.button(`Edit ${name.en}`)).first().waitFor();
    await first.waitFor({ state: 'hidden' });
    await app.expect('The one that is shown', shown, [name.en]);
    const second = await show(PROJECT, true);
    await app.sees('The website shows up to 1 project', dialog);
    await app.button('Save without showing it', false, dialog).click();
    await second.waitFor({ state: 'hidden' });
    await app.expect('Still shown', shown, [name.en]);
    const third = await show('TEST Glider', true);
    await dialog.getByRole('checkbox').first().check();
    await app.button('Hide & save', false, dialog).click();
    await third.waitFor({ state: 'hidden' });
    await app.expect('Shown instead', shown, ['TEST Glider']);
    await app.expect('The hidden one is kept', async () => (await app.profile()).projects.some((project) => project._id === _id), true);
  },
  'SEC-9': async (app) => {
    const area = await app.openForm('Focus Areas', 'Focus Area');
    const icons = area.getByRole('listbox', { name: 'Lucide icon gallery' }).getByRole('option');
    await area.getByLabel('Search Lucide icons').fill('rocket');
    await icons.first().click();
    await app.expect('The chosen icon', () => icons.first().getAttribute('aria-selected'), 'true');
    await named(area, 'Title').fill('TEST Rockets');
    await create(app);
    await area.waitFor({ state: 'hidden' });
    await app.expect('The icon', async () => (await app.profile()).focusAreas.at(-1).icon.toLowerCase(), 'rocket');

    const language = await app.openForm('Languages', 'Language');
    await named(language, 'Language').first().fill('TEST Italian');
    await app.choose('Framework / Standard', 'CEFR (Common European Framework)', language);
    await app.choose('Proficiency Level (EN)', 'Fluent – C1', language);
    const label = named(language, 'Localized Level Label');
    for (const [locale, text] of [['EN', 'Fluent – C1'], ['FR', 'Courant – C1'], ['PT-BR', 'Fluente – C1']]) {
      await app.showLanguage(locale, language);
      await app.expect(`The level in ${locale}`, () => label.inputValue(), text);
    }
    await create(app);
    await language.waitFor({ state: 'hidden' });

    const award = await app.openForm('Achievements', 'Achievement');
    await app.expect('The outcomes', () => offers(app, 'Outcome', award), [
      'Decided from the award or role',
      'Prize, medal, ranking or selection',
      'Took part only',
    ]);
    await app.button('Cancel', true, award).click();
  },
  'SEC-11': async (app) => {
    const { keyboard } = app.page;
    const form = await app.openForm('Projects', 'Project');
    const calendar = app.page.getByRole('dialog', { name: 'Choose the start date' });
    const start = app.field('Start Date (YYYY-MM) *', form);
    const year = new Date().getFullYear();
    await app.button('Choose the start date', true, form).click();
    await app.button('Previous year', true, calendar).click();
    await app.button(`${year - 1}, choose another year`, true, calendar).click();
    await app.button('Earlier years', true, calendar).click();
    const earlier = calendar.getByRole('group', { name: 'Years' }).getByRole('button').first();
    const chosen = (await earlier.innerText()).trim();
    await app.expect('Further back', async () => Number(chosen) < year - 5, true);
    await earlier.click();
    await calendar.getByRole('group', { name: 'Months' }).getByRole('button').nth(8).click();
    await calendar.waitFor({ state: 'hidden' });
    await app.expect('The month', () => start.inputValue(), `${chosen}-09`);

    await app.button('Choose the start date', true, form).click();
    for (const key of ['PageDown', 'PageUp', 'PageDown', 'ArrowRight', 'ArrowDown', 'ArrowLeft']) {
      await keyboard.press(key);
    }
    await keyboard.press('Enter');
    await calendar.waitFor({ state: 'hidden' });
    await app.expect('The month chosen with the keyboard', () => start.inputValue(), `${Number(chosen) + 1}-12`);

    await start.fill(`${year - 1}-09`);
    await app.button('Choose the end date', true, form).click();
    const ends = app.page.getByRole('dialog', { name: 'Choose the end date' });
    const months = ends.getByRole('group', { name: 'Months' }).getByRole('button');
    await app.button('Previous year', true, ends).click();
    await app.sees(String(year - 1), ends);
    await app.expect(
      'The months before the start',
      () => months.evaluateAll((all) => all.map((month) => month.ariaDisabled === 'true')),
      Array.from({ length: 12 }, (_, index) => index < 8),
    );
    await keyboard.press('Escape');
  },
  'SEC-13': async (app) => {
    const form = await app.openForm('Achievements', 'Achievement');
    await named(form, 'Event / Award Name').fill('TEST Rocket Contest');
    const field = named(form, 'Dates Issued');
    const dates = () =>
      form.getByRole('list', { name: 'Dates issued' }).getByRole('listitem').allInnerTexts()
        .then((all) => all.map((text) => text.replace('×', '').trim()));
    await app.button('Choose a date of issue', true, form).click();
    const calendar = app.page.getByRole('dialog', { name: 'Choose a date of issue' });
    await calendar.getByRole('group', { name: 'Months' }).getByRole('button').first().click();
    const january = `${new Date().getFullYear()}-01`;
    await app.expect('After choosing', dates, [january]);
    await field.fill('2025-06');
    await field.press('Enter');
    await app.expect('After typing', dates, [january, '2025-06']);
    for (const [date, left] of [[january, ['2025-06']], ['2025-06', []]]) {
      await app.button(`Remove date ${date}`, true, form).click();
      await app.expect('After removing', dates, left);
    }
    await create(app);
    await app.sees(form.getByRole('alert'));
    await app.expectFocus('The dates', field);
  },
  'SEC-14': async (app) => {
    const form = await app.openForm('Education', 'Education Entry');
    const country = app.button('Country: ', false, form);
    const search = async (text) => {
      await country.click();
      await app.page.keyboard.type(text);
      await app.page.getByRole('option').first().waitFor();
      return app.page.getByRole('option').first().innerText();
    };
    await search('alle');
    await app.page.keyboard.press('Enter');
    for (const [language, name] of [['EN', 'Germany'], ['FR', 'Allemagne'], ['PT-BR', 'Alemanha']]) {
      await app.showLanguage(language, form);
      await app.expect(language, async () => (await country.innerText()).trim(), name);
    }
    await app.showLanguage('EN', form);
    await app.expect('The first for usa', async () => (await search('usa')).trim(), 'United States');
    await app.page.keyboard.press('Escape');
  },
  'SEC-15': async (app) => {
    const skill = await newSkill(app);
    const levels = await offers(app, 'Proficiency Level (Optional)', skill);
    await app.expect('The levels', async () => levels.length, 6);
    await app.expect(
      'A new skill has none',
      () => skill.getByRole('combobox', { name: 'Proficiency Level (Optional)' }).getAttribute('data-value'),
      '',
    );
    await named(skill, 'Skill Name').fill('TEST Skill');
    const website = app.button(/Portfolio Website/, false, skill);
    await website.click();
    const order = skill.getByRole('spinbutton', { name: 'Display Order' });
    await order.fill('1.5');
    await website.click();
    await app.sees(order);
    await app.sees(skill.getByRole('alert'));
    await app.button('Create Entry', false, skill).click();
    await app.expect('The order', () => order.inputValue(), '1.5');
    await app.expect('The skills', async () => (await app.profile()).skills.length, 4);
    await order.fill('2');
    await website.click();
    await order.waitFor({ state: 'hidden' });
  },
  'SEC-17': async (app) => {
    const form = await app.openForm('Languages', 'Language');
    await named(form, 'Language').first().fill('TEST Italian');
    const level = form.getByRole('combobox', { name: /^Proficiency Level/ });
    const label = named(form, 'Localized Level Label');
    await app.expect('The level of a new language', () => label.inputValue(), '');
    await app.choose('Framework / Standard', 'CEFR (Common European Framework)', form);
    await app.choose('Proficiency Level (EN)', 'Fluent – C1', form);
    await app.expect('Its level', () => label.inputValue(), 'Fluent – C1');
    await app.choose('Framework / Standard', 'ILR (Interagency Language Roundtable)', form);
    await app.expect('With another framework', () => label.inputValue(), '');
    await app.expect('The list of levels', () => level.innerText().then((text) => text.trim()), 'Choose a level');
    await app.choose('Framework / Standard', 'Custom Framework', form);
    await create(app);
    await app.expect(
      'The name of the framework is asked for',
      () => app.field('Custom Framework Name *', form).getAttribute('aria-invalid'),
      'true',
    );
    await app.button('Cancel', true, form).click();
    await form.waitFor({ state: 'hidden' });
    await app.expect('The languages', async () => (await app.profile()).languages.length, 2);
  },
  'SEC-18': async (app) => {
    const skill = await newSkill(app);
    const group = app.button('Sub-Category: ', false, skill);
    const options = app.page.getByRole('option');
    await group.click();
    await app.page.keyboard.type('languages');
    await app.expect('What is found', () => options.allInnerTexts().then((all) => all.map((text) => text.trim())), ['Languages']);
    await app.page.keyboard.press('Enter');
    await app.expect('The group', () => group.innerText().then((text) => text.trim()), 'Languages');
    await group.click();
    await app.page.keyboard.type('TEST Group');
    await app.sees(app.page.getByRole('option', { name: 'Add “TEST Group”' }));
    await app.page.keyboard.press('Enter');
    await app.expect('The new group', () => group.innerText().then((text) => text.trim()), 'TEST Group');
  },
  'SEC-19': async (app) => {
    const form = await app.openForm('Education', 'Education Entry');
    await named(form, 'Institution').first().fill('TEST Institute');
    await named(form, 'Degree / Program').fill('TEST Course');
    await app.field('Start Date (YYYY-MM) *', form).fill('2025-01');
    await form.getByLabel('Present').uncheck();
    await app.field('End Date (YYYY-MM)', form).fill('2025-02');
    await app.choose('Country', 'Germany', form);
    await app.choose('Education Type', 'Language Course', form);
    const country = app.button('Country: ', false, form);
    const type = form.getByRole('combobox', { name: 'Education Type' });
    for (const [language, locale, germany, course] of [
      ['FR', 'fr', 'Allemagne', 'Cours de langue'],
      ['PT-BR', 'pt-BR', 'Alemanha', 'Curso de idiomas'],
    ]) {
      await app.showLanguage(language, form);
      await app.expect('The country', () => country.innerText().then((text) => text.trim()), germany);
      await app.expect('The type', () => type.innerText().then((text) => text.trim()), course);
      // The first one is "no country".
      const countries = (await offers(app, 'Country', form)).slice(1);
      await app.expect('Germany is offered', async () => countries.includes(germany), true);
      const { compare } = new Intl.Collator(locale);
      const misplaced = countries.filter((name, at) => at > 0 && compare(countries[at - 1], name) > 0);
      await app.expect('The countries out of order', async () => misplaced, []);
      await app.expect('The types', async () => (await offers(app, 'Education Type', form)).includes(course), true);
    }
    await create(app);
    await form.waitFor({ state: 'hidden' });
    await app.showLanguage('FR', app.page.getByRole('main'));
    await app.sees('Allemagne');
    await app.sees('Cours de langue');
    await app.expect('The filter', async () => (await offers(app, 'Type', app.page)).includes('Cours de langue'), true);
  },
  'SEC-20': async (app) => {
    const titles = () =>
      app.button(/^Edit /).evaluateAll((all) => all.map((node) => node.ariaLabel.replace('Edit ', '')));
    const contest = 'TEST Rocket Contest';
    const form = await app.openForm('Achievements', 'Achievement');
    await named(form, 'Event / Award Name').fill(contest);
    await named(form, 'Award or Role').fill('Participant');
    await named(form, 'Dates Issued').fill('2026-07');
    await named(form, 'Dates Issued').press('Enter');
    await create(app);
    await form.waitFor({ state: 'hidden' });
    await app.sees('Took part only', app.page.getByRole('main'));
    await app.choose('Outcome', 'Took part only');
    await app.expect('Those who took part', titles, [contest]);
    await app.choose('Outcome', 'Prize, medal, ranking or selection');
    await app.expect('The results', async () => (await titles()).includes(contest), false);
    await app.button('Clear filters').click();
    await app.choose('Sort by', 'Outcome');
    await app.expect('The first by outcome', async () => (await titles()).at(-1), contest);
    await app.button(/^Sort (as|des)cending/).click();
    await app.expect('The other way', async () => (await titles())[0], contest);
    await app.button(`Edit ${contest}`).click();
    const edited = await app.entryForm();
    await app.choose('Outcome', 'Prize, medal, ranking or selection', edited);
    await app.button('Save Changes').click();
    await edited.waitFor({ state: 'hidden' });
    await app.expect('The label', () => app.page.getByRole('main').getByText('Took part only').count(), 0);
    await app.deleteEntry(contest, 'Achievement');
    await app.seesNo(app.button(`Edit ${contest}`));
  },
  'SEC-21': async (app) => {
    const interest = 'TEST Kite Flying';
    const note = 'Interests are not shown on the website, so this changes nothing there.';
    const choice = (form) => form.getByRole('checkbox', { name: 'Show on website (pllima.com)' });
    const openWebsite = (form) => app.button(/Portfolio Website/, false, form).click();
    /** What the details of an entry say about the website. */
    const onCard = async (title) => {
      const setting = (await app.openEntry(title)).getByText('Website Visibility', { exact: true });
      return (await setting.locator('..').innerText()).replace(/\s+/g, ' ');
    };
    const form = await app.openForm('Interests', 'Interest');
    await named(form, 'Interest Title').fill(interest);
    await openWebsite(form);
    await app.sees(note, form);
    await app.expect(
      'What is read out with the switch',
      () =>
        choice(form).evaluate(
          (node) => document.getElementById(node.getAttribute('aria-describedby'))?.textContent,
        ),
      note,
    );
    await choice(form).uncheck();
    await create(app);
    await form.waitFor({ state: 'hidden' });
    const stored = async () =>
      (await app.profile()).interests.find(({ title }) => title.en === interest)?.metadata
        .showOnWebsite;
    await app.expect('What is stored', stored, false);
    const onInterest = await onCard(interest);
    await app.expect('The card of the interest', async () => onInterest, `Website Visibility Hidden. ${note}`);
    await app.button(`Edit ${interest}`).click();
    const edited = await app.entryForm();
    await openWebsite(edited);
    await app.expect('The switch', () => choice(edited).isChecked(), false);
    await app.button('Cancel', true, edited).click();
    await edited.waitFor({ state: 'hidden' });
    await app.deleteEntry(interest, 'Interest');
    await app.seesNo(app.button(`Edit ${interest}`));
    const project = await app.openForm('Projects', 'Project');
    await openWebsite(project);
    await app.sees(choice(project));
    await app.expect('The sentence in a project', () => project.getByText(note).count(), 0);
    await app.button('Cancel', true, project).click();
    await project.waitFor({ state: 'hidden' });
    const onProject = await onCard('UK Energy Forecasting');
    await app.expect('The card of a project', async () => /^Website Visibility (Visible|Hidden)$/.test(onProject), true);
  },
  'SEC-22': async (app) => {
    // Most texts of this record are in three languages, as those of its owner.
    const description = { en: 'Every weekend.', fr: 'Chaque week-end.', 'pt-br': 'Todo fim de semana.' };
    for (const title of ['Archery', 'Baking', 'Cycling', 'Drawing', 'Fencing', 'Gardening', 'Hiking', 'Judo']) {
      await app.service.ask('/api/profile/sections/interests', { title: { en: title }, description });
    }
    const complete = {
      name: { en: 'Kite Club' },
      timeline: { startDate: '2024-01', endDate: '2024-02' },
      briefDescription: description,
    };
    await app.service.ask('/api/profile/sections/projects', complete);
    await app.restart();
    const edit = await saveProject(app);
    const card = app.page.getByRole('article', { name: PROJECT, exact: true });
    const cards = () => app.page.getByRole('article').count();
    await app.sees('No description yet', card);
    await app.choose('Completeness', 'Something is missing');
    await app.expect('The incomplete ones', cards, (await app.profile()).projects.length - 1);
    await app.sees('A document can only name it.', await app.openEntry(PROJECT));
    await app.button('Clear filters').click();
    await edit.click();
    const form = await app.entryForm();
    await named(form, 'Brief Description').fill('Simulates a launch.');
    await app.button('Save Changes').click();
    await form.waitFor({ state: 'hidden' });
    await app.sees('Text missing in French and Portuguese (Brazil)', card);
    await edit.click();
    const again = await app.entryForm();
    for (const [language, text] of [['FR', 'Simule un lancement.'], ['PT-BR', 'Simula um lançamento.']]) {
      await app.showLanguage(language, again);
      await named(again, 'Brief Description').fill(text);
    }
    await app.button('Save Changes').click();
    await again.waitFor({ state: 'hidden' });
    await app.expect('What is missing in the end', () => card.getByText(/missing|No description/).count(), 0);
  },
};
