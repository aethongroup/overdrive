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
const handlers = {}, appEvents = {}, notes = [], nv = [], wins = [];
let cpuTemp = 50;

class WC { constructor() { this.sent = []; } send(ch, d) { this.sent.push([ch, d]); } setWindowOpenHandler() {} on() {} once(ev, f) { if (ev === 'did-finish-load') setImmediate(f); } executeJavaScript() { return Promise.resolve(); } }
class BW {
  constructor(o) { this.o = o; this.webContents = new WC(); this.vis = true; wins.push(this); }
  loadFile() {} on() {} close() { this.closed = true; } isDestroyed() { return !!this.closed; } isMinimized() { return false; } isMaximized() { return false; }
  setBounds(b) { this.bounds = b; } setOpacity() {} setAlwaysOnTop() {} setIgnoreMouseEvents() {} setFocusable() {} isVisible() { return this.vis; } hide() { this.vis = false; } showInactive() { this.vis = true; }
}
class Notification { static isSupported() { return true; } constructor(o) { this.o = o; } show() { notes.push(this.o); } }
const fakeElectron = {
  app: { getPath: (n) => paths[n] || tmp, setPath: (n, p) => { paths[n] = p; }, commandLine: { appendSwitch() {} }, setAppUserModelId() {}, requestSingleInstanceLock: () => true,
    on: (e, f) => { appEvents[e] = f; }, whenReady: () => Promise.resolve(), quit() {} },
  BrowserWindow: BW, ipcMain: { handle: (ch, f) => { handlers[ch] = f; } }, Menu: { setApplicationMenu() {} }, globalShortcut: { register() { return true; }, unregisterAll() {} },
  screen: { getPrimaryDisplay: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1080 } }) }, shell: { openExternal() {}, openPath() {} }, dialog: {},
  systemPreferences: { getMediaAccessStatus: () => 'granted' }, Notification, session: { defaultSession: { setPermissionRequestHandler() {}, setPermissionCheckHandler() {} } }
};
const fakeSi = {
  currentLoad: async () => ({ currentLoad: 10, cpus: [{ load: 10 }] }), cpuTemperature: async () => ({ main: cpuTemp }), cpuCurrentSpeed: async () => ({ avg: 3 }),
  mem: async () => ({ total: 2 ** 33, available: 2 ** 32 }), graphics: async () => ({ controllers: [{ model: 'G', temperatureGpu: 60 }] }), networkStats: async () => [],
  fsStats: async () => ({ rx_sec: null, wx_sec: null }), battery: async () => ({ hasBattery: false })
};
const fakeCp = Object.assign({}, realCp, { execFile(cmd, args, o, cb) {
  nv.push([cmd].concat(args));
  if (cmd !== 'nvidia-smi') return cb(new Error('nope'), '', 'nope');
  return cb(null, args[0].startsWith('--query-gpu') ? 'Fake RTX, 150, 320, 300\n' : 'ok', '');
} });
const realLoad = Module._load;
Module._load = function (req, ...rest) { return req === 'electron' ? fakeElectron : req === 'systeminformation' ? fakeSi : req === 'child_process' ? fakeCp : realLoad.call(this, req, ...rest); };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  require('../src/main');
  await sleep(100);
  const main = wins[0]; assert(main, 'main window was created');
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
  nv.length = 0; const r = await call('profile-apply', ar.id);
  assert.strictEqual(r.ok, true); assert.deepStrictEqual(r.results.gpu, { ok: true, applied: 150 }, JSON.stringify(r.results.gpu));
  assert(nv.some((c) => c[1] === '-pl' && c[2] === '150'));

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

  // Overlay: its content scale follows the setting (main sends the real scale, not a constant 1).
  await call('overlay-set', { scale: 1.4 }); await call('overlay', true); await sleep(100);
  const ov = wins[1]; assert(ov && ov.o.webPreferences.sandbox === true); await call('overlay-set', { scale: 1.4 });
  assert.strictEqual(ov.webContents.sent.filter(([ch]) => ch === 'theme').pop()[1].scale, 1.4);

  appEvents['window-all-closed'] && appEvents['window-all-closed']();
  console.log('MAIN SMOKE PASS'); process.exit(0);
})().catch((e) => { console.error('MAIN SMOKE FAIL', e); process.exit(1); });
