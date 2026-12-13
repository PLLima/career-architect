/**
 * Post-build static ESM chunk graph verifier.
 *
 * Inspects every built JS asset in `frontend/dist/assets/` and exits non-zero
 * if any static import cycle exists between chunks (preventing runtime TDZ /
 * undefined-export white screens in production bundles).
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const STATIC_IMPORT_RE =
  /(?:^|[;}\n])\s*import\s*(?:[^'"\n;]*?\s+from\s*)?['"]\.\/([^'"]+\.m?js)['"]/g;

export function parseLocalChunkImports(code) {
  const imports = new Set();
  for (const match of code.matchAll(STATIC_IMPORT_RE)) {
    if (match[1]) {
      imports.add(match[1]);
    }
  }
  return [...imports];
}

export function detectChunkCycles(graph) {
  const visited = new Set();
  const stack = new Set();
  const pathStack = [];
  const cycles = [];

  function dfs(node) {
    visited.add(node);
    stack.add(node);
    pathStack.push(node);

    for (const neighbor of graph.get(node) ?? []) {
      if (!graph.has(neighbor)) {
        continue;
      }
      if (stack.has(neighbor)) {
        const startIdx = pathStack.indexOf(neighbor);
        cycles.push([...pathStack.slice(startIdx), neighbor]);
      } else if (!visited.has(neighbor)) {
        dfs(neighbor);
      }
    }

    pathStack.pop();
    stack.delete(node);
  }

  for (const node of graph.keys()) {
    if (!visited.has(node)) {
      dfs(node);
    }
  }

  return cycles;
}

export function verifyDistAssets(assetsDir) {
  if (!fs.existsSync(assetsDir)) {
    throw new Error(`Build assets directory not found: ${assetsDir}`);
  }

  const jsFiles = fs
    .readdirSync(assetsDir)
    .filter((name) => name.endsWith('.js') || name.endsWith('.mjs'))
    .sort();

  if (jsFiles.length === 0) {
    throw new Error(`No JS assets found in ${assetsDir}`);
  }

  const graph = new Map();
  const missingImports = [];

  for (const file of jsFiles) {
    const content = fs.readFileSync(path.join(assetsDir, file), 'utf8');
    const deps = parseLocalChunkImports(content);
    graph.set(file, deps);
    for (const dep of deps) {
      if (!jsFiles.includes(dep)) {
        missingImports.push(`${file} -> ${dep}`);
      }
    }
  }

  const cycles = detectChunkCycles(graph);
  return { jsFiles, cycles, missingImports };
}

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const scriptDir = path.dirname(fileURLToPath(import.meta.url));
  const assetsDir = path.resolve(scriptDir, '..', 'dist', 'assets');
  const { jsFiles, cycles, missingImports } = verifyDistAssets(assetsDir);

  if (missingImports.length > 0) {
    console.error('Missing static chunk imports:', missingImports.join(', '));
    process.exit(1);
  }
  if (cycles.length > 0) {
    for (const cycle of cycles) {
      console.error(`Circular static chunk import detected: ${cycle.join(' -> ')}`);
    }
    process.exit(1);
  }
  console.log(
    `Verified ${jsFiles.length} built JS chunks in dist/assets with 0 circular static imports.`,
  );
}
