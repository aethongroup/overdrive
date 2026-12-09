'use strict';
// Offline tests: no GPU, no systeminformation package, no PresentMon needed. The OS libraries are replaced by small fakes so
// the engine's own logic (caching, honest nulls, clamping, alerts, CSV, PresentMon lifecycle) is checked on any machine.
const assert = require('assert');
const Module = require('module');
const fs = require('fs');
const os = require('os');
const path = require('path');
const realCp = require('child_process');

const calls = { gfx: 0, nv: [] };
let fsStatsValue = { rx_sec: null, wx_sec: null, tx_sec: null };
let gfxDelay = 0;
const fakeSi = {
  currentLoad: async () => ({ currentLoad: 12.34, cpus: [{ load: 10 }, { load: 20 }] }),
  cpuTemperature: async () => ({ main: null }),
  cpuCurrentSpeed: async () => ({ avg: 3.2 }),
  mem: async () => ({ total: 16 * 2 ** 30, available: 8 * 2 ** 30 }),
  graphics: async () => { calls.gfx++; if (gfxDelay) await new Promise((r) => setTimeout(r, gfxDelay)); return { controllers: [{ model: 'Fake GPU', utilizationGpu: 40, temperatureGpu: 61 }] }; },
  networkStats: async () => [{ rx_sec: 2048, tx_sec: 1024 }],
  fsStats: async () => fsStatsValue,
  battery: async () => ({ hasBattery: false })
};
const fakeCp = Object.assign({}, realCp, {
  execFile(cmd, args, opts, cb) {
    calls.nv.push([cmd].concat(args));
    if (cmd !== 'nvidia-smi') return cb(new Error('not found'), '', 'not found');
    if (args[0] && args[0].startsWith('--query-gpu')) return cb(null, 'Fake RTX, 150.00, 320.00, 300.00\n', '');
    return cb(null, 'ok', '');
  }
});
const realLoad = Module._load;
Module._load = function (request, ...rest) {
  if (request === 'systeminformation') return fakeSi;
  if (request === 'child_process') return fakeCp;
  return realLoad.call(this, request, ...rest);
};
const e = require('../src/engine');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  // 1. Honest disk: no reading from the OS means null, never "0.0 MB/s".
  let s = await e.sample();
  if (process.platform !== 'win32') assert.strictEqual(s.disk, null, 'unsupported disk stats must be null');
  fsStatsValue = { rx_sec: 5 * 2 ** 20, wx_sec: 2 * 2 ** 20 };
  s = await e.sample();
  if (process.platform !== 'win32') assert.deepStrictEqual(s.disk, { readMBs: 5, writeMBs: 2 });
  assert.strictEqual(s.cpu.tempC, null); assert.strictEqual(s.net.rxKBs, 2);

  // 2. Windows disk line parser.
  assert.deepStrictEqual(e.parseDiskLine('1048576,2097152'), { rx: 1048576, wx: 2097152 });
  assert.strictEqual(e.parseDiskLine('garbage'), null); assert.strictEqual(e.parseDiskLine(''), null);

  // 3. Adaptive cache: fast calls are never cached, slow calls are reused.
  let n = 0; const fast = e.adaptive(async () => ++n);
  await fast(); await fast(); assert.strictEqual(n, 2, 'fast call must stay fresh');
  let m = 0; const slow = e.adaptive(async () => { m++; await sleep(60); return m; }, { slowMs: 30, maxMs: 1000 });
  await slow(); await slow(); await slow(); assert.strictEqual(m, 1, 'slow call must be cached');
  let k = 0; const shared = e.adaptive(async () => { k++; await sleep(40); return k; });
  await Promise.all([shared(), shared(), shared()]); assert.strictEqual(k, 1, 'concurrent callers share one in-flight call');

  // 4. Alerts.
  assert.deepStrictEqual(e.sanitizeAlerts({ enabled: 1, cpuTemp: 999, gpuTemp: 'x' }), { enabled: true, cpuTemp: 110, gpuTemp: 85 });
  assert.deepStrictEqual(e.sanitizeAlerts(null), { enabled: false, cpuTemp: 90, gpuTemp: 85 });
  const lim = { enabled: true, cpuTemp: 90, gpuTemp: 80 }, T = e.createAlertTracker({ hysteresis: 5, cooldownMs: 1000 });
  const smp = (c, g) => ({ cpu: { tempC: c }, gpus: g == null ? [] : [{ tempC: g }, { tempC: 50 }] });
  assert.deepStrictEqual(T.check(lim, smp(70, 70), 10000), []);
  assert.deepStrictEqual(T.check(lim, smp(91, 70), 11000), [{ key: 'cpu', tempC: 91, limit: 90 }]);
  assert.deepStrictEqual(T.check(lim, smp(95, 70), 12000), [], 'no repeat while still hot');
  assert.deepStrictEqual(T.check(lim, smp(88, 70), 13000), [], 'inside hysteresis band stays armed-off');
  assert.deepStrictEqual(T.check(lim, smp(91, 70), 14000), [], 'did not cool by hysteresis, so no new alert');
  T.check(lim, smp(80, 70), 15000); // cooled
  assert.deepStrictEqual(T.check(lim, smp(92, 81), 17000).map((x) => x.key).sort(), ['cpu', 'gpu']);
  assert.deepStrictEqual(T.hot(), { cpu: true, gpu: true });
  assert.deepStrictEqual(T.check({ enabled: false }, smp(120, 120), 99000), []);
  assert.deepStrictEqual(T.check(lim, smp(null, null), 99500), [], 'missing sensors never alert');

  // 5. GPU controls through a fake nvidia-smi (range 150-320 W, default 300 W).
  let r = await e.setGpuPowerLimit(100); assert.strictEqual(r.ok, false); assert(/150-320/.test(r.error));
  r = await e.setGpuPowerLimit(100, { clamp: true }); assert.deepStrictEqual(r, { ok: true, applied: 150 });
  r = await e.setGpuPowerLimit(999, { clamp: true }); assert.strictEqual(r.applied, 320);
  r = await e.setGpuPowerLimit(NaN); assert.strictEqual(r.ok, false);
  calls.nv.length = 0; r = await e.lockGpuClocks(2000, 1000); assert.strictEqual(r.ok, false); assert.strictEqual(calls.nv.length, 0, 'invalid range must not reach nvidia-smi');
  r = await e.lockGpuClocks(NaN, 1000); assert.strictEqual(r.ok, false);
  r = await e.lockGpuClocks(1200, 1800); assert.strictEqual(r.ok, true); assert.deepStrictEqual(calls.nv.pop(), ['nvidia-smi', '-lgc', '1200,1800']);
  calls.nv.length = 0; r = await e.resetGpu(); assert.strictEqual(r.ok, true); assert(calls.nv.some((c) => c[1] === '-pl' && c[2] === '300'));

  // 6. CSV quoting keeps columns aligned.
  const lg = e.createSessionLog();
  lg.push({ t: 0, cpu: { load: 1, tempC: null }, ram: { pct: 2 }, gpus: [], fps: { app: 'my,"odd"\ngame.exe', fps: 60 } });
  const row = lg.toCsv().split('\n').slice(0, -1).join('\n');
  assert(row.includes('"my,""odd""\ngame.exe"'), row);

  // 7. Disk benchmark leaves no temp file behind, even when it fails halfway.
  const tmp = path.join(os.tmpdir(), `redline-bench-${process.pid}.bin`);
  const realWrite = fs.writeSync; let writes = 0;
  fs.writeSync = function (...a) { if (++writes === 3) throw new Error('disk full (test)'); return realWrite.apply(this, a); };
  await assert.rejects(e.benchDisk(), /disk full/); fs.writeSync = realWrite;
  assert.strictEqual(fs.existsSync(tmp), false, 'temp file must be removed after a failure');
  const ok = await e.benchDisk(); assert(ok.writeMBs > 0); assert.strictEqual(fs.existsSync(tmp), false);

  // 8. PresentMon lifecycle with a fake executable: banner skipped, header found, frames counted, exit reported.
  if (process.platform !== 'win32') {
    const exe = path.join(os.tmpdir(), `fake-presentmon-${process.pid}.sh`);
    fs.writeFileSync(exe, '#!/bin/sh\necho "PresentMon 2.0, banner line"\necho "Application,ProcessID,MsBetweenPresents"\nfor i in 1 2 3 4 5 6 7 8 9 10; do echo "game.exe,42,16.6"; done\nsleep 1.2\necho "late error" 1>&2\nexit 3\n', { mode: 0o755 });
    process.env.REDLINE_PRESENTMON = exe;
    const seen = []; let exitReason = null;
    const h = e.startPresentMon((x) => { if (x) seen.push(x); }, (why) => { exitReason = why; });
    assert.strictEqual(h.ok, true);
    await sleep(2000);
    assert(seen.length > 0 && seen[0].app === 'game.exe' && seen[0].fps === 60, JSON.stringify(seen[0]));
    assert(exitReason && /code 3/.test(exitReason) && /late error/.test(exitReason), exitReason);
    h.stop(); fs.unlinkSync(exe); delete process.env.REDLINE_PRESENTMON;
    assert.strictEqual(e.startPresentMon(() => {}).ok, false, 'missing PresentMon reports an error instead of throwing');
  }

  // 9. A failing optional sensor must not break the whole sample.
  fakeSi.cpuTemperature = async () => { throw new Error('WMI failed'); };
  s = await e.sample(); assert.strictEqual(s.cpu.tempC, null);
  // 10. Alerts: null / empty / boolean limits fall back to the defaults (Number(null) is 0, which used to become 50).
  assert.deepStrictEqual(e.sanitizeAlerts({ enabled: true, cpuTemp: null, gpuTemp: '' }), { enabled: true, cpuTemp: 90, gpuTemp: 85 });
  assert.deepStrictEqual(e.sanitizeAlerts({ cpuTemp: true, gpuTemp: 200 }), { enabled: false, cpuTemp: 90, gpuTemp: 110 });

  // 11. Hybrid laptop: the controller that reports readings goes first, whatever order the OS lists them in.
  const hy = e.orderGpus([{ vendor: 'Intel', model: 'UHD Graphics', vram: 128 }, { vendor: 'NVIDIA', model: 'RTX 4060 Laptop GPU', utilizationGpu: 12, temperatureGpu: 55, vram: 8192 }]);
  assert.strictEqual(hy[0].vendor, 'NVIDIA'); assert.strictEqual(hy[1].vendor, 'Intel');
  const same = e.orderGpus([{ model: 'A' }, { model: 'B' }]); assert.deepStrictEqual(same.map((g) => g.model), ['A', 'B'], 'equal controllers keep the OS order');
  assert.deepStrictEqual(e.orderGpus(undefined), []);
  fakeSi.graphics = async () => ({ controllers: [{ model: 'iGPU', vendor: 'Intel' }, { model: 'dGPU', vendor: 'NVIDIA', utilizationGpu: 30, temperatureGpu: 50 }] });
  await sleep(20); s = await e.sample(); assert.strictEqual(s.gpus[0].model, 'dGPU', 'sample() lists the working GPU first');

  // 12. CSV: an app name that spreadsheets would run as a formula is neutralised; numbers and normal names are untouched.
  const csvLog = e.createSessionLog({ keep: true });
  const line = csvLog.push({ t: 0, cpu: { load: 5, tempC: null }, ram: { pct: 1 }, gpus: [], fps: { app: '=HYPERLINK("http://x")', fps: 60 } });
  assert(line.split(',')[1].startsWith('"\'=HYPERLINK'), line);
  assert(csvLog.push({ t: 1000, cpu: { load: 5, tempC: null }, ram: { pct: 1 }, gpus: [], fps: { app: 'game.exe', fps: 61 } }).includes(',game.exe,61,'));

  // 13. Session summary: only measured values, null (never 0) for what the machine did not report.
  const sl = e.createSessionLog({ keep: false });
  for (let i = 0; i < 4; i++) sl.push({ t: 1000 * i, cpu: { load: 10 * (i + 1), tempC: 60 + i }, ram: { pct: 1 }, gpus: [{ load: 50, tempC: 70, powerW: 100 }], fps: i === 3 ? null : { app: 'g.exe', fps: 100 + i * 10 } });
  let sm = sl.summary();
  assert.strictEqual(sm.rows, 4); assert.strictEqual(sm.seconds, 3); assert.strictEqual(sm.app, 'g.exe');
  assert.strictEqual(sm.fpsAvg, 110); assert.strictEqual(sm.fpsMin, 100); assert.strictEqual(sm.fpsMax, 120);
  assert.strictEqual(sm.cpuAvg, 25); assert.strictEqual(sm.cpuTempMax, 63); assert.strictEqual(sm.gpuTempMax, 70); assert.strictEqual(sm.gpuPowerAvg, 100);
  const empty = e.createSessionLog({ keep: false }); empty.push({ t: 5, cpu: { load: 1, tempC: null }, ram: { pct: 1 }, gpus: [], fps: null });
  sm = empty.summary(); assert.strictEqual(sm.fpsAvg, null); assert.strictEqual(sm.gpuAvg, null); assert.strictEqual(sm.cpuTempMax, null); assert.strictEqual(sm.app, null);

  // 14. Top processes: same-name processes are added up, CPU is a share of the whole CPU, hostile names stay strings.
  const tp = e.summarizeProcesses([
    { name: 'chrome.exe', cpu: 40, memRss: 512 * 1024 }, { name: 'chrome.exe', cpu: 40, memRss: 512 * 1024 }, { name: 'game.exe', cpu: 200, memRss: 100 * 1024 },
    { name: '<b>x</b>', cpu: 1, memRss: 2048 }, { name: '', cpu: 99 }, null, { name: 'idle', cpu: 0, memRss: 0 }
  ], 3, 4);
  assert.strictEqual(tp.byCpu[0].name, 'game'); assert.strictEqual(tp.byCpu[0].cpu, 50);
  const chrome = tp.byMem[0]; assert.strictEqual(chrome.name, 'chrome'); assert.strictEqual(chrome.count, 2); assert.strictEqual(chrome.memMB, 1024); assert.strictEqual(chrome.cpu, 20);
  assert(!tp.byCpu.some((p) => p.name === 'idle'), 'a process using nothing is not listed');
  assert.strictEqual(tp.byCpu.length <= 3, true); assert.deepStrictEqual(e.summarizeProcesses(undefined), { byCpu: [], byMem: [] });
  fakeSi.processes = async () => ({ list: [{ name: 'a.exe', cpu: 10, memRss: 1024 }] });
  let top = await e.topProcesses(5); assert.strictEqual(top.ok, true); assert.strictEqual(top.byMem[0].name, 'a');

  // 15. Benchmark history: percent change per part, null where a number is missing, history capped.
  const d = e.benchDelta({ when: 'w', score: 1000, cpu: { singleMBs: 400, multiMBs: 2000 }, ram: { copyGBs: 10 }, disk: { writeMBs: 500, readMBs: 0 } },
    { score: 1050, cpu: { singleMBs: 380, multiMBs: 2000 }, ram: { copyGBs: 11 }, disk: { writeMBs: 500, readMBs: 900 } });
  assert.strictEqual(d.score, 5); assert.strictEqual(d.cpuSingle, -5); assert.strictEqual(d.cpuMulti, 0); assert.strictEqual(d.ram, 10); assert.strictEqual(d.diskRead, null, 'no division by a zero baseline');
  assert.strictEqual(e.benchDelta(null, { score: 1 }), null);
  let hist = []; for (let i = 0; i < e.BENCH_KEEP + 5; i++) hist = e.pushBenchHistory(hist, { when: String(i), score: i, cpu: {}, ram: {}, disk: { writeMBs: 1, readMBs: 1 } });
  assert.strictEqual(hist.length, e.BENCH_KEEP); assert.strictEqual(hist[hist.length - 1].score, e.BENCH_KEEP + 4);

  // 15b. Benchmark history as CSV: header, one row per run, a hostile text cell is neutralised, runs without a score are skipped.
  const csv = e.benchHistoryCsv([{ when: '2026-12-01T10:00:00Z', score: 1000, cpu: { singleMBs: 400, multiMBs: 2000 }, ram: { copyGBs: 10 }, disk: { writeMBs: 500, readMBs: 900 } },
    { when: '=cmd|x', score: 5, cpu: {}, ram: {}, disk: {} }, { when: 'bad' }, null]).split('\r\n');
  assert.strictEqual(csv[0], 'when,score,cpu_single_MBs,cpu_multi_MBs,ram_copy_GBs,disk_write_MBs,disk_read_MBs');
  assert.strictEqual(csv[1], '2026-12-01T10:00:00Z,1000,400,2000,10,500,900'); assert.strictEqual(csv[2], "'=cmd|x,5,,,,,"); assert.strictEqual(csv[3], ''); assert.strictEqual(csv.length, 4);
  assert.strictEqual(e.benchHistoryCsv(undefined), 'when,score,cpu_single_MBs,cpu_multi_MBs,ram_copy_GBs,disk_write_MBs,disk_read_MBs\r\n');

  // 16. A refused PresentMon tells the person what it needs now that the app is no longer elevated.
  assert(/Performance Log Users/.test(e.PRESENTMON_ACCESS_HINT));

  console.log('OFFLINE PASS');
  // On Windows the engine keeps a helper PowerShell alive for disk readings; stop it so the test process can exit.
  if (typeof e.stopMonitors === 'function') e.stopMonitors();
  process.exit(0);
})().catch((x) => { console.error('OFFLINE FAIL', x); process.exit(1); });
