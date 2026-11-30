'use strict';
const fs = require('fs'); const path = require('path');
const DEFAULTS = [
  { id: 'balanced', name: 'Balanced', powerPlan: 'balanced', gpuPowerPct: 100, overlay: false },
  { id: 'quiet', name: 'Quiet', powerPlan: 'saver', gpuPowerPct: 70, overlay: false },
  { id: 'gaming', name: 'Gaming', powerPlan: 'performance', gpuPowerPct: 100, overlay: true },
  { id: 'battery', name: 'Laptop battery', powerPlan: 'saver', gpuPowerPct: 60, overlay: true }
];
const file = (dir) => path.join(dir, 'profiles.json');
function load(dir) { try { return JSON.parse(fs.readFileSync(file(dir), 'utf8')); } catch { return DEFAULTS.slice(); } }
function save(dir, list) { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(file(dir), JSON.stringify(list, null, 2)); return list; }
function upsert(dir, p) {
  const list = load(dir); const i = list.findIndex((x) => x.id === p.id);
  const clean = { id: String(p.id), name: String(p.name).slice(0, 40), powerPlan: ['balanced', 'saver', 'performance'].includes(p.powerPlan) ? p.powerPlan : 'balanced',
    gpuPowerPct: Math.min(100, Math.max(40, Number(p.gpuPowerPct) || 100)), overlay: !!p.overlay };
  if (i >= 0) list[i] = clean; else list.push(clean);
  return save(dir, list);
}
module.exports = { load, save, upsert, DEFAULTS };
