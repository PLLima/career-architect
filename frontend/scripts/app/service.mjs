/** The real service of the app over invented data (`tests/app_check_service.py`). */
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..', '..', '..');
const PYTHON = [
  process.env.PYTHON,
  join(ROOT, '.venv', 'bin', 'python'),
  join(ROOT, '.venv', 'Scripts', 'python.exe'),
].find((path) => path && existsSync(path));
const START_LIMIT_MS = 30_000;
const LATEX = `\\documentclass{article}
\\begin{document}
Ada Lovelace, a saved document.
\\end{document}`;

export async function startService(port) {
  const address = `http://127.0.0.1:${port}`;
  const python = PYTHON ?? (process.platform === 'win32' ? 'python' : 'python3');
  const folder = mkdtempSync(join(tmpdir(), 'app-check-'));
  const program = spawn(python, ['-m', 'tests.app_check_service', String(port), folder], {
    cwd: ROOT,
    // It leaves when this end of its input is closed, also when the check is killed.
    env: { ...process.env, CAREER_ARCHITECT_STOP_WITH_APP: '1' },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  let log = '';
  for (const stream of [program.stdout, program.stderr]) {
    stream.on('data', (data) => {
      log = `${log}${data}`.slice(-20_000);
    });
  }
  program.on('error', (error) => {
    log += error.message;
  });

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

  const deadline = Date.now() + START_LIMIT_MS;
  for (;;) {
    if (program.exitCode !== null || Date.now() > deadline) {
      program.kill();
      throw new Error(`The service did not start.\n${log}`);
    }
    try {
      await ask('/api/health');
      break;
    } catch {
      await new Promise((done) => setTimeout(done, 200));
    }
  }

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
    ask,
    log: () => log,
    /** The database as every test starts: the invented profile, and nothing else. */
    startOver: () => ask('/api/check/start'),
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
      if (program.exitCode === null) {
        program.stdin.end();
        await once(program, 'exit');
      }
      rmSync(folder, { recursive: true, force: true });
    },
  };
}
