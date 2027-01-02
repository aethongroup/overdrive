'use strict';
// Real hardware engine. Every value comes from the OS or the GPU driver; nothing is simulated.
const si = require('systeminformation');
const os = require('os');
const { execFile, spawn } = require('child_process');
const { Worker } = require('worker_threads');
const fs = require('fs');
const path = require('path');

const num = (v) => (v === null || v === undefined || v === '' || Number.isNaN(Number(v)) ? null : Number(v));
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// Adaptive cache for slow OS queries (on Windows si.graphics() and si.cpuTemperature() spawn PowerShell/WMI and can take
// 0.5-1.5 s). If a call was fast, nothing is cached and every sample is fresh. If it was slow, the last result is reused for
// about twice the call duration (up to maxMs), so the monitor itself stops eating CPU. minMs forces a floor (slow-changing data).
function adaptive(fn, { maxMs = 5000, minMs = 0, slowMs = 250 } = {}) {
  let last, at = 0, ttl = 0, inflight = null;
  return () => {
    const now = Date.now();
    if (at && now - at < ttl) return Promise.resolve(last);
    if (inflight) return inflight;
    const t0 = Date.now();
    inflight = Promise.resolve().then(fn).then((v) => {
      const d = Date.now() - t0;
      last = v; at = Date.now(); ttl = Math.max(minMs, d >= slowMs ? Math.min(maxMs, d * 2) : 0);
      return v;
    }).finally(() => { inflight = null; });
    return inflight;
  };
}
const safe = (p, fallback) => Promise.resolve(p).catch(() => fallback);
const gfxNow = adaptive(() => si.graphics(), { maxMs: 4000 });
const tempNow = adaptive(() => si.cpuTemperature(), { maxMs: 5000 });
const batteryNow = adaptive(() => si.battery(), { minMs: 10000, maxMs: 10000 });

// ---- Disk throughput. systeminformation cannot read it on Windows (returns nulls), so Windows gets one long-lived
// PowerShell process that reads the locale-independent WMI class every second. Where nothing can be read the value stays null. ----
function parseDiskLine(line) {
  const m = /^\s*(\d+(?:\.\d+)?),(\d+(?:\.\d+)?)\s*$/.exec(String(line));
  return m ? { rx: Number(m[1]), wx: Number(m[2]) } : null;
}
let winDisk = null;
function startWinDisk() {
  if (process.platform !== 'win32' || winDisk) return;
  const script = "$ErrorActionPreference='SilentlyContinue';while($true){$d=Get-CimInstance Win32_PerfFormattedData_PerfDisk_PhysicalDisk | Where-Object {$_.Name -eq '_Total'};if($d){[Console]::Out.WriteLine(('{0},{1}' -f $d.DiskReadBytesPerSec,$d.DiskWriteBytesPerSec))};Start-Sleep -Seconds 1}";
  const state = { last: null, at: 0, proc: null };
  try {
    const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    state.proc = p; winDisk = state;
    let buf = '';
    p.stdout.on('data', (d) => {
      buf += d; const lines = buf.split(/\r?\n/); buf = lines.pop();
      for (const l of lines) { const r = parseDiskLine(l); if (r) { state.last = r; state.at = Date.now(); } }
    });
    const gone = () => { if (winDisk === state) winDisk = null; };
    p.on('error', gone); p.on('exit', gone);
  } catch { winDisk = null; }
}
function winDiskNow() {
  startWinDisk();
  return winDisk && winDisk.last && Date.now() - winDisk.at < 5000 ? winDisk.last : null;
}
// Called on quit so the helper PowerShell never outlives the app.
function stopMonitors() { if (winDisk && winDisk.proc) { try { winDisk.proc.kill(); } catch { /* already gone */ } } winDisk = null; }
process.on('exit', stopMonitors);

