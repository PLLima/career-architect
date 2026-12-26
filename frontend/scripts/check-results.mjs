/** What the checks in a real browser are asked for, and the results they keep for CI. */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { parseArgs } from 'node:util';

/** The words after the command, and the file for the results when `--output` names one. */
export function readArguments(args = process.argv.slice(2)) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { output: { type: 'string' } },
  });
  return { words: positionals, output: values.output };
}

/** Writes how many `tests` passed, and each one with its name and its problems. */
export function writeResults(file, tests) {
  const failed = tests.filter(({ problems }) => problems.length > 0).length;
  const results = { total: tests.length, passed: tests.length - failed, failed, tests };
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(results, null, 2)}\n`);
}
