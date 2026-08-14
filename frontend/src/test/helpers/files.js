import { readdirSync } from 'fs';
import { join } from 'path';

// Why this exists instead of fs.globSync:
//
// The policy tests originally imported globSync from node:fs. That landed in
// Node 22 as experimental, so on the Node 20 that package.json declares as the
// minimum — and that CI runs — it is simply undefined: every one of those tests
// threw "globSync is not a function". They passed locally on Node 26 and were
// never executed in CI (the frontend job ran only lint and build), so the
// breakage sat unnoticed until the tests were wired into the pipeline.
//
// These helpers need no experimental API and behave identically on every
// supported version.

/** Files directly inside `dir` whose name ends with `ext`. Missing dir → []. */
export function filesIn(dir, ext = '.jsx') {
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isFile() && e.name.endsWith(ext))
      .map((e) => join(dir, e.name))
      .sort();
  } catch {
    // A policy test should report "nothing to check" rather than explode if a
    // directory is renamed; the assertions themselves catch an empty sweep.
    return [];
  }
}

/** Files under `dir` at any depth whose name ends with `ext`. */
export function filesUnder(dir, ext = '.jsx') {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }

  const out = [];
  for (const e of entries) {
    const full = join(dir, e.name);
    if (e.isDirectory()) out.push(...filesUnder(full, ext));
    else if (e.isFile() && e.name.endsWith(ext)) out.push(full);
  }
  return out.sort();
}