// Hybrid laptops list the integrated GPU first, while the monitor, the overlay and the session log all read the first
// entry. The controller that actually reports readings (and the discrete one) goes first; ties keep the OS order.
function gpuScore(g) {
  let s = 0;
  if (num(g.utilizationGpu) !== null) s += 4;
  if (num(g.temperatureGpu) !== null || num(g.powerDraw) !== null) s += 2;
  if (/nvidia|\bamd\b|advanced micro|\bati\b|radeon|geforce/i.test(`${g.vendor || ''} ${g.model || ''}`)) s += 1;
  if (num(g.vram) !== null && num(g.vram) > 1024) s += 1;
  return s;
}
function orderGpus(list) {
  return (Array.isArray(list) ? list : []).map((g, i) => ({ g, i, s: gpuScore(g || {}) })).sort((a, b) => b.s - a.s || a.i - b.i).map((x) => x.g);
}

async function staticInfo() {
  const [cpu, mem, gpu, osInfo, sys] = await Promise.all([si.cpu(), si.memLayout(), si.graphics(), si.osInfo(), si.system()]);
  return {
    cpu: { brand: `${cpu.manufacturer} ${cpu.brand}`, cores: cpu.physicalCores, threads: cpu.cores, baseGHz: num(cpu.speed) },
    ram: { totalGB: +(os.totalmem() / 2 ** 30).toFixed(1), modules: mem.map((m) => ({ sizeGB: Math.round(m.size / 2 ** 30), type: m.type, mhz: m.clockSpeed })) },
    gpus: orderGpus(gpu.controllers).map((g) => ({ model: g.model, vendor: g.vendor, vramMB: num(g.vram) })),
    os: `${osInfo.distro} ${osInfo.release}`,
    machine: `${sys.manufacturer || ''} ${sys.model || ''}`.trim()
  };
}

// One live sample. Fields the machine cannot report stay null (the UI shows "n/a", never a fake number).
async function sample() {
  const [load, temp, speed, mem, gfx, net, fsio, bat] = await Promise.all([
    si.currentLoad(), safe(tempNow(), {}), safe(si.cpuCurrentSpeed(), {}), si.mem(), safe(gfxNow(), { controllers: [] }),
    safe(si.networkStats(), []), process.platform === 'win32' ? null : safe(si.fsStats(), null), safe(batteryNow(), null)
  ]);
  const io = process.platform === 'win32' ? winDiskNow() : (fsio && fsio.rx_sec != null && fsio.wx_sec != null ? { rx: fsio.rx_sec, wx: fsio.wx_sec } : null);
  const nets = Array.isArray(net) ? net : [];
  return {
    t: Date.now(),
    cpu: { load: +load.currentLoad.toFixed(1), perCore: load.cpus.map((c) => +c.load.toFixed(0)), tempC: num(temp && temp.main), clockGHz: num(speed && speed.avg) || null },
    ram: { usedGB: +((mem.total - mem.available) / 2 ** 30).toFixed(2), totalGB: +(mem.total / 2 ** 30).toFixed(1), pct: +(((mem.total - mem.available) / mem.total) * 100).toFixed(1) },
    gpus: orderGpus(gfx.controllers).map((g) => ({
      model: g.model, load: num(g.utilizationGpu), memLoad: num(g.utilizationMemory), tempC: num(g.temperatureGpu),
      vramUsedMB: num(g.memoryUsed), vramTotalMB: num(g.memoryTotal), fanPct: num(g.fanSpeed),
      powerW: num(g.powerDraw), powerLimitW: num(g.powerLimit), coreMHz: num(g.clockCore), memMHz: num(g.clockMemory)
    })),
    battery: bat && bat.hasBattery ? { pct: num(bat.percent), charging: !!bat.isCharging, ac: !!bat.acConnected } : null,
    net: { rxKBs: +(nets.reduce((a, n) => a + (n.rx_sec || 0), 0) / 1024).toFixed(1), txKBs: +(nets.reduce((a, n) => a + (n.tx_sec || 0), 0) / 1024).toFixed(1) },
    // null (not 0) when the OS gives no reading, so the UI says n/a instead of inventing "0.0 MB/s".
    disk: io ? { readMBs: +(io.rx / 2 ** 20).toFixed(1), writeMBs: +(io.wx / 2 ** 20).toFixed(1) } : null
  };
}

