/** Sections 3 and 4 of docs/app-tests.md, Profile Core (COR) and the career sections (SEC). */
const SECTIONS = [
  ['Experiences', 'Experience'],
  ['Projects', 'Project'],
  ['Education', 'Education Entry'],
  ['Skills', 'Skill'],
  ['Languages', 'Language'],
  ['Focus Areas', 'Focus Area'],
  ['Volunteering', 'Volunteering Entry'],
  ['Achievements', 'Achievement'],
  ['Interests', 'Interest'],
];
const HOBBIES = [
  'Archery', 'Baking', 'Cycling', 'Drawing', 'Fencing', 'Gardening', 'Hiking',
  'Judo', 'Kayaking', 'Origami', 'Piano', 'Rowing', 'Sailing', 'Tennis',
];
const PROJECT = 'TEST Rocket Simulator';

async function editCore(app) {
  await app.openSection('Profile Core');
  await app.button('Edit Profile Core').click();
  await app.field('Email *').waitFor();
}

const cards = (app) => app.button(/^Edit /);
const namesOf = (app) =>
  cards(app).evaluateAll((all) => all.map((node) => node.ariaLabel.replace('Edit ', '')));

export const databaseTests = {
  'COR-1': async (app) => {
    await app.openSection('Profile Core');
    await app.sees('ada@example.com');
    await app.expect('The fields', () => app.page.getByRole('textbox').count(), 0);
    await app.button('Edit Profile Core').click();
    await app.field('Email *').fill('another@example.com');
  },
  'COR-2': async (app) => {
    await editCore(app);
    const tagline = app.page.getByRole('textbox', { name: /^Tagline/ });
    await tagline.fill('TEST engineer');
    await app.button(/^fr$/i).first().click();
    await app.expect('The French tagline', async () => (await tagline.innerText()).trim(), '');
    await app.sees('TEST engineer');
    await app.button('Cancel', true).click();
    const discard = app.button('Discard', true);
    if (await discard.isVisible()) {
      await discard.click();
    }
    await app.seesNo('TEST engineer');
  },
  'COR-3': async (app) => {
    for (const words of ['TEST engineer', 'Engineer']) {
      await editCore(app);
      // The invented one is a file name, which could not be saved.
      await app.field('Profile Picture Path').fill('');
      await app.page.getByRole('textbox', { name: /^Tagline/ }).fill(words);
      await app.button('Save Core Profile').click();
      const notice = app.page.getByRole('region', { name: 'Saved changes' });
      await app.sees(/Profile Core/, notice);
      await app.sees(app.button('Open LinkedIn export', true, notice));
      await app.expect('The stored tagline', async () => (await app.profile()).i18n_strings.tagline.en, words);
    }
  },
  'COR-4': async (app) => {
    await editCore(app);
    const email = app.field('Email *');
    for (const wrong of ['', 'ada@example']) {
      await email.fill(wrong);
      await app.button('Save Core Profile').click();
      await app.sees(app.page.getByRole('alert'));
      await app.expectFocus('The email field', email);
    }
    await app.expect('The stored address', async () => (await app.profile()).contact.email, 'ada@example.com');
  },
  'COR-5': async (app) => {
    await editCore(app);
    for (const [label, pasted, short] of [
      ['LinkedIn URL', 'https://www.linkedin.com/in/ada/?locale=en_US', 'linkedin.com/in/ada'],
      ['GitHub URL', 'https://github.com/ada?tab=repositories', 'github.com/ada'],
    ]) {
      await app.field(label).fill(pasted);
      await app.field(label).press('Tab');
      await app.expect(label, () => app.field(label).inputValue(), short);
    }
  },
  'COR-6': async (app) => {
    await editCore(app);
    const wrong = [
      ['Website', 'my site'],
      ['GitHub URL', 'github'],
      ['Profile Picture Path', 'photo.jpg'],
    ];
    for (const [label, text] of wrong) {
      await app.field(label).fill(text);
      await app.field(label).press('Tab');
    }
    await app.button('Save Core Profile').click();
    await app.expect('The errors', () => app.page.getByRole('alert').count(), 3);
    await app.expectFocus('The first wrong field', app.field('Website'));
    for (const [label, text] of wrong) {
      await app.expect(label, () => app.field(label).inputValue(), text);
    }
    await app.field('Website').fill('ada.dev');
    await app.expect('The errors', () => app.page.getByRole('alert').count(), 2);
    await app.expect('The stored website', async () => (await app.profile()).contact.website, 'ada.dev');
  },
  'COR-7': async (app) => {
    await editCore(app);
    const phone = app.field('Phone (Optional)');
    for (const search of ['55', 'braz']) {
      await app.button(/^Country of the phone number/).click();
      await app.page.keyboard.type(search);
      await app.sees(app.page.getByRole('option', { name: /^Brazil/ }));
      await app.page.keyboard.press(search === 'braz' ? 'Enter' : 'Escape');
    }
    await app.sees(app.button(/^Country of the phone number: Brazil/));
    await phone.fill('');
    await app.expect(
      'The example is a Brazilian number',
      async () => /^\(?\d{2}\)? 9/.test(await phone.getAttribute('placeholder')),
      true,
    );
    await phone.fill('11961234567');
    await phone.press('Tab');
    await app.expect('The number', () => phone.inputValue(), '(11) 96123-4567');
  },
  'COR-8': async (app) => {
    await editCore(app);
    const phone = app.field('Phone (Optional)');
    await phone.fill('+44 20 7946 0000');
    await app.sees(app.button(/^Country of the phone number: United Kingdom/));
    await phone.press('Tab');
    await app.expect('The number', () => phone.inputValue(), '020 7946 0000');
    await phone.fill('020 7946 000');
    await phone.press('Tab');
    const refusal = 'This number does not exist in the chosen country. Check its digits.';
    await app.sees(refusal);
    await phone.fill('+55 06 72 43 46 11');
    await phone.press('Tab');
    await app.sees(refusal);
    await app.sees(app.button(/^Country of the phone number: Brazil/));
    await phone.fill('11 9612');
    await app.sees(app.button(/^Country of the phone number: Brazil/));
  },
  'COR-9': async (app) => {
    const number = '+33 7 98 76 54 32';
    await editCore(app);
    const phone = app.field('Phone (Optional)');
    await phone.fill('');
    await app.button(/^Country of the phone number/).click();
    await app.page.keyboard.type('france');
    await app.page.keyboard.press('Enter');
    await phone.fill('0798765432');
    // The invented one is a file name, which could not be saved.
    await app.field('Profile Picture Path').fill('');
    await app.button('Save Core Profile').click();
    await app.sees(number, app.page.getByTestId('profile-core-readonly'));
    await app.expect('The stored number', async () => (await app.profile()).contact.phone, number);
    await app.chooseBaseline('Master Reference CV');
    await app.generate();
    const pages = app.page.getByRole('region', { name: 'PDF pages' });
    await app.expect(
      'The number in the document',
      async () => (await pages.innerText()).replace(/\s+/g, ' ').includes(number),
      true,
    );
  },
  'COR-10': async (app) => {
    await editCore(app);
    const count = app.field('Projects Shown on Website (max)');
    for (const wrong of ['80', '2.5', '']) {
      await count.fill(wrong);
      await app.button('Save Core Profile').click();
      await app.sees('Enter a whole number from 1 to 50.');
      await app.expect('The number', () => count.inputValue(), wrong);
    }
    await count.fill('49');
    await count.press('ArrowUp');
    await count.press('ArrowUp');
    await app.expect('The number', () => count.inputValue(), '50');
    await count.press('ArrowDown');
    await app.expect('The number', () => count.inputValue(), '49');
  },
  'SEC-1': async (app) => {
    const form = await app.openForm('Projects', 'Project');
    await form.getByRole('textbox', { name: /^Project Name/ }).fill(PROJECT);
    await app.field('Start Date (YYYY-MM) *', form).fill('2025-09');
    await app.field('End Date (YYYY-MM)', form).fill('2025-12');
    for (const [index, bullet] of ['Simulated a launch.', 'Tested the engine.'].entries()) {
      await app.button(/^Add .*bullet/i, false, form).first().click();
      await form.getByRole('textbox', { name: /Detailed Bullets/ }).nth(index).fill(bullet);
    }
    await app.button('Create Entry').click();
    await form.waitFor({ state: 'hidden' });
    await app.sees(app.button(`Edit ${PROJECT}`));
    const notice = app.page.getByRole('region', { name: 'Saved changes' });
    await app.sees('Saved a new entry to Projects in your Career Database.', notice);
    await app.sees(app.button('Recreate Generalist Resume', false, notice));
    await app.sees(app.button('Recreate Master CV', false, notice));
    await app.expect('The notices', () => notice.count(), 1);
  },
  'SEC-7': async (app) => {
    for (const [section] of SECTIONS) {
      await app.openSection(new RegExp(`^${section}`));
      const all = await cards(app).count();
      const heading = app.page.getByRole('heading', { name: new RegExp(`^${section} \\(${all}\\)`) });
      await app.sees(heading);
      const sort = app.page.getByRole('combobox', { name: 'Sort by' });
      await app.expect(`${section} can be sorted`, () => sort.count(), all > 1 ? 1 : 0);
      if (all > 1) {
        // Sorting is never in the box of the filters.
        const box = app.page.getByTestId('browse-bar');
        await app.expect('Sorting in the box', () => box.getByText('Sort by').count(), 0);
        await app.sees(`Showing ${all} of ${all} ${section.toLowerCase()}`);
      }
      const search = app.field(`Search ${section}`);
      await search.fill('nothing is called this');
      await app.sees(all ? `No matching entries in ${section}.` : `Nothing in ${section} yet.`);
      await search.fill('');
      await app.expect(`${section} after the search`, () => cards(app).count(), all);
    }
    await app.openSection(/^Skills/);
    await app.choose('Category', 'Soft Skill');
    await app.expect('The soft skills', () => namesOf(app), ['Leadership']);
    await app.button('Clear filters').click();
    await app.expect('Every skill', () => cards(app).count(), 4);
    await app.choose('Sort by', 'Name');
    await app.expect('By name', () => namesOf(app), ['C#', 'Leadership', 'Python', 'React']);
    await app.button('Sort ascending').click();
    await app.expect('The other way', () => namesOf(app), ['React', 'Python', 'Leadership', 'C#']);
    // Pages are offered once there is more than one.
    for (const title of HOBBIES) {
      await app.service.ask('/api/profile/sections/interests', { title: { en: title } });
    }
    await app.restart();
    await app.openSection(/^Interests/);
    const everyone = HOBBIES.length + 1;
    await app.expect('One page', () => cards(app).count(), everyone);
    const pages = app.page.getByRole('navigation', { name: 'Interests pages' });
    await app.choose('Per page', '12', pages);
    await app.expect('The first page', () => cards(app).count(), 12);
    await app.button('Next page', true, pages).click();
    await app.expect('The second page', () => cards(app).count(), everyone - 12);
  },
  'SEC-8': async (app) => {
    const project = 'UK Energy Forecasting';
    await app.openSection(/^Projects/);
    await app.button('Delete', true, await app.openEntry(project)).click();
    await app.confirm('Cancel');
    await app.sees(app.button(`Edit ${project}`));
    await app.deleteEntry(project, 'Project');
    await app.seesNo(app.button(`Edit ${project}`));
    await app.expectFocus('The list', app.page.getByRole('heading', { name: /^Projects \(/ }));
    await app.sees(/LinkedIn/, app.page.getByRole('region', { name: 'Saved changes' }));
    await app.expect('The projects', async () => (await app.profile()).projects.length, 1);
  },
  'SEC-10': async (app) => {
    const form = await app.openForm('Projects', 'Project');
    await form.getByRole('textbox', { name: /^Project Name/ }).fill(PROJECT);
    await app.field('Start Date (YYYY-MM) *', form).fill('2025-09');
    await app.field('End Date (YYYY-MM)', form).fill('2025-12');
    const link = app.field('Project / Repository URL', form);
    await link.fill('example.com/rocket');
    await link.press('Tab');
    await app.expect('The link', () => link.inputValue(), 'https://example.com/rocket');
    await link.fill('not a link');
    await app.button('Create Entry').click();
    await app.sees(form.getByRole('alert'));
    await app.expect('The link', () => link.inputValue(), 'not a link');
    await app.expect(
      'The name',
      () => form.getByRole('textbox', { name: /^Project Name/ }).inputValue(),
      PROJECT,
    );
  },
  'SEC-12': async (app) => {
    const form = await app.openForm('Projects', 'Project');
    await form.getByRole('textbox', { name: /^Project Name/ }).fill(PROJECT);
    const start = app.field('Start Date (YYYY-MM) *', form);
    const end = app.field('End Date (YYYY-MM)', form);
    await start.fill('9/2025');
    await start.blur();
    await app.expect('The start', () => start.inputValue(), '2025-09');
    const create = app.button('Create Entry');
    await start.fill('2025-13');
    await create.click();
    await app.sees(form.getByRole('alert'));
    await app.expectFocus('The start date', start);
    await start.fill('2025-09');
    await end.fill('2025-01');
    await create.click();
    await app.sees(form.getByRole('alert'));
    await app.expectFocus('The end date', end);
    await end.fill('');
    await create.click();
    await app.sees(form.getByRole('alert'));
    await form.getByLabel('Present').check();
    await create.click();
    await form.waitFor({ state: 'hidden' });
    await app.sees(app.button(`Edit ${PROJECT}`));
  },
  'SEC-16': async (app) => {
    // A skill is added inside a project or an experience, and has no button of its own.
    for (const [section, singular] of SECTIONS.filter(([name]) => name !== 'Skills')) {
      const form = await app.openForm(section, singular);
      await app.button('Create Entry').click();
      await app.sees(form.getByRole('alert'));
      await app.expect(
        `The first empty field of ${section} has the keyboard`,
        () => form.evaluate((node) => document.activeElement.getAttribute('aria-invalid') === 'true' && node.contains(document.activeElement)),
        true,
      );
      if (section === 'Interests') {
        await app.button(/^fr$/i, false, form.getByRole('group', { name: 'Modal language' })).click();
        await form.getByRole('textbox', { name: /^Interest Title/ }).fill('TEST Astronomie');
        await app.button('Create Entry').click();
        await form.waitFor({ state: 'hidden' });
        await app.sees(app.button('Edit TEST Astronomie'));
      } else {
        await app.button('Cancel', true, form).click();
        await form.waitFor({ state: 'hidden' });
      }
    }
  },
};
