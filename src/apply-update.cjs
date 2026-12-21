'use strict';
// One apply-update, vendored into every desktop shell. THIS FILE IS THE SOURCE OF TRUTH.
//
// Why it exists (2026-12-21): each desktop shell carried its own copy of "hand the downloaded installer to the
// operating system", and the copies disagreed. FORGE, CORTEX and IDENT each spawned the installer and quit on a
// timer, so on FORGE 1.0.52 the installer's command line carried no arguments, its window opened and waited for a
// person, and the version never moved (run 50824751163). With the app still up the same installer never exited at
// all (run 50822385926, nine minutes in one step). The hub shell, tools/desktop/shell/main.js, had already solved
// it a different way: write a small command that WAITS for the installer, run it silently, then start the app
// again ourselves. That is the shape this module carries, so a product cannot get it wrong on its own again.
//
// The four things it does that a fire-and-quit spawn does not:
//   1. /S - the installer stays silent instead of opening a window and waiting for a person.
//   2. /wait - the command waits for the installer to finish. Without it the app can start over a half-replaced
//      install, and on a machine where the installer is slow the version never moves at all.
//   3. a pause before the installer runs, so this process can exit and release its own executable. Windows will
//      not let an installer replace a running .exe; the hub uses five pings of 127.0.0.1 for this.
//   4. the relaunch is ours - the command starts the app again after the install, rather than trusting the
//      installer's --updated to do it. That flag is still passed, because electron-builder's NSIS understands it,
//      but nothing depends on it.
//
// Copies: this file is copied verbatim into each shell directory as apply-update.cjs, because electron-builder
// packs the shell's own directory and a require() that reaches outside it would not be packaged. The copies must
// stay byte-identical - tools/ci/check-installer-spawns.mjs fails when one drifts.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

// The command the Windows handoff writes and runs. Exported so a check can read the exact text this module would
// write rather than a copy of it that has drifted.
function windowsCommand(installerPath, appPath) {
  const q = (v) => '"' + String(v).replace(/"/g, '') + '"';
  return [
    '@echo off',
    'ping -n 5 127.0.0.1 >nul',
    'start "" /wait ' + q(installerPath) + ' /S --updated',
    'start "" ' + q(appPath),
    '',
  ].join('\r\n');
}

// Hands the installer to a detached command and returns once that command exists. The caller quits the app right
// after this returns: the command waits for the process to go before it touches the install.
function applyWindowsUpdate(opts) {
  const installerPath = opts && opts.installerPath;
  const appPath = (opts && opts.appPath) || process.execPath;
  const log = (opts && typeof opts.log === 'function') ? opts.log : () => {};
  if (!installerPath) throw new Error('applyWindowsUpdate needs an installerPath');
  if (!fs.existsSync(installerPath)) throw new Error('the downloaded installer is not at ' + installerPath);
  const bytes = fs.statSync(installerPath).size;
  const script = path.join(path.dirname(installerPath), 'apply-update.cmd');
  fs.writeFileSync(script, windowsCommand(installerPath, appPath));
  log('installing ' + installerPath + ' (' + bytes + ' bytes): wrote ' + script + ' and handed it to cmd.exe');
  const child = spawn('cmd.exe', ['/c', script], { detached: true, stdio: 'ignore', windowsHide: true });
  log('the command started as pid ' + (child && child.pid) + '; it waits for this process to exit, runs the installer with /wait and /S, then starts the app again');
  child.unref();
  return child;
}

module.exports = { applyWindowsUpdate, windowsCommand };