// ---- Temperature alerts. Pure logic (no Electron) so it is unit-tested. ----
const ALERT_DEFAULTS = { enabled: false, cpuTemp: 90, gpuTemp: 85 };
function sanitizeAlerts(a) {
  const x = a && typeof a === 'object' ? a : {};
  // null, '' and booleans are "not a number" (Number(null) is 0, which would silently become the 50 degree floor).
  const t = (v, d) => { if (v === null || v === undefined || v === '' || typeof v === 'boolean') return d; const n = Math.round(Number(v)); return Number.isFinite(n) ? clamp(n, 50, 110) : d; };
  return { enabled: !!x.enabled, cpuTemp: t(x.cpuTemp, ALERT_DEFAULTS.cpuTemp), gpuTemp: t(x.gpuTemp, ALERT_DEFAULTS.gpuTemp) };
}
// check() returns the alerts that just fired. A sensor alerts once when it reaches the limit and re-arms only after it
// cools by `hysteresis` degrees, so a reading hovering at the limit cannot spam notifications.
function createAlertTracker({ hysteresis = 5, cooldownMs = 60000 } = {}) {
  const st = { cpu: { over: false, at: 0 }, gpu: { over: false, at: 0 } };
  return {
    check(limits, s, now = Date.now()) {
      const l = sanitizeAlerts(limits), fired = [];
      const temps = { cpu: s && s.cpu ? s.cpu.tempC : null, gpu: null };
      for (const g of (s && s.gpus) || []) if (g.tempC != null && (temps.gpu == null || g.tempC > temps.gpu)) temps.gpu = g.tempC;
      for (const key of ['cpu', 'gpu']) {
        const limit = key === 'cpu' ? l.cpuTemp : l.gpuTemp, v = temps[key], o = st[key];
        if (!l.enabled || v == null) { o.over = false; continue; }
        if (v >= limit) { if (!o.over && now - o.at >= cooldownMs) { fired.push({ key, tempC: v, limit }); o.at = now; } o.over = true; }
        else if (v <= limit - hysteresis) o.over = false;
      }
      return fired;
    },
    hot: () => ({ cpu: st.cpu.over, gpu: st.gpu.over })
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
  } else if (process.env.REDLINE_TEST_GPU_LIMITS) {
    // Test seam, and nothing else: no machine in this project's pipeline has an NVIDIA card, so the states where the
    // privileged helper is missing or broken could never be shown in the UI. A real driver always wins because this
    // branch is only reached when nvidia-smi did not answer. It reports a card so those states can be exercised; it
    // cannot make a limit actually apply, because the helper asks the real nvidia-smi.
    const [name, min, max, def] = String(process.env.REDLINE_TEST_GPU_LIMITS).split(',').map((s) => s.trim());
    caps.nvidia = true; caps.lockClocks = true;
    caps.powerLimit = { gpu: name || 'test card', minW: num(min), maxW: num(max), defaultW: num(def), simulated: true };
  }
  caps.perGameFps = !!presentMonPath();
  // Honest: the NVIDIA driver tool cannot set fan speed; AMD/Intel need vendor SDKs. Reported as unsupported.
  caps.notes = ['GPU fan curve control is not available through the NVIDIA driver tool; fans stay on the driver curve.',
    'Power limit and clock lock need an NVIDIA GPU and administrator rights.',
    // Named rather than left as an empty space: these are the controls people expect from Afterburner and the reason
    // REDLINE does not have them is a licence, not an oversight.
    'GPU voltage, the voltage/frequency curve and OC Scanner need the NVIDIA NVAPI SDK, which is not free to redistribute, so REDLINE does not offer them.'];
  return caps;
}

