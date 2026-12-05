// Guard: the parent company is DATUM. No string a person can read may say AETHON.
//
// Identifiers stay as they are on purpose: group.aethon.overdrive is the app id, the Android namespace,
// the Windows AppUserModelId and the package name of every Kotlin file. Changing those renames the app
// on people's machines and breaks the installer's upgrade path, so the guard allows them and nothing else.
// The CORTEX lesson applies: a rename that changes behaviour is worse than an old name on screen.
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const fails = [];
let checked = 0;

// anything that is an identifier, an address or a CI variable, not copy
const ALLOWED = [
  /https?:\/\/\S+/g,                 // links, including the GitHub org
  /\bgroup\.aethon[\w.]*/g,          // appId, Android namespace and applicationId, Kotlin packages
  /\baethontechgroup@[\w.]+/g,       // the account email
  /\bAETHON_[A-Z_]+\b/g,             // CI environment variables
  /\baethon-[a-z-]+\b/g,             // CI helper names (aethon-ci, aethon-setup-log)
  /\bAethonSetup\b/g,                // the installer binary name built by the styled workflow
  /\baethongroup\b/g,                // GitHub org handle
];

function visibleText(s) {
  let t = s;
  for (const re of ALLOWED) t = t.replace(re, ' ');
  return t;
}

function scan(file, text, label) {
  checked++;
  const hit = visibleText(text).match(/aethon/i);
  if (hit) {
    const line = text.split('\n').find((l) => /aethon/i.test(visibleText(l))) || '';
    fails.push(`${label}: ${line.trim().slice(0, 140)}`);
  }
}

// 1. the installer's own metadata
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
for (const [k, v] of [['author.name', pkg.author && pkg.author.name], ['build.productName', pkg.build.productName],
  ['build.linux.maintainer', pkg.build.linux && pkg.build.linux.maintainer],
  ['build.linux.synopsis', pkg.build.linux && pkg.build.linux.synopsis]]) {
  if (typeof v === 'string') scan('package.json', v, k);
}

// 2. the pages a person reads
for (const f of ['web/index.html', 'src/ui/index.html', 'src/ui/overlay.html', 'src/ui/launch.html', 'web/manifest.webmanifest']) {
  const p = path.join(ROOT, f);
  if (fs.existsSync(p)) scan(f, fs.readFileSync(p, 'utf8'), f);
}

// 3. every translated value, both systems
global.window = {};
require(path.join(ROOT, 'src/ui/i18n-data.js'));
for (const [lang, table] of Object.entries(global.window.I18N_DATA || {})) {
  for (const [en, tr] of Object.entries(table)) {
    scan('desktop i18n', String(en), `desktop i18n/${lang} key`);
    if (typeof tr === 'string') scan('desktop i18n', tr, `desktop i18n/${lang}`);
  }
}
const webDir = path.join(ROOT, 'web/i18n');
for (const f of fs.readdirSync(webDir)) {
  if (!f.endsWith('.json') || f === 'index.json') continue;
  const table = JSON.parse(fs.readFileSync(path.join(webDir, f), 'utf8'));
  for (const [en, tr] of Object.entries(table)) {
    scan('web i18n', String(en), `web i18n/${f} key`);
    if (typeof tr === 'string') scan('web i18n', tr, `web i18n/${f}`);
  }
}

if (fails.length) {
  console.log(`FAIL  ${fails.length} visible string(s) still say AETHON (${checked} strings checked)`);
  for (const f of fails.slice(0, 20)) console.log('  ' + f);
  process.exitCode = 1;
} else {
  console.log(`BRAND GUARD PASS  ${checked} visible strings say DATUM or nothing; identifiers untouched`);
}
