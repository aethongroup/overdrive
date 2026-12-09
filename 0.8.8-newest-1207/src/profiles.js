'use strict';
const fs = require('fs'); const path = require('path');
const DEFAULTS = [
  { id: 'balanced', name: 'Balanced', powerPlan: 'balanced', gpuPowerPct: 100, overlay: false },
  { id: 'quiet', name: 'Quiet', powerPlan: 'saver', gpuPowerPct: 70, overlay: false },
  { id: 'gaming', name: 'Gaming', powerPlan: 'performance', gpuPowerPct: 100, overlay: true },
  { id: 'battery', name: 'Laptop battery', powerPlan: 'saver', gpuPowerPct: 60, overlay: true }
];
const file = (dir) => path.join(dir, 'profiles.json');
const POWER_PLANS = ['balanced', 'saver', 'performance'];
const isProfile = (x) => x && typeof x === 'object' && typeof x.id === 'string' && x.id !== '' && typeof x.name === 'string' && x.name.trim() !== '';
function load(dir) {
  try { const a = JSON.parse(fs.readFileSync(file(dir), 'utf8')); return Array.isArray(a) ? a.filter(isProfile) : DEFAULTS.slice(); } catch { return DEFAULTS.slice(); }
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
    gpuPowerPct: Math.min(100, Math.max(40, Number(p.gpuPowerPct) || 100)), overlay: !!p.overlay };
  if (i >= 0) list[i] = clean; else list.push(clean);
  return save(dir, list);
}
// The four built-in profiles cannot be deleted: the one-click presets point at them by id. Everything the user made can.
const BUILTIN = DEFAULTS.map((p) => p.id);
function remove(dir, id) {
  if (typeof id !== 'string' || !id || BUILTIN.includes(id)) return { ok: false, list: load(dir), error: BUILTIN.includes(id) ? 'Built-in profiles cannot be deleted.' : 'Profile not found.' };
  const list = load(dir); const next = list.filter((x) => x.id !== id);
  if (next.length === list.length) return { ok: false, list, error: 'Profile not found.' };
  return { ok: true, list: save(dir, next) };
}
module.exports = { load, save, upsert, remove, makeId, DEFAULTS, BUILTIN };
