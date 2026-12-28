#!/usr/bin/env node
// The release body is the newest changelog section. This refuses when that section is not about the release.
//
// Why it exists: build.yml used to take the first `## ` section of CHANGELOG.md and publish it, whatever it said. A
// version bump without a matching section therefore published the PREVIOUS version's heading - on 2026-12-28 the
// v0.8.61 cut would have gone out under "## 0.8.60 - the frame limiter is in the install", with none of the numbers
// for the bytes it shipped. Notes that describe a different build are worse than no notes: they are confidently wrong.
//
// Usage: node tools/release/notes-match.mjs --tag v0.8.61 --changelog CHANGELOG.md --out notes.md
// Exit 0 and writes the body when the heading names this release; exit 1 with a sentence naming both versions when
// it does not; exit 3 when the changelog cannot be read at all (could-not-run, not a verdict).
import { readFileSync, writeFileSync } from 'node:fs';

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? fallback : process.argv[i + 1];
}

const tag = arg('tag', process.env.GITHUB_REF_NAME || '');
const changelogPath = arg('changelog', 'CHANGELOG.md');
const outPath = arg('out', 'notes.md');

if (!tag) {
  console.error('COULD-NOT-RUN: no tag was given (--tag or GITHUB_REF_NAME), so there is no release version to compare the changelog heading against.');
  process.exit(3);
}

let text;
try {
  text = readFileSync(changelogPath, 'utf8');
} catch (e) {
  console.error(`COULD-NOT-RUN: ${changelogPath} could not be read (${e.code || e.message}), so whether its newest section is about ${tag} was not measured.`);
  process.exit(3);
}

// The release version as the tag spells it. v0.8.61, 0.8.61 and redline-desktop-v0.8.61 are one release: a family
// prefix says what kind of build the tag is, not which version it is, and a reader that compared the whole tag would
// refuse every correctly-named desktop release.
const m0 = String(tag).match(/(\d+\.\d+\.\d+)$/);
if (!m0) {
  console.error(`COULD-NOT-RUN: the tag "${tag}" carries no version at the end, so there is nothing to compare the changelog heading against.`);
  process.exit(3);
}
const release = m0[1];

const lines = text.split(/\r?\n/);
const start = lines.findIndex((l) => /^## /.test(l));
if (start === -1) {
  console.error(`REFUSING TO PUBLISH NOTES: ${changelogPath} has no "## " section, so there is no section for ${release}. The release would carry an empty body, which reads as a build nobody described.`);
  process.exit(1);
}
let end = lines.length;
for (let i = start + 1; i < lines.length; i++) {
  if (/^## /.test(lines[i])) { end = i; break; }
}
const heading = lines[start].trim();
const section = lines.slice(start, end).join('\n').replace(/\s+$/, '') + '\n';

const m = heading.match(/^##\s+v?(\d+\.\d+\.\d+)\b/);
if (!m) {
  console.error(`REFUSING TO PUBLISH NOTES: the newest section heading is "${heading}", which names no version, and this release is ${release}. A body that does not say which version it describes cannot be checked by the person reading it.`);
  process.exit(1);
}

if (m[1] !== release) {
  console.error(`REFUSING TO PUBLISH NOTES: the newest changelog section is ${m[1]} and this release is ${release}. The body would describe a different build than the files attached to it. Add a "## ${release} - ..." section to ${changelogPath}, or cut the version you have a section for.`);
  process.exit(1);
}

writeFileSync(outPath, section);
console.log(section.split('\n').slice(0, 5).join('\n'));
console.log(`notes: ${section.length} bytes, from "${heading}", for release ${release}`);
