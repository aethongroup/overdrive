#!/usr/bin/env node
// Fixtures for notes-match.mjs. Each case writes a changelog, runs the real script, and checks the exit code and the
// sentence - because the defect this fixes was a step that ran, produced output, and never asked whether the output
// was about the thing it was publishing.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const script = join(here, 'notes-match.mjs');
const dir = mkdtempSync(join(tmpdir(), 'notes-match-'));

const CHANGELOG = `## 0.8.61 - the frame limiter, measured once and unproved where it is not

- **Measured.** cap 144 held at 144.
- **Not proved.** never run on real Windows with a real GPU.

## 0.8.60 - the frame limiter is in the install

- **The frame cap works in the build people download.**
`;

const cases = [
  {
    name: 'the heading names this release, so the body is written',
    changelog: CHANGELOG, tag: 'v0.8.61', want: 0,
    wantOut: '## 0.8.61 - the frame limiter',
    wantStderr: null,
  },
  {
    name: 'the heading names the previous version, so it refuses and names both',
    changelog: CHANGELOG, tag: 'v0.8.62', want: 1,
    wantOut: null,
    wantStderr: 'the newest changelog section is 0.8.61 and this release is 0.8.62',
  },
  {
    name: 'a tag without the v prefix is the same release',
    changelog: CHANGELOG, tag: '0.8.61', want: 0,
    wantOut: '## 0.8.61 - the frame limiter',
    wantStderr: null,
  },
  {
    name: 'a family-prefixed desktop tag is the same release as its version',
    changelog: CHANGELOG, tag: 'redline-desktop-v0.8.61', want: 0,
    wantOut: '## 0.8.61 - the frame limiter',
    wantStderr: null,
  },
  {
    name: 'a family-prefixed tag naming another version is still refused',
    changelog: CHANGELOG, tag: 'redline-desktop-v0.8.62', want: 1,
    wantOut: null,
    wantStderr: 'the newest changelog section is 0.8.61 and this release is 0.8.62',
  },
  {
    name: 'a tag with no version in it is could-not-run',
    changelog: CHANGELOG, tag: 'redline-desktop-nightly', want: 3,
    wantOut: null,
    wantStderr: 'COULD-NOT-RUN',
  },
  {
    name: 'a heading with no version in it is refused, not published',
    changelog: `## the frame limiter\n\n- nothing names a version.\n`, tag: 'v0.8.61', want: 1,
    wantOut: null,
    wantStderr: 'names no version',
  },
  {
    name: 'a changelog with no section at all is refused',
    changelog: `no headings here\n`, tag: 'v0.8.61', want: 1,
    wantOut: null,
    wantStderr: 'has no "## " section',
  },
  {
    name: 'a changelog that cannot be read is could-not-run, not a verdict',
    changelog: null, tag: 'v0.8.61', want: 3,
    wantOut: null,
    wantStderr: 'COULD-NOT-RUN',
  },
  {
    name: 'only the first section is the body - the older sections do not leak in',
    changelog: CHANGELOG, tag: 'v0.8.61', want: 0,
    wantOut: null,
    wantStderr: null,
    also: (body) => (!body.includes('0.8.60') ? null : 'the body carried the 0.8.60 section too'),
  },
];

let pass = 0, fail = 0;
for (const c of cases) {
  const cl = join(dir, `CHANGELOG-${Math.random().toString(36).slice(2)}.md`);
  const out = join(dir, `notes-${Math.random().toString(36).slice(2)}.md`);
  if (c.changelog !== null) writeFileSync(cl, c.changelog);
  const r = spawnSync(process.execPath, [script, '--tag', c.tag, '--changelog', cl, '--out', out], { encoding: 'utf8' });
  const body = existsSync(out) ? readFileSync(out, 'utf8') : null;
  const problems = [];
  if (r.status !== c.want) problems.push(`want exit ${c.want}, got ${r.status}`);
  if (c.wantOut !== null && !(body || '').includes(c.wantOut)) problems.push(`body did not carry "${c.wantOut}"`);
  if (c.wantOut === null && body !== null && c.want === 1) problems.push('a refused release still wrote a body');
  if (c.wantStderr !== null && !(r.stderr || '').includes(c.wantStderr)) problems.push(`stderr did not say "${c.wantStderr}"`);
  if (c.also) { const p = c.also(body || ''); if (p) problems.push(p); }
  if (problems.length) { fail++; console.log(`FAIL ${c.name}: ${problems.join('; ')}\n     stderr: ${(r.stderr || '').trim()}`); }
  else { pass++; console.log(`PASS ${c.name}`); }
}
console.log(`self-test: ${pass}/${pass + fail} case(s)`);
process.exit(fail ? 1 : 0);
