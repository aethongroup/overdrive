// Guard: a translation must not translate or mangle things that are code.
// Product and tool names, version strings, file names and keyboard chords have to survive translation
// exactly. The CORTEX lesson: 78 languages told people to type an address that could not resolve, and
// nobody noticed because nothing checked. This runs in `npm run test:offline`, so a bad translation fails
// the build instead of reaching a user.
//
// Chords may use the local key names (Strg on a German keyboard, Skift in Swedish); what must not change
// is the number of keys and the final key, which is what a user actually presses.
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
global.window = {};
require(path.join(ROOT, 'src/ui/i18n-data.js'));
const desktop = global.window.I18N_DATA || {};

const web = {};
const webDir = path.join(ROOT, 'web/i18n');
for (const f of fs.readdirSync(webDir)) {
  if (!f.endsWith('.json') || f === 'index.json') continue;
  try { web[f.replace(/\.json$/, '')] = JSON.parse(fs.readFileSync(path.join(webDir, f), 'utf8')); }
  catch (e) { console.log('FAIL  web/i18n/' + f + ' is not valid JSON'); process.exitCode = 1; }
}

const NAMES = /\b(?:REDLINE|DATUM|PresentMon)\b/g;
const VERSION = /\bv\d+\.\d+\.\d+\b/g;
const FILE = /\b[\w-]+\.(?:exe|dmg|apk|deb|AppImage|json|log|mp4|png|txt|msi|zip)\b/g;
// A bare extension is its own class: "Installer .exe" has no file name in front of it, so the file
// pattern above misses it, and a Cyrillic .ЕКЕ is exactly the kind of thing that slips through.
const URLRX = /[a-z][a-z0-9+.-]*:\/\/[^\s]+/gi;   // a scheme and address must never be translated
const EXT = /\.(?:exe|dmg|apk|deb|appimage|msi|zip|json|log|mp4|png|txt|webm|woff2?)\b/gi;
const CHORD = /\b(?:Ctrl|Control|Shift|Alt|AltGr|Cmd|Command|Super|Win|Meta|Option)\b(?:\s*\+\s*(?:[A-Za-z0-9]+|F\d{1,2}))+/g;

const uniq = (re, s) => [...new Set(s.match(re) || [])];
const norm = (s) => s.replace(/\s*\+\s*/g, '+');

function check(lang, en, tr) {
  if (typeof tr !== 'string') return [];
  const out = [];
  for (const n of uniq(NAMES, en)) if (!tr.includes(n)) out.push(`name ${n}`);
  for (const v of uniq(VERSION, en)) if (!tr.includes(v)) out.push(`version ${v}`);
  for (const f of uniq(FILE, en)) if (!tr.toLowerCase().includes(f.toLowerCase())) out.push(`file ${f}`);
  for (const u of uniq(URLRX, en)) if (!tr.includes(u)) out.push(`url ${u}`);
  for (const e of uniq(EXT, en)) if (!tr.toLowerCase().includes(e.toLowerCase())) out.push(`extension ${e}`);
  for (const c of uniq(CHORD, en)) {
    const parts = norm(c).split('+');
    const last = parts[parts.length - 1];
    const hits = norm(tr).split(/[\s·,;:()]+/).map((x) => x.replace(/[.,;:!?]+$/, ""))
      .filter((x) => x.split('+').length - 1 === parts.length - 1 && x.endsWith('+' + last));
    if (!hits.length) out.push(`chord ${c}`);
  }
  return out;
}

let scanned = 0;
const fails = [];
function run(name, tables) {
  for (const [lang, table] of Object.entries(tables)) {
    if (lang === 'en') continue;
    for (const [en, tr] of Object.entries(table)) {
      scanned++;
      for (const f of check(lang, en, tr)) fails.push({ name, lang, f, en, tr });
    }
  }
}
run('desktop', desktop);
run('web', web);

if (fails.length) {
  console.log(`FAIL  ${fails.length} translation(s) change code values (${scanned} values scanned)`);
  for (const x of fails.slice(0, 40)) console.log(`  ${x.name}/${x.lang}: ${x.f}\n    en: ${x.en.slice(0, 100)}\n    tr: ${String(x.tr).slice(0, 100)}`);
  if (fails.length > 40) console.log(`  ... and ${fails.length - 40} more`);
  process.exitCode = 1;
} else {
  console.log(`I18N GUARD PASS  ${scanned} translated values keep names, versions, file names and chords intact`);
}
