'use strict';
// The app's side of the privileged helper. Pure Node on purpose: the same file runs in the app, in a test, and
// under ELECTRON_RUN_AS_NODE, so what the app does can be proven by running it.
//
// Every wait is bounded and every failure has a name. An app that waits on a pipe with no deadline looks hung; an
// app that says which piece is missing looks honest. States:
//   ok                    the helper answered and did the work
//   helper-missing        no scheduled task: the helper was never installed
//   helper-task-failed    the task exists but could not be started (disabled, deleted mid-flight, ACL)
//   helper-did-not-start  the task was started and nothing answered on the pipe
//   helper-refused        the helper is up and refused this caller
//   no-driver             the helper has no NVIDIA driver to ask
//   driver-refused        the driver itself refused the value
const net = require('net');
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const PIPE = '\\\\.\\pipe\\redline-helper';
const TASK = 'REDLINE Helper';
const LOG_PATH = '%ProgramData%\\REDLINE\\helper.log';
const CONNECT_MS = 1500;
const ANSWER_MS = 3000;
const START_MS = 5000;
const QUERY_MS = 4000;
const RETRY_GAP_MS = 200;
// The helper is a Windows scheduled task. Anywhere else there is no pipe, no task and nothing to reinstall, so say
// that instead of the Windows-only "reinstall REDLINE" advice (which would send a Linux or macOS user in circles).
const UNSUPPORTED = { ok: false, state: 'unsupported-platform', error: 'GPU power limit and clock lock need the REDLINE helper, which exists on Windows only.' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// "Not installed" has two very different causes, and the generic "reinstall REDLINE" is wrong for one of them. The
// installer writes why it did or did not register the helper into %ProgramData%\REDLINE\install-result.txt (readable by every
// user). When it refused - for example because REDLINE was installed in a folder a standard user can change - reinstalling to
// the same folder changes nothing, so the reason is passed on instead.
function installNote() {
  try {
    const t = fs.readFileSync(path.join(process.env.ProgramData || 'C:\\ProgramData', 'REDLINE', 'install-result.txt'), 'utf8').trim();
    return /^(refused|failed):/.test(t) ? t.slice(0, 500) : '';
  } catch { return ''; }
}
function missing() {
  const out = { ok: false, state: 'helper-missing', error: 'Power and clock control need the REDLINE helper, which is not installed. Reinstalling REDLINE adds it back.' };
  const why = installNote();
  if (why) out.reason = why;
  return out;
}

function once(op, payload, ms) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let buf = '';
    const socket = net.connect(PIPE);
    const finish = (err, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { socket.destroy(); } catch { /* already gone */ }
      if (err) reject(err); else resolve(value);
    };
    const timer = setTimeout(() => finish(new Error('no answer within ' + ms + ' ms')), ms);
    socket.on('connect', () => socket.write(JSON.stringify(Object.assign({ op }, payload)) + '\n'));
    socket.on('data', (d) => {
      buf += String(d);
      const nl = buf.indexOf('\n');
      if (nl < 0) return;
      let value = null;
      try { value = JSON.parse(buf.slice(0, nl)); } catch { value = null; }
      finish(null, value);
    });
    socket.on('error', (e) => finish(e));
    socket.on('close', () => finish(new Error('closed before an answer')));
  });
}

function taskPresent() {
  return new Promise((resolve) => {
    execFile('schtasks', ['/query', '/tn', TASK], { timeout: QUERY_MS, windowsHide: true }, (err) => resolve(!err));
  });
}

function startTask() {
  return new Promise((resolve) => {
    execFile('schtasks', ['/run', '/tn', TASK], { timeout: START_MS, windowsHide: true }, (err) => resolve(!err));
  });
}

function shape(answer) {
  if (!answer || typeof answer !== 'object') return { ok: false, state: 'helper-bad-answer', error: 'The helper answered with something unreadable.' };
  if (answer.ok) return { ok: true, applied: answer.applied, limits: answer.limits };
  const reason = String(answer.reason || 'refused');
  const state = reason.indexOf('caller') === 0 ? 'helper-refused'
    : reason.indexOf('limits') === 0 ? 'no-driver'
      : reason.indexOf('driver') === 0 ? 'driver-refused'
        : 'refused';
  return { ok: false, state, error: reason };
}

