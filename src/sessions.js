// Session logs, read back as runs.
//
// A run is one CSV the program wrote while the person had logging on: one row per second, written by
// startLog(). Nothing here invents a value. A column the log does not carry is null, and a run recorded
// before event pins existed says so instead of showing an empty pin row that looks like a quiet run.
//
// The heat ribbon is drawn from these rows at the resolution they were recorded: one cell per second, or a
// stated bucket when a run is long enough that drawing every second would be narrower than a pixel. The
// bucket size travels with the data so the screen can say it.
'use strict';
const fs = require('fs');
const path = require('path');

const MAX_ROWS = 200000;      // ~55 hours of one-per-second rows; beyond this the file is read up to the cap
const MAX_CELLS = 1200;       // what the ribbon can draw before a cell is narrower than a pixel
const EVENTS_SUFFIX = '.events.csv';
const EVENTS_HEADER = 'time,kind,detail';

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

function readRows(file, limit = MAX_ROWS) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch { return null; }
  const lines = text.split('\n');
  if (lines.length < 2) return { header: null, rows: [] };
  const header = lines[0].split(',');
  const rows = [];
  for (let i = 1; i < lines.length && rows.length < limit; i++) {
    const line = lines[i];
    if (!line) continue;
    const cells = line.split(',');
    const row = {};
    for (let c = 0; c < header.length; c++) row[header[c]] = cells[c] === undefined ? '' : cells[c];
    rows.push(row);
  }
  return { header, rows, truncated: lines.length - 1 > rows.length };
}

function summaryOf(file) {
  const read = readRows(file);
  if (!read || !read.rows.length) return null;
  const rows = read.rows;
  let fpsSum = 0, fpsN = 0, low1 = null, stutters = 0, cpuT = null, gpuT = null, gpuPow = null;
  const apps = new Set();
  for (const r of rows) {
    const f = num(r.fps);
    if (f !== null) { fpsSum += f; fpsN++; }
    const l = num(r.low1_fps);
    if (l !== null && (low1 === null || l < low1)) low1 = l;
    const s = num(r.stutters);
    if (s !== null && s > stutters) stutters = s;
    const ct = num(r.cpu_temp_c);
    if (ct !== null && (cpuT === null || ct > cpuT)) cpuT = ct;
    const gt = num(r.gpu_temp_c);
    if (gt !== null && (gpuT === null || gt > gpuT)) gpuT = gt;
    const gp = num(r.gpu_power_w);
    if (gp !== null && (gpuPow === null || gp > gpuPow)) gpuPow = gp;
    if (r.app) apps.add(r.app);
  }
  let mtime = null;
  try { mtime = fs.statSync(file).mtime.toISOString(); } catch { /* the file went away between the listing and the read */ }
  return {
    file: path.basename(file),
    started: rows[0].time || null,
    ended: rows[rows.length - 1].time || null,
    seconds: rows.length,
    avgFps: fpsN ? Math.round((fpsSum / fpsN) * 10) / 10 : null,
    low1Fps: low1,
    stutters,
    cpuTempMax: cpuT,
    gpuTempMax: gpuT,
    gpuPowerMax: gpuPow,
    apps: [...apps].slice(0, 6),
    truncated: !!read.truncated,
    modified: mtime
  };
}

function listRuns(dir) {
  let names = [];
  try { names = fs.readdirSync(dir); } catch { return []; }
  const files = names.filter((n) => n.startsWith('session-') && n.endsWith('.csv') && !n.endsWith(EVENTS_SUFFIX));
  const runs = [];
  for (const n of files) {
    const s = summaryOf(path.join(dir, n));
    if (s) runs.push(s);
  }
  runs.sort((a, b) => String(b.started || b.modified || '').localeCompare(String(a.started || a.modified || '')));
  return runs;
}

function readEvents(dir, file) {
  const p = path.join(dir, file.replace(/\.csv$/, EVENTS_SUFFIX));
  let text;
  try { text = fs.readFileSync(p, 'utf8'); } catch { return null; }   // null = this run predates event pins
  const out = [];
  const lines = text.split('\n');
  for (let i = 1; i < lines.length; i++) {
    if (!lines[i]) continue;
    const [time, kind, ...rest] = lines[i].split(',');
    out.push({ time, kind, detail: rest.join(',') });
  }
  return out;
}

function series(dir, file, cells = MAX_CELLS) {
  const full = path.join(dir, path.basename(file));
  const read = readRows(full);
  if (!read || !read.rows.length) return { cells: [], seconds: 0, bucket: 1, missing: true };
  const rows = read.rows;
  const bucket = Math.max(1, Math.ceil(rows.length / cells));
  const out = [];
  for (let i = 0; i < rows.length; i += bucket) {
    let frameMs = null, fps = null, cpu = null, gpu = null, cpuT = null, gpuT = null, n = 0;
    for (let j = i; j < Math.min(i + bucket, rows.length); j++) {
      const r = rows[j];
      const fm = num(r.frame_ms);
      if (fm !== null) frameMs = frameMs === null ? fm : Math.max(frameMs, fm);   // the worst frame in the bucket, not an average of averages
      const f = num(r.fps); if (f !== null) { fps = fps === null ? f : (fps * n + f) / (n + 1); }
      const c = num(r.cpu_pct); if (c !== null) cpu = cpu === null ? c : Math.max(cpu, c);
      const g = num(r.gpu_pct); if (g !== null) gpu = gpu === null ? g : Math.max(gpu, g);
      const ct = num(r.cpu_temp_c); if (ct !== null) cpuT = cpuT === null ? ct : Math.max(cpuT, ct);
      const gt = num(r.gpu_temp_c); if (gt !== null) gpuT = gpuT === null ? gt : Math.max(gpuT, gt);
      n++;
    }
    out.push({ t: rows[i].time || null, frameMs, fps: fps === null ? null : Math.round(fps * 10) / 10, cpu, gpu, cpuT, gpuT });
  }
  return { cells: out, seconds: rows.length, bucket, truncated: !!read.truncated, events: readEvents(dir, path.basename(file)) };
}

function appendEvent(dir, file, kind, detail) {
  if (!file) return false;
  const p = path.join(dir, path.basename(file).replace(/\.csv$/, EVENTS_SUFFIX));
  try {
    if (!fs.existsSync(p)) fs.writeFileSync(p, EVENTS_HEADER + '\n');
    const t = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
    const clean = String(detail == null ? '' : detail).replace(/[",\r\n]/g, ' ');
    fs.appendFile(p, `${t},${kind},${clean}\n`, () => {});
    return true;
  } catch { return false; }
}

module.exports = { listRuns, series, appendEvent, EVENTS_HEADER };
