#!/usr/bin/env node
/* check-asset-collapse.mjs - one commit that replaced artwork, before it is history.
 *
 * WHY. The 148 placeholders in the ORION tree arrived in a single bulk commit. Every check passed because
 * none of them looked at a change as a change: they looked at the tree afterwards, where a placeholder and
 * an icon are both just a file with the right name. tools/check-asset-shrink.mjs catches the result; this
 * catches the act, while the commit is still the thing under review.
 *
 * WHAT IT SAYS, per commit range: every asset the range touched, before -> after, and how many of them
 * collapsed to placeholder shape. A real redraw can be small - the FORGE launcher went from 21,801 bytes to
 * a flat 1,878-byte mark and that was correct - so the finding is not "small". It is the count: three or
 * more assets collapsing in one commit is a bulk replacement until somebody says otherwise, and it is named
 * with the files, the sizes and the commit.
 *
 *   node tools/check-asset-collapse.mjs --range origin/main~1..origin/main
 *   node tools/check-asset-collapse.mjs --base <sha> --head <sha> --json
 *   node tools/check-asset-collapse.mjs --fixtures
 *
 * EXIT. 0 nothing to report, 1 a bulk collapse, 3 nothing was measured (no range, not a repository).
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { tmpdir } from 'node:os';

const SMALL = 2048;
const WAS_BIG = 20480;
const HANDFUL = 3;          // collapsed assets in one commit that make it a bulk replacement
const ASSET = /\.(png|jpe?g|gif|webp|avif|heic|ico|icns|svg|woff2?|ttf|otf|mp4|webm|mov|pdf)$/i;

const argv = process.argv.slice(2);
const opt = (n, d) => { const i = argv.indexOf('--' + n); return i >= 0 ? argv[i + 1] : d; };
const has = (n) => argv.includes('--' + n);
const ROOT = resolve(opt('root', '.'));
const DECLARED = resolve(opt('declared', join(dirname(new URL(import.meta.url).pathname), 'asset-shrink-declared.json')));

const git = (a, cwd = ROOT) => execFileSync('git', a, { cwd, maxBuffer: 1 << 28, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

function sizes(shas, repo) {
  if (!shas.length) return {};
  const out = execFileSync('git', ['cat-file', '--batch-check'], { cwd: repo, input: shas.join('\n'), encoding: 'utf8' });
  const map = {};
  for (const line of out.split('\n')) {
    const p = line.split(' ');
    if (p.length >= 3) map[p[0]] = p[2] === 'missing' ? null : Number(p[2]);
  }
  return map;
}

function scan(base, head, declaredPath, repo = ROOT) {
  const declared = new Set();
  if (existsSync(declaredPath)) {
    try { for (const r of JSON.parse(readFileSync(declaredPath, 'utf8'))) if (r.path) declared.add(r.path); } catch (e) { /* an unreadable declaration exempts nothing */ }
  }
  let raw;
  try { raw = git(['diff', '--raw', '--no-renames', '--abbrev=40', base, head], repo); } catch (e) {
    return { couldNotRun: 'cannot diff ' + base + '..' + head + ': ' + e.message };
  }
  // One line per file: ":<mode> <mode> <old-sha> <new-sha> <status>\t<path>". --no-renames because a rename
  // is two paths and this compares one path's bytes before and after. --abbrev=40 because cat-file answers
  // with the full sha, so an abbreviated one looked up in its own answer map to nothing and every size read
  // as zero - which the first version printed as "0 -> 0" for a file that had gone from 30,000 bytes to 338.
  const rows = [];
  for (const line of raw.split('\n')) {
    const m = line.match(/^:\d+ \d+ ([0-9a-f]+) ([0-9a-f]+) [A-Z]\t(.+)$/);
    if (m) rows.push({ before: m[1], after: m[2], path: m[3] });
  }
  const assets = rows.filter((r) => ASSET.test(r.path));
  const sz = sizes([...new Set(assets.flatMap((r) => [r.before, r.after]))], repo);
  const changed = [];
  const collapsed = [];
  let lost = 0;
  for (const r of assets) {
    const before = sz[r.before] ?? 0;
    const after = sz[r.after] ?? 0;
    const kind = (after < SMALL && before > WAS_BIG) ? 'collapsed'
      : (after < before * 0.5 ? 'shrunk' : 'changed');
    if (before > after) lost += before - after;
    changed.push({ path: r.path, before, after, kind, declared: declared.has(r.path) });
    if (kind === 'collapsed' && !declared.has(r.path)) collapsed.push({ path: r.path, before, after });
  }
  return { base, head, changed, collapsed, lost, assets: assets.length };
}

