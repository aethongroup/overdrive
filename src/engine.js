'use strict';
// Real hardware engine. Every value comes from the OS or the GPU driver; nothing is simulated.
const si = require('systeminformation');
const os = require('os');
const { execFile, spawn } = require('child_process');
const { Worker } = require('worker_threads');
const fs = require('fs');
const path = require('path');

const num = (v) => (v === null || v === undefined || v === '' || Number.isNaN(Number(v)) ? null : Number(v));

async function staticInfo() {
  const [cpu, mem, gpu, osInfo, sys] = await Promise.all([si.cpu(), si.memLayout(), si.graphics(), si.osInfo(), si.system()]);
  return {
    cpu: { brand: `${cpu.manufacturer} ${cpu.brand}`, cores: cpu.physicalCores, threads: cpu.cores, baseGHz: num(cpu.speed) },
    ram: { totalGB: +(os.totalmem() / 2 ** 30).toFixed(1), modules: mem.map((m) => ({ sizeGB: Math.round(m.size / 2 ** 30), type: m.type, mhz: m.clockSpeed })) },
    gpus: gpu.controllers.map((g) => ({ model: g.model, vendor: g.vendor, vramMB: num(g.vram) })),
    os: `${osInfo.distro} ${osInfo.release}`,
    machine: `${sys.manufacturer || ''} ${sys.model || ''}`.trim()
  };
}

// One live sample. Fields the machine cannot report stay null (the UI shows "n/a", never a fake number).
async function sample() {
  const [load, temp, speed, mem, gfx, net, disk] = await Promise.all([
    si.currentLoad(), si.cpuTemperature(), si.cpuCurrentSpeed(), si.mem(), si.graphics(), si.networkStats(), si.fsStats().catch(() => null)
  ]);
  const bat = await si.battery().catch(() => null);
  return {
    t: Date.now(),
    cpu: { load: +load.currentLoad.toFixed(1), perCore: load.cpus.map((c) => +c.load.toFixed(0)), tempC: num(temp.main), clockGHz: num(speed.avg) || null },
    ram: { usedGB: +((mem.total - mem.available) / 2 ** 30).toFixed(2), totalGB: +(mem.total / 2 ** 30).toFixed(1), pct: +(((mem.total - mem.available) / mem.total) * 100).toFixed(1) },
    gpus: gfx.controllers.map((g) => ({
      model: g.model, load: num(g.utilizationGpu), memLoad: num(g.utilizationMemory), tempC: num(g.temperatureGpu),
      vramUsedMB: num(g.memoryUsed), vramTotalMB: num(g.memoryTotal), fanPct: num(g.fanSpeed),
      powerW: num(g.powerDraw), powerLimitW: num(g.powerLimit), coreMHz: num(g.clockCore), memMHz: num(g.clockMemory)
    })),
    battery: bat && bat.hasBattery ? { pct: num(bat.percent), charging: !!bat.isCharging, ac: !!bat.acConnected } : null,
    net: { rxKBs: +(net.reduce((a, n) => a + (n.rx_sec || 0), 0) / 1024).toFixed(1), txKBs: +(net.reduce((a, n) => a + (n.tx_sec || 0), 0) / 1024).toFixed(1) },
    disk: disk ? { readMBs: +((disk.rx_sec || 0) / 2 ** 20).toFixed(1), writeMBs: +((disk.wx_sec || 0) / 2 ** 20).toFixed(1) } : null
  };
}

// ---- Controls. Only what the hardware/driver really allows. ----
function run(cmd, args) {
  return new Promise((resolve) => execFile(cmd, args, { windowsHide: true, timeout: 15000 }, (err, stdout, stderr) =>
    resolve({ ok: !err, out: String(stdout || '').trim(), err: err ? String(stderr || err.message).trim() : '' })));
}

async function capabilities() {
  const nv = await run('nvidia-smi', ['--query-gpu=name,power.min_limit,power.max_limit,power.default_limit', '--format=csv,noheader,nounits']);
  const caps = { nvidia: nv.ok, powerLimit: null, lockClocks: nv.ok, fanControl: false, powerPlans: process.platform === 'win32', fpsOverlay: true, perGameFps: false };
  if (nv.ok && nv.out) {
    const [name, min, max, def] = nv.out.split('\n')[0].split(',').map((s) => s.trim());
    caps.powerLimit = { gpu: name, minW: num(min), maxW: num(max), defaultW: num(def) };
  }
  caps.perGameFps = !!presentMonPath();
  // Honest: the NVIDIA driver tool cannot set fan speed; AMD/Intel need vendor SDKs. Reported as unsupported.
  caps.notes = ['GPU fan curve control is not available through the NVIDIA driver tool; fans stay on the driver curve.',
    'Power limit and clock lock need an NVIDIA GPU and administrator rights.'];
  return caps;
}

