/**
 * Does the tests of MANUAL_TESTS.md that are marked with a robot, as a person would: in a
 * real browser, with the real service behind it, an invented profile in a database in
 * memory, and a model that answers from a script. Nothing real is read, changed or paid.
 *
 *   npm run check:app                  every test it knows
 *   npm run check:app -- TRK-3,PUB     only these tests and areas
 *
 * It needs Chrome, Chromium or Edge (LAYOUT_BROWSER points at one that is not found by
 * itself), the Python environment, pdflatex and Poppler. A picture of the window is kept
 * for every test that fails.
 */
import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { applicationTests } from './app/applications.mjs';
import { databaseTests } from './app/database.mjs';
import { documentTests } from './app/documents.mjs';
import { driveApp } from './app/driver.mjs';
import { restartTests } from './app/restart.mjs';
import { startService } from './app/service.mjs';
import { windowTests } from './app/window.mjs';
import { countOf, findBrowser, inWindow, servePages } from './browser.mjs';

const PAGES_PORT = 5197;
const SERVICE_PORT = 5196;
const PICTURES = join(tmpdir(), 'career-architect-check');
const TESTS = {
  ...windowTests,
  ...databaseTests,
  ...documentTests,
  ...restartTests,
  ...applicationTests,
};

const chosen = (process.argv[2] ?? '').split(',').filter(Boolean);
const names = Object.keys(TESTS).filter(
  (name) => chosen.length === 0 || chosen.some((part) => name === part || name.startsWith(`${part}-`)),
);
if (names.length === 0) {
  console.error(`None of these is known: ${chosen.join(', ')}.`);
  process.exit(2);
}

const browser = findBrowser();
const address = `http://127.0.0.1:${PAGES_PORT}`;
// The pages talk to the service through their own address, as one that is allowed to.
process.env.VITE_API_BASE_URL = address;
const service = await startService(SERVICE_PORT);
const pages = await servePages(PAGES_PORT, {
  proxy: {
    '/api': {
      target: `http://127.0.0.1:${SERVICE_PORT}`,
      headers: { origin: 'http://127.0.0.1:5173' },
    },
  },
});

/** What went wrong in one test, or nothing. */
async function runTest(name, app, faults) {
  faults.length = 0;
  try {
    await service.startOver();
    await app.open();
    await TESTS[name](app);
    return faults[0];
  } catch (error) {
    mkdirSync(PICTURES, { recursive: true });
    const picture = join(PICTURES, `${name}.png`);
    await app.page.screenshot({ path: picture }).catch(() => undefined);
    return `${faults[0] ?? String(error?.stack ?? error).split('\n    at ')[0]}\n  Picture: ${picture}`;
  }
}

try {
  const failed = await inWindow(browser, async (page, context) => {
    const faults = [];
    page.on('pageerror', (error) => faults.push(`The page reported: ${error}`));
    // Nothing may leave the computer, so an attempt is a failure too.
    await context.route(
      (url) => !['127.0.0.1', 'localhost'].includes(url.hostname) && url.protocol !== 'blob:',
      (route) => {
        faults.push(`The app asked the internet for ${route.request().url()}`);
        return route.abort();
      },
    );
    await context.route(`${address}/nothing`, (route) =>
      route.fulfill({ contentType: 'text/html', body: '' }),
    );
    const app = driveApp(page, address, service);
    const problems = [];
    for (const name of names) {
      const started = Date.now();
      const problem = await runTest(name, app, faults);
      const seconds = ((Date.now() - started) / 1000).toFixed(1);
      console.log(problem ? `❌ ${name}: ${problem}` : `✅ ${name} (${seconds} s)`);
      if (problem) {
        problems.push(name);
      }
    }
    return problems;
  });
  console.log(
    failed.length === 0
      ? `${countOf(names.length, 'manual test')} passed.`
      : `${failed.length} of ${countOf(names.length, 'manual test')} failed: ${failed.join(', ')}.`,
  );
  process.exitCode = failed.length === 0 ? 0 : 1;
} finally {
  await pages.close();
  await service.stop();
}
