'use strict';
// helperClient against a fake pipe and a fake Task Scheduler: proves what the app does when the helper is not up yet,
// is missing, or cannot be started. The pipe is a unix socket standing in for \\.\pipe\redline-helper; what the real helper
// does on Windows is proven by the Windows workflows, not here.
const assert = require('assert');
const Module = require('module');
const net = require('net');
const fs = require('fs');
const os = require('os');
const path = require('path');
const realCp = require('child_process');

const sock = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'redline-hc-')), 'pipe.sock');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let server = null;
const sched = { present: true, runOk: true, runs: 0, startServerAfterMs: 0 };
function startServer() {
  server = net.createServer((c) => {
    let buf = '';
    c.on('data', (d) => { buf += d; const nl = buf.indexOf('\n'); if (nl < 0) return; const req = JSON.parse(buf.slice(0, nl)); c.end(JSON.stringify({ ok: true, applied: req.watts !== undefined ? req.watts : req.mhz }) + '\n'); });
  });
  server.listen(sock);
}
const fakeCp = Object.assign({}, realCp, { execFile(cmd, args, o, cb) {
  if (cmd !== 'schtasks') return cb(new Error('nope'));
  if (args[0] === '/query') return cb(sched.present ? null : new Error('not found'));
  if (args[0] === '/run') { sched.runs++; if (sched.runOk && sched.startServerAfterMs >= 0) setTimeout(startServer, sched.startServerAfterMs); return cb(sched.runOk ? null : new Error('denied')); }
  return cb(new Error('unexpected'));
} });
const realConnect = net.connect;
net.connect = (p, ...rest) => realConnect(p === '\\\\.\\pipe\\redline-helper' ? sock : p, ...rest);
const realLoad = Module._load;
Module._load = function (req, ...rest) { return req === 'child_process' ? fakeCp : realLoad.call(this, req, ...rest); };
const winPlatform = Object.getOwnPropertyDescriptor(process, 'platform');
const asWindows = () => Object.defineProperty(process, 'platform', { value: 'win32' });
const asReal = () => Object.defineProperty(process, 'platform', winPlatform);

(async () => {
  const hc = require('../src/helperClient');

  // Not Windows: no pipe, no task, and no "reinstall REDLINE" advice that cannot apply.
  asReal();
  if (process.platform !== 'win32') {
    let r = await hc.request('setPowerLimit', { watts: 200 });
    assert.strictEqual(r.state, 'unsupported-platform'); assert(/Windows only/.test(r.error));
    assert.strictEqual((await hc.status()).state, 'unsupported-platform');
    assert.strictEqual((await hc.resetGpu(250)).state, 'unsupported-platform');
  }

  asWindows();
  // The helper is already listening: one round trip.
  startServer(); await sleep(50);
  let r = await hc.setPowerLimit(210); assert.deepStrictEqual([r.ok, r.applied], [true, 210]);
  assert.deepStrictEqual((await hc.status()), { ok: true, state: 'up' });
  await new Promise((res) => server.close(res)); try { fs.unlinkSync(sock); } catch { /* already gone */ }

  // Installed but not running: the task is started and the pipe only appears ~1.2 s later. A single instant attempt used to
  // report "did not start" here; the retry loop waits for it.
  sched.present = true; sched.runOk = true; sched.runs = 0; sched.startServerAfterMs = 1200;
  assert.strictEqual((await hc.status()).state, 'helper-stopped', 'installed but not running is its own state');
  const t0 = Date.now(); r = await hc.setPowerLimit(180);
  assert.deepStrictEqual([r.ok, r.applied], [true, 180], JSON.stringify(r)); assert(Date.now() - t0 >= 1000, 'it really waited for the pipe');
  assert.strictEqual(sched.runs, 1, 'the task was started exactly once');
  await new Promise((res) => server.close(res)); try { fs.unlinkSync(sock); } catch { /* already gone */ }

  // Not installed. With nothing recorded the generic advice stands; when the installer recorded why it refused, that reason is passed on.
  const pd = fs.mkdtempSync(path.join(os.tmpdir(), 'redline-pd-')); process.env.ProgramData = pd;
  sched.present = false; r = await hc.setPowerLimit(180); assert.strictEqual(r.state, 'helper-missing'); assert.strictEqual(r.reason, undefined);
  fs.mkdirSync(path.join(pd, 'REDLINE')); fs.writeFileSync(path.join(pd, 'REDLINE', 'install-result.txt'), 'refused: REDLINE is installed where a standard user can change it (C:\\Users\\x\\REDLINE: S-1-5-32-545 has Modify)');
  r = await hc.setPowerLimit(180); assert.strictEqual(r.state, 'helper-missing'); assert(/^refused: REDLINE is installed where a standard user/.test(r.reason), r.reason);
  assert(/standard user/.test((await hc.status()).reason), 'status() carries the reason too');
  fs.writeFileSync(path.join(pd, 'REDLINE', 'install-result.txt'), 'registered runLevel=Highest triggers=0 user=X exe=Y perf-log-users=added');
  r = await hc.setPowerLimit(180); assert.strictEqual(r.reason, undefined, 'a successful install note is not an error reason');
  assert.strictEqual((await hc.status()).state, 'helper-missing');
  // Installed but the task cannot be started.
  sched.present = true; sched.runOk = false; r = await hc.setPowerLimit(180); assert.strictEqual(r.state, 'helper-task-failed');
  // Started but nothing ever listens: bounded, and named.
  sched.runOk = true; sched.startServerAfterMs = -1; const t1 = Date.now(); r = await hc.setPowerLimit(180);
  assert.strictEqual(r.state, 'helper-did-not-start'); assert(Date.now() - t1 < 12000, 'the wait is bounded');

  // Reset tries both halves and reports the first failure.
  sched.runOk = true; sched.startServerAfterMs = 0; startServer(); await sleep(50);
  r = await hc.resetGpu(250); assert.deepStrictEqual([r.ok, r.applied], [true, 250]);
  r = await hc.resetGpu(null); assert.deepStrictEqual([r.ok, r.applied], [true, 'clocks off']);
  await new Promise((res) => server.close(res));
  asReal(); console.log('HELPER CLIENT PASS'); process.exit(0);
})().catch((e) => { console.error('HELPER CLIENT FAIL', e); process.exit(1); });
