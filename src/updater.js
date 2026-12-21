'use strict';
/* REDLINE's updater. Until 2026-12-21 there was none on any platform: src/main.js contained no http or
   https URL at all, so the mac and windows rows that read green in the self-update sweep measured the
   installer and not the updater. The feed was already right - /version/redline/<os> names the version,
   the file, its sha256 and its url - so the only missing half was a program that asks.

   What this does, in order, and why each step is here:
     1. Ask https://datum-dl.pages.dev/version/redline/<os>, and write both the question and the answer
        into the update.log the app already keeps. A proof that reads a version has to be able to see
        what the app asked and what came back, or a machine that never updates cannot be told from a
        machine that was never offered anything.
     2. Compare against app.getVersion() as three numbers, never as strings: "0.8.9" > "0.8.57" is true
        as a string and false as a version, and that comparison has shipped a wrong answer before.
     3. Download the file the row names, and verify the sha256 the row publishes BEFORE anything runs.
        A row whose sha256 is missing or does not match stops the update and says so in the log - an
        unverified installer is not run.
     4. Hand it over with the shared shape: tools/desktop/shared/apply-update.cjs for Windows (/S,
        /wait, a pause, and the relaunch is ours), the AppImage replaced on Linux, the dmg opened on
        mac. Nothing here spawns an installer itself.

   It runs on startup once the window is up, and then on an interval. It never throws into the app:
   an update check that fails is a line in update.log, not a broken start. */

const fs = require('fs');
const path = require('path');
const https = require('https');
const crypto = require('crypto');
/* electron is required lazily so the comparison and the row handling can be tested in plain node,
   where there is no electron runtime. Nothing else about the module changes. */
function el() { return require('electron'); }

const FEED = 'https://datum-dl.pages.dev/version/redline/';
const FIRST_CHECK_MS = 15 * 1000;
const EVERY_MS = 6 * 60 * 60 * 1000;

function osKey() {
  if (process.platform === 'win32') return 'windows';
  if (process.platform === 'darwin') return 'mac';
  return 'linux';
}

/* One line per event into the same update.log the startup trace writes, capped the same way. The app
   must start on a read-only profile, so every failure here is swallowed. */
function log(line) {
  try {
    const d = el().app.getPath('userData');
    fs.mkdirSync(d, { recursive: true });
    const f = path.join(d, 'update.log');
    try { if (fs.statSync(f).size > 65536) fs.writeFileSync(f, ''); } catch { /* no file yet */ }
    fs.appendFileSync(f, `${new Date().toISOString()} update ${line}\n`);
  } catch { /* a read-only profile must never stop the app */ }
}

/* Three numbers, compared as numbers. A missing or non-numeric part is 0, so a malformed tag loses
   rather than wins - an app that cannot parse the feed's version must not decide it is behind. */
function parts(v) {
  return String(v || '').split(/[.\-+]/).slice(0, 3).map((n) => {
    const x = parseInt(n, 10);
    return Number.isFinite(x) ? x : 0;
  }).concat([0, 0, 0]).slice(0, 3);
}

function newer(remote, mine) {
  const a = parts(remote), b = parts(mine);
  for (let i = 0; i < 3; i++) {
    if (a[i] > b[i]) return true;
    if (a[i] < b[i]) return false;
  }
  return false;
}

function get(url, redirects = 0) {
  return new Promise((resolve, reject) => {
    if (redirects > 5) { reject(new Error('too many redirects')); return; }
    https.get(url, { headers: { 'user-agent': `REDLINE/${el().app.getVersion()}` } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        get(res.headers.location, redirects + 1).then(resolve, reject);
        return;
      }
      if (res.statusCode !== 200) { res.resume(); reject(new Error(`HTTP ${res.statusCode}`)); return; }
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve(Buffer.concat(chunks)));
      res.on('error', reject);
    }).on('error', reject);
  });
}

