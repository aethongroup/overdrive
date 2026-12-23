'use strict';
// VALORANT profile: the reading has to survive a kernel anti-cheat.
// Three things are proved here, because each one can fail silently:
//   1. a built-in VALORANT profile ships, wears the glass bar, logs the session, and carries no hardware change;
//   2. it reaches an install that predates it exactly once - a built-in somebody deleted on purpose stays deleted;
//   3. the frame reading is started BEFORE the game is spawned, which is the only order an anti-cheat allows, and a
//      missing reading in that game says the two real causes instead of the administrator hint alone.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const profiles = require(path.join(ROOT, 'src/profiles'));
const themes = require(path.join(ROOT, 'src/themes'));

// ---- 1. the profile that ships ----
const fresh = fs.mkdtempSync(path.join(os.tmpdir(), 'redline-val-'));
const shipped = profiles.load(fresh);
const val = shipped.find((p) => p.id === 'valorant');
assert.ok(val, 'a VALORANT profile must ship with the app');
assert.strictEqual(val.name, 'VALORANT', 'the profile is named after the game, which is a proper noun and is not translated');
assert.strictEqual(val.overlay, true, 'the profile must turn the overlay on: that is the reading he asked for');
assert.strictEqual(val.log, true, 'the session must be logged, so a match the overlay could not draw over still has its frame trace');
assert.strictEqual(val.theme, 'look-aurora', 'the profile wears the glass bar');
assert.ok(themes.get(val.theme), 'the look it names must be a real theme: ' + val.theme);
assert.strictEqual(val.powerPlan, 'balanced', 'the profile must not carry a power-plan change: a game starting is not a hardware agreement');
assert.strictEqual(val.gpuPowerPct, 100, 'and no GPU power change either');

// ---- 2. it reaches an older install once, and a deliberate delete sticks ----
const old = fs.mkdtempSync(path.join(os.tmpdir(), 'redline-val-old-'));
fs.writeFileSync(path.join(old, 'profiles.json'), JSON.stringify([
  { id: 'balanced', name: 'Balanced', powerPlan: 'balanced', gpuPowerPct: 100, overlay: false, log: false, preset: null }
]));
const merged = profiles.load(old).map((p) => p.id);
assert.ok(merged.includes('valorant'), 'an install that predates the profile must receive it');
assert.ok(merged.includes('balanced'), 'and keep the profile it already had');
const afterDelete = profiles.load(old).filter((p) => p.id !== 'valorant');
fs.writeFileSync(path.join(old, 'profiles.json'), JSON.stringify(afterDelete));
assert.ok(!profiles.load(old).some((p) => p.id === 'valorant'), 'a built-in deleted on purpose must not come back on the next start');

// A profile that names its own look keeps it through the sanitiser, clamped like every other number.
const saved = profiles.upsert(fresh, { name: 'Own look', theme: 'look-aurora', position: 'bottom-left', scale: 9, opacity: 0.05, autoHide: true });
const own = saved.find((p) => p.name === 'Own look');
assert.strictEqual(own.theme, 'look-aurora');
assert.strictEqual(own.scale, 2, 'a scale outside 0.6-2 is clamped, not stored as typed');
assert.strictEqual(own.opacity, 0.2, 'an opacity under 0.2 is clamped');
assert.strictEqual(own.autoHide, true);

// ---- 3. the order of the launch, and what a missing reading says ----
const src = fs.readFileSync(path.join(ROOT, 'src/main.js'), 'utf8');
const launch = src.slice(src.indexOf("handle('game-launch'"), src.indexOf("handle('info'"));
assert.ok(launch.length > 0, 'the game-launch handler must exist');
const traceAt = launch.indexOf('ensurePresentMon()');
const spawnAt = launch.indexOf("require('child_process').spawn(p");
assert.ok(traceAt > 0, 'launching a game must start the frame-reading session');
assert.ok(spawnAt > traceAt, 'the session must be started BEFORE the game process is spawned, which is the order an anti-cheat allows');
assert.ok(/pendingGame = path\.basename\(p\)/.test(launch), 'the launched game is remembered, so a failure can name it');

assert.ok(/ANTI_CHEAT_GAMES = \{ 'valorant\.exe'/.test(src), 'VALORANT must be named as a game whose anti-cheat refuses a late session');
const failure = src.slice(src.indexOf('function traceFailure'), src.indexOf('function ensurePresentMon'));
assert.ok(failure.includes('Fullscreen Windowed'), 'the message must name the display mode the overlay can draw in');
assert.ok(failure.includes('odT('), 'the message goes through the main-process translator rather than shipping English everywhere');
assert.ok(/if \(!name\) return why;/.test(failure), 'a game that is not on the list keeps the plain reason');

// The two new sentences carry Arabic, because the person this was built for reads Arabic.
global.window = {};
require(path.join(ROOT, 'src/ui/i18n-data.js'));
const ar = global.window.I18N_DATA.ar || {};
const en = Object.keys(ar);
assert.ok(en.some((k) => k.includes('kernel anti-cheat (VALORANT)')), 'the display-mode note must have an Arabic line');
assert.ok(en.some((k) => k.startsWith('%s runs an anti-cheat')), 'the missing-reading message must have an Arabic line');
assert.ok(/[؀-ۿ]/.test(ar[en.find((k) => k.startsWith('%s runs an anti-cheat'))]), 'and it must actually be Arabic');

console.log('PASS VALORANT profile: ships with the glass bar and logging, reaches an old install once, survives a delete, the session starts before the game, and the missing reading names its two real causes');