async function setGpuPowerLimit(watts) {
  const c = await capabilities();
  if (!c.powerLimit) return { ok: false, error: 'No NVIDIA GPU with power control found.' };
  const w = Math.round(watts);
  if (w < c.powerLimit.minW || w > c.powerLimit.maxW) return { ok: false, error: `Allowed range is ${c.powerLimit.minW}-${c.powerLimit.maxW} W.` };
  const r = await run('nvidia-smi', ['-pl', String(w)]);
  return r.ok ? { ok: true, applied: w } : { ok: false, error: r.err || r.out };
}
async function resetGpu() {
  const a = await run('nvidia-smi', ['-rgc']);
  const c = await capabilities();
  const b = c.powerLimit ? await run('nvidia-smi', ['-pl', String(c.powerLimit.defaultW)]) : { ok: true };
  return { ok: a.ok && b.ok, error: a.err || b.err };
}
async function lockGpuClocks(minMHz, maxMHz) {
  const r = await run('nvidia-smi', ['-lgc', `${Math.round(minMHz)},${Math.round(maxMHz)}`]);
  return r.ok ? { ok: true } : { ok: false, error: r.err || r.out };
}
const PLANS = { balanced: '381b4222-f694-41f0-9685-ff5bb260df2e', saver: 'a1841308-3541-4fab-bc81-f71556f20b4a', performance: '8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c' };
async function setPowerPlan(name) {
  if (process.platform !== 'win32') return { ok: false, error: 'Power plans are Windows only.' };
  const guid = PLANS[name];
  if (!guid) return { ok: false, error: 'Unknown plan.' };
  let r = await run('powercfg', ['/setactive', guid]);
  if (!r.ok && name === 'performance') { await run('powercfg', ['-duplicatescheme', guid]); r = await run('powercfg', ['/setactive', guid]); }
  return r.ok ? { ok: true } : { ok: false, error: r.err || r.out };
}

// ---- Benchmark (real work, measured) ----
function cpuWorker(ms) {
  return new Promise((resolve, reject) => {
    const w = new Worker(`const {parentPort,workerData}=require('worker_threads');const c=require('crypto');
      const buf=Buffer.alloc(1<<16,7);let n=0;const end=Date.now()+workerData;
      while(Date.now()<end){c.createHash('sha256').update(buf).digest();n++}
      parentPort.postMessage(n*buf.length/1048576);`, { eval: true, workerData: ms });
    w.once('message', resolve); w.once('error', reject);
  });
}
async function benchCpu(ms = 3000) {
  const t = os.cpus().length;
  const single = await cpuWorker(ms);
  const parts = await Promise.all(Array.from({ length: t }, () => cpuWorker(ms)));
  const multi = parts.reduce((a, b) => a + b, 0);
  return { singleMBs: Math.round(single / (ms / 1000)), multiMBs: Math.round(multi / (ms / 1000)), threads: t };
}
function benchRam() {
  const size = 128 * 2 ** 20, a = Buffer.alloc(size, 1), b = Buffer.alloc(size);
  const t0 = process.hrtime.bigint(); let bytes = 0;
  for (let i = 0; i < 8; i++) { a.copy(b); bytes += size; }
  const s = Number(process.hrtime.bigint() - t0) / 1e9;
  return { copyGBs: +(bytes / s / 2 ** 30).toFixed(2) };
}
async function benchDisk() {
  const f = path.join(os.tmpdir(), `overdrive-bench-${process.pid}.bin`);
  const chunk = Buffer.alloc(8 * 2 ** 20, 3), n = 32;
  let t0 = process.hrtime.bigint();
  const fd = fs.openSync(f, 'w');
  for (let i = 0; i < n; i++) fs.writeSync(fd, chunk);
  fs.fsyncSync(fd); fs.closeSync(fd);
  const w = Number(process.hrtime.bigint() - t0) / 1e9;
  t0 = process.hrtime.bigint();
  const rf = fs.openSync(f, 'r'); const rb = Buffer.alloc(chunk.length);
  while (fs.readSync(rf, rb, 0, rb.length, null) > 0) { /* read all */ }
  fs.closeSync(rf);
  const r = Number(process.hrtime.bigint() - t0) / 1e9;
  fs.unlinkSync(f);
  return { writeMBs: Math.round((n * 8) / w), readMBs: Math.round((n * 8) / r), note: 'Read speed can be inflated by the OS cache.' };
}
async function benchmark(onStep = () => {}) {
  onStep('CPU'); const cpu = await benchCpu();
  onStep('RAM'); const ram = benchRam();
  onStep('Disk'); const disk = await benchDisk();
  const score = Math.round(cpu.multiMBs / 10 + cpu.singleMBs / 4 + ram.copyGBs * 120 + (disk.writeMBs + disk.readMBs) / 20);
  return { when: new Date().toISOString(), cpu, ram, disk, score };
}

