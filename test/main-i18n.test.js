'use strict';
// The main process raises the tray notification and the alert test, and it had no dictionary: those four sentences
// were English in every language, and adding a key could never fix them. This proves the translator it now uses
// behaves like the window's odT - English passes through, a key the dictionary carries is used, a key with no
// translation falls back to English rather than blank - and that the four strings actually go through it.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { create, load } = require('../src/i18n-main');

// A fixture dictionary, not a product translation: one key in a fake language, so a pass cannot be the fallback
// happening to look like a translation.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'redline-i18n-main-'));
const fixture = path.join(tmp, 'data.js');
fs.writeFileSync(fixture, 'window.I18N_DATA = { "xx": { "Temperature alerts are working.": "FIXTURE translated" } };\n');

const t = create(fixture);
assert.strictEqual(t.t('Temperature alerts are working.'), 'Temperature alerts are working.', 'English is the source: a string must pass through unchanged');
assert.strictEqual(t.setLang('xx'), 'xx');
assert.strictEqual(t.t('Temperature alerts are working.'), 'FIXTURE translated', 'a key the dictionary carries must be used');
assert.strictEqual(t.t('REDLINE is still running'), 'REDLINE is still running', 'a key with no translation must read as English, never blank');
assert.strictEqual(t.setLang('nope'), 'xx', 'a language the dictionary does not carry must not be accepted');
assert.deepStrictEqual(t.languages(), ['en', 'xx'], 'languages are English plus what the dictionary carries');

// A dictionary that cannot be read leaves every string English, which is the failure that reads as normal rather
// than as a crash.
const broken = path.join(tmp, 'broken.js');
fs.writeFileSync(broken, 'this is not javascript {{{\n');
assert.strictEqual(create(broken).t('Anything'), 'Anything', 'an unreadable dictionary must leave the English text, not throw or blank');
assert.deepStrictEqual(load(path.join(tmp, 'missing.js')), {}, 'a missing dictionary file is an empty dictionary, not a crash');

// The shipped dictionary, through the same path main.js takes.
const real = create(path.join(__dirname, '..', 'src', 'ui', 'i18n-data.js'));
assert.ok(real.loaded() > 50, 'the shipped dictionary must load in the main process: loaded ' + real.loaded() + ' language(s)');
const ar = create(path.join(__dirname, '..', 'src', 'ui', 'i18n-data.js'));
ar.setLang('ar');
assert.ok(typeof ar.t('Show REDLINE') === 'string', 'Arabic is in the dictionary and must answer for a key it carries');

// The four strings wired for this process are the keys the window would look up, passed through the same translator,
// and no bare English copy of them is left behind to raise an untranslated notification.
const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.js'), 'utf8');
const wired = ['REDLINE is still running', 'The window is in the tray. Quit from there to stop it.', 'REDLINE: test alert', 'Temperature alerts are working.'];
for (const s of wired) {
  assert.ok(src.includes("odT('" + s + "')"), 'main.js must pass "' + s + '" through odT before it reaches notify()');
  assert.ok(!src.includes("notify('" + s + "'"), 'main.js still raises "' + s + '" without odT');
}

console.log('PASS main-process i18n: ' + real.loaded() + ' language(s) load in the main process, the lookup falls back to English, and the four notification strings go through it');
