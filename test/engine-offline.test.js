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
let lastPl = null;          // the last -pl that was written
let cardRefusesPower = null; // set to a number to make the card hold something other than what was written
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
    // The fake answers the question it was asked. A stub that returns one CSV line for every --query-gpu cannot tell a
    // read-back from a range check, and that is exactly how a "write and assume it took" bug passes its own test.
    if (args[0] === '-pl') { lastPl = Number(args[1]); return cb(null, 'ok', ''); }
    if (args[0] && args[0].startsWith('--query-gpu')) {
      const q = String(args[0]);
      // The card reports what it holds. By default that is whatever was written last, the way a card that takes the
      // value behaves; cardRefusesPower makes it hold something else, which is the case this test exists for.
      if (q.includes('power.limit') && !q.includes('power.min_limit')) {
        const held = cardRefusesPower != null ? cardRefusesPower : (lastPl != null ? lastPl : 150);
        return cb(null, Number(held).toFixed(2) + '\n', '');
      }
      if (q.includes('clocks.gr')) return cb(null, '1200, 2100\n', '');
      return cb(null, 'Fake RTX, 150.00, 320.00, 300.00\n', '');
    }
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
  r = await e.setGpuPowerLimit(100, { clamp: true }); assert.deepStrictEqual(r, { ok: true, applied: 150, requested: 150, readback: 150 });
  r = await e.setGpuPowerLimit(999, { clamp: true }); assert.strictEqual(r.applied, 320);
  // The card says it holds something else after a write that exited 0: that is a refusal, not an applied limit.
  cardRefusesPower = 250;
  r = await e.setGpuPowerLimit(320); assert.strictEqual(r.ok, false); assert(/accepted 320 W but reads back 250 W/.test(r.error));
  cardRefusesPower = null;
  r = await e.setGpuPowerLimit(NaN); assert.strictEqual(r.ok, false);
  calls.nv.length = 0; r = await e.lockGpuClocks(2000, 1000); assert.strictEqual(r.ok, false); assert.strictEqual(calls.nv.length, 0, 'invalid range must not reach nvidia-smi');
  r = await e.lockGpuClocks(NaN, 1000); assert.strictEqual(r.ok, false);
  r = await e.lockGpuClocks(1200, 1800); assert.strictEqual(r.ok, true);
  assert(calls.nv.some((c) => c[1] === '-lgc' && c[2] === '1200,1800'), 'the lock must be written');
  // A lock has no read-back in nvidia-smi, so the answer says so and reports the clock the card is running at.
  assert.strictEqual(r.lockReadback, false); assert.strictEqual(r.clockNowMHz, 1200); assert.strictEqual(r.clockMaxMHz, 2100);
  assert(/not a readback of the lock/.test(r.note));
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
  console.log('OFFLINE PASS');
  // On Windows the engine keeps a helper PowerShell alive for disk readings; stop it so the test process can exit.
  if (typeof e.stopMonitors === 'function') e.stopMonitors();
  process.exit(0);
})().catch((x) => { console.error('OFFLINE FAIL', x); process.exit(1); });
