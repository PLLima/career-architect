/**
 * Opens every view of the app in a real browser at many window sizes, with
 * invented data and no network, and reports what does not fit: text or controls
 * cut off or outside the window, controls covering one another, and pages that
 * scroll sideways.
 *
 *   npm run check:layout                 every view, every size
 *   npm run check:layout -- result,repos only these views
 *   npm run check:layout -- all shots/   also saves a picture of each view and size
 *
 * It needs Chrome, Chromium or Edge; LAYOUT_BROWSER points at one that is not
 * found by itself.
 */
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import { answerRequest } from './layout/data.mjs';
import { findLayoutProblems } from './layout/problems.mjs';
import { makeScenes } from './layout/scenes.mjs';

const SIZES = [
  [320, 640],
  [480, 480],
  [640, 800],
  [768, 900],
  [900, 700],
  [1024, 768],
  [1280, 720],
  [1440, 900],
  [1920, 1080],
  [2560, 1440],
];
const PORT = 5198;
const WORKERS = 4;

const BROWSERS = [
  process.env.LAYOUT_BROWSER,
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/snap/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
];

/** A folder the browser may write to: Chromium from the Snap store cannot use the system's. */
function profileFolder() {
  const snap = join(homedir(), 'snap', 'chromium', 'common');
  return mkdtempSync(join(existsSync(snap) ? snap : tmpdir(), 'layout-check-'));
}

async function checkScenes(executablePath, names, picturesDir) {
  const folder = profileFolder();
  const context = await chromium.launchPersistentContext(folder, { executablePath, headless: true });
  const problems = [];
  try {
    const page = context.pages()[0] ?? (await context.newPage());
    page.setDefaultTimeout(8000);
    page.on('pageerror', (error) => problems.push(`${error}`));
    await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
    await context.route((url) => url.port !== String(PORT), answerRequest);
    const scenes = makeScenes(page, `http://127.0.0.1:${PORT}/`);
    for (const name of names) {
      try {
        await scenes.open(name);
      } catch (error) {
        problems.push(`${name}: could not be opened (${String(error).split('\n')[0]})`);
        continue;
      }
      for (const [width, height] of SIZES) {
        await scenes.resize(name, width, height);
        for (const problem of await page.evaluate(findLayoutProblems)) {
          problems.push(`${name} at ${width} x ${height}: ${problem}`);
        }
        if (picturesDir) {
          await page.screenshot({ path: join(picturesDir, `${name}-${width}.png`) });
        }
      }
    }
  } finally {
    await context.close();
    rmSync(folder, { recursive: true, force: true });
  }
  return problems;
}

const countOf = (count, noun) => `${count} ${noun}${count === 1 ? '' : 's'}`;
const [, , chosen = 'all', picturesDir] = process.argv;
const browser = BROWSERS.find((path) => path && existsSync(path));
if (!browser) {
  console.error('No Chrome, Chromium or Edge was found. Set LAYOUT_BROWSER to its path.');
  process.exit(2);
}
if (picturesDir) {
  mkdirSync(picturesDir, { recursive: true });
}
const names = chosen === 'all' ? makeScenes.names : chosen.split(',');
const server = await createServer({
  logLevel: 'error',
  server: { host: '127.0.0.1', port: PORT, strictPort: true, hmr: false },
});
await server.listen();
try {
  const shares = Array.from({ length: WORKERS }, (_, worker) =>
    names.filter((_name, index) => index % WORKERS === worker),
  ).filter((share) => share.length > 0);
  const results = await Promise.all(
    shares.map((share) => checkScenes(browser, share, picturesDir)),
  );
  const problems = results.flat();
  problems.forEach((problem) => console.log(problem));
  console.log(
    problems.length === 0
      ? `Layout OK: ${countOf(names.length, 'view')} at ${SIZES.length} window sizes.`
      : `${countOf(problems.length, 'layout problem')} in ${countOf(names.length, 'view')}.`,
  );
  process.exitCode = problems.length === 0 ? 0 : 1;
} finally {
  await server.close();
}
