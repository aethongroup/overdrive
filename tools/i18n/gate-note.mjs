#!/usr/bin/env node
/* THE I18N GATE'S NUMBER, IN EVERY RUN OF THE SUITE, WITHOUT BLOCKING A RELEASE ON IT.
 *
 * Measured 2027-01-02: a lane ran `npm run test:offline`, saw it green, and reported the product healthy while
 * tools/i18n/gate.py was failing on 5049 cells. The suite was not wrong about what it ran; it was silent about a
 * check that was not in it, and a green tick over a check nobody ran is the shape that cost this fleet a whole
 * evening.
 *
 * WHY IT IS NOT A FAILING STEP HERE: build.yml and win-installer-helper.yml both run `npm run test:offline`, so
 * putting the gate inside it as a failing step would stop every REDLINE release until all 5036 cells are paid down -
 * a bigger blast radius than the debt, and the thing that gets deleted the next morning is the check. So the gate
 * stays authoritative in its own workflow (i18n-gate.yml), its number is printed here in every run of the suite, and
 * `npm run test:i18n` runs it as a pass/fail check for anyone who wants the verdict.
 *
 * THIS FILE IS THE LINE THE REPO ASKED FOR: "why the gate is deliberately outside test:offline", next to the code.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '..', '..');
let out = '';
try {
  out = execFileSync('python3', [path.join(repo, 'tools/i18n/gate.py'), '--json'], { encoding: 'utf8', cwd: repo, maxBuffer: 64 * 1024 * 1024 });
} catch (e) {
  out = e.stdout || '';
}
let cells = null;
try { cells = (JSON.parse(out).cells || []).length; } catch { cells = null; }
const baseline = (() => {
  try { return JSON.parse(readFileSync(path.join(repo, 'tools/i18n/baseline.json'), 'utf8')); } catch { return {}; }
})();
if (cells === null) {
  console.log('i18n gate: COULD-NOT-RUN here - the gate did not answer, so this suite says nothing about translations. Run: npm run test:i18n');
} else if (cells === 0) {
  console.log('i18n gate: 0 cells failing (exceptions_total ' + (baseline.exceptions_total ?? 'unread') + ')');
} else {
  console.log('i18n gate: ' + cells + ' cells failing (exceptions_total ' + (baseline.exceptions_total ?? 'unread') + ') - ' +
    'NOT covered by this suite, because build.yml runs it and a failing gate would block every release. Verdict: npm run test:i18n');
}