// opts.clamp: pull the value into the card's allowed range instead of failing (used by profiles such as "Quiet" 70%,
// where the card's minimum can sit above 70% of its default).
async function setGpuPowerLimit(watts, opts = {}) {
  if (!Number.isFinite(Number(watts))) return { ok: false, error: 'Power limit must be a number.' };
  const c = await capabilities();
  if (!c.powerLimit) return { ok: false, error: 'No NVIDIA GPU with power control found.' };
  const { minW, maxW } = c.powerLimit;
  let w = Math.round(Number(watts));
  if (opts.clamp && minW != null && maxW != null) w = clamp(w, minW, maxW);
  if ((minW != null && w < minW) || (maxW != null && w > maxW)) return { ok: false, error: `Allowed range is ${minW}-${maxW} W.` };
  const r = await run('nvidia-smi', ['-pl', String(w)]);
  if (!r.ok) return { ok: false, error: r.err || r.out };
  // The exit code says the request was sent, not that the card took it. Read it back and report what the card holds,
  // the same way the frame cap does; a value the card did not take is a refusal, not a success.
  const back = await run('nvidia-smi', ['--query-gpu=power.limit', '--format=csv,noheader,nounits']);
  if (!back.ok) return { ok: false, error: 'the card did not answer when asked what power limit it holds: ' + (back.err || 'no answer') };
  const held = Number(String(back.out).trim().split(/\r?\n/)[0]);
  if (!isFinite(held)) return { ok: false, error: 'the card answered with a power limit that is not a number: ' + String(back.out).trim() };
  if (Math.abs(held - w) > 0.6) return { ok: false, error: `the card accepted ${w} W but reads back ${held} W, so no limit is claimed` };
  return { ok: true, applied: held, requested: w, readback: held };
}
async function resetGpu() {
  const a = await run('nvidia-smi', ['-rgc']);
  const c = await capabilities();
  const b = c.powerLimit && c.powerLimit.defaultW != null ? await run('nvidia-smi', ['-pl', String(Math.round(c.powerLimit.defaultW))]) : { ok: true, err: '' };
  return { ok: a.ok && b.ok, error: a.err || b.err };
}
async function lockGpuClocks(minMHz, maxMHz) {
  const lo = Math.round(Number(minMHz)), hi = Math.round(Number(maxMHz));
  if (!Number.isFinite(lo) || !Number.isFinite(hi) || lo <= 0 || hi <= 0 || lo > hi) return { ok: false, error: 'Clock range must be positive numbers with min <= max.' };
  const r = await run('nvidia-smi', ['-lgc', `${lo},${hi}`]);
  if (!r.ok) return { ok: false, error: r.err || r.out };
  // No query returns the lock itself: -lgc is set-only. Report the clock the card is running at and say plainly that
  // it is not a readback of the lock, rather than dressing a current clock up as the applied value.
  const back = await run('nvidia-smi', ['--query-gpu=clocks.gr,clocks.max.graphics', '--format=csv,noheader,nounits']);
  const parts = back.ok ? String(back.out).trim().split(/\r?\n/)[0].split(',').map((x) => Number(String(x).trim())) : [];
  return { ok: true, applied: [lo, hi], lockReadback: false,
    clockNowMHz: isFinite(parts[0]) ? parts[0] : null, clockMaxMHz: isFinite(parts[1]) ? parts[1] : null,
    note: 'a clock lock is set-only in nvidia-smi: this is the clock the card is running at now, not a readback of the lock' };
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
// A worker that dies without answering (out of memory, killed) used to leave the benchmark waiting forever, and a
// finished worker was never terminated. Now every outcome settles once and the thread is always released.
function cpuWorker(ms) {
  return new Promise((resolve, reject) => {
    const w = new Worker(`const {parentPort,workerData}=require('worker_threads');const c=require('crypto');
      const buf=Buffer.alloc(1<<16,7);let n=0;const end=Date.now()+workerData;
      while(Date.now()<end){c.createHash('sha256').update(buf).digest();n++}
      parentPort.postMessage(n*buf.length/1048576);`, { eval: true, workerData: ms });
    let done = false, guard = null;
    const settle = (fn, v) => { if (done) return; done = true; clearTimeout(guard); w.terminate().catch(() => {}); fn(v); };
    guard = setTimeout(() => settle(reject, new Error('The CPU benchmark worker did not finish in time.')), ms + 15000);
    w.once('message', (v) => settle(resolve, v));
    w.once('error', (e) => settle(reject, e));
    w.once('exit', (code) => settle(reject, new Error(`The CPU benchmark worker stopped (code ${code}) without a result.`)));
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
  const f = path.join(os.tmpdir(), `redline-bench-${process.pid}.bin`);
  const chunk = Buffer.alloc(8 * 2 ** 20, 3), n = 32;
  let fd = null, rf = null;
  try {
    let t0 = process.hrtime.bigint();
    fd = fs.openSync(f, 'w');
    for (let i = 0; i < n; i++) fs.writeSync(fd, chunk);
    fs.fsyncSync(fd); fs.closeSync(fd); fd = null;
    const w = Number(process.hrtime.bigint() - t0) / 1e9;
    t0 = process.hrtime.bigint();
    rf = fs.openSync(f, 'r'); const rb = Buffer.alloc(chunk.length);
    while (fs.readSync(rf, rb, 0, rb.length, null) > 0) { /* read all */ }
    fs.closeSync(rf); rf = null;
    const r = Number(process.hrtime.bigint() - t0) / 1e9;
    return { writeMBs: Math.round((n * 8) / w), readMBs: Math.round((n * 8) / r), note: 'Read speed can be inflated by the OS cache.' };
  } finally {
    for (const h of [fd, rf]) if (h !== null) { try { fs.closeSync(h); } catch { /* already closed */ } }
    try { fs.unlinkSync(f); } catch { /* file was never created or is already gone */ }
  }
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
  const cands = [process.env.REDLINE_PRESENTMON, process.env.OVERDRIVE_PRESENTMON, path.join(process.resourcesPath || '', 'vendor', 'PresentMon.exe'), path.join(__dirname, '..', 'vendor', 'PresentMon.exe')].filter(Boolean);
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
      // Pacing, from the same frames the rest of the numbers come from. A stutter is a frame at least twice the
      // median frame time and at least 4 ms over it, so a steady 240 fps (4.2 ms frames) is not called stuttery by
      // 0.1 ms of jitter. On pace means within 10% of the median. Both are shares of the same 60 second window as
      // the 1% low, so the three numbers on the screen always describe the same set of frames.
      const medMs = pct(sorted, 50);
      const spikeFloor = Math.max(medMs * 2, medMs + 4);
      let stutter = 0, paced = 0;
      for (const ms of win) { if (ms > spikeFloor) stutter++; if (ms >= medMs * 0.9 && ms <= medMs * 1.1) paced++; }
      return {
        app: best.app, fps: fpsOf(recMs), frameMs: +recMs.toFixed(1), avg: fpsOf(avgMs),
        min: fpsOf(sorted[sorted.length - 1]), max: fpsOf(sorted[0]),
        low1: fpsOf(pct(sorted, 99)), low01: fpsOf(pct(sorted, 99.9)),
        medianMs: +medMs.toFixed(1), stutter, stutterPct: +((stutter / win.length) * 100).toFixed(1),
        pacingPct: +((paced / win.length) * 100).toFixed(1),
        graph: best.a.frames.slice(-90).map((f) => +f[1].toFixed(1)), frames: win.length
      };
    }
  };
}
// Session log: one row per second, exported as CSV.
const LOG_COLS = ['time', 'app', 'fps', 'avg_fps', 'low1_fps', 'low01_fps', 'frame_ms', 'stutters', 'pacing_pct', 'cpu_pct', 'cpu_temp_c', 'gpu_pct', 'gpu_temp_c', 'gpu_power_w', 'gpu_clock_mhz', 'vram_mb', 'ram_pct'];
// RFC 4180 quoting: an app name with a comma, quote or newline no longer shifts the columns.
// A text value that starts with = + - @ is run as a formula by Excel and LibreOffice; a window or process name is not
// trusted text, so it gets a leading apostrophe. Numbers are never touched.
const csvCell = (v) => {
  if (v === null || v === undefined) return '';
  let t = String(v);
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(t)) t = `'${t}`;
  return /[",\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
};
const SESSION_LOG_HEADER = LOG_COLS.join(',');
// keep:false = do not hold rows in memory (the caller appends each returned line to a file as it goes).
function createSessionLog({ keep = true } = {}) {
  const rows = []; let n = 0;
  // Running totals for the summary shown when a session ends. Nothing is stored per row, so memory stays flat.
  const acc = { fpsN: 0, fpsSum: 0, fpsMin: null, fpsMax: null, cpuSum: 0, gpuN: 0, gpuSum: 0, cpuTempMax: null, gpuTempMax: null, powerN: 0, powerSum: 0, apps: new Map(), first: null, last: null };
  const up = (cur, v, pick) => (v === null || v === undefined || !Number.isFinite(Number(v)) ? cur : cur === null ? Number(v) : pick(cur, Number(v)));
  return {
    push(s) {
      const g = (s.gpus && s.gpus[0]) || {}, f = s.fps || {};
      const row = [new Date(s.t).toISOString(), f.app, f.fps, f.avg, f.low1, f.low01, f.frameMs, f.stutter, f.pacingPct, s.cpu.load, s.cpu.tempC, g.load, g.tempC, g.powerW, g.coreMHz, g.vramUsedMB, s.ram.pct];
      n++; if (keep) rows.push(row);
      if (acc.first === null) acc.first = s.t; acc.last = s.t;
      if (typeof f.fps === 'number' && f.fps > 0) { acc.fpsN++; acc.fpsSum += f.fps; acc.fpsMin = up(acc.fpsMin, f.fps, Math.min); acc.fpsMax = up(acc.fpsMax, f.fps, Math.max); }
      if (f.app) acc.apps.set(f.app, (acc.apps.get(f.app) || 0) + 1);
      acc.cpuSum += Number(s.cpu.load) || 0;
      if (typeof g.load === 'number') { acc.gpuN++; acc.gpuSum += g.load; }
      if (typeof g.powerW === 'number') { acc.powerN++; acc.powerSum += g.powerW; }
      acc.cpuTempMax = up(acc.cpuTempMax, s.cpu.tempC, Math.max); acc.gpuTempMax = up(acc.gpuTempMax, g.tempC, Math.max);
      return row.map(csvCell).join(',');
    },
    // Only what was really measured: a field the machine never reported is null, never 0.
    summary() {
      const top = [...acc.apps.entries()].sort((a, b) => b[1] - a[1])[0];
      const r1 = (v) => +v.toFixed(1);
      return {
        rows: n, seconds: acc.first === null ? 0 : Math.max(0, Math.round((acc.last - acc.first) / 1000)),
        app: top ? top[0] : null,
        fpsAvg: acc.fpsN ? Math.round(acc.fpsSum / acc.fpsN) : null, fpsMin: acc.fpsMin, fpsMax: acc.fpsMax,
        cpuAvg: n ? r1(acc.cpuSum / n) : null, gpuAvg: acc.gpuN ? r1(acc.gpuSum / acc.gpuN) : null,
        cpuTempMax: acc.cpuTempMax, gpuTempMax: acc.gpuTempMax, gpuPowerAvg: acc.powerN ? r1(acc.powerSum / acc.powerN) : null
      };
    },
    count: () => n,
    toCsv() { return [SESSION_LOG_HEADER].concat(rows.map((r) => r.map(csvCell).join(','))).join('\n') + '\n'; }
  };
}
// PresentMon writes CSV, and CSV allows a quoted field to contain a comma: a process called "Game, The.exe" arrived as
// two fields and the frame time was read from the wrong column, so the row was either dropped or attributed to a
// truncated name. Split on the record's own quoting, not on every comma.
function parseCsvRecord(line) {
  if (typeof line !== 'string') return null;
  const fields = []; let value = '', quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') { value += '"'; i++; }
      else if (ch === '"') quoted = false;
      else value += ch;
    } else if (ch === ',') { fields.push(value); value = ''; }
    else if (ch === '"' && value.length === 0) quoted = true;
    else value += ch;
  }
  if (quoted) return null; // an unterminated quote is not a record
  fields.push(value);
  return fields;
}
function parsePresentMonLine(line, cols) {
  const p = parseCsvRecord(line);
  if (!p || p.length < cols.length) return null;
  // PresentMon writes a byte-order mark on the header line, which used to make the first column unmatchable.
  const low = cols.map((c) => String(c).replace(/^\uFEFF/, '').trim().toLowerCase());
  let ai = low.indexOf('application'); if (ai < 0) ai = low.indexOf('processname');
  let mi = low.indexOf('msbetweenpresents'); if (mi < 0) mi = low.indexOf('frametime');
  if (ai < 0 || mi < 0) return null;
  const ms = Number.parseFloat(p[mi]);
  const app = String(p[ai] || '').trim();
  return app && Number.isFinite(ms) && ms > 0 ? { app, ms } : null;
}
// onFps(stats|null) every 500 ms. onExit(reason) fires once if PresentMon dies (no admin rights, killed, bad flags), so the app
// stops claiming per-game FPS works when it does not.
// Since 0.8.7 the app runs as the signed-in user, and PresentMon can only read frame events for a user who is an
// administrator or a member of "Performance Log Users". The installer adds the installing user to that group (it takes
// effect at the next sign-in), so this is what a person needs to hear when PresentMon is refused.
const PRESENTMON_ACCESS_HINT = 'PresentMon needs administrator rights or membership of the "Performance Log Users" group. The installer adds you to that group: sign out and back in once, or start REDLINE as administrator.';
function startPresentMon(onFps, onExit = () => {}) {
  const exe = presentMonPath();
  if (!exe) return { ok: false, error: 'PresentMon is not installed with this build.' };
  const tracker = createFpsTracker();
  let p;
  try { p = spawn(exe, ['--output_stdout', '--stop_existing_session'], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }); }
  catch (e) { return { ok: false, error: `PresentMon could not start: ${e.message}` }; }
  let buf = '', cols = null, stderrTail = '', finished = false;
  p.stdout.on('data', (d) => {
    buf += d; const lines = buf.split(/\r?\n/); buf = lines.pop();
    for (const l of lines) {
      // The header row is the first CSV line that names the application column; banner or warning lines before it are skipped.
      if (!cols) { if (l.includes(',') && /application|processname/i.test(l)) cols = l.split(','); continue; }
      const r = parsePresentMonLine(l, cols); if (r) tracker.push(r.app, r.ms);
    }
  });
  p.stderr.on('data', (d) => { stderrTail = (stderrTail + d).slice(-400); });
  const timer = setInterval(() => onFps(tracker.read()), 500);
  const finish = (reason) => { if (finished) return; finished = true; clearInterval(timer); onExit(reason); };
  p.on('error', (e) => finish(e.message));
  p.on('exit', (code) => finish(`PresentMon stopped (code ${code}). ${stderrTail.trim() ? stderrTail.trim() + ' ' : ''}${PRESENTMON_ACCESS_HINT}`.trim()));
  return { ok: true, stop() { finished = true; clearInterval(timer); try { p.kill(); } catch { /* already gone */ } } };
}

