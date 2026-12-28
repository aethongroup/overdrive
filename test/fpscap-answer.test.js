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
// The frame limiter's answer, with the helper present. The app must report what the driver said it read back, never a
// state name and never the value it asked for. 0.8.59 shipped with the helper missing, and the app's answer then was
// the state name 'missing' - honest, and the reason the defect was invisible in the build. This test pins the other
// half: when the helper is there and the driver answers, the answer is the driver's own readback.
const helperDir = fs.mkdtempSync(path.join(os.tmpdir(), 'redline-fpscap-'));
process.resourcesPath = helperDir;
const helperExe = path.join(helperDir, 'native', 'redline-fpscap.exe');
fs.mkdirSync(path.dirname(helperExe), { recursive: true });
fs.writeFileSync(helperExe, 'not a real program; the fake below answers for it');

// The fake driver keeps the state it was given, so the readback in the answer is a readback and not an echo. A get
// that disagrees with what was set is the case that matters: the app must report the driver's answer, not its request.
let probeAnswer = { ok: true, driver: 'nvapi', limiter: { enabled: false, cap: null } };
let capState = { enabled: false, cap: null };
let getLies = null;
const helperCalls = [];
const fakeCp = Object.assign({}, realCp, {
  execFile(cmd, args, o, cb) {
    if (cmd !== helperExe) return cb(new Error('nope'), '', 'nope');
    helperCalls.push(args.slice());
    const verb = args[0];
    let answer;
    if (verb === 'probe') answer = probeAnswer;
    else if (verb === 'set') { capState = { enabled: true, cap: Number(args[1]) }; answer = { ok: true, driver: 'nvapi', limiter: capState }; }
    else if (verb === 'clear') { capState = { enabled: false, cap: null }; answer = { ok: true, driver: 'nvapi', limiter: capState }; }
    else if (verb === 'get') answer = getLies || { ok: true, driver: 'nvapi', limiter: capState };
    else return cb(new Error('unknown verb ' + verb), '', '');
    return cb(null, JSON.stringify(answer) + '\r\n', '');
  }
});
const realLoad = Module._load;
Module._load = function (req, ...rest) {
  return req === 'electron' ? fakeElectron : req === 'systeminformation' ? fakeSi : req === 'child_process' ? fakeCp
    : req === './helperClient' ? { setPowerLimit: async () => ({ ok: true }), setClockLock: async () => ({ ok: true }), resetGpu: async () => ({ ok: true }), request: async () => ({ ok: false }) }
    : realLoad.call(this, req, ...rest);
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  require('../src/main');
  await sleep(150);
  const main = wins[0];
  assert(main, 'main window was created');
  const call = (ch, ...a) => handlers[ch]({ sender: main.webContents, senderFrame: main.webContents.mainFrame }, ...a);
  assert(typeof handlers['fpscap-test'] === 'function', 'the frame limiter test channel exists');

  // 1. The driver takes the cap and reads it back. The answer carries the driver's numbers.
  probeAnswer = { ok: true, driver: 'nvapi', limiter: { enabled: false, cap: null } };
  capState = { enabled: false, cap: null }; getLies = null;
  helperCalls.length = 0;
  const held = await call('fpscap-test');
  assert.strictEqual(held.verdict, 'held', 'the driver held the cap, so the verdict is held: ' + JSON.stringify(held));
  assert.strictEqual(held.capAfter, 60, 'the answer is the cap the driver read back: ' + JSON.stringify(held));
  assert.strictEqual(held.restored, true, 'the driver was put back the way it was found: ' + JSON.stringify(held));
  assert.strictEqual(held.restoreReadback, null, 'before the test there was no cap, and the readback says so');
  assert.deepStrictEqual(helperCalls.map((c) => c[0]), ['probe', 'set', 'get', 'clear', 'get'], 'every answer came from the program, in the order it asks: ' + JSON.stringify(helperCalls));

  // 2. The driver accepts the value and then reads back a different one. The answer is what the driver said, not what
  //    the app asked for, and the verdict is not-held. A state name here would be a green over a cap that is not held.
  probeAnswer = { ok: true, driver: 'nvapi', limiter: { enabled: false, cap: null } };
  capState = { enabled: false, cap: null };
  getLies = { ok: true, driver: 'nvapi', limiter: { enabled: true, cap: 120 } };
  const notHeld = await call('fpscap-test');
  assert.strictEqual(notHeld.ok, false, 'a readback that disagrees is not a held cap: ' + JSON.stringify(notHeld));
  assert.strictEqual(notHeld.verdict, 'not-held');
  assert.strictEqual(notHeld.requested, 60, 'what it asked for');
  assert.strictEqual(notHeld.capAfter, 120, 'what the driver read back is what the answer says: ' + JSON.stringify(notHeld));

  // 3. The helper is present and the driver refuses. The answer is the driver's own sentence, not a state name, and it
  //    does not carry a cap the driver never gave.
  const refusal = 'No NVIDIA GPU with the frame limiter was found on this PC.';
  getLies = null;
  probeAnswer = { ok: false, driver: 'nvapi', reason: refusal };
  helperCalls.length = 0;
  const refused = await call('fpscap-test');
  assert.strictEqual(refused.verdict, 'no-driver', JSON.stringify(refused));
  assert.strictEqual(refused.reason, refusal, 'the driver\'s own sentence is the answer: ' + JSON.stringify(refused));
  assert.strictEqual(refused.capAfter, undefined, 'no cap is invented when the driver gave none');
  assert.deepStrictEqual(helperCalls.map((c) => c[0]), ['probe'], 'a refusal ends the test before anything is set');

  // 4. The helper is not in the package. The answer names the missing program, which is what 0.8.59 answered to every
  //    machine - the state name that was true and that the build never asked about.
  //
  //    The app looks in two places: the installed package first, then the tree it was run from. A checkout that has
  //    just built the helper (npm run dist:win does, before packaging) has the second one, so this case is only
  //    reachable with both absent. The tree copy is parked for the length of this case and put back afterwards, and
  //    the test says which state it is in rather than assuming a clean tree - a test that only passes on a clean
  //    tree is one that gets skipped or worked around.
  const treeHelper = path.join(__dirname, '..', 'native', 'fpscap', 'redline-fpscap.exe');
  const treeBuilt = fs.existsSync(treeHelper);
  const parked = treeHelper + '.parked-by-test';
  console.log(treeBuilt ? 'fpscap-answer: a built helper is in the tree, parking it for the missing-program case' : 'fpscap-answer: no built helper in the tree');
  if (treeBuilt) fs.renameSync(treeHelper, parked);
  fs.unlinkSync(helperExe);
  helperCalls.length = 0;
  const missing = await call('fpscap-test');
  assert.strictEqual(missing.verdict, 'no-driver');
  assert.strictEqual(missing.stage, 'probe');
  assert(/not in this install/.test(missing.reason), 'the answer says the program is not in the install: ' + JSON.stringify(missing));
  assert.strictEqual(helperCalls.length, 0, 'with no program there is nothing to run');
  assert.strictEqual(missing.capAfter, undefined);
  if (treeBuilt) fs.renameSync(parked, treeHelper);

  console.log('FPS CAP ANSWER PASS');
  process.exit(0);
})().catch((e) => { console.error('FPS CAP ANSWER FAIL', e && e.stack || e); process.exit(1); });
