/**
 * Opens every view of the app in a real browser at many window sizes, with
 * invented data and no network, and reports what does not fit: text or controls
 * cut off or outside the window, controls covering one another, and pages that
 * scroll sideways.
 *
 *   npm run check:layout                          every view, every size
 *   npm run check:layout -- result,repos          only these views
 *   npm run check:layout -- all shots/            also saves a picture of each view and size
 *   npm run check:layout -- --output layout.json  also writes the results to a file, as CI does
 *
 * It needs Chrome, Chromium or Edge; LAYOUT_BROWSER points at one that is not
 * found by itself. The app is dark, or light with LAYOUT_COLORS=light.
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { countOf, findBrowser, inWindow, servePages } from './browser.mjs';
import { readArguments, writeResults } from './check-results.mjs';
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

/** What does not fit, and still does not a moment later: a busy computer draws more slowly. */
async function lastingProblems(page) {
  if ((await page.evaluate(findLayoutProblems)).length === 0) {
    return [];
  }
  await page.waitForTimeout(700);
  return page.evaluate(findLayoutProblems);
}

/** Each view with what does not fit in it, at any size: a view is one test. */
function checkScenes(executablePath, names, picturesDir) {
  return inWindow(executablePath, async (page, context) => {
    const views = [];
    page.on('pageerror', (error) => views.at(-1).problems.push(`${error}`));
    await context.route((url) => url.port !== String(PORT), answerRequest);
    const scenes = makeScenes(page, `http://127.0.0.1:${PORT}/`);
    for (const name of names) {
      const problems = [];
      views.push({ name, problems });
      try {
        await scenes.open(name);
      } catch (error) {
        problems.push(`could not be opened (${String(error).split('\n')[0]})`);
        continue;
      }
      for (const [width, height] of SIZES) {
        await scenes.resize(name, width, height);
        for (const problem of await lastingProblems(page)) {
          problems.push(`at ${width} x ${height}: ${problem}`);
        }
        if (picturesDir) {
          await page.screenshot({ path: join(picturesDir, `${name}-${width}.png`) });
        }
      }
    }
    return views;
  });
}

const { words, output } = readArguments();
const [chosen = 'all', picturesDir] = words;
const browser = findBrowser();
if (picturesDir) {
  mkdirSync(picturesDir, { recursive: true });
}
const names = chosen === 'all' ? makeScenes.names : chosen.split(',');
const server = await servePages(PORT);
try {
  const shares = Array.from({ length: WORKERS }, (_, worker) =>
    names.filter((_name, index) => index % WORKERS === worker),
  ).filter((share) => share.length > 0);
  const results = await Promise.all(
    shares.map((share) => checkScenes(browser, share, picturesDir)),
  );
  const views = results.flat();
  const problems = views.flatMap((view) => view.problems.map((problem) => `${view.name}: ${problem}`));
  problems.forEach((problem) => console.log(problem));
  console.log(
    problems.length === 0
      ? `Layout OK: ${countOf(names.length, 'view')} at ${SIZES.length} window sizes.`
      : `${countOf(problems.length, 'layout problem')} in ${countOf(names.length, 'view')}.`,
  );
  if (output) {
    writeResults(output, views);
  }
  process.exitCode = problems.length === 0 ? 0 : 1;
} finally {
  await server.close();
}