// ---- Top processes. Pure grouping so it is unit-tested; the OS call is cached because it is the slowest query here. ----
// A browser or a game launcher runs as a dozen processes of one name: they are added up so the list answers
// "what is using my PC" instead of showing twelve rows called the same thing.
function summarizeProcesses(list, limit = 8, cores = 1) {
  const by = new Map();
  for (const p of Array.isArray(list) ? list : []) {
    if (!p || !p.name) continue;
    const name = String(p.name).replace(/\.exe$/i, '');
    const cur = by.get(name) || { name, count: 0, cpu: 0, memMB: 0 };
    cur.count++;
    cur.cpu += num(p.cpu) || 0;
    cur.memMB += (num(p.memRss) || 0) / 1024; // systeminformation reports resident memory in KB
    by.set(name, cur);
  }
  const div = Math.max(1, Number(cores) || 1);
  const all = [...by.values()].map((p) => ({ name: p.name, count: p.count, cpu: +clamp(p.cpu / div, 0, 100).toFixed(1), memMB: Math.round(p.memMB) }));
  const n = Math.max(1, Math.min(20, Math.round(Number(limit)) || 8));
  return {
    byCpu: all.slice().sort((a, b) => b.cpu - a.cpu || b.memMB - a.memMB).filter((p) => p.cpu > 0).slice(0, n),
    byMem: all.slice().sort((a, b) => b.memMB - a.memMB).filter((p) => p.memMB > 0).slice(0, n)
  };
}
const processesNow = adaptive(() => si.processes(), { minMs: 2500, maxMs: 6000 });
async function topProcesses(limit = 8) {
  const p = await safe(processesNow(), null);
  if (!p || !Array.isArray(p.list)) return { ok: false, error: 'The system did not report its process list.', byCpu: [], byMem: [] };
  // si reports a process's CPU as a share of one core, so a busy 8-core PC can add up to 800%: divide to get a share of the whole CPU.
  return Object.assign({ ok: true }, summarizeProcesses(p.list, limit, os.cpus().length));
}

