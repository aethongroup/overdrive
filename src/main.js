'use strict';
const { app, BrowserWindow, ipcMain, Menu, Tray, nativeImage, globalShortcut, screen, shell, dialog, desktopCapturer } = require('electron');
const path = require('path');
const fs = require('fs');
const engine = require('./engine');
const sessions = require('./sessions');
const helper = require('./helperClient');
const profiles = require('./profiles');
const themes = require('./themes');
const { PRESETS } = require('./presets');
const hwv = require('./hardware-validation');
const { isTrustedMainFrame } = require('./ipc-security');
const captureMod = require('./capture');
const capturewin = require('./capturewin');
const { systemPreferences, Notification, session } = require('electron');
// The installed app is also the privileged helper: the scheduled task starts this same executable with
// --redline-helper, so there is one binary, one signature and no second program to trust. It opens no window and
// serves two operations, and nothing else in the app runs when that flag is present.
if (process.argv.includes('--redline-helper')) {
  // No renderer, no GPU process, no window: this process only serves two operations on a pipe.
  app.disableHardwareAcceleration();
  require('./helper/helper');
  return;
}
// The window translates itself; this process raises the tray notification and the alert test, and it had no
// dictionary at all, so those four sentences were English in every language. The dictionary is the window's file,
// and the language is the window's choice (it lives in the renderer's storage), so the window reports it. Until it
// has, English is what this process has - the honest default rather than a guess.
const i18n = require('./i18n-main').create(path.join(__dirname, 'ui', 'i18n-data.js'));
const odT = (s) => i18n.t(s);

const PERMS = [
  ['camera', 'Camera', 'ms-settings:privacy-webcam', 'media'], ['microphone', 'Microphone', 'ms-settings:privacy-microphone', 'media'],
  ['location', 'Location', 'ms-settings:privacy-location', null], ['notifications', 'Notifications', 'ms-settings:notifications', 'notif'],
  ['contacts', 'Contacts', 'ms-settings:privacy-contacts', null], ['calendar', 'Calendar', 'ms-settings:privacy-calendar', null],
  ['files', 'All files', 'ms-settings:privacy-broadfilesystemaccess', null], ['admin', 'Administrator rights (GPU power limit, clock lock)', null, 'admin']];
function permState(kind, key) {
  try {
    if (process.platform !== 'win32') return kind === 'admin' ? (process.getuid && process.getuid() === 0 ? 'allowed' : 'denied') : 'not-needed';
    if (kind === 'media') { const v = systemPreferences.getMediaAccessStatus(key); return v === 'granted' ? 'allowed' : v === 'denied' || v === 'restricted' ? 'denied' : 'unknown'; }
    if (kind === 'notif') return Notification.isSupported() ? 'unknown' : 'denied';
    if (kind === 'admin') { try { require('child_process').execFileSync('net', ['session'], { stdio: 'ignore', timeout: 4000 }); return 'allowed'; } catch (e) { return 'denied'; } }
  } catch (e) { /* fall through */ }
  return 'unknown';
}

{ // keep settings and profiles from the OVERDRIVE name (same app, renamed REDLINE)
  const old = path.join(app.getPath('appData'), 'OVERDRIVE');
  app.setPath('userData', fs.existsSync(old) ? old : path.join(app.getPath('appData'), 'REDLINE'));
}
// The sandbox is only dropped where it cannot work. An AppImage has no setuid helper, but an installed .deb does (the package
// sets chrome-sandbox root:4755), and switching the sandbox off for everyone also switched it off for the renderer
// windows that ask for sandbox:true. The check is on the helper itself, so a broken install still starts, just unsandboxed.
function linuxSandboxReady() {
  try { const st = fs.statSync(path.join(path.dirname(process.execPath), 'chrome-sandbox')); return st.uid === 0 && (st.mode & 0o4000) !== 0; } catch { return false; }
}
if (process.platform === 'linux' && !linuxSandboxReady()) app.commandLine.appendSwitch('no-sandbox');
if (process.platform === 'win32') app.setAppUserModelId('group.aethon.overdrive'); // same id as the installer, so toast notifications work

// --- render mode -----------------------------------------------------------------------------------
// Chromium 33's GPU process cannot start under its sandbox on some Windows images (Windows Server, VMs): the
// app dies at launch with "GPU process isn't usable" and exit code 0x80000003 before anything paints. Nothing
// inside a dying process can react to that, so a watchdog outside it notices the death and starts the app once
// more in software rendering. The choice is remembered in the profile, so later starts go straight to software
// instead of paying the crash again, and a machine whose GPU process does start never enters this path.
const RENDER_MODE_FILE = path.join(app.getPath('userData'), 'render-mode.json');
const RENDER_OK_FILE = path.join(app.getPath('userData'), 'render-ok');
const RENDER_EXIT_FILE = path.join(app.getPath('userData'), 'render-exit');
function rememberedSoftware() {
  try { const m = JSON.parse(fs.readFileSync(RENDER_MODE_FILE, 'utf8')); return m && m.mode === 'software' ? m : null; } catch { return null; }
}
// The crash this guards against is caused by packaging the app elevated, not by the absence of a GPU: measured
// on the same runner, the elevated build dies in the GPU process and the same source built asInvoker paints in
// hardware mode. So there is deliberately no adapter-name heuristic here. A machine that cannot start its GPU
// process still gets the watchdog's evidence-based path below, and a machine that can paint is never downgraded
// to software rendering because of a driver string.
const SOFTWARE = process.platform === 'win32' ? rememberedSoftware() : null; // the crash class is Windows-only
const RENDER_MODE = SOFTWARE ? 'software' : 'hardware';
// Software rendering still launches a GPU process in current Chromium, so it needs its sandbox off as well;
// only that process's sandbox is dropped, the renderer keeps its own.
if (SOFTWARE) { app.commandLine.appendSwitch('disable-gpu'); app.commandLine.appendSwitch('disable-gpu-sandbox'); }
function markPainted() { try { fs.writeFileSync(RENDER_OK_FILE, new Date().toISOString()); } catch { /* read-only profile */ } }
// A death after the first paint is a different thing from the GPU-process crash and must never reach the
// fallback: it is a real fault worth seeing. The process cannot log its own death, so the next launch reads
// the two markers and says it out loud. A clean quit writes render-exit, so only a dirty end reports.
function notePreviousRun() {
  if (process.platform !== 'win32') return;
  try {
    const painted = fs.statSync(RENDER_OK_FILE).mtimeMs;
    let clean = 0;
    try { clean = fs.statSync(RENDER_EXIT_FILE).mtimeMs; } catch { /* no clean exit recorded */ }
    if (clean < painted) trace('render-crash after-first-paint (the previous run painted and did not exit cleanly; the fallback is not used for this)');
  } catch { /* no previous paint */ }
}
app.on('will-quit', () => { try { fs.writeFileSync(RENDER_EXIT_FILE, new Date().toISOString()); } catch { /* read-only profile */ } });
function startRenderWatchdog() {
  if (process.platform !== 'win32') return; // the crash class is Windows-only, and nothing else pays for a helper
  try {
    const d = app.getPath('userData');
    fs.mkdirSync(d, { recursive: true });
    const script = path.join(d, 'render-watchdog.js');
    fs.copyFileSync(path.join(__dirname, 'render-watchdog.js'), script);
    try { fs.unlinkSync(RENDER_OK_FILE); } catch { /* nothing painted yet */ }
    const wd = require('child_process').spawn(process.execPath,
      [script, String(process.pid), RENDER_OK_FILE, RENDER_MODE_FILE, RENDER_MODE, process.execPath, ...process.argv.slice(1)],
      { env: Object.assign({}, process.env, { ELECTRON_RUN_AS_NODE: '1' }), detached: true, stdio: 'ignore' });
    wd.unref();
    trace('render-mode ' + RENDER_MODE + (SOFTWARE ? ' (remembered: ' + (SOFTWARE.reason || 'unknown') + ')' : '') + ' watchdog=' + wd.pid);
  } catch (e) { trace('render-mode ' + RENDER_MODE + ' watchdog-failed ' + ((e && e.message) || e)); }
}
// One running copy only: two copies would fight over the PresentMon session and the global shortcuts.
// A login start passes --hidden (Windows/Linux) or reports wasOpenedAtLogin (macOS): the app then stays in the tray
// and shows no window, so signing in does not put a monitor in the middle of the screen. A manual launch shows it.
let quitting = false, tray = null, trayLabels = { show: 'Show REDLINE', start: 'Start REDLINE at login', quit: 'Quit REDLINE' };
const START_HIDDEN = process.argv.includes('--hidden') ||
  (process.platform === 'darwin' && (() => { try { return !!app.getLoginItemSettings().wasOpenedAtLogin; } catch { return false; } })());
