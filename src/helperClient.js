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
const { execFile } = require('child_process');

const PIPE = '\\\\.\\pipe\\redline-helper';
const TASK = 'REDLINE Helper';
const LOG_PATH = '%ProgramData%\\REDLINE\\helper.log';
const CONNECT_MS = 1500;
const ANSWER_MS = 3000;
const START_MS = 5000;
const QUERY_MS = 4000;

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

// A single connect after starting the task is not enough: the task takes a moment to spawn the helper, and a connect
// that arrives before the pipe exists fails instantly rather than waiting. Measured on the runner: the helper logged
// boot and start within 30 ms of the click, and the client had already given up, so the card said "did not start" about
// a helper that had started. Retry inside the window the caller was promised instead of trusting one attempt.
async function onceRetry(op, payload, deadlineMs) {
  const until = Date.now() + deadlineMs;
  let last = null;
  for (;;) {
    try { return await once(op, payload, ANSWER_MS); }
    catch (e) {
      last = e;
      if (Date.now() >= until) throw last;
      await new Promise((r) => setTimeout(r, 150));
    }
  }
}

// Ask once. If nothing answers, find out why before saying anything: missing task, disabled task and a helper that
// dies on start look identical from a socket, and they need different sentences in the UI.
async function request(op, payload = {}) {
  try { return shape(await once(op, payload, CONNECT_MS + ANSWER_MS)); }
  catch (first) {
    const present = await taskPresent();
    if (!present) {
      return { ok: false, state: 'helper-missing', error: 'Power and clock control need the REDLINE helper, which is not installed. Reinstalling REDLINE adds it back.' };
    }
    if (!await startTask()) {
      return { ok: false, state: 'helper-task-failed', error: 'The REDLINE helper task exists but could not be started. Re-enable "REDLINE Helper" in Task Scheduler, or reinstall REDLINE.' };
    }
    try { return shape(await onceRetry(op, payload, START_MS)); }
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
  if (await connectOnly(CONNECT_MS)) return { ok: true, state: 'up' };
  if (!await taskPresent()) {
    return { ok: false, state: 'helper-missing', error: 'Power and clock control need the REDLINE helper, which is not installed. Reinstalling REDLINE adds it back.' };
  }
  if (await taskDisabled()) {
    return { ok: false, state: 'helper-task-failed', error: 'The REDLINE helper task exists but could not be started. Re-enable "REDLINE Helper" in Task Scheduler, or reinstall REDLINE.' };
  }
  return { ok: false, state: 'helper-stopped', error: 'The REDLINE helper is installed and starts with the first privileged action.' };
}

const setPowerLimit = (watts) => request('setPowerLimit', { watts });
const setClockLock = (mhz) => request('setClockLock', mhz === 'off' ? { mhz: 'off' } : Array.isArray(mhz) ? { range: mhz } : { mhz });
async function resetGpu(defaultW) {
  const clocks = await setClockLock('off');
  if (!clocks.ok) return clocks;
  if (defaultW == null) return { ok: true, applied: 'clocks off' };
  return setPowerLimit(Math.round(defaultW));
}

module.exports = { request, status, setPowerLimit, setClockLock, resetGpu, taskPresent, taskDisabled, startTask, TASK, PIPE, LOG_PATH };
