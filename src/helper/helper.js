// REDLINE's privileged helper. It exists so the app never has to run elevated: the UI, the renderer and the GPU
// process all run as the user, and only this program runs with administrator rights. It accepts exactly two
// operations over a named pipe and can do nothing else - no shell, no arbitrary command, no file access.
//
// Every request is refused unless the caller is the installed app, identified from the pipe connection itself
// rather than from anything the client says. If that check cannot run, nothing is served.
//
// The pipe belongs to the native addon: it hands back a handle, blocking reads and writes happen on its thread
// pool, and the protocol below is plain JavaScript over bytes.
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { callerFor, createPipe, accept, read, write, flush, close, diagnose, available, loadError } = require('./caller');

const PIPE = '\\\\.\\pipe\\redline-helper';
const DATA = process.env.PROGRAMDATA || 'C:\\ProgramData';
const DIR = path.join(DATA, 'REDLINE');
const CONFIG = path.join(DIR, 'helper.json');
const LOG = path.join(DIR, 'helper.log');

// A boot line before anything can fail: when the helper refuses to start, the only evidence of why it was asked to
// start at all is this record.
try {
  fs.mkdirSync(DIR, { recursive: true });
  fs.appendFileSync(LOG, JSON.stringify({ at: new Date().toISOString(), event: 'boot', argv: process.argv, execPath: process.execPath, pid: process.pid, platform: process.platform }) + '\n');
} catch { /* nothing to be done before there is anywhere to write */ }

function log(fields) {
  const line = JSON.stringify(Object.assign({ at: new Date().toISOString() }, fields));
  try { fs.mkdirSync(DIR, { recursive: true }); fs.appendFileSync(LOG, line + '\n'); } catch { /* never fail a request on logging */ }
}
// The config is written by the installer's PowerShell, which may or may not add a byte order mark: strip it rather
// than refuse to read a file that is otherwise correct.
function config() {
  try { return JSON.parse(fs.readFileSync(CONFIG, 'utf8').replace(/^\uFEFF/, '')); } catch { return null; }
}

// The hardware limits are read at request time and the request is refused rather than clamped: a slider that
// says 250 W on a card that reports 220 W is a bug the user should see, not something to quietly correct.
function readLimits(cb) {
  execFile('nvidia-smi', ['--query-gpu=power.min_limit,power.max_limit,clocks.max.graphics', '--format=csv,noheader,nounits'], { timeout: 8000, windowsHide: true }, (err, stdout) => {
    if (err) return cb(err);
    // One line per GPU: read the first one only. Splitting the whole output on commas glued the second card's numbers onto
    // the first ("2100\n120" is NaN), so any PC with two NVIDIA cards was refused as "unreadable limits". The same
    // first card is the one `-i 0` targets below, so the range that was checked is the range that gets applied to.
    const parts = String(stdout).trim().split(/\r?\n/)[0].split(',').map((x) => Number(x.trim()));
    if (parts.length < 3 || parts.some((n) => !isFinite(n))) return cb(new Error('unreadable limits: ' + stdout));
    cb(null, { minPower: parts[0], maxPower: parts[1], maxClock: parts[2] });
  });
}

