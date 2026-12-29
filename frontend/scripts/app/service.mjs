/** The real service of the app over invented data (`tests/app_check_service.py`). */
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..', '..', '..');
const PYTHON = [
  process.env.PYTHON,
  join(ROOT, '.venv', 'bin', 'python'),
  join(ROOT, '.venv', 'Scripts', 'python.exe'),
].find((path) => path && existsSync(path));
const START_LIMIT_MS = 30_000;
/** What the installed app finds in its settings folder on the first start. */
const TEMPLATE = readFileSync(join(ROOT, '.env.example'), 'utf8');
/** What a person fills in, invented; `PAID_KEY` of `tests/app_check_google.py`. */
const SETTINGS = {
  MONGODB_URI: 'mongodb://ada:check-password@127.0.0.1:9/check',
  GEMINI_API_KEY: 'AIza-check-paid-account',
  // Nobody listens there, so an Ollama of this computer is never asked.
  OLLAMA_HOST: 'http://127.0.0.1:9',
};
const LATEX = `\\documentclass{article}
\\begin{document}
Ada Lovelace, a saved document.
\\end{document}`;

export async function startService(port) {
  const address = `http://127.0.0.1:${port}`;
  const python = PYTHON ?? (process.platform === 'win32' ? 'python' : 'python3');
  const folder = mkdtempSync(join(tmpdir(), 'app-check-'));
  let program;
  let log = '';

  const ask = async (path, body) => {
    const response = await fetch(`${address}${path}`, {
      ...(body && {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
    });
    if (!response.ok) {
      throw new Error(`${path} answered ${response.status}: ${await response.text()}`);
    }
    return response.json();
  };

  /** Starts it with these settings in its file, as the installed app does. */
  const start = async (settings) => {
    const lines = Object.entries(settings).map(([name, value]) => `${name}=${value}`);
    writeFileSync(join(folder, 'settings.env'), [TEMPLATE, ...lines, ''].join('\n'));
    program = spawn(python, ['-m', 'tests.app_check_service', String(port), folder], {
      cwd: ROOT,
      // It leaves when this end of its input is closed, also when the check is killed.
      env: { ...process.env, CAREER_ARCHITECT_STOP_WITH_APP: '1' },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    for (const stream of [program.stdout, program.stderr]) {
      stream.on('data', (data) => {
        log = `${log}${data}`.slice(-20_000);
      });
    }
    program.on('error', (error) => {
      log += error.message;
    });
    const deadline = Date.now() + START_LIMIT_MS;
    for (;;) {
      if (program.exitCode !== null || Date.now() > deadline) {
        program.kill();
        throw new Error(`The service did not start.\n${log}`);
      }
      try {
        await ask('/api/health');
        return;
      } catch {
        await new Promise((done) => setTimeout(done, 200));
      }
    }
  };
  const end = async () => {
    if (program.exitCode === null) {
      program.stdin.end();
      await once(program, 'exit');
    }
  };

  await start(SETTINGS);
  let hasUsualSettings = true;
  // A document is told apart by its PDF, so every position has its own.
  const artifacts = new Map();
  const artifactFor = async (position) => {
    const key = JSON.stringify(position);
    if (!artifacts.has(key)) {
      const compiled = await ask('/api/latex/compile', { latex_code: LATEX, ...position });
      artifacts.set(key, compiled.artifact_id);
    }
    return artifacts.get(key);
  };

  return {
    address,
    ask,
    /** The bytes of a file that the service shows. */
    file: async (path) => Buffer.from(await (await fetch(`${address}${path}`)).arrayBuffer()),
    log: () => log,
    /** The database as every test starts: the invented profile, and nothing else. */
    async startOver() {
      if (!hasUsualSettings) {
        await this.startAgain();
      }
      await ask('/api/check/start');
    },
    /** Ends it, and starts it with other values in its settings file than the usual ones. */
    async startAgain(others = {}) {
      await end();
      // The next one does not know the PDFs that this one made.
      artifacts.clear();
      hasUsualSettings = false;
      await start({ ...SETTINGS, ...others });
      hasUsualSettings = Object.keys(others).length === 0;
    },
    /** An empty folder of this computer, for a person to choose. */
    newFolder: () => mkdtempSync(join(folder, 'chosen-')),
    /** Saves a document as publishing it does. */
    async save({ application, ...document }) {
      const position = {
        role: 'Simulation Engineer',
        company: 'TEST Robotics',
        country: 'France',
        ...document,
      };
      return ask('/api/documents/save', {
        ...position,
        application,
        latex_code: LATEX,
        artifact_id: await artifactFor(position),
      });
    },
    /** The next documents are saved a day after those that are there. */
    aDayLater: () => ask('/api/check/a-day-later'),
    async stop() {
      await end();
      rmSync(folder, { recursive: true, force: true });
    },
  };
}
