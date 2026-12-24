/** "2. Window, navigation and keyboard (NAV)" of MANUAL_TESTS.md, by number. */
const VIEWS = [
  'Main Menu',
  'Document Studio',
  'Career Database',
  'Career Intake',
  'Applications',
];
/** Each tile of the Main Menu, and the title of the place it opens. */
const TILES = [
  [/^Document Studio/, 'Document Studio'],
  [/^Career Intake/, 'Career Intake'],
  [/^Applications/, 'Applications'],
  ...[
    'Profile Core',
    'Experiences',
    'Projects',
    'Education',
    'Skills',
    'Languages',
    'Focus Areas',
    'Volunteering',
    'Achievements',
    'Interests',
    'Saved Documents',
    'Visual Media',
    'GitHub',
    'LinkedIn',
  ].map((name) => [new RegExp(`^${name}`), 'Career Database', name]),
];

const expectView = (app, view) =>
  app.expect('The title of the window', () => app.page.title(), `${view} · Career Architect`);

/** Types words one by one, and goes back and forth through them. */
async function undoAndRedo(app, target) {
  const words = ['TEST', ' Rocket', ' Company'];
  await target.click();
  await target.press('End');
  const before = await target.inputValue();
  const steps = [before];
  for (const word of words) {
    await app.page.keyboard.type(word);
    steps.push(await target.inputValue());
  }
  for (const expected of [steps[2], steps[1], steps[0]]) {
    await app.page.keyboard.press('ControlOrMeta+z');
    await app.expect('After undoing', () => target.inputValue(), expected);
  }
  for (const expected of steps.slice(1)) {
    await app.page.keyboard.press('ControlOrMeta+Shift+z');
    await app.expect('After redoing', () => target.inputValue(), expected);
  }
}

export const windowTests = {
  'NAV-1': async (app) => {
    const menu = app.page.getByTestId('main-menu-home');
    for (const [tile, view, section] of TILES) {
      await app.button(tile, false, menu).first().click();
      await expectView(app, view);
      if (section) {
        await app.expect(
          'The open section',
          async () =>
            (await app.page.locator('nav [aria-current="page"]').allInnerTexts()).some((text) =>
              text.startsWith(section),
            ),
          true,
        );
      }
      await app.goTo(1);
      await menu.waitFor();
    }
  },
  'NAV-2': async (app) => {
    for (const [index, view] of VIEWS.entries()) {
      await app.goTo(index + 1);
      await expectView(app, view);
    }
  },
  'NAV-3': async (app) => {
    const list = app.page.getByRole('dialog', { name: 'Keyboard shortcuts' });
    await app.page.keyboard.press('Shift+?');
    await app.sees('Go to the search box', list);
    await app.page.keyboard.press('Escape');
    await app.openSection(/^Projects/);
    const search = app.field('Search Projects');
    await app.page.keyboard.press('/');
    await app.expectFocus('The search box', search);
    await app.button('Keyboard shortcuts').click();
    await list.getByRole('checkbox').uncheck();
    await app.page.keyboard.press('Escape');
    for (const isRestarted of [false, true]) {
      if (isRestarted) {
        await app.restart();
        await app.openSection(/^Projects/);
      }
      await app.page.keyboard.press('/');
      await app.page.keyboard.press('Shift+?');
      await app.page.waitForTimeout(200);
      await app.expect('The list of shortcuts', () => list.count(), 0);
      await app.expect(
        'The search box has the keyboard',
        () => search.evaluate((node) => node === document.activeElement),
        false,
      );
    }
  },
  'NAV-4': async (app) => {
    const { keyboard } = app.page;
    /** Goes on with Tab until a control has the keyboard. */
    const tabTo = async (target) => {
      for (let step = 0; step < 80; step += 1) {
        if (await target.evaluate((node) => node === document.activeElement)) {
          const outline = await target.evaluate((node) => getComputedStyle(node).outlineStyle);
          await app.expect('The mark around what has the keyboard', async () => outline, 'solid');
          return;
        }
        await keyboard.press('Tab');
      }
      throw new Error(`Tab does not reach ${target}`);
    };
    await app.goTo(3);
    const section = app.button(
      /^Interests/,
      false,
      app.page.getByRole('navigation', { name: 'Database sections' }),
    );
    await section.waitFor();
    await tabTo(section);
    await keyboard.press('Enter');
    const edit = app.button('Edit Chess');
    await edit.waitFor();
    await tabTo(edit);
    await keyboard.press('Enter');
    const dialog = app.page.getByTestId('section-item-modal');
    await dialog.waitFor();
    const title = dialog.getByRole('textbox').first();
    await tabTo(title);
    await keyboard.type('TEST ');
    for (let step = 0; step < 30; step += 1) {
      await keyboard.press('Tab');
      await app.expect(
        'The keyboard is in the dialog',
        () => dialog.evaluate((node) => node.contains(document.activeElement)),
        true,
      );
    }
    await keyboard.press('Escape');
    await app.sees('Discard your changes?');
    await tabTo(app.button('Discard', true));
    await keyboard.press('Enter');
    await dialog.waitFor({ state: 'hidden' });
    await app.expectFocus('Where the keyboard was', edit);
    await app.sees('Chess');
  },
  'NAV-10': async (app) => {
    await app.goTo(2);
    await undoAndRedo(app, app.page.getByLabel(/^Company/));
    await app.openSection(/^Projects/);
    await undoAndRedo(app, app.field('Search Projects'));
    await app.openSection('Profile Core');
    await app.button('Edit Profile Core').click();
    await undoAndRedo(app, app.field('Website'));
  },
};
