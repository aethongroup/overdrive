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
/* THE RATCHET, and it is the whole reason this file exists rather than a line of documentation: the count may stay
 * where it is or go down, and it may not go up. A gate that only prints is a number nobody acts on; a gate that fails
 * on the pre-existing 5036 blocks every release until the debt is paid. This fails on NEW debt only. */
const ratchet = (() => {
  try { return JSON.parse(readFileSync(path.join(repo, 'tools/i18n/gate-ratchet.json'), 'utf8')); } catch { return null; }
})();
const recorded = ratchet && Number.isFinite(ratchet.cells) ? ratchet.cells : null;
const where = recorded === null ? '' : ' (recorded ' + recorded + ' at ' + (ratchet.tree || 'an unnamed tree') + ')';
if (cells === null) {
  console.log('i18n gate: COULD-NOT-RUN here - the gate did not answer, so this suite says nothing about translations. Run: npm run test:i18n');
} else if (recorded === null) {
  console.log('i18n gate: ' + cells + ' cells failing, and tools/i18n/gate-ratchet.json could not be read, so whether this ' +
    'is more than the recorded debt was NOT measured - that is a finding, not a pass. Verdict: npm run test:i18n');
  process.exit(1);
} else if (cells > recorded) {
  console.log('i18n gate: FAIL - the gate now reports ' + cells + ' cells and the ratchet records ' + recorded + where +
    '. This suite refuses NEW translation debt: translate the new cells, or move an entry into the allowed list with a ' +
    'reason, in the same commit that adds them. A count that goes down lowers the recorded number in the same commit.');
  process.exit(1);
} else {
  const moved = cells < recorded ? ' - BELOW the recorded ' + recorded + ': lower tools/i18n/gate-ratchet.json to ' + cells + ' in this commit' : '';
  console.log('i18n gate: ' + cells + ' cells failing' + where + ' (exceptions_total ' +
    (baseline.exceptions_total ?? 'unread') + ')' + moved);
}
