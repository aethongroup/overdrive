'use strict';
// Runs src/main.js against a fake Electron and fake OS libraries: no GPU, no display, no hardware.
// Checks startup, the IPC sender guard, alerts, profile clamping, streaming log and settings validation.
const assert = require('assert');
const Module = require('module');
const fs = require('fs');
const os = require('os');
const path = require('path');
const realCp = require('child_process');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'redline-main-'));
const paths = { appData: path.join(tmp, 'appData'), documents: path.join(tmp, 'docs'), userData: path.join(tmp, 'userData') };
const handlers = {}, ipcOn = {}, appEvents = {}, notes = [], nv = [], wins = [];
let cpuTemp = 50, failLoad = false;

class WC { constructor() { this.sent = []; } send(ch, d) { this.sent.push([ch, d]); } setWindowOpenHandler() {} on() {} once(ev, f) { if (ev === 'did-finish-load') setImmediate(f); } executeJavaScript() { return Promise.resolve(); } }
class BW {
  constructor(o) { this.o = o; this.webContents = new WC(); this.vis = !(o && o.show === false); this.ev = {}; wins.push(this); }
  loadFile(f, opts) { this.loaded = f; this.opts = opts; } on(e, f) { (this.ev[e] = this.ev[e] || []).push(f); } once(e, f) { (this.ev[e] = this.ev[e] || []).push(f); if (e === 'ready-to-show') setImmediate(f); }
  close() { this.closed = true; (this.ev.closed || []).forEach((f) => f()); } destroy() { this.close(); }
  isDestroyed() { return !!this.closed; } isMinimized() { return false; } isMaximized() { return false; } show() { this.vis = true; }
  setBounds(b) { this.bounds = b; } setOpacity() {} setAlwaysOnTop() {} setIgnoreMouseEvents() {} setFocusable() {} setFullScreen() {} isVisible() { return this.vis; } hide() { this.vis = false; } showInactive() { this.vis = true; }
}
class Notification { static isSupported() { return true; } constructor(o) { this.o = o; } show() { notes.push(this.o); } }
const fakeElectron = {
  app: { getVersion: () => '0.8.8', isPackaged: false, getPath: (n) => paths[n] || tmp, setPath: (n, p) => { paths[n] = p; }, commandLine: { appendSwitch() {} }, setAppUserModelId() {}, requestSingleInstanceLock: () => true,
    on: (e, f) => { appEvents[e] = f; }, whenReady: () => Promise.resolve(), quit() {} },
  BrowserWindow: BW, ipcMain: { handle: (ch, f) => { handlers[ch] = f; }, on: (ch, f) => { ipcOn[ch] = f; }, removeListener: (ch) => { delete ipcOn[ch]; } }, Menu: { setApplicationMenu() {} }, clipboard: { last: null, writeText(t) { this.last = t; } }, globalShortcut: { register(k) { return k !== 'CommandOrControl+Shift+M'; }, unregisterAll() {} },
  screen: (() => {
    const d1 = { id: 11, size: { width: 1920, height: 1080 }, workArea: { x: 0, y: 0, width: 1920, height: 1080 } };
    const d2 = { id: 22, size: { width: 2560, height: 1440 }, workArea: { x: 1920, y: 0, width: 2560, height: 1400 } };
    return { getPrimaryDisplay: () => d1, getAllDisplays: () => [d1, d2], getDisplayNearestPoint: (p) => (p.x >= 1920 ? d2 : d1) };
  })(), shell: { openExternal() {}, openPath() {} }, dialog: {},
  systemPreferences: { getMediaAccessStatus: () => 'granted' }, Notification, session: { defaultSession: { setPermissionRequestHandler() {}, setPermissionCheckHandler() {} } }
};
const fakeSi = {
  currentLoad: async () => { if (failLoad) throw new Error('boom'); return { currentLoad: 10, cpus: [{ load: 10 }] }; }, cpuTemperature: async () => ({ main: cpuTemp }), cpuCurrentSpeed: async () => ({ avg: 3 }),
  mem: async () => ({ total: 2 ** 33, available: 2 ** 32 }), graphics: async () => ({ controllers: [{ model: 'G', temperatureGpu: 60 }] }), networkStats: async () => [],
  fsStats: async () => ({ rx_sec: null, wx_sec: null }), battery: async () => ({ hasBattery: false }), processes: async () => ({ list: [{ name: 'a.exe', cpu: 4, memRss: 2048 }] })
};
const fakeCp = Object.assign({}, realCp, { execFile(cmd, args, o, cb) {
  nv.push([cmd].concat(args));
  if (cmd !== 'nvidia-smi') return cb(new Error('nope'), '', 'nope');
  return cb(null, args[0].startsWith('--query-gpu') ? 'Fake RTX, 150, 320, 300\n' : 'ok', '');
} });
// The privileged controls go through the helper now, so the smoke test stands in for it and records what the app
// asked for. What the helper itself does is proven on Windows, not here.
const helperCalls = [];
const fakeHelper = {
  setPowerLimit: async (w) => { helperCalls.push(['setPowerLimit', w]); return { ok: true, applied: w }; },
  setClockLock: async (v) => { helperCalls.push(['setClockLock', v]); return { ok: true, applied: Array.isArray(v) ? v.join(',') : v }; },
  resetGpu: async (d) => { helperCalls.push(['resetGpu', d]); return { ok: true, applied: 'clocks off' }; },
  request: async () => ({ ok: false, state: 'helper-missing' })
};
const realLoad = Module._load;
Module._load = function (req, ...rest) { return req === 'electron' ? fakeElectron : req === 'systeminformation' ? fakeSi : req === 'child_process' ? fakeCp : req === './helperClient' ? fakeHelper : realLoad.call(this, req, ...rest); };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  require('../src/main');
  await sleep(150);
  // Launch film first: fullscreen, frameless, sandboxed, and the main window is still hidden behind it.
  const main = wins[0]; assert(main, 'main window was created');
  const launch = wins[1]; assert(launch && launch.o.fullscreen, 'launch window was created');
  assert.strictEqual(launch.o.fullscreen, true, 'launch window is fullscreen'); assert.strictEqual(launch.o.frame, false, 'launch window is frameless');
  assert.strictEqual(launch.o.webPreferences.sandbox, true, 'launch window is sandboxed');
  assert.strictEqual(launch.o.webPreferences.contextIsolation, true);
  assert(/launch\.html$/.test(launch.loaded || ''), 'launch window loads launch.html: ' + launch.loaded);
  assert.strictEqual(launch.opts.query.src, '../media/launch-512.mp4', 'desktop width gets the 512 film: ' + JSON.stringify(launch.opts.query));
  assert.strictEqual(launch.opts.query.still, '../media/launch-still-512.png', 'matching still frame is passed too');
  assert.strictEqual(main.o.show, false, 'main window starts hidden'); assert.strictEqual(main.vis, false, 'main window is not visible while the film plays');
  // One tap on the film (or the end of the clip) closes it: the window goes, the app window comes up, the flag is written.
  assert(ipcOn['launch-done'], 'launch-done is listened for');
  ipcOn['launch-done']({ sender: launch.webContents });
  await sleep(50);
  assert.strictEqual(launch.isDestroyed(), true, 'launch window is gone after the tap');
  assert.strictEqual(main.vis, true, 'main window is visible after the launch screen');
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(paths.userData, 'launch.json'), 'utf8')).seen, true, 'launch flag written to the profile, not the build');
  assert.strictEqual(main.o.webPreferences.sandbox, true, 'main window is sandboxed');
  assert.strictEqual(main.o.webPreferences.contextIsolation, true);
  const call = (ch, ...a) => handlers[ch]({ sender: main.webContents }, ...a);

  // IPC sender guard: anything that is not the main window is refused.
  await assert.rejects(async () => handlers['gpu-reset']({ sender: new WC() }), /untrusted/);
  await assert.rejects(async () => handlers['info']({ sender: undefined }), /./);
  assert.strictEqual(Object.keys(handlers).length >= 25, true, 'all IPC handlers registered through the guard');

  // Settings validation + cache.
  let cfg = await call('overlay-set', { scale: 99, opacity: -1, alerts: { enabled: true, cpuTemp: 80, gpuTemp: 'bad' }, theme: 'nope' });
  assert.strictEqual(cfg.scale, 2); assert.strictEqual(cfg.opacity, 0.3); assert.deepStrictEqual(cfg.alerts, { enabled: true, cpuTemp: 80, gpuTemp: 85 });
  fs.writeFileSync(path.join(paths.userData, 'settings.json'), fs.readFileSync(path.join(paths.userData, 'settings.json'), 'utf8')); // file on disk is valid JSON
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(paths.userData, 'settings.json'), 'utf8')).alerts.cpuTemp, 80);

  // Profiles: Arabic names get distinct ids; GPU power is clamped to the card's range (40% of 300 W = 120 W, minimum is 150 W).
  await call('profile-save', { name: 'ألعاب', powerPlan: 'balanced', gpuPowerPct: 40, overlay: false });
  const list = await call('profiles'); const ar = list.find((p) => p.name === 'ألعاب'); assert(ar && ar.id !== '-' && ar.id.length > 0);
  helperCalls.length = 0; const r = await call('profile-apply', ar.id);
  assert.strictEqual(r.ok, true); assert.deepStrictEqual(r.results.gpu, { ok: true, applied: 150 }, JSON.stringify(r.results.gpu));
  assert(helperCalls.some((c) => c[0] === 'setPowerLimit' && c[1] === 150), 'the clamped value is what the helper is asked for: ' + JSON.stringify(helperCalls));

  // Auto-profile assignment: unknown profile ids and prototype-pollution keys are ignored.
  await call('assign', '__proto__', ar.id); await call('assign', 'game.exe', 'does-not-exist'); cfg = await call('assign', 'real.exe', ar.id);
  assert.deepStrictEqual(Object.keys(cfg.autoProfiles), ['real.exe']); assert.strictEqual({}.polluted, undefined);

  // Temperature alerts: one notification when the CPU crosses its limit, the UI gets the alert and a `hot` flag.
  assert.strictEqual(await call('alert-test'), true); assert.strictEqual(notes.pop().title, 'REDLINE: test alert');
  cpuTemp = 95; await sleep(1300);
  const hotNotes = notes.filter((n) => /CPU is hot/.test(n.title)); assert.strictEqual(hotNotes.length, 1, 'exactly one CPU alert: ' + JSON.stringify(notes));
  assert(/95/.test(hotNotes[0].body) && /80/.test(hotNotes[0].body));
  assert(main.webContents.sent.some(([ch, d]) => ch === 'alert' && d.key === 'cpu'));
  assert(main.webContents.sent.filter(([ch]) => ch === 'sample').pop()[1].hot.cpu === true);
  await sleep(1100); assert.strictEqual(notes.filter((n) => /CPU is hot/.test(n.title)).length, 1, 'no repeat while still hot');
  cpuTemp = 50;

  // Streaming session log: header written at once, one row appended per tick, nothing lost on stop.
  const st = await call('log-start'); assert(st.on && fs.readFileSync(st.file, 'utf8').startsWith('time,app,fps'));
  await sleep(2300); const stop = await call('log-stop'); await sleep(100);
  const lines = fs.readFileSync(stop.file, 'utf8').trim().split('\n'); assert(stop.rows >= 2 && lines.length === stop.rows + 1, `${stop.rows} rows, ${lines.length} lines`);
  assert(stop.summary && stop.summary.rows === stop.rows && stop.summary.cpuAvg === 10, 'stopping a log returns what the session measured: ' + JSON.stringify(stop.summary));
  assert.strictEqual(main.webContents.sent.filter(([ch]) => ch === 'log-state').pop()[1].summary.rows, stop.rows, 'the window gets the same summary');

  // Profiles: a user's profile can be deleted (and takes its game assignment with it); the built-in ones cannot.
  await call('profile-save', { name: 'Temp', powerPlan: 'saver', gpuPowerPct: 80 });
  const tmpP = (await call('profiles')).find((p) => p.name === 'Temp'); assert(tmpP, 'temporary profile was saved');
  await call('assign', 'tmpgame.exe', tmpP.id);
  assert.strictEqual((await call('profile-delete', 'balanced')).ok, false, 'a built-in profile is kept');
  assert.strictEqual((await call('profile-delete', 'does-not-exist')).ok, false);
  assert.strictEqual((await call('profile-delete', tmpP.id)).ok, true);
  assert(!(await call('profiles')).some((p) => p.id === tmpP.id), 'deleted profile is gone');
  assert(!Object.keys((await call('themes')).settings.autoProfiles).includes('tmpgame.exe'), 'its game assignment went with it');

  // Settings: the page can only write the overlay keys; a bad dragged position or display id cannot reach the window code.
  cfg = await call('overlay-set', { trayHint: 'x', evil: 1, display: '22' });
  assert.strictEqual(cfg.evil, undefined, 'unknown keys are dropped'); assert.notStrictEqual(cfg.trayHint, 'x', 'internal flags cannot be written by the page'); assert.strictEqual(cfg.display, '22');
  cfg = await call('overlay-set', { display: 'abc' }); assert.strictEqual(cfg.display, 'primary', 'a non-numeric display id means the main display');
  cfg = await call('overlay-set', { position: 'custom', custom: { x: 'a', y: 2 } }); assert.strictEqual(cfg.custom, null); assert.strictEqual(cfg.position, 'top-left', 'a broken custom position falls back to a preset corner');
  cfg = await call('overlay-set', { position: 'custom', custom: { x: 2000.4, y: 30 } }); assert.deepStrictEqual(cfg.custom, { x: 2000, y: 30 });
  assert.deepStrictEqual(await call('hotkeys-taken'), ['Ctrl+Shift+M'], 'a hotkey another program owns is reported, the others are not');
  const disp = await call('displays'); assert.strictEqual(disp.length, 2); assert.strictEqual(disp[0].primary, true); assert(/main/.test(disp[0].label));
  cfg = await call('overlay-set', { display: '22' }); assert.strictEqual(cfg.position, 'top-left', 'choosing a monitor while dragged moves to its corner'); assert.strictEqual(cfg.custom, null);

  // Benchmark export: nothing to export yet, then the kept runs as a CSV in Documents\REDLINE.
  let ex = await call('bench-export'); assert.strictEqual(ex.ok, false); assert(/No benchmark/.test(ex.error));
  fs.writeFileSync(path.join(paths.userData, 'benchmarks.json'), JSON.stringify([{ when: '2026-12-01T10:00:00Z', score: 900, cpu: { singleMBs: 1, multiMBs: 2 }, ram: { copyGBs: 3 }, disk: { writeMBs: 4, readMBs: 5 } }]));
  ex = await call('bench-export'); assert.strictEqual(ex.ok, true); assert.strictEqual(ex.runs, 1);
  const exported = fs.readFileSync(ex.file, 'utf8'); assert(/^when,score,/.test(exported) && exported.includes('2026-12-01T10:00:00Z,900,1,2,3,4,5'), 'the exported file holds the run');
  assert.deepStrictEqual((await call('bench-history')).map((h) => h.score), [900]);

  // Diagnostics: a readable report that does not carry the person's user name or home folder, and can be copied.
  fs.appendFileSync(path.join(paths.userData, 'startup.log'), 'opened ' + os.homedir() + '/secret-project/game.exe\n');
  const dg = await call('diagnostics'); assert.strictEqual(dg.ok, true);
  assert(/^REDLINE diagnostics\nversion /.test(dg.text), dg.text.slice(0, 80)); assert(/helper /.test(dg.text) && /capabilities /.test(dg.text) && /startup.log/.test(dg.text));
  assert(!dg.text.includes(os.homedir()), 'the home folder is scrubbed'); assert(dg.text.includes('~/secret-project/game.exe'), 'the rest of the path is kept so the report is still useful');
  const who = os.userInfo().username; if (who && who.length >= 3) assert(!new RegExp(who, 'i').test(dg.text), 'the user name is scrubbed');
  const cp = await call('diagnostics-copy'); assert.strictEqual(cp.ok, true); assert(fakeElectron.clipboard.last && fakeElectron.clipboard.last.startsWith('REDLINE diagnostics'), 'the report reached the clipboard');

  // Permissions list answers without shelling out; the admin row is the helper's, not "is this process elevated".
  const perms = await call('perms'); assert(Array.isArray(perms) && perms.some((p) => p.key === 'admin'));
  assert.strictEqual((await call('log-open')).ok, true, 'the logs folder is created before it is opened');
  const procs = await call('top-procs', 5); assert.strictEqual(procs.ok, true); assert.strictEqual(procs.byCpu[0].name, 'a');

  // A hung or failing OS query does not stop the monitor, and is written down once (not once per second).
  const traceFile = path.join(paths.userData, 'startup.log'); const countFails = () => (fs.readFileSync(traceFile, 'utf8').match(/sample-failed boom/g) || []).length;
  failLoad = true; await sleep(2600); assert.strictEqual(countFails(), 1, 'one trace line for a repeating failure: ' + countFails());
  failLoad = false; await sleep(1300); assert(main.webContents.sent.filter(([ch]) => ch === 'sample').length > 0);
  const tickBefore = main.webContents.sent.filter(([ch]) => ch === 'sample').length; await sleep(1300);
  assert(main.webContents.sent.filter(([ch]) => ch === 'sample').length > tickBefore, 'the loop keeps sampling after a failure');

  // Overlay: its content scale follows the setting (main sends the real scale, not a constant 1).
  await call('overlay-set', { scale: 1.4 }); await call('overlay', true); await sleep(100);
  const ov = wins[2]; assert(ov && ov.o.webPreferences.sandbox === true); await call('overlay-set', { scale: 1.4 });
  assert.strictEqual(ov.webContents.sent.filter(([ch]) => ch === 'theme').pop()[1].scale, 1.4);
  // ...and it lands on the chosen monitor (display 22 starts at x=1920), a dragged spot stays on the monitor it was dragged to,
  // and "main display" brings it back.
  assert(ov.bounds.x >= 1920, 'overlay is on the chosen second monitor: ' + JSON.stringify(ov.bounds));
  await call('overlay-set', { position: 'custom', custom: { x: 100, y: 50 } }); assert(ov.bounds.x < 1920, 'a dragged spot on monitor 1 stays on monitor 1: ' + JSON.stringify(ov.bounds));
  await call('overlay-set', { position: 'custom', custom: { x: 3000, y: 50 } }); assert(ov.bounds.x >= 1920, 'a dragged spot on monitor 2 stays on monitor 2: ' + JSON.stringify(ov.bounds));
  await call('overlay-set', { position: 'top-left', custom: null, display: 'primary' }); assert(ov.bounds.x < 1920, 'main display brings it back: ' + JSON.stringify(ov.bounds));

  // Second start with the flag already in the profile: the film must not come back, so an app update never resurrects it.
  let before = wins.length;
  delete require.cache[require.resolve('../src/main')];
  require('../src/main');
  await sleep(200);
  let fresh = wins.slice(before);
  assert.strictEqual(fresh.filter((w) => w.o && w.o.fullscreen).length, 0, 'no launch window on the second start');
  assert(fresh[0] && fresh[0].vis === true, 'app window opens straight away on the second start');

  // A fresh profile but no film file shipped: no launch screen at all, the app opens straight away.
  paths.userData = fs.mkdtempSync(path.join(os.tmpdir(), 'redline-nofilm-'));
  process.env.REDLINE_MEDIA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'redline-media-'));
  before = wins.length;
  delete require.cache[require.resolve('../src/main')];
  require('../src/main');
  await sleep(200);
  fresh = wins.slice(before);
  assert.strictEqual(fresh.filter((w) => w.o && w.o.fullscreen).length, 0, 'no film file means no launch screen');
  assert(fresh[0] && fresh[0].vis === true, 'app window opens straight away when the film is missing');

  assert.strictEqual(typeof appEvents['activate'], 'function', 'macOS Dock click brings the window back');
  assert.doesNotThrow(() => appEvents['will-quit'](), 'app.quit() runs the same cleanup as closing the last window');
  appEvents['window-all-closed'] && appEvents['window-all-closed']();
  console.log('MAIN SMOKE PASS'); process.exit(0);
})().catch((e) => { console.error('MAIN SMOKE FAIL', e); process.exit(1); });
