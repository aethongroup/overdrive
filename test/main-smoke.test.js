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
const handlers = {}, ipcOn = {}, appEvents = {}, notes = [], nv = [], wins = [], dialogs = [];
let dialogAnswer = 0;
let cpuTemp = 50;

class WC { constructor() { this.sent = []; this.mainFrame = { url: 'file:///app/src/ui/index.html' }; } getURL() { return this.mainFrame.url; } send(ch, d) { this.sent.push([ch, d]); } setWindowOpenHandler() {} on() {} once(ev, f) { if (ev === 'did-finish-load') setImmediate(f); } executeJavaScript() { return Promise.resolve(); } }
class BW {
  constructor(o) { this.o = o; this.webContents = new WC(); this.vis = !(o && o.show === false); this.ev = {}; wins.push(this); }
  loadFile(f, opts) { this.loaded = f; this.opts = opts; } on(e, f) { (this.ev[e] = this.ev[e] || []).push(f); } once(e, f) { (this.ev[e] = this.ev[e] || []).push(f); if (e === 'ready-to-show') setImmediate(f); }
  close() { this.closed = true; (this.ev.closed || []).forEach((f) => f()); } destroy() { this.close(); }
  isDestroyed() { return !!this.closed; } isMinimized() { return false; } isMaximized() { return false; } show() { this.vis = true; }
  setBounds(b) { this.bounds = b; } setOpacity() {} setAlwaysOnTop() {} setIgnoreMouseEvents() {} setFocusable() {} setFullScreen() {} isVisible() { return this.vis; } hide() { this.vis = false; } showInactive() { this.vis = true; }
}
class Notification { static isSupported() { return true; } constructor(o) { this.o = o; } show() { notes.push(this.o); } }
const fakeElectron = {
  app: { getPath: (n) => paths[n] || tmp, setPath: (n, p) => { paths[n] = p; }, commandLine: { appendSwitch() {} }, setAppUserModelId() {}, requestSingleInstanceLock: () => true,
    on: (e, f) => { appEvents[e] = f; }, whenReady: () => Promise.resolve(), quit() {} },
  BrowserWindow: BW, ipcMain: { handle: (ch, f) => { handlers[ch] = f; }, on: (ch, f) => { ipcOn[ch] = f; }, removeListener: (ch) => { delete ipcOn[ch]; } }, Menu: { setApplicationMenu() {} }, globalShortcut: { register() { return true; }, unregisterAll() {} },
  screen: { getPrimaryDisplay: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1080 } }) }, shell: { openExternal() {}, openPath() {} },
  // The hardware confirmation: answer 0 is Apply, 1 is Cancel. dialogs counts every prompt so a path that changed
  // hardware without asking is visible here rather than in a report.
  dialog: { showMessageBox: async (_w, o) => { dialogs.push(o); return { response: dialogAnswer }; } },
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
  // One screen: the app itself. There is no launch film, no second window and nothing fullscreen before the app -
  // the first thing that appears is the main window, on its first painted frame. This is the user's rule from 02:33
  // (exactly one screen before a program), asserted here so the film cannot creep back in.
  const main = wins[0]; assert(main, 'main window was created');
  assert.strictEqual(wins.length, 1, 'startup creates exactly one window, not a launch screen and then the app: ' + wins.length);
  assert(/ui[\\/]index\.html$/.test(main.loaded || ''), 'that one window is the app page: ' + main.loaded);
  assert.strictEqual(main.o.fullscreen === true, false, 'nothing fullscreen covers the app');
  assert.strictEqual(main.o.show, false, 'main window is created hidden so no empty frame flashes');
  await sleep(60);
  assert.strictEqual(main.vis, true, 'main window is visible once its first frame is painted');
  assert.strictEqual(fs.existsSync(path.join(paths.userData, 'launch.json')), false, 'no launch flag is written any more, because nothing is gated');
  assert.strictEqual(ipcOn['launch-done'], undefined, 'no launch-done channel is listened for any more');
  assert.strictEqual(main.o.webPreferences.sandbox, true, 'main window is sandboxed');
  assert.strictEqual(main.o.webPreferences.contextIsolation, true);
  const call = (ch, ...a) => handlers[ch]({ sender: main.webContents, senderFrame: main.webContents.mainFrame }, ...a);
  // The language the window is in reaches the main process's translator. Without this the four notification strings
  // wired through odT would fall back to English in every language and the wiring would look done and do nothing:
  // the handler answers with the language it accepted, so a typo and a real tag cannot both read as success.
  assert.strictEqual(await call('ui-lang', 'ar'), 'ar', 'the main process must accept the language the window reports');
  assert.strictEqual(await call('ui-lang', 'not-a-language'), 'ar', 'a language the dictionary does not carry must not be accepted');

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
  // Applying a profile changes the power plan and the GPU limit, so it asks first. Cancel means nothing changed.
  helperCalls.length = 0; dialogs.length = 0; dialogAnswer = 1;
  const cancelled = await call('profile-apply', ar.id);
  assert.strictEqual(cancelled.ok, false); assert.strictEqual(cancelled.cancelled, true);
  assert.strictEqual(helperCalls.length, 0, 'a cancelled apply asks the helper for nothing: ' + JSON.stringify(helperCalls));
  assert.strictEqual(dialogs.length, 1, 'exactly one prompt per apply');
  assert(/ألعاب/.test(dialogs[0].message), 'the prompt names the profile: ' + dialogs[0].message);
  dialogAnswer = 0;
  const r = await call('profile-apply', ar.id);
  assert.strictEqual(r.ok, true); assert.deepStrictEqual(r.results.gpu, { ok: true, applied: 150 }, JSON.stringify(r.results.gpu));
  assert(helperCalls.some((c) => c[0] === 'setPowerLimit' && c[1] === 150), 'the clamped value is what the helper is asked for: ' + JSON.stringify(helperCalls));
  assert.strictEqual(dialogs.length, 2, 'the applied one asked too');

  // A typed wattage is refused out of range with the range stated, instead of being clamped into something else.
  helperCalls.length = 0;
  const tooMuch = await call('gpu-power', 400);
  assert.strictEqual(tooMuch.ok, false); assert(/150-320/.test(tooMuch.error), tooMuch.error);
  assert.strictEqual(helperCalls.length, 0, 'an out-of-range wattage never reaches the helper');
  const okW = await call('gpu-power', 260.4);
  assert.strictEqual(okW.ok, true); assert.strictEqual(helperCalls.pop()[1], 260, 'the rounded value is what is applied');
  const badLock = await call('gpu-lock', 1800, 900);
  assert.strictEqual(badLock.ok, false); assert(/100 and 5000/.test(badLock.error), badLock.error);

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

  // Second start: still exactly one window, still the app, still no launch flag anywhere.
  let before = wins.length;
  delete require.cache[require.resolve('../src/main')];
  require('../src/main');
  await sleep(200);
  let fresh = wins.slice(before);
  assert.strictEqual(fresh.length, 1, 'second start creates exactly one window too: ' + fresh.length);
  assert.strictEqual(fresh.filter((w) => w.o && w.o.fullscreen).length, 0, 'nothing fullscreen on the second start');
  assert(fresh[0] && fresh[0].vis === true, 'app window opens straight away on the second start');
  assert.strictEqual(fs.existsSync(path.join(paths.userData, 'launch.json')), false, 'still no launch flag written');

  appEvents['window-all-closed'] && appEvents['window-all-closed']();
  console.log('MAIN SMOKE PASS'); process.exit(0);
})().catch((e) => { console.error('MAIN SMOKE FAIL', e); process.exit(1); });