const gotLock = app.requestSingleInstanceLock();
trace('boot lock=' + gotLock + ' hidden=' + START_HIDDEN);
if (gotLock) { notePreviousRun(); startRenderWatchdog(); }
if (!gotLock) app.quit();
else app.on('second-instance', () => { trace('second-instance'); openWindow(); });
let win, overlay, pm = null, timer = null, lastFps = null, lastFpsAt = 0, curGame = null, log = null, logFile = null, moveMode = false, demo = null;
const pre = path.join(__dirname, 'preload.js');
const dir = () => app.getPath('userData');
// Startup trace: one line per stage in userData/startup.log, so a machine where the window never appears can be
// diagnosed from the file instead of guessed at. Append-only, capped, and never allowed to stop the app starting.
function trace(stage) {
  try {
    const d = app.getPath('userData');
    const f = path.join(d, 'startup.log');
    try { if (fs.statSync(f).size > 65536) fs.writeFileSync(f, ''); } catch { /* no file yet */ }
    fs.mkdirSync(d, { recursive: true });
    const line = `${new Date().toISOString()} ${stage} ${app.isPackaged ? 'packaged' : 'dev'}`;
    fs.appendFileSync(f, line + '\n');
    // The same line, carrying what the app IS, into the file every product's update path writes. A build
    // that cannot say its version in a file cannot be proved updated, and on 2026-12-12 REDLINE's
    // self-update proof measured 0.8.39 exactly and then had nothing to read. Kept small the same way.
    const u = path.join(d, 'update.log');
    try { if (fs.statSync(u).size > 65536) fs.writeFileSync(u, ''); } catch { /* no file yet */ }
    fs.appendFileSync(u, `${line} REDLINE ${app.getVersion()} build ${process.env.BUILD_ID || 'unlabelled'} on ${process.platform}-${process.arch}\n`);
  } catch { /* a read-only profile must never stop the app from starting */ }
}
const DEF = { theme: 'look-04', position: 'top-left', custom: null, scale: 1, opacity: 1, autoHide: false, autoProfiles: {}, alerts: engine.ALERT_DEFAULTS, captureDir: '' };
const sfile = () => path.join(dir(), 'settings.json');
// Settings are read from disk once and cached (the main loop asks for them every second).
let settingsCache = null;
function cleanSettings(s) {
  s.theme = themes.get(s.theme).id; if (s.position !== 'custom' && !themes.POSITIONS.includes(s.position)) s.position = DEF.position;
  s.scale = Math.min(2, Math.max(0.6, Number(s.scale) || 1)); s.opacity = Math.min(1, Math.max(0.3, Number(s.opacity) || 1));
  s.alerts = engine.sanitizeAlerts(s.alerts);
  const ap = {}; // only own, string-to-string entries: a game called "__proto__" or "constructor" can never hit the prototype chain
  if (s.autoProfiles && typeof s.autoProfiles === 'object') for (const k of Object.keys(s.autoProfiles)) if (typeof s.autoProfiles[k] === 'string') Object.defineProperty(ap, k, { value: s.autoProfiles[k], enumerable: true, writable: true, configurable: true });
  s.autoProfiles = ap;
  return s;
}
function settings() {
  if (!settingsCache) {
    let raw = {};
    try { const j = JSON.parse(fs.readFileSync(sfile(), 'utf8')); if (j && typeof j === 'object' && !Array.isArray(j)) raw = j; } catch { /* first run or unreadable file: use defaults */ }
    settingsCache = cleanSettings(Object.assign({}, DEF, raw));
  }
  return Object.assign({}, settingsCache);
}
function saveSettings(p) {
  const s = cleanSettings(Object.assign(settings(), p));
  writeJsonAtomic(sfile(), s); settingsCache = s; return Object.assign({}, s);
}
const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
// Write to a sibling file and rename it over the target: a crash or power cut mid-write leaves the old file whole
// instead of a truncated settings.json that would silently reset everything.
function writeJsonAtomic(file, obj) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmpFile = file + '.tmp';
  fs.writeFileSync(tmpFile, JSON.stringify(obj, null, 2));
  fs.renameSync(tmpFile, file);
}
const send = (ch, d) => { if (win && !win.isDestroyed()) win.webContents.send(ch, d); };
// Screenshots and clips. One recorder for the app, inert until something asks for a picture or a recording.
const cap = capturewin.create({ app, BrowserWindow, desktopCapturer, screen, settings, capture: captureMod, send });

// The UI is local files only: no new windows, no navigation away, no browser permission prompts.
function harden(w) {
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  w.webContents.on('will-navigate', (e) => e.preventDefault());
}

// The window is shown only once the page has painted its first frame (ready-to-show), never before.
// A window mapped earlier shows the platform's blank window background first, which reads as a white flash on open.
let winPainted = false, winWanted = false;
// What the page itself thinks is happening, written to the same log: whether it believes it is visible, whether the
// opening screen is in the document, and whether its clock has painted a frame at all. A blank window is otherwise
// indistinguishable from a window whose page never ran.
function probeWin(when) {
  try {
    win.webContents.executeJavaScript(
      'JSON.stringify({vis:document.visibilityState,open:!!window.REDLINEOpen,' +
      'overlay:!!document.getElementById("redlineopen"),state:window.REDLINEOpenState||null,' +
      'paint:window.REDLINEPaint||null})')
      .then(s => trace('renderer ' + when + ' ' + s)).catch(() => trace('renderer ' + when + ' unreadable'));
  } catch { /* window gone */ }
}
function showWin() {
  if (win && !win.isDestroyed() && !win.isVisible()) {
    win.show(); trace('window-shown');
    // The page cannot tell that it was built hidden, so the app says when the surface is really on screen and the
    // opening screen starts its clock from there. Otherwise the screen plays to an empty room and the person sees
    // only its tail.
    try { win.webContents.executeJavaScript("try{window.dispatchEvent(new Event('redline-surface-shown'))}catch(e){}").catch(() => {}); } catch { /* window gone */ }
    probeWin('at-show'); setTimeout(() => probeWin('plus-2s'), 2000); setTimeout(() => probeWin('plus-6s'), 6000);
  }
}

// The window ends where the content ends. The default height is the Monitor tab's own height, and this corrects it once
// for whatever the real DPI, font metrics and first sample make it - then again whenever the tab changes, because the
// tabs are different heights. It never fights the person: a maximised or full-screen window is left alone, and so is a
// window they have already resized by hand.
let fittedByUser = false;
let fitting = false;
function fitToContent(force) {
  if (!win || win.isDestroyed()) return;
  if (typeof win.isMaximized === 'function' && win.isMaximized()) return;
  if (typeof win.isFullScreen === 'function' && win.isFullScreen()) return;
  if (fittedByUser && !force) return;
  const js = "(()=>{const tb=document.querySelector('.tb'),t=document.querySelector('.tab.on');if(!tb||!t)return 0;"
    + "const pad=parseFloat(getComputedStyle(document.body).paddingBottom)||0;"
    + "return Math.ceil(tb.getBoundingClientRect().height+t.getBoundingClientRect().height+pad);})()";
  win.webContents.executeJavaScript(js).then((h) => {
    if (!win || win.isDestroyed() || !h || h < 200) return;
    let area = { height: 900 };
    try { area = require('electron').screen.getDisplayMatching(win.getBounds()).workAreaSize || area; } catch { /* no screen in a smoke test */ }
    const target = Math.max(480, Math.min(Math.round(h), area.height - 80));
    const [w] = win.getContentSize();
    if (Math.abs(win.getContentSize()[1] - target) > 12) { fitting = true; win.setContentSize(w, target); setTimeout(() => { fitting = false; }, 400); }
  }).catch(() => {});
}

