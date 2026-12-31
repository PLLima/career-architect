/**
 * Takes the pictures of the README and the guide again, after the look of the app changed:
 *
 *   npm run screenshots            all of them
 *   npm run screenshots -- studio  only this one
 *
 * It needs what `check:app` needs, and works in the same way: the real service with a database
 * in memory and a model that answers from a script. The person and the companies are invented,
 * and nothing real is read. Look at every picture before you commit it.
 */
import { readFileSync, realpathSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { dayFromToday, driveApp } from './app/driver.mjs';
import { startService } from './app/service.mjs';
import { findBrowser, inWindow, servePages } from './browser.mjs';
import { readArguments } from './check-results.mjs';

const ROOT = resolve(import.meta.dirname, '..', '..');
const FOLDER = join(ROOT, 'docs', 'images');
const PORT = 5230;
const WINDOW = { width: 1280, height: 720 };
/** A README with heavier pictures is slow to open. */
const MOST_BYTES = 250_000;

/** The career that the tests of one-page resumes use, with invented names for every place. */
const PERSON = JSON.parse(
  [
    ['CentraleSupélec', 'Northbridge Institute of Technology'],
    ['https://centralesupelec.fr', 'https://northbridge.test'],
    ['Alliance Française', 'Riverside Language School'],
    ['BRAFITEC', 'Horizon'],
    ['Airbus & IBM Hackathon', 'Open Skies Hackathon'],
    ['Airbus & IBM', 'Skyline Robotics'],
  ].reduce(
    (text, [real, invented]) => text.replaceAll(real, invented),
    readFileSync(join(ROOT, 'tests', 'rich_profile.json'), 'utf8'),
  ),
);
/** Skills first, because the other entries name them. */
const SECTIONS = [
  'skills',
  'languages',
  'education',
  'projects',
  'experiences',
  'volunteering',
  'achievements',
  'interests',
];
const FOCUS_AREAS = [
  ['Rocket', 'Embedded and Real-Time Systems', 'Software that has to be right the first time.'],
  ['ChartLine', 'Applied Machine Learning', 'Models whose probabilities can be trusted.'],
];
/** Each position with what happened to it, the last one first. */
const APPLICATIONS = [
  ['Machine Learning Intern', 'Tidewater Analytics', ['I applied', 'I received an offer']],
  ['Data Engineer', 'Harbor Data Works', ['I applied']],
  [
    'Embedded Software Engineer',
    'Aurora Launch Systems',
    ['I applied', 'I was invited to an interview'],
  ],
];
const MATCHED = { role: 'Robotics Software Intern', company: 'Example Robotics' };
const POSTING =
  'Internship of 6 months in Toulouse with a flexible start date, for 1500 euros a month. You ' +
  'will build simulators in Python and C++, write tests, and present your results to the team. ' +
  "You are studying for a master's degree. Reference TEST-4711.";

const inEveryLanguage = (text) => ({ en: text, fr: text, 'pt-br': text });

/** Adds an entry of the Career Database, or deletes one, as the app does. */
async function change({ service }, method, path, body) {
  const response = await fetch(`${service.address}/api/profile/${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    ...(body && { body: JSON.stringify(body) }),
  });
  if (!response.ok) {
    throw new Error(`${method} ${path} answered ${response.status}: ${await response.text()}`);
  }
  return response.json();
}

/** Puts the invented career in the place of the short one that the service starts with. */
async function enterCareer(app) {
  const profile = await app.profile();
  for (const section of SECTIONS) {
    for (const { _id } of profile[section] ?? []) {
      await change(app, 'DELETE', `sections/${section}/${_id}`);
    }
  }
  const skills = {};
  for (const section of SECTIONS) {
    for (const { _id, techStackRefs = [], ...entry } of PERSON[section]) {
      const refs = techStackRefs.map((skill) => skills[skill]);
      const { item_id } = await change(app, 'POST', `sections/${section}`, {
        ...entry,
        ...(refs.length > 0 && { techStackRefs: refs }),
      });
      if (section === 'skills') {
        skills[_id] = item_id;
      }
    }
  }
  for (const [index, [icon, title, description]] of FOCUS_AREAS.entries()) {
    await change(app, 'POST', 'sections/focusAreas', {
      icon,
      title: inEveryLanguage(title),
      description: inEveryLanguage(description),
      metadata: { displayOrder: index + 1, isActive: true },
    });
  }
}

async function addApplications(app) {
  const { button, field, page } = app;
  for (const [role, company] of APPLICATIONS) {
    await app.addApplication({ role, company });
  }
  await app.restart();
  await app.openApplications();
  for (const [index, [role, , steps]] of APPLICATIONS.entries()) {
    for (const [number, step] of steps.entries()) {
      await button('Update Status', true, app.application(role)).click();
      const dialog = page.getByRole('dialog', { name: 'Update Status' });
      await app.tick(step, dialog);
      await field('Day (optional)', dialog).fill(dayFromToday(3 * number - index - 9));
      await button('Save Status', true, dialog).click();
      await dialog.waitFor({ state: 'hidden' });
    }
  }
  await button('Add Application').click();
  const dialog = page.getByRole('dialog', { name: 'Add Application' });
  await field('Job title', dialog).fill(MATCHED.role);
  await field('Company', dialog).fill(MATCHED.company);
  await app.choose('Country', 'France', dialog);
  await field('Text of the job posting (optional)', dialog).fill(POSTING);
  await button('Save Application', true, dialog).click();
  await dialog.waitFor({ state: 'hidden' });
  await button('Check the Match with AI').click();
  await button('Check Again').waitFor();
  // Its details stay folded away.
  await app.restart();
  await app.openApplications();
}

/** Each picture, from the app with the invented career in it to the view that it shows. */
const PICTURES = {
  // With applications, so that it says what waits.
  'main-menu': async (app) => {
    await addApplications(app);
    await app.goTo(1);
  },
  studio: async (app) => {
    await app.chooseBaseline('Master Reference CV');
    await app.generate();
    await app.button('Split view').click();
    await app.button(/^Compiler & AI Repair/).click();
  },
  'career-database': (app) => app.openSection(/^Projects/),
  applications: addApplications,
  'job-digest': async (app) => {
    await app.goTo(6);
    await app.button('Look for Jobs').click();
    await app.page.getByRole('heading', { name: /new jobs today$/ }).waitFor({ timeout: 60_000 });
    await app.page.getByRole('article').getByRole('button', { name: 'Details' }).first().click();
  },
};

const { words } = readArguments();
const names = words.length > 0 ? words : Object.keys(PICTURES);
const unknown = names.filter((name) => !(name in PICTURES));
if (unknown.length > 0) {
  console.error(`None of the pictures is called ${unknown.join(', ')}.`);
  process.exit(2);
}

const browser = findBrowser();
const address = `http://127.0.0.1:${PORT + 1}`;
process.env.VITE_API_BASE_URL = address;
const service = await startService(PORT);
let pages;
try {
  pages = await servePages(
    PORT + 1,
    {
      proxy: {
        '/api': { target: service.address, headers: { origin: 'http://127.0.0.1:5173' } },
      },
      // The packages can be a link into another working folder.
      fs: { allow: [join(ROOT, 'frontend'), realpathSync(join(ROOT, 'frontend', 'node_modules'))] },
    },
    'node_modules/.vite-screenshots',
  );
  await inWindow(browser, async (page) => {
    const app = driveApp(page, address, service);
    await page.route(`${address}/nothing`, (route) =>
      route.fulfill({ contentType: 'text/html', body: '' }),
    );
    for (const name of names) {
      await app.open();
      await enterCareer(app);
      await app.restart();
      await page.setViewportSize(WINDOW);
      await PICTURES[name](app);
      // Notices, fonts and pages of a PDF arrive a moment later.
      await page.waitForTimeout(1500);
      const path = join(FOLDER, `${name}.png`);
      await page.screenshot({ path });
      const { size } = statSync(path);
      console.log(`${name}.png (${Math.round(size / 1000)} kB)`);
      if (size > MOST_BYTES) {
        throw new Error(`${name}.png has more than ${MOST_BYTES / 1000} kB.`);
      }
    }
  });
} finally {
  await pages?.close();
  await service.stop();
}