const OPS = {
  setPowerLimit(req, cb) {
    const want = Number(req.watts);
    readLimits((err, lim) => {
      if (err) return cb({ ok: false, reason: 'limits-unavailable: ' + err.message }, null);
      if (!isFinite(want) || want < lim.minPower || want > lim.maxPower) {
        return cb({ ok: false, reason: `refused: ${req.watts} W is outside the card's ${lim.minPower}-${lim.maxPower} W range`, requested: req.watts, limits: lim }, null);
      }
      execFile('nvidia-smi', ['-i', '0', '-pl', String(want)], { timeout: 8000, windowsHide: true }, (e2, out) => {
        if (e2) return cb({ ok: false, reason: 'driver refused: ' + (String(out).trim() || e2.message) }, null);
        // nvidia-smi exits 0 when it SENT the request; a card can clamp it, ignore it, or take it and report something
        // else. So the answer is what the card says it holds afterwards, not the exit code: read it, compare it, and
        // refuse to claim a limit the card does not report. Same rule as the frame cap, which reads its value back.
        execFile('nvidia-smi', ['-i', '0', '--query-gpu=power.limit', '--format=csv,noheader,nounits'], { timeout: 8000, windowsHide: true }, (e3, o3) => {
          if (e3) return cb({ ok: false, reason: 'the card did not answer when asked what power limit it holds: ' + (e3.message || 'no answer'), requested: want, limits: lim }, null);
          const held = Number(String(o3).trim().split(/\r?\n/)[0]);
          if (!isFinite(held)) return cb({ ok: false, reason: 'the card answered with a power limit that is not a number: ' + String(o3).trim(), requested: want, limits: lim }, null);
          // power.limit is reported to one decimal, so a card that holds exactly what was asked can read 0.1 W off.
          if (Math.abs(held - want) > 0.6) return cb({ ok: false, reason: `the card accepted ${want} W but reads back ${held} W, so no limit is claimed`, requested: want, readback: held, limits: lim }, null);
          cb({ ok: true, applied: held, requested: want, readback: held, limits: lim }, held);
        });
      });
    });
  },
  setClockLock(req, cb) {
    const off = req.mhz === 'off' || req.mhz === null || req.mhz === undefined;
    // A single clock or a range: both are the same operation, and neither is allowed to exceed the card's ceiling.
    const range = Array.isArray(req.range) ? req.range.map(Number) : null;
    const want = off ? null : Number(req.mhz);
    readLimits((err, lim) => {
      if (err) return cb({ ok: false, reason: 'limits-unavailable: ' + err.message }, null);
      if (range) {
        const [lo, hi] = range;
        if (range.length !== 2 || !isFinite(lo) || !isFinite(hi) || lo <= 0 || hi <= 0 || lo > hi || hi > lim.maxClock) {
          return cb({ ok: false, reason: `refused: ${JSON.stringify(req.range)} MHz is not a range within the card's up to ${lim.maxClock} MHz`, requested: req.range, limits: lim }, null);
        }
      }
      if (!range && !off && (!isFinite(want) || want <= 0 || want > lim.maxClock)) {
        return cb({ ok: false, reason: `refused: ${req.mhz} MHz is outside the card's range up to ${lim.maxClock} MHz`, requested: req.mhz, limits: lim }, null);
      }
      const args = ['-i', '0'].concat(off ? ['-rgc'] : range ? ['-lgc', `${range[0]},${range[1]}`] : ['-lgc', String(want)]);
      execFile('nvidia-smi', args, { timeout: 8000, windowsHide: true }, (e2, out) => {
        if (e2) return cb({ ok: false, reason: 'driver refused: ' + (String(out).trim() || e2.message) }, null);
        const applied = off ? 'off' : range ? `${range[0]},${range[1]}` : want;
        // A lock has no read-back in nvidia-smi: -lgc and -rgc are set-only and no query returns the lock. So this
        // reports what the card is running at and the range it accepted, and says in the answer that the lock itself
        // was not read back. A number labelled as the lock would be a claim nobody can check.
        execFile('nvidia-smi', ['-i', '0', '--query-gpu=clocks.gr,clocks.max.graphics', '--format=csv,noheader,nounits'], { timeout: 8000, windowsHide: true }, (e3, o3) => {
          const parts = String(o3 || '').trim().split(/\r?\n/)[0].split(',').map((x) => Number(String(x).trim()));
          const clockNow = isFinite(parts[0]) ? parts[0] : null;
          const clockMax = isFinite(parts[1]) ? parts[1] : null;
          cb({ ok: true, applied, limits: lim, lockReadback: false, clockNowMHz: clockNow, clockMaxMHz: clockMax,
            note: 'a clock lock is set-only in nvidia-smi: this is the clock the card is running at now, not a readback of the lock' }, applied);
        });
      });
    });
  }
};