function fixtures() {
  const td = mkdtempSync(join(tmpdir(), 'collapse-'));
  const run = (a) => execFileSync('git', a, { cwd: td, stdio: 'ignore' });
  run(['init', '-q']); run(['config', 'user.email', 't@t']); run(['config', 'user.name', 't']);
  mkdirSync(join(td, 'assets'));
  const big = Buffer.alloc(30000, 7); const small = Buffer.alloc(338, 8);
  for (const n of ['a', 'b', 'c', 'd']) writeFileSync(join(td, 'assets', n + '.png'), big);
  run(['add', '-A']); run(['commit', '-qm', 'artwork']);
  const base = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: td, encoding: 'utf8' }).trim();
  writeFileSync(join(td, 'assets', 'a.png'), small);
  run(['add', '-A']); run(['commit', '-qm', 'one replaced']);
  const one = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: td, encoding: 'utf8' }).trim();
  for (const n of ['b', 'c', 'd']) writeFileSync(join(td, 'assets', n + '.png'), small);
  run(['add', '-A']); run(['commit', '-qm', 'bulk replaced']);
  const bulk = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: td, encoding: 'utf8' }).trim();
  let ok = true;
  const check = (name, got, want) => {
    const pass = JSON.stringify(got) === JSON.stringify(want);
    if (!pass) { ok = false; console.log('FAIL ' + name + ': got ' + JSON.stringify(got) + ' want ' + JSON.stringify(want)); }
    else console.log('ok   ' + name);
  };
  const r1 = scan(base, one, join(td, 'none.json'), td);
  check('one collapse is reported and not failed', r1.collapsed.length, 1);
  const r2 = scan(one, bulk, join(td, 'none.json'), td);
  check('three in one commit is a bulk replacement', r2.collapsed.length, 3);
  check('the bytes lost are counted', r2.lost > 80000, true);
  writeFileSync(join(td, 'decl.json'), JSON.stringify([{ path: 'assets/b.png', reason: 'flat mark' }]));
  const r3 = scan(one, bulk, join(td, 'decl.json'), td);
  check('a declared path is exempt from the count', r3.collapsed.length, 2);
  return ok ? 0 : 1;
}

if (has('fixtures')) process.exit(fixtures());

const base = opt('base', null) || (opt('range', '').split('..')[0] || null);
const head = opt('head', null) || (opt('range', '').split('..')[1] || null);
if (!base || !head) { console.log('COULD-NOT-RUN: no range given, so no commit was examined'); process.exit(3); }
const r = scan(base, head, DECLARED);
if (r.couldNotRun) { console.log('COULD-NOT-RUN: ' + r.couldNotRun); process.exit(3); }
if (has('json')) console.log(JSON.stringify(r, null, 1));
else {
  // Concatenation, not printf: Node's console.log does not support %-9s, and a format string it does not
  // recognise is printed literally with the values shifted along - which is how the first version printed
  // "changed NaN -> 00" for a file whose sizes it had measured correctly.
  for (const c of r.changed) {
    console.log(c.kind.padEnd(9) + ' ' + c.path + '  ' + c.before + ' -> ' + c.after + (c.declared ? '  (declared)' : ''));
  }
  console.log(base.slice(0, 9) + '..' + head.slice(0, 9) + ': ' + r.assets + ' asset(s) changed, '
    + r.collapsed.length + ' collapsed, ' + r.lost + ' bytes of artwork lost');
}
if (r.collapsed.length >= HANDFUL) {
  console.log('BULK COLLAPSE: ' + r.collapsed.length + ' asset(s) in one commit are under ' + SMALL
    + ' bytes where they held over ' + WAS_BIG + ' before. That is a replacement of artwork until somebody '
    + 'says otherwise, and it is what 148 paths in the ORION tree looked like at the time.');
  for (const c of r.collapsed) console.log('  ' + c.path + '  ' + c.before + ' -> ' + c.after);
  process.exit(1);
}
process.exit(0);
