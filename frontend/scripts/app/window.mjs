/** "2. Window, navigation and keyboard (NAV)" of docs/app-tests.md, by number. */
import { PDF_FILE } from './files.mjs';

const VIEWS = [
  'Main Menu',
  'Document Studio',
  'Career Database',
  'Career Intake',
  'Applications',
  'Job Digest',
];
/** Each tile of the Main Menu, and the title of the place it opens. */
const TILES = [
  [/^Document Studio/, 'Document Studio'],
  [/^Career Intake/, 'Career Intake'],
  [/^Applications/, 'Applications'],
  [/^Job Digest/, 'Job Digest'],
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
  'NAV-6': async (app) => {
    const background = () =>
      app.page.evaluate(() => {
        const [red, green, blue] = getComputedStyle(document.body)
          .backgroundColor.match(/[\d.]+/g)
          .map(Number);
        return red + green + blue > 382 ? 'light' : 'dark';
      });
    for (const colorScheme of ['light', 'dark']) {
      await app.page.emulateMedia({ colorScheme });
      await app.expect('The background', background, colorScheme);
    }
  },
  'NAV-9': async (app) => {
    const { pathname } = new URL(app.page.url());
    await app.drop([PDF_FILE], async () => {
      await app.sees("Files can't be dropped here");
      await app.sees(/Document Studio/, app.page.getByTestId('file-drop-overlay'));
    });
    await app.page.getByTestId('file-drop-overlay').waitFor({ state: 'hidden' });
    await app.expect('The page', async () => new URL(app.page.url()).pathname, pathname);
    await app.sees(app.page.getByTestId('main-menu-home'));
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
  // The day of the last look for jobs is left out: a look takes most of a minute.
  'NAV-11': async (app) => {
    const menu = app.page.getByTestId('main-menu-home');
    const applications = app.button(/^Applications/, false, menu);
    /** The numbers on the tile, none of them before the profile is there. */
    const projects = async () => {
      const text = await app.button(/^Projects/, false, menu).innerText();
      return (text.match(/\d+/g) ?? []).map(Number);
    };
    /** The states on the tile, once the numbers of this moment are there. */
    const expectStates = (states) =>
      app.expect(
        'What waits',
        async () =>
          (await applications.innerText()).match(/(Your turn|Waiting for an answer): \d+/g) ?? [],
        states,
      );
    await expectStates([]);
    await app.addApplication();
    await app.openApplications();
    await app.goTo(1);
    await expectStates(['Your turn: 1']);
    await app.openApplications();
    await app.updateStatus('I applied');
    await app.goTo(1);
    await expectStates(['Waiting for an answer: 1']);

    await app.expect('A number on the tile', async () => (await projects()).length > 0, true);
    const [count, gaps = 0] = await projects();
    await app.service.ask('/api/profile/sections/projects', {
      name: { en: 'TEST Kite' },
      timeline: { startDate: '2024-01', endDate: '2024-02' },
    });
    await app.restart();
    await app.expect('The projects with the new one', projects, [count + 1, gaps + 1]);
  },
};
