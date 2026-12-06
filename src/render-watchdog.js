// Watches the REDLINE process from outside and starts it once more in software rendering if it dies before
// its first paint. Chromium 33's GPU process cannot start under its sandbox on some Windows images, and the
// failure kills the browser process outright, so nothing inside the app can react to it. This runs as plain
// Node (ELECTRON_RUN_AS_NODE) and exits the moment the app paints, so it costs one small short-lived process.
// Arguments: pid, render-ok path, render-mode path, mode at boot, exe, ...app arguments
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const [pidArg, okPath, modePath, mode, exe, ...appArgs] = process.argv.slice(2);
const pid = Number(pidArg);
const started = Date.now();
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const alive = () => { try { process.kill(pid, 0); return true; } catch { return false; } };
const painted = () => { try { return fs.statSync(okPath).mtimeMs >= started - 5000; } catch { return false; } };
const log = (line) => { try { fs.appendFileSync(path.join(path.dirname(modePath), 'startup.log'), `${new Date().toISOString()} ${line} watchdog\n`); } catch { /* a read-only profile must not stop anything */ } };
for (let i = 0; i < 120; i++) {
  if (painted()) process.exit(0);
  if (!alive()) break;
  sleep(250);
}
if (painted() || alive()) process.exit(0);
if (mode === 'software') { log('render-watchdog: the software attempt died too, not relaunching again'); process.exit(0); }
try { fs.writeFileSync(modePath, JSON.stringify({ mode: 'software', reason: 'died-before-first-paint', at: new Date().toISOString() })); }
catch (e) { log('render-watchdog: cannot record the render mode: ' + e.message); process.exit(0); }
log('render-watchdog: the app died before its first paint, starting it again in software rendering');
sleep(1500);
// This helper runs as plain Node because ELECTRON_RUN_AS_NODE=1 is in its environment, and spawn inherits
// that environment: without stripping the variable the "relaunched" app is plain Node with no script, which
// starts and exits silently. The measured symptom was a relaunch that logged nothing and left no process.
const env = Object.assign({}, process.env);
delete env.ELECTRON_RUN_AS_NODE;
try { spawn(exe, appArgs, { detached: true, stdio: 'ignore', env }).unref(); }
catch (e) { log('render-watchdog: relaunch failed: ' + e.message); }
process.exit(0);