function createWindow() {
  winPainted = false;
  // Translucent window, decided per platform because the three do not offer the same thing. Worst case on every one of
  // them is a dark window with the same panels, never an unreadable or missing one.
  //   Windows - the system acrylic material draws behind the page, so the page keeps a transparent background and the
  //     material shows through. transparent:true is deliberately NOT combined with it: Electron ignores the material on
  //     a transparent window, and a transparent window on Windows loses its shadow and can misdraw when maximised.
  //     Where the material is unavailable (Windows 10) the window is simply black behind the glass, which is what the
  //     app looked like before, so nothing breaks.
  //   macOS - under-window vibrancy, which does need a transparent window.
  //   Linux - there is no compositor material to ask for, so a transparent window over whatever is behind it. Verified
  //     on Xvfb with the window transparent that the app still paints, reads and reports real data.
  const SOLID = !!process.env.REDLINE_SOLID;
  const GLASS = SOLID ? {} : (
    process.platform === 'win32' ? { backgroundMaterial: 'acrylic' }
      : process.platform === 'darwin' ? { transparent: true, vibrancy: 'under-window', visualEffectState: 'active' }
        : { transparent: true });
  win = new BrowserWindow({ width: 1180, height: 620, minWidth: 900, minHeight: 480, show: false, ...GLASS, backgroundColor: (SOLID ? '#0E0E10' : '#00000000'), title: 'REDLINE', icon: require('path').join(__dirname,'../build/icon.png'), autoHideMenuBar: true, frame: false,
    webPreferences: { preload: pre, contextIsolation: true, nodeIntegration: false, sandbox: true } });
  harden(win);
  Menu.setApplicationMenu(null);
  win.once('ready-to-show', () => { winPainted = true; markPainted(); trace('window-painted wanted=' + winWanted); if (winWanted) showWin(); });
  win.once('ready-to-show', () => setTimeout(() => fitToContent(false), 1600));
  trace('window-created');
  // Split the wait: the renderer starts loading, then its DOM is ready, then the load finishes. Without these three
  // lines the log cannot say whether a slow first frame is Chromium starting or our own page.
  win.webContents.on('did-start-loading', () => trace('load-start'));
  win.webContents.on('dom-ready', () => trace('dom-ready'));
  win.webContents.once('did-finish-load', () => trace('load-done'));
  win.loadFile(path.join(__dirname, 'ui', 'index.html'));
  // The window-control gate measures the packaged app it is built into: REDLINE_DOTS_PROBE=1 makes the app
  // report its own dots and press them (tools/release/dots-audit.sh, dots-audit.py). Nothing runs unless
  // that variable is set, and the file it loads only measures.
  if (process.env.REDLINE_DOTS_PROBE) {
    require('./probe-dots')({ app, win, showWin, openWindow });
  }
  win.on('closed', () => { win = null; if (overlay) overlay.close(); });
  win.on('resize', () => { if (!fitting) fittedByUser = true; });
  win.on('maximize', () => send('win-state', true));
  win.on('unmaximize', () => send('win-state', false));
  // Closing the window sends it to the tray instead of ending the monitor; Quit in the tray menu ends it.
  win.on('close', (e) => {
    if (tray && !quitting) { e.preventDefault(); win.hide(); trace('window-hidden-to-tray'); trayHint(); }
  });
}