function runOp(op, req) {
  return new Promise((resolve) => OPS[op](req, (res) => resolve(res)));
}

// One connection: identify the caller from the handle, then serve at most one request.
async function session(handle) {
  const reply = async (obj) => {
    await write(handle, JSON.stringify(obj) + '\n');
    try { await flush(handle); } catch { /* the caller may have gone; the answer is written either way */ }
  };
  const who = callerFor(handle);
  const cfg = config();
  if (!who.ok) {
    log({ event: 'refused', reason: who.reason, diag: diagnose(handle) });
    await reply({ ok: false, reason: who.reason });
    return;
  }
  if (!cfg || !cfg.appPath) {
    log({ event: 'refused', reason: 'no-config', caller: who.image });
    await reply({ ok: false, reason: 'helper not configured' });
    return;
  }
  if (path.normalize(who.image).toLowerCase() !== path.normalize(cfg.appPath).toLowerCase()) {
    log({ event: 'refused', reason: 'caller-is-not-the-app', caller: who.image, expected: cfg.appPath, pid: who.pid });
    await reply({ ok: false, reason: 'caller is not the installed app' });
    return;
  }
  let buf = '';
  for (;;) {
    const chunk = await read(handle);
    if (chunk === null) return;
    buf += Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk);
    const nl = buf.indexOf('\n');
    if (nl < 0) { if (buf.length > 4096) return; continue; }
    const raw = buf.slice(0, nl);
    let req = null;
    try { req = JSON.parse(raw); } catch { req = null; }
    const op = req && typeof req.op === 'string' ? req.op : '';
    if (!op || !Object.prototype.hasOwnProperty.call(OPS, op)) {
      log({ event: 'refused', reason: 'unknown-operation', op, caller: who.image, pid: who.pid });
      await reply({ ok: false, reason: 'unknown operation' });
      return;
    }
    const res = await runOp(op, req);
    log({ event: 'call', op, requested: req.watts !== undefined ? req.watts : (req.range !== undefined ? req.range : req.mhz), result: res.ok ? 'ok' : 'refused', detail: res.reason || '', caller: who.image, pid: who.pid });
    await reply(res);
    return;
  }
}

if (process.platform !== 'win32') { console.error('the helper is Windows only'); process.exit(2); }
if (!available()) { console.error('refusing to start: the caller check did not load (' + loadError + ')'); process.exit(3); }

// One connection at a time, a fresh pipe instance for each: the handle that comes back is the one the client is
// connected to, which is what makes the caller check mean anything. There is no listening socket to fall back on -
// if the pipe cannot be created, the helper stops rather than serving unverified callers.
async function serve() {
  for (;;) {
    const pipe = createPipe(PIPE);
    if (!pipe) { console.error('refusing to serve: the helper pipe could not be created'); process.exit(3); }
    let handle;
    try { handle = await accept(pipe); }
    catch (e) { console.error('accept failed: ' + ((e && e.message) || e)); continue; }
    try { await session(handle); }
    catch (e) { log({ event: 'session-error', error: (e && e.message) || String(e) }); }
    finally { close(handle); }
  }
}

// Recorded once at startup, because "the task ran the helper elevated" is otherwise an assumption: net session
// succeeds only with administrator rights.
let elevated = false;
try { require('child_process').execFileSync('net', ['session'], { stdio: 'ignore', timeout: 4000 }); elevated = true; } catch { elevated = false; }
log({ event: 'start', elevated, pipe: PIPE, exe: process.execPath, pid: process.pid });
console.log('redline-helper listening on ' + PIPE);
serve().catch((e) => { console.error('helper stopped: ' + ((e && e.message) || e)); process.exit(4); });