function download(url, out, redirects = 0) {
  return new Promise((resolve, reject) => {
    if (redirects > 5) { reject(new Error('too many redirects')); return; }
    https.get(url, { headers: { 'user-agent': `REDLINE/${el().app.getVersion()}` } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        download(res.headers.location, out, redirects + 1).then(resolve, reject);
        return;
      }
      if (res.statusCode !== 200) { res.resume(); reject(new Error(`HTTP ${res.statusCode}`)); return; }
      const tmp = out + '.part';
      const w = fs.createWriteStream(tmp);
      res.pipe(w);
      w.on('error', reject);
      w.on('finish', () => {
        try { fs.renameSync(tmp, out); resolve(out); } catch (e) { reject(e); }
      });
      res.on('error', reject);
    }).on('error', reject);
  });
}

function sha256(file) {
  const h = crypto.createHash('sha256');
  h.update(fs.readFileSync(file));
  return h.digest('hex');
}

/* The handover, per platform. Windows is the shared module and nothing else: it writes a command that
   pings, waits for the installer, runs it silent, and starts the app again. Linux replaces the AppImage
   this process is running from and relaunches from the new file. mac opens the dmg, because a dmg
   cannot be applied in place and opening it is what a person would do. */
async function apply(row, file) {
  const os = osKey();
  if (os === 'windows') {
    const { applyWindowsUpdate } = require('./apply-update.cjs');
    applyWindowsUpdate({ installerPath: file, appPath: process.execPath });
    log(`handed ${row.version} to the shared Windows handover, quitting so the installer can replace this build`);
    setTimeout(() => el().app.quit(), 1200);
    return true;
  }
  if (os === 'linux' && process.env.APPIMAGE) {
    const target = process.env.APPIMAGE;
    try {
      fs.copyFileSync(file, target + '.new');
      fs.chmodSync(target + '.new', 0o755);
      fs.renameSync(target + '.new', target);
      log(`replaced ${target} with ${row.version}; relaunching from it`);
      const { spawn } = require('child_process');
      spawn(target, [], { detached: true, stdio: 'ignore' }).unref();
      setTimeout(() => el().app.quit(), 600);
      return true;
    } catch (e) {
      log(`could not replace the AppImage at ${target}: ${e && e.message}; the update was not applied`);
      return false;
    }
  }
  if (os === 'linux') {
    log(`this build is not running from an AppImage, so ${row.version} was downloaded but not applied: ${file}`);
    return false;
  }
  await el().shell.openPath(file);
  log(`opened ${row.version}'s dmg at ${file}; a dmg is applied by a person`);
  return false;
}

let running = false;

async function check(trigger) {
  if (running) return;
  running = true;
  const os = osKey();
  const url = FEED + os;
  try {
    log(`asked ${url} (${trigger}) with ${el().app.getVersion()} on ${os}-${process.arch}`);
    const body = await get(url);
    let row;
    try { row = JSON.parse(body.toString('utf8')); } catch { log(`${url} did not answer JSON; nothing was decided`); return; }
    log(`${url} answered version ${row && row.version} file ${row && row.file} state ${row && row.state}`);
    if (!row || !row.version) { log('the answer named no version; nothing was decided'); return; }
    if (!newer(row.version, app.getVersion())) { log(`this build (${el().app.getVersion()}) is not behind ${row.version}`); return; }
    if (!row.url || !row.sha256) { log(`${row.version} is newer but the row carries ${row.url ? 'no sha256' : 'no url'}; not downloading anything unverified`); return; }
    const out = path.join(el().app.getPath('temp'), row.file || `redline-${row.version}`);
    log(`downloading ${row.url}`);
    await download(row.url, out);
    const got = sha256(out);
    if (got !== String(row.sha256).toLowerCase()) {
      log(`${row.file} hashed to ${got} and the row publishes ${row.sha256}; the file was not run`);
      try { fs.unlinkSync(out); } catch { /* nothing to remove */ }
      return;
    }
    log(`${row.file} matched the row's sha256 ${row.sha256}`);
    await apply(row, out);
  } catch (e) {
    log(`check failed: ${e && e.message}`);
  } finally {
    running = false;
  }
}

/* Started once, after the window is up, and then on an interval. A packaged app checks; a dev run does
   not, because a dev run would download installers over a working tree. */
function start() {
  if (!el().app.isPackaged) { log('not packaged, so no update check runs'); return; }
  setTimeout(() => check('startup'), FIRST_CHECK_MS);
  setInterval(() => check('interval'), EVERY_MS).unref();
}

module.exports = { start, check, newer, parts, FEED };
