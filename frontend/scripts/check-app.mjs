/**
 * Does the tests of docs/app-tests.md that are marked with a robot, as a person would: in a
 * real browser, with the real service behind it, an invented profile in a database in
 * memory, and a model that answers from a script. Nothing real is read, changed or paid.
 *
 *   npm run check:app                       every test it knows
 *   npm run check:app -- TRK-3,PUB          only these tests and areas
 *   npm run check:app -- --output app.json  also writes the results to a file, as CI does
 *
 * It needs Chrome, Chromium or Edge (LAYOUT_BROWSER points at one that is not found by
 * itself), the Python environment, pdflatex and Poppler. A picture of the window is kept
 * for every test that fails.
 */
import { mkdirSync } from 'node:fs';
import { availableParallelism, freemem, tmpdir } from 'node:os';
import { join } from 'node:path';
import { applicationTests } from './app/applications.mjs';
import { databaseTests } from './app/database.mjs';
import { digestTests } from './app/digest.mjs';
import { documentTests } from './app/documents.mjs';
import { driveApp, keepCopies, pretendWindow } from './app/driver.mjs';
import { entryTests } from './app/entries.mjs';
import { intakeTests } from './app/intake.mjs';
import { linkTests } from './app/links.mjs';
import { outsideTests } from './app/outside.mjs';
import { profileTests } from './app/profiles.mjs';
import { restartTests } from './app/restart.mjs';
import { startService } from './app/service.mjs';
import { settingsTests } from './app/settings.mjs';
import { studioTests } from './app/studio.mjs';
import { windowTests } from './app/window.mjs';
import { countOf, findBrowser, inWindow, servePages } from './browser.mjs';
import { readArguments, writeResults } from './check-results.mjs';

const FIRST_PORT = 5210;
/** Each side has a service, pages and a browser of its own, and does the next test in line. */
const MOST_SIDES = 4;
/** What a side takes at most, and a little more: without it, the computer only makes room. */
const BYTES_PER_SIDE = 1.2 * 1024 ** 3;
const PICTURES = join(tmpdir(), 'career-architect-check');
const TESTS = {
  ...windowTests,
  ...databaseTests,
  ...entryTests,
  ...documentTests,
  ...studioTests,
  ...intakeTests,
  ...linkTests,
  ...restartTests,
  ...profileTests,
  ...applicationTests,
  ...digestTests,
  ...settingsTests,
  ...outsideTests,
};

const { words, output } = readArguments();
const chosen = (words[0] ?? '').split(',').filter(Boolean);
const names = Object.keys(TESTS).filter(
  (name) => chosen.length === 0 || chosen.some((part) => name === part || name.startsWith(`${part}-`)),
);
if (names.length === 0) {
  console.error(`None of these is known: ${chosen.join(', ')}.`);
  process.exit(2);
}

const browser = findBrowser();
const waiting = [...names];
/** What went wrong in each test that is done: nothing, when it passed. */
const problems = new Map();

/** What went wrong in one test, or nothing. */
async function runTest(name, app, faults) {
  faults.length = 0;
  try {
    await app.open();
    await TESTS[name](app);
    // The pages are stopped at the door; what the service asks for is only noted there.
    const [stray] = await app.service.ask('/api/check/strays');
    return faults[0] ?? (stray && `The service asked the internet for ${stray}`);
  } catch (error) {
    mkdirSync(PICTURES, { recursive: true });
    const picture = join(PICTURES, `${name}.png`);
    await app.page.screenshot({ path: picture }).catch(() => undefined);
    return `${faults[0] ?? String(error?.stack ?? error).split('\n    at ')[0]}\n  Picture: ${picture}`;
  }
}

/** Starts one side, and returns what does its tests and what ends it. */
async function startSide(number) {
  const servicePort = FIRST_PORT + 2 * number;
  const address = `http://127.0.0.1:${servicePort + 1}`;
  // The pages talk to the service through their own address, as one that is allowed to.
  process.env.VITE_API_BASE_URL = address;
  const service = await startService(servicePort);
  const pages = await servePages(
    servicePort + 1,
    {
      proxy: {
        '/api': {
          target: `http://127.0.0.1:${servicePort}`,
          headers: { origin: 'http://127.0.0.1:5173' },
          // The app talks to its service directly, which then sees a page that is gone.
          configure: (proxy) => {
            proxy.on('proxyReq', (request, _asked, answer) => {
              answer.on('close', () => {
                if (!answer.writableFinished) {
                  request.destroy();
                }
              });
            });
          },
        },
      },
    },
    `node_modules/.vite-check-${number}`,
  ).catch(async (error) => {
    await service.stop();
    throw error;
  });

  const work = () =>
    inWindow(browser, async (page, context) => {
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
      await context.addInitScript(keepCopies);
      await context.addInitScript(pretendWindow);
      const app = driveApp(page, address, service);
      for (let name = waiting.shift(); name; name = waiting.shift()) {
        const started = Date.now();
        const problem = await runTest(name, app, faults);
        const seconds = ((Date.now() - started) / 1000).toFixed(1);
        console.log(problem ? `❌ ${name}: ${problem}` : `✅ ${name} (${seconds} s)`);
        problems.set(name, problem ? [problem] : []);
      }
    });
  const stop = async () => {
    await pages.close();
    await service.stop();
  };
  return { work, stop };
}

// The memory that is free, and what a limit for this program and all it starts leaves of it.
const memory = Math.min(freemem(), process.availableMemory?.() ?? Infinity);
const count = Math.min(
  names.length,
  MOST_SIDES,
  Math.max(1, Math.floor(availableParallelism() / 4)),
  Math.max(1, Math.floor(memory / BYTES_PER_SIDE)),
);
const sides = [];
try {
  for (let number = 0; number < count; number += 1) {
    sides.push(await startSide(number));
  }
  await Promise.all(sides.map((side) => side.work()));
  const failed = names.filter((name) => problems.get(name).length > 0);
  console.log(
    failed.length === 0
      ? `${countOf(names.length, 'manual test')} passed.`
      : `${failed.length} of ${countOf(names.length, 'manual test')} failed: ${failed.join(', ')}.`,
  );
  if (output) {
    writeResults(output, names.map((name) => ({ name, problems: problems.get(name) })));
  }
  process.exitCode = failed.length === 0 ? 0 : 1;
} finally {
  await Promise.all(sides.map((side) => side.stop()));
}