// Ask once. If nothing answers, find out why before saying anything: missing task, disabled task and a helper that
// dies on start look identical from a socket, and they need different sentences in the UI.
// Right after `schtasks /run` returns, the helper is only starting: Electron needs a moment before it creates the pipe, and
// connecting to a pipe that does not exist yet fails at once. A single attempt therefore reported "did not start" for a
// helper that was a second away from ready. Keep trying until the deadline instead.
async function onceUntil(op, payload, totalMs) {
  const deadline = Date.now() + totalMs;
  let last = new Error('no answer');
  for (;;) {
    const left = deadline - Date.now();
    if (left <= 0) throw last;
    try { return await once(op, payload, Math.min(ANSWER_MS, left)); }
    catch (e) { last = e; await sleep(Math.min(RETRY_GAP_MS, Math.max(0, deadline - Date.now()))); }
  }
}

async function request(op, payload = {}) {
  if (process.platform !== 'win32') return Object.assign({}, UNSUPPORTED);
  try { return shape(await once(op, payload, CONNECT_MS + ANSWER_MS)); }
  catch (first) {
    const present = await taskPresent();
    if (!present) {
      return missing();
    }
    if (!await startTask()) {
      return { ok: false, state: 'helper-task-failed', error: 'The REDLINE helper task exists but could not be started. Re-enable "REDLINE Helper" in Task Scheduler, or reinstall REDLINE.' };
    }
    try { return shape(await onceUntil(op, payload, START_MS + ANSWER_MS)); }
    catch (second) {
      return { ok: false, state: 'helper-did-not-start', error: 'The REDLINE helper did not answer after being started. The log is in ' + LOG_PATH + '.' };
    }
  }
}

// Is the helper there at all? A bare connect and close: no operation is sent, so nothing is logged as a refusal.
// "Installed but not running" is a normal state - the task starts on demand - and is reported as its own thing.
function connectOnly(ms) {
  return new Promise((resolve) => {
    let done = false;
    const socket = net.connect(PIPE);
    const finish = (ok) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try { socket.destroy(); } catch { /* already gone */ }
      resolve(ok);
    };
    const timer = setTimeout(() => finish(false), ms);
    socket.on('connect', () => finish(true));
    socket.on('error', () => finish(false));
  });
}

// A task can be present and still unable to start, which a user reaches by disabling it in Task Scheduler. That is
// knowable without waiting on anything, so it is reported at load instead of surfacing as a silent "starts on demand".
function taskDisabled() {
  return new Promise((resolve) => {
    execFile('schtasks', ['/query', '/tn', TASK, '/fo', 'list', '/v'], { timeout: QUERY_MS, windowsHide: true }, (err, stdout) => {
      if (err) return resolve(false);
      const text = String(stdout || '');
      resolve(/Scheduled Task State:\s*Disabled/i.test(text) || /^\s*Status:\s*Disabled/im.test(text));
    });
  });
}

async function status() {
  if (process.platform !== 'win32') return Object.assign({}, UNSUPPORTED);
  if (await connectOnly(CONNECT_MS)) return { ok: true, state: 'up' };
  if (!await taskPresent()) {
    return missing();
  }
  if (await taskDisabled()) {
    return { ok: false, state: 'helper-task-failed', error: 'The REDLINE helper task exists but could not be started. Re-enable "REDLINE Helper" in Task Scheduler, or reinstall REDLINE.' };
  }
  return { ok: false, state: 'helper-stopped', error: 'The REDLINE helper is installed and starts with the first privileged action.' };
}

const setPowerLimit = (watts) => request('setPowerLimit', { watts });
const setClockLock = (mhz) => request('setClockLock', mhz === 'off' ? { mhz: 'off' } : Array.isArray(mhz) ? { range: mhz } : { mhz });
// Both halves are always tried: a card that refuses to release its clocks must still get its power limit back, and the
// person is told about the first thing that failed.
async function resetGpu(defaultW) {
  const clocks = await setClockLock('off');
  if (defaultW == null) return clocks.ok ? { ok: true, applied: 'clocks off' } : clocks;
  const power = await setPowerLimit(Math.round(defaultW));
  return clocks.ok ? power : clocks;
}

module.exports = { request, status, setPowerLimit, setClockLock, resetGpu, taskPresent, taskDisabled, startTask, TASK, PIPE, LOG_PATH };
