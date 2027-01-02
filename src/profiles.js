'use strict';
const fs = require('fs'); const path = require('path');
const DEFAULTS = [
  { id: 'balanced', name: 'Balanced', powerPlan: 'balanced', gpuPowerPct: 100, overlay: false, log: false, preset: null },
  { id: 'quiet', name: 'Quiet', powerPlan: 'saver', gpuPowerPct: 70, overlay: false, log: false, preset: null },
  { id: 'gaming', name: 'Gaming', powerPlan: 'performance', gpuPowerPct: 100, overlay: true, log: false, preset: 'competitive' },
  { id: 'battery', name: 'Laptop battery', powerPlan: 'saver', gpuPowerPct: 60, overlay: true, log: false, preset: 'battery' },
  // A game whose anti-cheat refuses injected overlays gets the one reading that is still honest there: REDLINE's own
  // frame reading, drawn by a separate window and taken from Windows' present events, never from the game. The look
  // is the glass bar, the session is logged, and no hardware change rides along - a game starting is not the person
  // agreeing to a power-plan change, and that rule already holds for every auto-profile.
  { id: 'valorant', name: 'VALORANT', powerPlan: 'balanced', gpuPowerPct: 100, overlay: true, log: true, preset: null,
    theme: 'look-aurora', position: 'bottom-left', scale: 1, opacity: 0.92, autoHide: true }
];
// Bumped when a built-in profile is added, so an install that predates it receives it exactly once.
const BUILTINS = 2;
const file = (dir) => path.join(dir, 'profiles.json');
const builtinMark = (dir) => path.join(dir, 'profiles-builtins.json');
const POWER_PLANS = ['balanced', 'saver', 'performance'];
const isProfile = (x) => x && typeof x === 'object' && typeof x.id === 'string' && x.id !== '' && typeof x.name === 'string' && x.name.trim() !== '';
function load(dir) {
  let list;
  try { const a = JSON.parse(fs.readFileSync(file(dir), 'utf8')); list = Array.isArray(a) ? a.filter(isProfile) : DEFAULTS.slice(); } catch { return DEFAULTS.slice(); }
  // A built-in profile added after this file was written is not in it. Add the missing ones once and record it, so a
  // profile that ships with the app also exists on an install older than it - and a built-in somebody deleted on
  // purpose stays deleted, because the record says this has already happened.
  try {
    const seen = JSON.parse(fs.readFileSync(builtinMark(dir), 'utf8'));
    if (Number(seen && seen.builtins) >= BUILTINS) return list;
  } catch { /* no record yet: this is the run that writes it */ }
  const have = new Set(list.map((x) => x.id));
  const added = DEFAULTS.filter((d) => !have.has(d.id));
  if (added.length) list = list.concat(added.map((d) => ({ ...d })));
  try { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(file(dir), JSON.stringify(list, null, 2)); fs.writeFileSync(builtinMark(dir), JSON.stringify({ builtins: BUILTINS })); }
  catch { /* a read-only profile still reads: the merge is only lost, never the list */ }
  return list;
}
function save(dir, list) { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(file(dir), JSON.stringify(list, null, 2)); return list; }
// An id that works for any language: letters and digits of every script are kept ("ألعاب" stays "ألعاب"), anything else becomes "-".
// Names that reduce to nothing (only symbols) get a unique id instead of colliding on "-".
function makeId(name) {
  const slug = String(name).toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  return slug || 'p-' + Date.now().toString(36);
}
function upsert(dir, p) {
  const name = p && typeof p.name === 'string' ? p.name.trim().slice(0, 40) : '';
  if (!name) return load(dir); // a profile without a name is rejected instead of being saved as "undefined"
  const id = typeof p.id === 'string' && p.id !== '' && p.id !== '-' ? p.id.slice(0, 60) : makeId(name);
  const list = load(dir); const i = list.findIndex((x) => x.id === id);
  const clean = { id, name, powerPlan: POWER_PLANS.includes(p.powerPlan) ? p.powerPlan : 'balanced',
    gpuPowerPct: Math.min(100, Math.max(40, Number(p.gpuPowerPct) || 100)), overlay: !!p.overlay,
    // A profile is not only hardware. It also says which overlay style to wear and whether the session is logged,
    // so assigning it to a game switches the whole setup and not one third of it.
    log: !!p.log,
    preset: typeof p.preset === 'string' && p.preset.trim() !== '' ? p.preset.trim().slice(0, 40) : null,
    // A profile may name its overlay look itself instead of borrowing a preset, which is how the VALORANT profile
    // wears the glass bar without adding a preset tile that would ask for a power-plan change when clicked.
    theme: typeof p.theme === 'string' && p.theme.trim() !== '' ? p.theme.trim().slice(0, 60) : null,
    // A profile can carry the two hardware numbers the card itself reports back: an exact power limit in watts, and a
    // clock range. Both are optional and both are validated here, so a profile file edited by hand cannot put a
    // nonsense range into the helper: an invalid lock is dropped rather than sent.
    powerLimitW: Number.isFinite(Number(p.powerLimitW)) && Number(p.powerLimitW) > 0 ? Math.round(Number(p.powerLimitW)) : null,
    clockLock: (() => {
      const c = p.clockLock;
      if (!c || typeof c !== 'object') return null;
      const lo = Math.round(Number(c.min)), hi = Math.round(Number(c.max));
      if (!Number.isFinite(lo) || !Number.isFinite(hi) || lo <= 0 || hi <= 0 || lo > hi) return null;
      return { min: lo, max: hi };
    })(),
    position: typeof p.position === 'string' && p.position.trim() !== '' ? p.position.trim().slice(0, 20) : null,
    scale: Number.isFinite(Number(p.scale)) ? Math.min(2, Math.max(0.6, Number(p.scale))) : null,
    opacity: Number.isFinite(Number(p.opacity)) ? Math.min(1, Math.max(0.2, Number(p.opacity))) : null,
    autoHide: typeof p.autoHide === 'boolean' ? p.autoHide : null };
  if (i >= 0) list[i] = clean; else list.push(clean);
  return save(dir, list);
}
module.exports = { load, save, upsert, makeId, DEFAULTS };