// ---- Tray: the window can be closed without stopping the monitor, and Quit is always one click away. ----
// Bring the window up, creating it again if it was destroyed while the app lived on in the tray.
function openWindow() {
  if (!win || win.isDestroyed()) {
    createWindow(); winWanted = true;
    if (winPainted) showWin(); else setTimeout(showWin, 10000);
    return;
  }
  if (win.isMinimized()) win.restore();
  win.show(); win.focus();
}
function showFromTray() { openWindow(); trace('window-shown-from-tray'); }
function trayHint() {
  // Say it once: a window that vanishes into the tray otherwise reads as a crash.
  if (settings().trayHint) return;
  try { saveSettings({ trayHint: true }); notify(odT('REDLINE is still running'), odT('The window is in the tray. Quit from there to stop it.')); } catch { /* notifications unavailable */ }
}
function loginEnabled() {
  try {
    if (process.platform === 'linux') return fs.existsSync(path.join(app.getPath('appData'), 'autostart', 'redline.desktop'));
    return !!app.getLoginItemSettings().openAtLogin;
  } catch { return false; }
}
function setLogin(on) {
  try {
    if (process.platform === 'linux') {
      const d = path.join(app.getPath('appData'), 'autostart'), f = path.join(d, 'redline.desktop');
      if (on) {
        fs.mkdirSync(d, { recursive: true });
        fs.writeFileSync(f, '[Desktop Entry]\nType=Application\nName=REDLINE\nComment=REDLINE by DATUM\nExec="' +
          process.execPath + '" --hidden\nTerminal=false\nX-GNOME-Autostart-enabled=true\n');
      } else { try { fs.unlinkSync(f); } catch { /* already gone */ } }
    } else {
      app.setLoginItemSettings({ openAtLogin: !!on, openAsHidden: true, args: ['--hidden'] });
    }
    trace('login ' + (on ? 'on' : 'off'));
  } catch (e) { trace('login-failed ' + ((e && e.message) || e)); }
  buildTray();
}
function buildTray() {
  if (tray) { try { tray.destroy(); } catch { /* already gone */ } tray = null; }
  try {
    const f = path.join(__dirname, '..', 'build', process.platform === 'win32' ? 'icon.ico' : 'icon.png');
    let img = nativeImage.createFromPath(f);
    if (!img.isEmpty() && process.platform !== 'darwin') img = img.resize({ width: 16, height: 16 });
    tray = new Tray(img);
  } catch (e) { trace('tray-failed ' + ((e && e.message) || e)); tray = null; return; }
  try {
    tray.setToolTip('REDLINE');
    const tmpl = [
      { label: trayLabels.show, click: showFromTray },
      { type: 'separator' },
      { label: trayLabels.start, type: 'checkbox', checked: loginEnabled(), click: (mi) => setLogin(mi.checked) },
      { type: 'separator' },
      { label: trayLabels.quit, click: () => { quitting = true; app.quit(); } }
    ];
    tray.setContextMenu(Menu.buildFromTemplate(tmpl));
    tray.on('click', showFromTray);
    tray.on('double-click', showFromTray);
    trace('tray-ready menu: ' + tmpl.map((i) => (i.type === 'separator' ? '---' : i.label + (i.type === 'checkbox' ? '[' + i.checked + ']' : ''))).join(' / '));
  } catch (e) { trace('tray-menu-failed ' + ((e && e.message) || e)); }
}
function applyOverlayLook() {
  if (!overlay || overlay.isDestroyed()) return;
  const s = settings(), t = themes.get(s.theme);
  // A full-screen look (RAILS) is the display itself: the letterbox bars have to sit on the screen's own edges,
  // and the middle of the window is empty by construction, so the game under it is never covered.
  if (t.fullscreen) overlay.setBounds(screen.getDisplayMatching(overlay.getBounds()).bounds);
  else overlay.setBounds(themes.place(screen.getPrimaryDisplay(), t.size, s.position, s.scale, s.custom));
  overlay.setOpacity(s.opacity);
  overlay.webContents.send('theme', { theme: t, scale: s.scale });
  watchScene(t.layout === 'ink');
}
// ---- INK: what the scene under the overlay actually looks like ----
// The direction promises ink that stays readable on any frame, so the colour is not a taste: it is measured. Four
// times a second the screen is grabbed at 192x108 and the mean light of the ring around the card is read - the ring
// and not the card, because the card is our own window and measuring it would be measuring the overlay's own paint.
// White ink on a dark scene and near-black ink on a light one are both above 4.5:1 for every luminance there is, and
// the opposite colour is drawn as a halo behind the glyphs for the cases in between. Nothing is guessed and nothing
// is hard-coded: if the measurement fails the overlay keeps the last colour it had.
let sceneTimer = null, sceneBusy = false;
function pickInk(lum) {
  // WCAG relative luminance is already linear, so the ratio is (L1+0.05)/(L2+0.05). Whichever ink wins is the one
  // drawn; the loser's colour becomes the halo, which is what carries the glyphs over a mid-tone frame.
  const white = 1.0, black = 0.0;
  const rw = (white + 0.05) / (lum + 0.05), rb = (lum + 0.05) / (black + 0.05);
  return rw >= rb
    ? { ink: '#F4F6F8', halo: 'rgba(0,0,0,.62)', contrast: rw }
    : { ink: '#0B0D10', halo: 'rgba(255,255,255,.72)', contrast: rb };
}
async function sampleScene() {
  if (!overlay || overlay.isDestroyed() || sceneBusy) return;
  sceneBusy = true;
  try {
    const b = overlay.getBounds(), d = screen.getDisplayMatching(b);
    const src = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 192, height: 108 } });
    if (!src.length || !overlay || overlay.isDestroyed()) return;
    const one = src.find((x) => String(x.display_id) === String(d.id)) || src[0];
    const img = one.thumbnail, sz = img.getSize(), bmp = img.toBitmap();
    if (!sz.width || !sz.height) return;
    // The overlay's own rectangle in thumbnail coordinates, padded out so the ring is outside the card.
    const x0 = ((b.x - d.bounds.x) / d.bounds.width) * sz.width, y0 = ((b.y - d.bounds.y) / d.bounds.height) * sz.height;
    const w0 = (b.width / d.bounds.width) * sz.width, h0 = (b.height / d.bounds.height) * sz.height;
    let sum = 0, n = 0;
    for (let y = 0; y < sz.height; y++) {
      for (let x = 0; x < sz.width; x++) {
        if (x >= x0 && x <= x0 + w0 && y >= y0 && y <= y0 + h0) continue;  // the card itself
        const i = (y * sz.width + x) * 4;
        const lin = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
        sum += 0.2126 * lin(bmp[i + 2]) + 0.7152 * lin(bmp[i + 1]) + 0.0722 * lin(bmp[i]);
        n++;
      }
    }
    if (!n) return;
    const lum = sum / n, pick = pickInk(lum);
    overlay.webContents.send('scene', { lum: Math.round(lum * 1000) / 1000, ink: pick.ink, halo: pick.halo, contrast: Math.round(pick.contrast * 100) / 100 });
  } catch (e) { trace('scene-sample-failed ' + ((e && e.message) || e)); }
  finally { sceneBusy = false; }
}
function watchScene(on) {
  if (on && !sceneTimer) { sceneTimer = setInterval(sampleScene, 250); sampleScene(); }
  if (!on && sceneTimer) { clearInterval(sceneTimer); sceneTimer = null; }
}
function toggleOverlay(on) {
  if (!on) { watchScene(false); if (overlay) { overlay.close(); overlay = null; } moveMode = false; return false; }
  if (overlay) return true;
  // Hidden and fully transparent until it has the theme and a sample to draw: a transparent window shown too early
  // paints the platform's blank window background, which is a white box flashing over the game.
  overlay = new BrowserWindow({ width: 270, height: 190, frame: false, transparent: true, backgroundColor: '#00000000', show: false, alwaysOnTop: true, focusable: false, skipTaskbar: true, resizable: false, hasShadow: false,
    webPreferences: { preload: pre, contextIsolation: true, nodeIntegration: false, sandbox: true } });
  harden(overlay);
  overlay.setAlwaysOnTop(true, 'screen-saver'); overlay.setIgnoreMouseEvents(true);
  overlay.loadFile(path.join(__dirname, 'ui', 'overlay.html'));
  overlay.webContents.once('did-finish-load', applyOverlayLook);
  overlay.on('moved', () => { if (moveMode && overlay) { const b = overlay.getBounds(); saveSettings({ position: 'custom', custom: { x: b.x, y: b.y } }); send('settings', settings()); } });
  overlay.on('closed', () => { overlay = null; });
  return true;
}
function setMoveMode(on) {
  if (!overlay) return false;
  moveMode = on; overlay.setIgnoreMouseEvents(!on); overlay.setFocusable(on);
  overlay.webContents.executeJavaScript(`document.body.classList.toggle('drag', ${on})`).catch(() => {});
  send('movemode', on); return on;
}
let pmError = null;
// Games whose anti-cheat is documented to refuse a trace session that starts while they run, and to block injected
// overlays outright. The list is about what the game does to the session, never about what REDLINE does to the game:
// nothing here is injected and nothing reads the game's memory.
const ANTI_CHEAT_GAMES = { 'valorant.exe': 'VALORANT', 'valorant-win64-shipping.exe': 'VALORANT' };
let pendingGame = null, pendingGameAt = 0;
const PENDING_GAME_MS = 15 * 60 * 1000;
// A missing frame reading has two real causes in a game like this, and the administrator hint alone would be the wrong
// answer for both. The hint is kept after the real causes because it is still true when it is the one that applies.
function traceFailure(why) {
  const launched = pendingGame && Date.now() - pendingGameAt < PENDING_GAME_MS ? pendingGame : null;
  const key = String(launched || curGame || '').toLowerCase();
  const name = ANTI_CHEAT_GAMES[key];
  if (!name) return why;
  const lead = odT('%s runs an anti-cheat that can refuse a frame-reading session started while the game is running, and the overlay cannot draw over the game in Fullscreen. Start REDLINE before %s and run the game in Fullscreen Windowed. Nothing is injected into the game and no game memory is read.').split('%s').join(name);
  return (lead + ' ' + why).trim();
}
// The frame reading comes from PresentMon, which reads Windows' own present events. It is started apart from the
// overlay window so a game can be launched with the session already up: a session that begins mid-match is the one an
// anti-cheat may refuse, and the reading would then be missing for the whole game.
function ensurePresentMon() {
  if (pm || demo) return { ok: true, running: true };
  const h = engine.startPresentMon(
    (f) => { if (f) { lastFps = f; lastFpsAt = Date.now(); } else if (Date.now() - lastFpsAt > 3000) lastFps = null; },
    (why) => { pm = null; lastFps = null; pmError = traceFailure(why); send('overlay-state', { on: !!overlay, perGameFps: false, error: pmError }); }); // PresentMon died: stop claiming per-game FPS
  if (h.ok) { pm = h; pmError = null; } else pmError = h.error;
  return { ok: h.ok, running: h.ok, error: h.error };
}
function setOverlay(on) {
  const r = toggleOverlay(on);
  if (r && !pm && !demo) ensurePresentMon();
  if (!r && pm) { pm.stop(); pm = null; lastFps = null; }
  const st = { on: r, perGameFps: !!pm || !!demo, error: r && !pm && !demo ? pmError : null };
  send('overlay-state', st);
  return st;
}
// ---- session logging ----
// Rows are appended to the CSV every second, so a crash or power loss keeps everything logged so far and memory stays flat.
function startLog() {
  if (log) return { on: true, file: logFile };
  const d = path.join(app.getPath('documents'), 'REDLINE');
  const f = path.join(d, `session-${new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19)}.csv`);
  try { fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(f, engine.SESSION_LOG_HEADER + '\n'); }
  catch (e) { return { on: false, error: `Cannot write the log: ${e.message}` }; }
  log = engine.createSessionLog({ keep: false }); logFile = f;
  send('log-state', { on: true, file: f }); return { on: true, file: f };
}
function stopLog() {
  if (!log) return { on: false };
  const n = log.count(), f = logFile;
  if (n === 0) { try { fs.unlinkSync(f); } catch { /* nothing to remove */ } }
  log = null; logFile = null; send('log-state', { on: false, file: n > 0 ? f : null, rows: n }); return { on: false, file: n > 0 ? f : null, rows: n };
}
// ---- hardware changes ask first ----
// Anything that changes the machine's own state - the Windows power plan, the NVIDIA power limit, the clock lock -
// asks in a native dialog before it happens. The words come from the window, which is where the 97 languages live;
// English is the fallback for the one case where the window has not spoken yet. A game starting is not a person
// agreeing to a power-plan change, so the auto-profile path never reaches this with hardware enabled.
let hwLabels = {
  title: 'Confirm hardware changes', apply: 'Apply changes', cancel: 'Cancel',
  message: '%s can change your Windows power plan and NVIDIA GPU power limit.',
  detail: 'REDLINE does not apply these settings on its own when a game starts. Continue only if you want this change now.'
};
async function confirmHardwareChanges(label) {
  if (!win || win.isDestroyed() || typeof dialog.showMessageBox !== 'function') return false;
  try {
    const r = await dialog.showMessageBox(win, {
      type: 'warning', buttons: [hwLabels.apply, hwLabels.cancel], defaultId: 1, cancelId: 1, noLink: true,
      title: hwLabels.title, message: hwLabels.message.replace('%s', label), detail: hwLabels.detail
    });
    return !!r && r.response === 0;
  } catch (e) { return false; } // no dialog, no change: silence is not consent
}