// ---- PresentMon (per-game FPS) ----
function presentMonPath() {
  const cands = [process.env.OVERDRIVE_PRESENTMON, path.join(process.resourcesPath || '', 'vendor', 'PresentMon.exe'), path.join(__dirname, '..', 'vendor', 'PresentMon.exe')].filter(Boolean);
  return cands.find((p) => { try { return fs.statSync(p).isFile(); } catch { return false; } }) || null;
}
const pct = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
// Per-game frame statistics over the last 60 s: avg/min/max FPS, 1% and 0.1% lows, frame-time graph.
function createFpsTracker() {
  const apps = new Map();
  const WIN = 60000;
  return {
    push(app, ms, now = Date.now()) {
      let a = apps.get(app); if (!a) { a = { frames: [], last: 0 }; apps.set(app, a); }
      a.frames.push([now, ms]); a.last = now;
      if (a.frames.length > 20000 || (a.frames.length > 1 && now - a.frames[0][0] > WIN * 2)) a.frames = a.frames.filter((f) => now - f[0] <= WIN);
    },
    read(now = Date.now()) {
      let best = null;
      for (const [app, a] of apps) {
        if (now - a.last > 2000) { if (now - a.last > 30000) apps.delete(app); continue; }
        const recent = a.frames.filter((f) => now - f[0] <= 1000);
        if (!recent.length) continue;
        if (!best || recent.length > best.recent.length) best = { app, a, recent };
      }
      if (!best) return null;
      const win = best.a.frames.filter((f) => now - f[0] <= WIN).map((f) => f[1]);
      const sorted = win.slice().sort((x, y) => x - y);
      const avgMs = win.reduce((s, v) => s + v, 0) / win.length;
      const recMs = best.recent.reduce((s, f) => s + f[1], 0) / best.recent.length;
      const fpsOf = (ms) => Math.round(1000 / ms);
      return {
        app: best.app, fps: fpsOf(recMs), frameMs: +recMs.toFixed(1), avg: fpsOf(avgMs),
        min: fpsOf(sorted[sorted.length - 1]), max: fpsOf(sorted[0]),
        low1: fpsOf(pct(sorted, 99)), low01: fpsOf(pct(sorted, 99.9)),
        graph: best.a.frames.slice(-90).map((f) => +f[1].toFixed(1)), frames: win.length
      };
    }
  };
}
// Session log: one row per second, exported as CSV.
const LOG_COLS = ['time', 'app', 'fps', 'avg_fps', 'low1_fps', 'low01_fps', 'frame_ms', 'cpu_pct', 'cpu_temp_c', 'gpu_pct', 'gpu_temp_c', 'gpu_power_w', 'gpu_clock_mhz', 'vram_mb', 'ram_pct'];
function createSessionLog() {
  const rows = [];
  return {
    push(s) {
      const g = (s.gpus && s.gpus[0]) || {}, f = s.fps || {};
      rows.push([new Date(s.t).toISOString(), f.app, f.fps, f.avg, f.low1, f.low01, f.frameMs, s.cpu.load, s.cpu.tempC, g.load, g.tempC, g.powerW, g.coreMHz, g.vramUsedMB, s.ram.pct]);
    },
    count: () => rows.length,
    toCsv() { return [LOG_COLS.join(',')].concat(rows.map((r) => r.map((v) => (v === null || v === undefined ? '' : String(v).replace(/,/g, ' '))).join(','))).join('\n') + '\n'; }
  };
}
function parsePresentMonLine(line, cols) {
  const p = line.split(',');
  if (p.length < cols.length) return null;
  const low = cols.map((c) => c.trim().toLowerCase());
  let ai = low.indexOf('application'); if (ai < 0) ai = low.indexOf('processname');
  let mi = low.indexOf('msbetweenpresents'); if (mi < 0) mi = low.indexOf('frametime');
  if (ai < 0 || mi < 0) return null;
  const ms = parseFloat(p[mi]);
  return p[ai] && ms > 0 ? { app: p[ai], ms } : null;
}
function startPresentMon(onFps) {
  const exe = presentMonPath();
  if (!exe) return { ok: false, error: 'PresentMon is not installed with this build.' };
  const tracker = createFpsTracker();
  const p = spawn(exe, ['--output_stdout', '--stop_existing_session'], { windowsHide: true });
  let buf = '', cols = null;
  p.stdout.on('data', (d) => {
    buf += d; const lines = buf.split(/\r?\n/); buf = lines.pop();
    for (const l of lines) {
      if (!cols) { if (l.includes(',')) cols = l.split(','); continue; }
      const r = parsePresentMonLine(l, cols); if (r) tracker.push(r.app, r.ms);
    }
  });
  p.on('error', () => {});
  const timer = setInterval(() => onFps(tracker.read()), 500);
  return { ok: true, stop() { clearInterval(timer); p.kill(); } };
}

module.exports = { staticInfo, sample, capabilities, setGpuPowerLimit, resetGpu, lockGpuClocks, setPowerPlan, benchmark, benchCpu, benchRam, benchDisk, startPresentMon, createFpsTracker, createSessionLog, parsePresentMonLine, presentMonPath };