// ---- Benchmark history. A score alone says little; the change from the last run says whether a driver update, a
// new cooler or a background app moved it. Percent change per part, null where either run lacks the number. ----
function benchDelta(prev, cur) {
  const pc = (a, b) => (typeof a === 'number' && typeof b === 'number' && a > 0 ? +(((b - a) / a) * 100).toFixed(1) : null);
  if (!prev || !cur) return null;
  return {
    score: pc(prev.score, cur.score),
    cpuSingle: pc(prev.cpu && prev.cpu.singleMBs, cur.cpu && cur.cpu.singleMBs), cpuMulti: pc(prev.cpu && prev.cpu.multiMBs, cur.cpu && cur.cpu.multiMBs),
    ram: pc(prev.ram && prev.ram.copyGBs, cur.ram && cur.ram.copyGBs),
    diskWrite: pc(prev.disk && prev.disk.writeMBs, cur.disk && cur.disk.writeMBs), diskRead: pc(prev.disk && prev.disk.readMBs, cur.disk && cur.disk.readMBs),
    since: prev.when || null
  };
}
const BENCH_KEEP = 20;
function pushBenchHistory(history, run) {
  const list = (Array.isArray(history) ? history : []).filter((h) => h && typeof h.score === 'number');
  list.push({ when: run.when, score: run.score, cpu: run.cpu, ram: run.ram, disk: { writeMBs: run.disk.writeMBs, readMBs: run.disk.readMBs } });
  return list.slice(-BENCH_KEEP);
}

module.exports = { orderGpus, summarizeProcesses, topProcesses, benchDelta, pushBenchHistory, BENCH_KEEP, PRESENTMON_ACCESS_HINT, staticInfo, sample, capabilities, setGpuPowerLimit, resetGpu, lockGpuClocks, setPowerPlan, benchmark, benchCpu, benchRam, benchDisk, startPresentMon, createFpsTracker, createSessionLog, parsePresentMonLine, parseCsvRecord, presentMonPath, parseDiskLine, SESSION_LOG_HEADER, stopMonitors, sanitizeAlerts, createAlertTracker, ALERT_DEFAULTS, adaptive };
