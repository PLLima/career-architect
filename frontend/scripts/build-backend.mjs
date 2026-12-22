// Freezes the backend into the program the desktop installers bundle, by
// running `scripts/build_desktop_backend.py` with the Python named in PYTHON,
// the checkout's `.venv`, or else the system's.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptsDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptsDir, '..', '..');

const candidates = [
  process.env.PYTHON,
  path.join(repoRoot, '.venv', 'bin', 'python'),
  path.join(repoRoot, '.venv', 'Scripts', 'python.exe'),
  process.platform === 'win32' ? 'python' : 'python3',
].filter(Boolean);
// A bare command name is looked up on PATH; a path must exist.
const python = candidates.find(
  (candidate) => !candidate.includes(path.sep) || fs.existsSync(candidate),
);

const result = spawnSync(python, ['-m', 'scripts.build_desktop_backend'], {
  cwd: repoRoot,
  stdio: 'inherit',
});
if (result.error) {
  console.error(`Failed to run ${python}:`, result.error.message);
}
process.exit(result.status ?? 1);