// The half of a profile that is not a hardware change: which style it wears and whether the session is logged.
// Kept in one place so a game starting and a person pressing Apply do exactly the same thing to the screen.
function applyProfileOverlay(p) {
  const out = { preset: { ok: true, skipped: true }, log: { ok: true, skipped: true } };
  // A profile can carry its own overlay look instead of a preset (the VALORANT profile wears the glass bar). Only one
  // of the two paths may write these settings, or the profile's look and the preset's would fight over the same keys.
  if (p.theme && themes.get(p.theme)) {
    const look = { theme: p.theme };
    if (p.position) look.position = p.position;
    if (p.scale != null) look.scale = p.scale;
    if (p.opacity != null) look.opacity = p.opacity;
    if (typeof p.autoHide === 'boolean') look.autoHide = p.autoHide;
    saveSettings(look);
    out.preset = { ok: true, id: 'look:' + p.theme, theme: p.theme };
  } else {
    const preset = p.preset ? PRESETS.find((x) => x.id === p.preset) : null;
    if (preset) {
      saveSettings({ theme: preset.theme, position: preset.position, scale: preset.scale, opacity: preset.opacity, autoHide: preset.autoHide });
      out.preset = { ok: true, id: preset.id, theme: preset.theme };
    }
  }
  if (typeof p.log === 'boolean') {
    if (p.log && !log) startLog();
    else if (!p.log && log) stopLog();
    out.log = { ok: true, on: !!log };
  }
  send('settings', settings());
  return out;
}
// ---- profiles ----
async function applyProfile(id, { hardware = true, confirmed = false, chrome = true } = {}) {
  if (log) sessions.appendEvent(path.dirname(logFile), logFile, 'profile', String(id || ''));
  const p = profiles.load(dir()).find((x) => x.id === id); if (!p) return { ok: false, error: 'Profile not found.' };
  const caps = await engine.capabilities();
  // A profile's GPU figure is a percentage of the card's default, so it is clamped rather than refused: a 60% profile
  // on a card whose minimum is 65% applies that minimum, which is what the profile means on that card. The direct
  // wattage field is different and is refused out of range instead (see gpu-power): a typed number that silently
  // became another number tells the person their setting took effect when it did not.
  const wanted = caps.powerLimit && caps.powerLimit.defaultW != null
    ? Math.round(caps.powerLimit.defaultW * p.gpuPowerPct / 100)
    : null;
  const clamped = wanted == null ? null
    : Math.min(Math.max(wanted, caps.powerLimit.minW != null ? caps.powerLimit.minW : wanted),
      caps.powerLimit.maxW != null ? caps.powerLimit.maxW : wanted);
  const out = {};
  if (!hardware) {
    // The overlay half of a profile is not a hardware change and needs no agreement.
    out.plan = { ok: true, skipped: true };
    out.gpu = { ok: true, skipped: true };
    if (p.overlay) out.overlay = setOverlay(true);
    const extra = chrome ? applyProfileOverlay(p) : { preset: { ok: true, skipped: true }, log: { ok: true, skipped: true } };
    out.preset = extra.preset; out.log = extra.log;
    return { ok: true, results: out, hardware: false };
  }
  if (!confirmed && !(await confirmHardwareChanges(`The ${p.name} profile`))) return { ok: false, cancelled: true, error: 'Cancelled.' };
  out.plan = await engine.setPowerPlan(p.powerPlan);
  // A profile may name the limit in watts, which is exact, or as a percentage of the card's default, which is what a
  // profile that travels between machines needs. Watts win when both are present, and they are refused out of range
  // rather than clamped: a typed number that silently became another number claims a setting the card did not take.
  let watts = clamped;
  if (p.powerLimitW != null && caps.powerLimit) {
    const v = hwv.validatePowerLimit(p.powerLimitW, caps.powerLimit);
    if (v.ok) watts = v.value; else out.gpu = { ok: false, error: v.error };
  }
  if (!out.gpu) {
    out.gpu = watts == null
      ? { ok: false, error: 'No NVIDIA power control on this PC.' }
      : await helper.setPowerLimit(watts);
  }
  // The clock lock is part of the profile too. Its answer carries lockReadback:false, because nvidia-smi cannot be asked
  // what the lock is - only what the card is running at - and that sentence travels with the profile's result.
  if (p.clockLock) out.clockLock = await helper.setClockLock({ range: [p.clockLock.min, p.clockLock.max] });
  if (p.overlay) out.overlay = setOverlay(true);
  const extra = chrome ? applyProfileOverlay(p) : { preset: { ok: true, skipped: true }, log: { ok: true, skipped: true } };
  out.preset = extra.preset; out.log = extra.log;
  return { ok: true, results: out };
}
async function applyPreset(id) {
  const p = PRESETS.find((x) => x.id === id); if (!p) return { ok: false, error: 'Preset not found.' };
  saveSettings({ theme: p.theme, position: p.position, scale: p.scale, opacity: p.opacity, autoHide: p.autoHide });
  // The preset has already set the style and the logging; the profile must not set them again or the two fight.
  const pr = await applyProfile(p.profile, { chrome: false });
  if (pr.cancelled) return { ok: false, cancelled: true, error: 'Cancelled.' };
  setOverlay(true); applyOverlayLook();
  if (p.logging) startLog(); else if (log) stopLog();
  send('settings', settings());
  return { ok: true, profile: pr.results, logging: !!log };
}
// ---- main loop ----
function cycleTheme() {
  const s = settings(), i = themes.THEMES.findIndex((t) => t.id === s.theme);
  const n = saveSettings({ theme: themes.THEMES[(i + 1) % themes.THEMES.length].id }); applyOverlayLook(); send('settings', n);
}
const alertTracker = engine.createAlertTracker();
const ALERT_NAME = { cpu: 'CPU', gpu: 'GPU' };
function notify(title, body) {
  if (!Notification.isSupported()) return false;
  try { new Notification({ title, body }).show(); return true; } catch { return false; } // notification service unavailable
}
// systeminformation shells out to PowerShell/WMI on Windows; if one of those calls never returns, the loop used to wait on it
// forever and the monitor froze with no message. A sample that takes longer than this is dropped and the next one starts.
const SAMPLE_TIMEOUT_MS = 8000;
function sampleWithTimeout() {
  let t = null;
  return Promise.race([engine.sample(), new Promise((_, reject) => { t = setTimeout(() => reject(new Error('sample timed out after ' + SAMPLE_TIMEOUT_MS + ' ms')), SAMPLE_TIMEOUT_MS); })])
    .finally(() => clearTimeout(t));
}
function fireAlert(a) {
  send('alert', a);
  if (log) sessions.appendEvent(path.dirname(logFile), logFile, 'alert', `${ALERT_NAME[a.key]} ${Math.round(a.tempC)}C limit ${a.limit}C`);
  notify(`REDLINE: ${ALERT_NAME[a.key]} is hot`, `${ALERT_NAME[a.key]} reached ${Math.round(a.tempC)}°C (limit ${a.limit}°C).`);
}
function startLoop() {
  const tick = async () => {
    try {
      const s = await sampleWithTimeout(); s.fps = lastFps;
      const st = settings();
      for (const a of alertTracker.check(st.alerts, s)) fireAlert(a);
      s.hot = alertTracker.hot();
      send('sample', s);
      if (overlay && !overlay.isDestroyed()) {
        overlay.webContents.send('sample', s);
        if (st.autoHide && (pm || demo) && !moveMode) {
          const idle = !lastFps;
          if (idle && overlay.isVisible()) overlay.hide(); else if (!idle && !overlay.isVisible()) overlay.showInactive();
        } else if (!overlay.isVisible()) overlay.showInactive();
      }
      if (log) { const line = log.push(s); fs.appendFile(logFile, line + '\n', () => {}); }
      const game = lastFps ? lastFps.app : null;
      if (game !== curGame) {
        curGame = game; send('game', game);
        const pid = game && hasOwn(st.autoProfiles, game) ? st.autoProfiles[game] : null;
        // A game starting is not the person agreeing to a power-plan or GPU change, so this path applies the
        // profile's overlay and nothing else. The README has said that since 0.7.2; the code said otherwise.
        if (pid) { const r = await applyProfile(pid, { hardware: false }); send('auto-profile', { game, profile: pid, ok: r.ok }); }
      }
    } catch (e) { /* skip tick */ }
    timer = setTimeout(tick, 1000);
  };
  tick();
}
function startDemo() {
  // Synthetic frames for screenshots only (OVERDRIVE_DEMO=1). Never used in a normal run.
  const tr = engine.createFpsTracker(); demo = true;
  setInterval(() => { const now = Date.now(); for (let i = 0; i < 70; i++) { const spike = Math.random() < 0.03; tr.push('DemoGame.exe', spike ? 18 + Math.random() * 14 : 6.5 + Math.random() * 2.5, now - (70 - i) * 7); } lastFps = tr.read(now); lastFpsAt = now; }, 500);
}
if (gotLock) app.whenReady().then(() => {
  trace('ready');
  // The updater starts here, once, after the window is up: it asks the feed, verifies the sha256 the row
  // publishes and hands the file over with the shared shape. It never throws into the app - every failure
  // is a line in update.log, which is the file a self-update proof reads.
  try { require('./updater').start(); } catch (e) { trace('updater-not-started ' + (e && e.message)); }
  // No page in this app may ask for a device, with one exception: the recording page, while a recording is running,
  // for the screen. That check lives in capturewin.allowPermission and refuses everything else, including the app's
  // own window and any page that replaced it.
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb, details) => cb(cap.allowPermission(wc, perm, details)));
  session.defaultSession.setPermissionCheckHandler((wc, perm, details) => cap.allowPermission(wc, perm, details));
  // Only the main window may call the backend (the overlay window never needs to).
  // Every privileged channel passes through here, and the sender must be the app's own top-level document: the same
  // webContents is not enough on its own, because a subframe or a document that replaced ours shares it.
  const handle = (ch, fn) => ipcMain.handle(ch, (e, ...a) => {
    if (!win || win.isDestroyed() || !isTrustedMainFrame(e, win.webContents.getURL(), win.webContents)) throw new Error('Blocked: untrusted sender');
    return fn(e, ...a);
  });
  // Games library: saved list of .exe paths, launched detached. Absolute .exe paths only.
  const gfile = () => path.join(dir(), 'games.json');
  const gload = () => { try { const a = JSON.parse(fs.readFileSync(gfile(), 'utf8')); return Array.isArray(a) ? a : []; } catch { return []; } };
  const gsave = (a) => fs.writeFileSync(gfile(), JSON.stringify(a, null, 1));
  const okExe = (p) => typeof p === 'string' && path.isAbsolute(p) && path.extname(p).toLowerCase() === '.exe' && fs.existsSync(p);
  handle('win-min', () => { if (win && !win.isDestroyed()) win.minimize(); });
  handle('win-max', () => { if (!win || win.isDestroyed()) return; if (win.isMaximized()) win.unmaximize(); else win.maximize(); });
  handle('win-close', () => { if (win && !win.isDestroyed()) win.close(); });
  handle('ui-fit', () => { fitToContent(true); return true; });
  handle('perms', () => PERMS.map(([key, label, url, kind]) => ({ key, label, state: permState(kind, key), canOpen: !!url && process.platform === 'win32' })));
  handle('perm-open', (_e, key) => { const r = PERMS.find((x) => x[0] === key); if (!r || !r[2] || process.platform !== 'win32') return false; shell.openExternal(r[2]); return true; });
  handle('games', () => gload());
  handle('game-add', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Add a game', properties: ['openFile'], filters: [{ name: 'Programs', extensions: ['exe'] }] });
    if (r.canceled || !r.filePaths[0]) return { ok: false };
    const p = r.filePaths[0]; if (!okExe(p)) return { ok: false, error: 'Pick an .exe file' };
    const a = gload(); if (!a.some((x) => x.path === p)) { a.push({ name: path.basename(p, path.extname(p)), path: p }); gsave(a); } return { ok: true };
  });
  handle('game-remove', (_e, p) => { gsave(gload().filter((x) => x.path !== p)); return true; });
  handle('game-launch', (_e, p) => {
    if (!gload().some((x) => x.path === p) || !okExe(p)) return { ok: false, error: 'Not in your library or file is missing' };
    // The trace session goes up before the game does. The game's own profile decides whether that is wanted: a profile
    // with the overlay on needs the reading, and a game whose anti-cheat would refuse a session started afterwards only
    // gets an honest number this way. A failure here never stops the launch.
    const st0 = settings();
    const pid0 = st0.autoProfiles && st0.autoProfiles[path.basename(p)];
    const prof0 = pid0 ? profiles.load(dir()).find((x) => x.id === pid0) : null;
    pendingGame = path.basename(p); pendingGameAt = Date.now();
    let traced = !!pm;
    if ((prof0 && prof0.overlay) || overlay) { try { traced = ensurePresentMon().ok; } catch { traced = false; } }
    try { const c = require('child_process').spawn(p, [], { detached: true, stdio: 'ignore', cwd: path.dirname(p) }); c.on('error', () => {}); c.unref(); return { ok: true, trace: traced }; }
    catch (e) { return { ok: false, error: String(e.message || e) }; }
  });
  handle('info', () => engine.staticInfo());
  handle('caps', () => engine.capabilities());
  let benching = false;
  handle('bench', async () => {
    if (benching) return { error: 'A benchmark is already running.' };
    benching = true;
    try {
      const r = await engine.benchmark((step) => send('bench-step', step));
      fs.mkdirSync(dir(), { recursive: true }); fs.writeFileSync(path.join(dir(), 'last-benchmark.json'), JSON.stringify(r, null, 2));
      return r;
    } catch (e) { return { error: String((e && e.message) || e) }; } finally { benching = false; }
  });
  handle('profiles', () => profiles.load(dir()));
  handle('profile-save', (_e, p) => profiles.upsert(dir(), p));
  handle('profile-apply', (_e, id) => applyProfile(id));
  // Privileged controls go through the helper, never through this process: the app is asInvoker and stays that way.
  // The helper answers with a named state when it cannot, so the UI can say which piece is missing.
  handle('helper-state', () => helper.status());
  handle('gpu-power', async (_e, w) => {
    const c = await engine.capabilities();
    const v = hwv.validatePowerLimit(w, c.powerLimit);
    if (!v.ok) return { ok: false, error: v.error };
    if (!(await confirmHardwareChanges(`The ${v.value} W power limit`))) return { ok: false, cancelled: true, error: 'Cancelled.' };
    return helper.setPowerLimit(v.value);
  });
  handle('gpu-reset', async () => {
    const c = await engine.capabilities();
    if (!(await confirmHardwareChanges('The GPU reset'))) return { ok: false, cancelled: true, error: 'Cancelled.' };
    return helper.resetGpu(c.powerLimit ? c.powerLimit.defaultW : null);
  });
  handle('gpu-lock', async (_e, a, b) => {
    const v = hwv.validateClockRange(a, b);
    if (!v.ok) return { ok: false, error: v.error };
    if (!(await confirmHardwareChanges(`The ${v.min}-${v.max} MHz clock lock`))) return { ok: false, cancelled: true, error: 'Cancelled.' };
    return helper.setClockLock([v.min, v.max]);
  });

  // The frame limiter is NVIDIA's own, switched through the driver by a separate program. Nothing here runs on its
  // own: no timer, no start-up call, no polling. Every path below happens because somebody pressed a button, and the
  // answer is always what the driver says, never what we hoped it would say.
  const fpscapPath = () => {
    const name = 'redline-fpscap.exe';
    const tries = [
      path.join(process.resourcesPath || '', 'native', name),
      path.join(__dirname, '..', 'native', 'fpscap', name)
    ];
    return tries.find((p) => { try { return fs.existsSync(p); } catch { return false; } }) || null;
  };
  const fpscap = (args) => new Promise((resolve) => {
    const exe = fpscapPath();
    if (!exe) return resolve({ ok: false, state: 'missing', reason: 'the frame limiter program is not in this install' });
    require('child_process').execFile(exe, args, { timeout: 20000, windowsHide: true }, (err, stdout) => {
      let data = null;
      const text = String(stdout || '').trim();
      try { data = JSON.parse(text.split(/\r?\n/).pop()); } catch { data = null; }
      if (!data || typeof data !== 'object') {
        return resolve({ ok: false, state: 'bad-answer', reason: err ? String(err.message || err) : 'the program printed nothing readable' });
      }
      resolve(data);
    });
  });
  // Set only by a test in which the driver read back the value it was given. Until then there is no control at all:
  // a slider that is not backed by a driver that holds the value is worse than a named gap.
  let frameCapHeld = null;
  const readFps = () => (lastFps && typeof lastFps.fps === 'number' ? { fps: Math.round(lastFps.fps), app: lastFps.app || null } : null);
  handle('fpscap-test', async () => {
    const probe = await fpscap(['probe']);
    if (!probe.ok) {
      frameCapHeld = null;
      return { ok: false, verdict: 'no-driver', stage: 'probe', reason: probe.reason || 'the driver did not answer' };
    }
    const capBefore = probe.limiter && probe.limiter.enabled ? probe.limiter.cap : null;
    const before = readFps();
    // The value under test sits below the frame rate being read, so a cap that actually bites would show in the second
    // reading. With no game running there is no frame rate to compare against, and the test says that rather than
    // inventing a number for it.
    const want = before && before.fps ? Math.max(20, Math.min(1000, Math.round(before.fps / 2))) : 60;
    let set = null, afterCap = null, after = null, restore = null, restoreCap = null;
    try {
      set = await fpscap(['set', String(want)]);
      if (!set.ok) {
        frameCapHeld = null;
        return { ok: false, verdict: 'refused', stage: 'set', reason: set.reason, requested: want, capBefore, probe };
      }
      afterCap = await fpscap(['get']);
      await new Promise((r) => setTimeout(r, 1600));
      after = readFps();
    } finally {
      // Put the driver back exactly as it was found, whatever happened above. A test that leaves a cap behind is a
      // change to the user's machine that they did not ask for.
      restore = capBefore != null ? await fpscap(['set', String(capBefore)]) : await fpscap(['clear']);
      restoreCap = await fpscap(['get']);
    }
    const held = !!(afterCap && afterCap.ok && afterCap.limiter && afterCap.limiter.cap === want);
    frameCapHeld = held ? want : null;
    const restored = !!(restoreCap && restoreCap.ok &&
      (capBefore != null ? restoreCap.limiter && restoreCap.limiter.enabled && restoreCap.limiter.cap === capBefore
        : !(restoreCap.limiter && restoreCap.limiter.enabled)));
    return {
      ok: held,
      verdict: held ? 'held' : 'not-held',
      requested: want,
      capBefore,
      capAfter: afterCap && afterCap.limiter ? (afterCap.limiter.enabled ? afterCap.limiter.cap : null) : null,
      fpsBefore: before,
      fpsAfter: after,
      restored,
      restoreReadback: restoreCap && restoreCap.limiter ? (restoreCap.limiter.enabled ? restoreCap.limiter.cap : null) : null,
      restoreReason: restore && !restore.ok ? restore.reason : null
    };
  });
  handle('fpscap-set', async (_e, fps) => {
    if (frameCapHeld == null) return { ok: false, verdict: 'not-verified', reason: 'run the limiter test first' };
    const v = Number(fps);
    if (!Number.isFinite(v) || v < 20 || v > 1000) return { ok: false, reason: 'the cap has to be between 20 and 1000 fps' };
    return fpscap(['set', String(Math.round(v))]);
  });
  handle('fpscap-clear', async () => {
    if (frameCapHeld == null) return { ok: false, verdict: 'not-verified', reason: 'run the limiter test first' };
    return fpscap(['clear']);
  });
  // The per-game limiter. The game is whichever process PresentMon last reported frames from; its id is read from
  // the process list by name, because that is the only handle REDLINE has on a running game. Nothing is injected
  // until the person presses the button, and the answer is always the DLL's own report from inside the game.
  const gamePid = async (app) => {
    if (!app) return null;
    try {
      const list = await require('systeminformation').processes();
      const hit = (list.list || []).filter((x) => x && x.name && String(x.name).toLowerCase() === String(app).toLowerCase());
      if (!hit.length) return null;
      hit.sort((a, b) => (b.pcpu || 0) - (a.pcpu || 0));
      return { pid: hit[0].pid, app };
    } catch { return null; }
  };
  const gameNow = () => (lastFps && lastFps.app ? { app: lastFps.app, fps: Math.round(lastFps.fps) } : null);
  handle('fpscap-game', async () => {
    const g = gameNow();
    if (!g) return { ok: false, reason: 'no game is running, so there is nothing to cap' };
    const p = await gamePid(g.app);
    if (!p) return { ok: false, app: g.app, reason: 'the game is running but its process id could not be read, so it cannot be capped' };
    return { ok: true, app: p.app, pid: p.pid, fps: g.fps };
  });
  handle('fpscap-attach', async (_e, a) => {
    const pid = Number(a && a.pid), fps = Number(a && a.fps);
    if (!Number.isFinite(pid) || pid <= 0) return { ok: false, reason: 'no game was chosen' };
    if (!Number.isFinite(fps) || fps < 20 || fps > 1000) return { ok: false, reason: 'the cap has to be between 20 and 1000 fps' };
    return fpscap(['attach', '--pid', String(Math.round(pid)), '--fps', String(Math.round(fps))]);
  });
  handle('fpscap-game-status', async (_e, pid) => fpscap(['status', '--pid', String(Math.round(Number(pid) || 0))]));
  handle('fpscap-game-detach', async (_e, pid) => fpscap(['detach', '--pid', String(Math.round(Number(pid) || 0))]));

  // The dialog's words arrive from the window, which is the only place the translations live.
  handle('hw-labels', (_e, l) => {
    if (!l || typeof l !== 'object') return hwLabels;
    const pick = (v, d) => (typeof v === 'string' && v.trim() && v.length < 300 ? v : d);
    hwLabels = { title: pick(l.title, hwLabels.title), apply: pick(l.apply, hwLabels.apply), cancel: pick(l.cancel, hwLabels.cancel), message: pick(l.message, hwLabels.message), detail: pick(l.detail, hwLabels.detail) };
    return hwLabels;
  });
  handle('overlay', (_e, on) => setOverlay(on));
  handle('themes', () => ({ themes: themes.THEMES, positions: themes.POSITIONS, settings: settings(), presets: PRESETS }));
  handle('overlay-set', (_e, p) => { const s = saveSettings(p); applyOverlayLook(); return s; });
  handle('preset', (_e, id) => applyPreset(id));
  handle('move', (_e, on) => setMoveMode(on));
  handle('log-start', () => startLog());
  // The runs on disk, the series of one run, and the folder they live in. Read-only: the screen shows what was
  // recorded and nothing is inferred.
  handle('sessions', () => ({ dir: path.join(app.getPath('documents'), 'REDLINE'), runs: sessions.listRuns(path.join(app.getPath('documents'), 'REDLINE')) }));
  handle('session', (_e, file) => sessions.series(path.join(app.getPath('documents'), 'REDLINE'), String(file || '')));
  handle('log-stop', () => stopLog());
  handle('log-open', () => shell.openPath(path.join(app.getPath('documents'), 'REDLINE')));
  // Capture: a screenshot, a recording, the folder they go in, and the one question the card asks on open.
  const capExists = (d) => { try { return fs.existsSync(d); } catch (e) { return false; } };
  handle('capture-dir', () => ({ dir: cap.dirOf(), exists: capExists(cap.dirOf()) }));
  // Real figures for the Settings screen: what the session logs and the captures take on
  // disk. Measured by walking the two folders - a folder that is missing reports zero
  // files and zero bytes rather than an estimate.
  handle('storage', () => {
    const use = (dir) => {
      let files = 0, bytes = 0;
      const walk = (d, depth) => {
        if (depth > 4) return;
        let list = [];
        try { list = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { return; }
        for (const ent of list) {
          const q = path.join(d, ent.name);
          if (ent.isDirectory()) { walk(q, depth + 1); continue; }
          try { const st = fs.statSync(q); files += 1; bytes += st.size; } catch (e) {}
        }
      };
      walk(dir, 0);
      return { dir, files, bytes };
    };
    return { logs: use(path.join(app.getPath('documents'), 'REDLINE')), captures: use(cap.dirOf()) };
  });
  handle('capture-pick', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Where screenshots and clips go', properties: ['openDirectory', 'createDirectory'] });
    if (r.canceled || !r.filePaths[0]) return { ok: false, dir: cap.dirOf() };
    saveSettings({ captureDir: r.filePaths[0] });
    send('settings', settings());
    return { ok: true, dir: r.filePaths[0] };
  });
  handle('capture-open', async () => {
    const d = cap.dirOf();
    try { fs.mkdirSync(d, { recursive: true }); } catch (e) { /* the open below says what is wrong */ }
    const err = await shell.openPath(d);
    return err ? { ok: false, error: err, dir: d } : { ok: true, dir: d };
  });
  handle('capture-shot', () => cap.shot());
  handle('capture-start', async (_e, opts) => {
    const r = await cap.start(opts);
    if (r.ok) send('capture-state', { recording: true, startedAt: r.startedAt, dir: r.dir });
    return r;
  });
  handle('capture-stop', () => cap.stop());
  handle('capture-state', () => cap.state());
  // The recording page's own messages. Only that page passes this check, so a page that is not recording cannot write
  // a file or claim a recording.
  const fromRecorder = (e) => cap.allowPermission(e.sender, 'media');
  ipcMain.on('cap-begin', (e, info) => { if (fromRecorder(e)) cap.onBegin(e, info); });
  ipcMain.on('cap-chunk', (e, data) => { if (fromRecorder(e)) cap.onChunk(e, data); });
  ipcMain.on('cap-error', (e, msg) => { if (fromRecorder(e)) cap.onError(e, msg); });
  ipcMain.on('cap-final', (e) => { if (fromRecorder(e)) cap.onFinal(); });
  handle('assign', (_e, game, pid) => {
    if (typeof game !== 'string' || !game || game.length > 260) return settings();
    const m = Object.assign({}, settings().autoProfiles);
    if (pid && profiles.load(dir()).some((p) => p.id === pid)) Object.defineProperty(m, game, { value: pid, enumerable: true, writable: true, configurable: true }); else delete m[game];
    return saveSettings({ autoProfiles: m });
  });
  handle('alert-test', () => notify(odT('REDLINE: test alert'), odT('Temperature alerts are working.')));
  // The window translates its own UI; the tray menu takes its labels from there so it speaks the same language.
  handle('tray-labels', (_e, l) => {
    if (l && typeof l === 'object') {
      const pick = (v, d) => (typeof v === 'string' && v.trim() ? v : d);
      trayLabels = { show: pick(l.show, trayLabels.show), start: pick(l.start, trayLabels.start), quit: pick(l.quit, trayLabels.quit) };
      buildTray();
    }
    return true;
  });
  // The language the window is in, for the strings this process raises itself. Same reason the tray labels come from
  // the window: one place decides the language, and it is the place that holds the person's choice.
  handle('ui-lang', (_e, c) => i18n.setLang(c));
  createWindow();
  buildTray();
  if (process.env.REDLINE_TRAY_TEST === '1') setTimeout(() => {   // test harness only, never set in a normal run
    try {
      const f = path.join(app.getPath('appData'), 'autostart', 'redline.desktop');
      setLogin(true); trace('tray-test autostart-file: ' + fs.existsSync(f));
      setLogin(false); trace('tray-test autostart-file-after-off: ' + fs.existsSync(f));
      if (win) win.hide();
      showFromTray(); trace('tray-test window-back: ' + !!(win && win.isVisible()));
    } catch (e) { trace('tray-test failed ' + ((e && e.message) || e)); }
  }, 6000);
  if (START_HIDDEN) trace('login-start: staying in the tray');
  else {
    // One screen: the app itself. There is no launch film and no second window to get through first - the window is
    // shown as soon as its first frame is painted, over the same charcoal background, so opening the app is one
    // appearance and not a sequence. The user asked for this at 02:33: exactly one screen before the app.
    winWanted = true;
    if (winPainted) showWin();
    // Only as a last resort, and deliberately late. At 2.5 s this fired before a slow page's first paint and put a
    // dark window on screen, which is the fault the whole opening screen exists to avoid: 0.8.21's own start sequence
    // shows the window at 2.56 s and the page painting at 3.5 s. A person who waits sees nothing, which is not the same
    // as seeing a black app.
    else setTimeout(showWin, 10000);
  }
  if (process.env.REDLINE_DEMO === '1' || process.env.OVERDRIVE_DEMO === '1') startDemo();
  startLoop();
  const reg = (k, f) => { try { globalShortcut.register(k, f); } catch (e) { /* key taken by another app */ } };
  reg('CommandOrControl+Shift+F', () => setOverlay(!overlay));
  reg('CommandOrControl+Shift+L', () => (log ? stopLog() : startLog()));
  reg('CommandOrControl+Shift+T', cycleTheme);
  reg('CommandOrControl+Shift+M', () => setMoveMode(!moveMode));
  // The reveal key, for the two directions that keep something back (ONE NUMBER's other readings, QUIET's card).
  // A global shortcut has no key-up, so the key's own auto-repeat is what "held" means here: every repeat refreshes
  // a 420 ms window and the readings go when the repeats stop. Nothing is left on screen after the key is released.
  let revealTimer = null;
  reg('CommandOrControl+Shift+O', () => {
    if (!overlay || overlay.isDestroyed()) return;
    overlay.webContents.send('reveal', true);
    clearTimeout(revealTimer);
    revealTimer = setTimeout(() => { if (overlay && !overlay.isDestroyed()) overlay.webContents.send('reveal', false); }, 420);
  });
  // A screenshot and a recording, from anywhere. The recording key starts one and stops it, so the same press gets him
  // out of it.
  reg('CommandOrControl+Shift+S', () => { cap.shot().then((r) => send('capture-state', Object.assign({ recording: cap.state().recording }, r))).catch(() => {}); });
  reg('CommandOrControl+Shift+R', () => {
    if (cap.state().recording) cap.stop();
    else cap.start({}).then((r) => { if (r.ok) send('capture-state', { recording: true, startedAt: r.startedAt, dir: r.dir }); else send('capture-state', Object.assign({ recording: false }, r)); }).catch(() => {});
  });
});
app.on('before-quit', () => { quitting = true; });
// app.quit() (the tray's Quit) closes the windows and goes straight to will-quit: window-all-closed is NOT emitted, so the
// cleanup that only lived there never ran and PresentMon was left behind as an orphan process. Both paths share it now.
function shutdown() {
  clearTimeout(timer); timer = null;
  if (pm) { try { pm.stop(); } catch { /* already gone */ } pm = null; }
  stopLog(); engine.stopMonitors(); try { cap.stop(); } catch (e) { /* nothing was recording */ } globalShortcut.unregisterAll();
}
app.on('window-all-closed', () => {
  if (tray && !quitting) { trace('window-all-closed: tray keeps the app alive'); return; }
  shutdown(); app.quit();
});
app.on('will-quit', shutdown);

