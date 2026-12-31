/** What the checks in a real browser share: which browser, its window, and the app's pages. */
import { existsSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { createServer, searchForWorkspaceRoot } from 'vite';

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

export const countOf = (count, noun) => `${count} ${noun}${count === 1 ? '' : 's'}`;

/** The path of an installed browser; without one, the check ends here. */
export function findBrowser() {
  const browser = BROWSERS.find((path) => path && existsSync(path));
  if (!browser) {
    console.error('No Chrome, Chromium or Edge was found. Set LAYOUT_BROWSER to its path.');
    process.exit(2);
  }
  return browser;
}

/** A folder the browser may write to: Chromium from the Snap store cannot use the system's. */
function profileFolder() {
  const snap = join(homedir(), 'snap', 'chromium', 'common');
  return mkdtempSync(join(existsSync(snap) ? snap : tmpdir(), 'app-check-'));
}

/** Runs `work` in a browser window of its own, which leaves nothing behind. */
export async function inWindow(executablePath, work) {
  const folder = profileFolder();
  const context = await chromium.launchPersistentContext(folder, { executablePath, headless: true });
  try {
    const page = context.pages()[0] ?? (await context.newPage());
    page.setDefaultTimeout(8000);
    // Loading the app's source files is slow on a busy computer, and is not what is checked.
    page.setDefaultNavigationTimeout(60_000);
    const colorScheme = process.env.LAYOUT_COLORS === 'light' ? 'light' : 'dark';
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    return await work(page, context);
  } finally {
    await context.close();
    rmSync(folder, { recursive: true, force: true });
  }
}

/** Serves the app's pages on a port of this computer. Two at a time need a `cacheDir` each. */
export async function servePages(port, options = {}, cacheDir = undefined) {
  const server = await createServer({
    logLevel: 'error',
    cacheDir,
    server: {
      host: '127.0.0.1',
      port,
      strictPort: true,
      hmr: false,
      // In a second folder of the same repository, the packages are a link to the first one.
      fs: { allow: [searchForWorkspaceRoot(process.cwd()), realpathSync('node_modules')] },
      ...options,
    },
  });
  await server.listen();
  return server;
}
