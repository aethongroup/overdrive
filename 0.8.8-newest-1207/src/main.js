'use strict';
const { app, BrowserWindow, ipcMain, Menu, Tray, nativeImage, globalShortcut, screen, shell, dialog, clipboard } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const engine = require('./engine');
const helper = require('./helperClient');
const profiles = require('./profiles');
const themes = require('./themes');
const { PRESETS } = require('./presets');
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
    if (kind === 'admin') return 'unknown'; // Windows: answered by the helper's own status in the 'perms' handler (the app itself is never elevated)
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
    fs.appendFileSync(f, `${new Date().toISOString()} ${stage} ${app.isPackaged ? 'packaged' : 'dev'}\n`);
  } catch { /* a read-only profile must never stop the app from starting */ }
}
const DEF = { theme: 'overdrive', position: 'top-left', custom: null, display: 'primary', scale: 1, opacity: 1, autoHide: false, autoProfiles: {}, alerts: engine.ALERT_DEFAULTS };
const sfile = () => path.join(dir(), 'settings.json');
// Settings are read from disk once and cached (the main loop asks for them every second).
let settingsCache = null;
function cleanSettings(s) {
  s.theme = themes.get(s.theme).id; if (s.position !== 'custom' && !themes.POSITIONS.includes(s.position)) s.position = DEF.position;
  s.scale = Math.min(2, Math.max(0.6, Number(s.scale) || 1)); s.opacity = Math.min(1, Math.max(0.3, Number(s.opacity) || 1));
  s.alerts = engine.sanitizeAlerts(s.alerts);
  // A hand-edited or half-written settings file must not be able to hand NaN to the window code.
  const c = s.custom;
  s.custom = c && typeof c === 'object' && Number.isFinite(c.x) && Number.isFinite(c.y) ? { x: Math.round(c.x), y: Math.round(c.y) } : null;
  if (s.position === 'custom' && !s.custom) s.position = DEF.position;
  s.autoHide = !!s.autoHide;
  s.display = s.display === null || s.display === undefined || s.display === 'primary' || !/^\d{1,12}$/.test(String(s.display)) ? 'primary' : String(s.display);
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

// The UI is local files only: no new windows, no navigation away, no browser permission prompts.
function harden(w) {
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  w.webContents.on('will-navigate', (e) => e.preventDefault());
}

// ---- Launch film: first open on this device only. The flag lives in the profile (launch.json), not in the build,
// so an app update never shows it again. No film file = no launch screen, the app opens straight away. ----
const lfile = () => path.join(dir(), 'launch.json');
function launchSeen() { try { return JSON.parse(fs.readFileSync(lfile(), 'utf8')).seen === true; } catch { return false; } }
function markLaunchSeen() { try { fs.mkdirSync(dir(), { recursive: true }); fs.writeFileSync(lfile(), JSON.stringify({ seen: true, at: new Date().toISOString() })); } catch { /* read-only profile: it shows again next time, never blocks */ } }
function launchMedia() {
  let wide = 1280;
  try { const d = screen.getPrimaryDisplay(); wide = ((d && (d.size || d.workArea)) || { width: 1280 }).width; } catch { /* headless */ }
  const name = wide < 512 ? 'launch-360.mp4' : 'launch-512.mp4'; // phone width gets 360, anything wider the 512 file
  const f = path.join(__dirname, 'media', name);
  try { return fs.statSync(f).isFile() ? f : null; } catch { return null; }
}
let launchWin = null;
function showLaunch(onDone) {
  const media = launchMedia();
  // The film is decoration and must never decide whether the app is usable. If it cannot render (software
  // rendering, a broken codec, a slow machine), it gets out of the way instead of holding the window closed.
  const forced = process.env.REDLINE_FILM_FAIL === '1';
  trace('launch-film ' + (forced ? 'forced-fail' : !media ? 'no-media' : launchSeen() ? 'already-seen' : 'playing'));
  if (forced || !media || launchSeen()) { onDone(); return; }
  let finished = false;
  let paintStop = null, hardStop = null;
  const finishLaunch = () => {
    if (finished) return; finished = true;
    clearTimeout(hardStop); clearTimeout(paintStop); ipcMain.removeListener('launch-done', finishLaunch);
    if (launchWin && !launchWin.isDestroyed()) { try { launchWin.destroy(); } catch { /* already gone */ } }
    launchWin = null; markLaunchSeen(); onDone();
  };
  // cover the whole screen: fullscreen where the platform honours it, the display's own bounds everywhere else
  let bounds = { x: 0, y: 0, width: 1280, height: 800 };
  try { const d = screen.getPrimaryDisplay(); bounds = Object.assign(bounds, d.bounds || { width: d.size.width, height: d.size.height }); } catch { /* headless */ }
  launchWin = new BrowserWindow({ fullscreen: true, frame: false, resizable: false, movable: false, minimizable: false, maximizable: false,
    show: false, skipTaskbar: true, backgroundColor: '#0E0E10', ...bounds,
    webPreferences: { preload: path.join(__dirname, 'launch-preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true } });
  harden(launchWin);
  const mediaName = path.basename(media);
  const stillName = mediaName.replace(/^launch-(\d+)\.mp4$/, 'launch-still-$1.png');
  launchWin.loadFile(path.join(__dirname, 'ui', 'launch.html'), { query: { src: '../media/' + mediaName, still: '../media/' + stillName } });
  launchWin.once('ready-to-show', () => {
    if (!launchWin || launchWin.isDestroyed()) return;
    clearTimeout(paintStop);
    markPainted();
    launchWin.setBounds(bounds); // some Linux setups ignore fullscreen; the bounds still cover the screen
    launchWin.show();
  });
  launchWin.on('closed', () => { launchWin = null; if (!finished) { finished = true; clearTimeout(hardStop); markLaunchSeen(); onDone(); } });
  ipcMain.on('launch-done', finishLaunch);
  // Two ceilings, both short: if the film has not put a frame on screen in 1.5 s it never will on this machine,
  // and 3 s is the absolute limit before the app opens regardless of what the film is doing.
  paintStop = setTimeout(() => {
    if (finished) return;
    trace('launch-film never painted, skipping it');
    finishLaunch();
  }, 1500);
  hardStop = setTimeout(finishLaunch, 3000);
}
// The window is shown only once the page has painted its first frame (ready-to-show), never before.
// A window mapped earlier shows the platform's blank window background first, which reads as a white flash on open.
let winPainted = false, winWanted = false;
function showWin() { if (win && !win.isDestroyed() && !win.isVisible()) { win.show(); trace('window-shown'); } }
function createWindow() {
  winPainted = false;
  win = new BrowserWindow({ width: 1180, height: 760, minWidth: 900, minHeight: 600, show: false, backgroundColor: '#0E0E10', title: 'REDLINE', icon: require('path').join(__dirname,'../build/icon.png'), autoHideMenuBar: true, frame: false,
    webPreferences: { preload: pre, contextIsolation: true, nodeIntegration: false, sandbox: true } });
  harden(win);
  Menu.setApplicationMenu(null);
  win.once('ready-to-show', () => { winPainted = true; markPainted(); trace('window-painted wanted=' + winWanted); if (winWanted) showWin(); });
  trace('window-created');
  win.loadFile(path.join(__dirname, 'ui', 'index.html'));
  win.on('closed', () => { win = null; if (overlay) overlay.close(); });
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
    if (winPainted) showWin(); else setTimeout(showWin, 2500);
    return;
  }
  if (win.isMinimized()) win.restore();
  win.show(); win.focus();
}
function showFromTray() { openWindow(); trace('window-shown-from-tray'); }
function trayHint() {
  // Say it once: a window that vanishes into the tray otherwise reads as a crash.
  if (settings().trayHint) return;
  try { saveSettings({ trayHint: true }); notify('REDLINE is still running', 'The window is in the tray. Quit from there to stop it.'); } catch { /* notifications unavailable */ }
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
          (process.env.APPIMAGE || process.execPath) + '" --hidden\nTerminal=false\nX-GNOME-Autostart-enabled=true\n');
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
// The overlay goes where the game is: a dragged position stays on the monitor it was dragged to, and the person can
// also pick a monitor for the preset positions. Anything unreadable falls back to the primary display.
function pickDisplay(s) {
  try {
    if (s.position === 'custom' && s.custom && typeof screen.getDisplayNearestPoint === 'function') return screen.getDisplayNearestPoint({ x: s.custom.x, y: s.custom.y });
    if (s.display && s.display !== 'primary' && typeof screen.getAllDisplays === 'function') {
      const d = screen.getAllDisplays().find((x) => String(x.id) === String(s.display));
      if (d) return d;
    }
  } catch { /* fall through to the primary display */ }
  return screen.getPrimaryDisplay();
}
function listDisplays() {
  try {
    if (typeof screen.getAllDisplays !== 'function') return [];
    const main = screen.getPrimaryDisplay();
    return screen.getAllDisplays().map((d, i) => ({ id: String(d.id), primary: !!main && d.id === main.id,
      label: `Display ${i + 1}${main && d.id === main.id ? ' (main)' : ''} - ${d.size ? d.size.width + 'x' + d.size.height : ''}`.replace(/ - $/, '') }));
  } catch { return []; }
}
function applyOverlayLook() {
  if (!overlay || overlay.isDestroyed()) return;
  const s = settings(), t = themes.get(s.theme);
  overlay.setBounds(themes.place(pickDisplay(s), t.size, s.position, s.scale, s.custom));
  overlay.setOpacity(s.opacity);
  overlay.webContents.send('theme', { theme: t, scale: s.scale });
}
function toggleOverlay(on) {
  if (!on) { if (overlay) { overlay.close(); overlay = null; } moveMode = false; return false; }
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
function setOverlay(on) {
  const r = toggleOverlay(on);
  if (r && !pm && !demo) {
    const h = engine.startPresentMon(
      (f) => { if (f) { lastFps = f; lastFpsAt = Date.now(); } else if (Date.now() - lastFpsAt > 3000) lastFps = null; },
      (why) => { pm = null; lastFps = null; pmError = why; send('overlay-state', { on: !!overlay, perGameFps: false, error: why }); }); // PresentMon died: stop claiming per-game FPS
    if (h.ok) { pm = h; pmError = null; } else pmError = h.error;
  }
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
  const n = log.count(), f = logFile, summary = n > 0 ? log.summary() : null;
  if (n === 0) { try { fs.unlinkSync(f); } catch { /* nothing to remove */ } }
  log = null; logFile = null;
  const out = { on: false, file: n > 0 ? f : null, rows: n, summary };
  send('log-state', out); return out;
}
// ---- profiles ----
async function applyProfile(id) {
  const p = profiles.load(dir()).find((x) => x.id === id); if (!p) return { ok: false, error: 'Profile not found.' };
  const out = { plan: await engine.setPowerPlan(p.powerPlan) };
  const caps = await engine.capabilities();
  // clamp: a 60% profile on a card whose minimum is 65% still applies the minimum
  const wanted = caps.powerLimit && caps.powerLimit.defaultW != null
    ? Math.round(caps.powerLimit.defaultW * p.gpuPowerPct / 100)
    : null;
  const clamped = wanted == null ? null
    : Math.min(Math.max(wanted, caps.powerLimit.minW != null ? caps.powerLimit.minW : wanted),
      caps.powerLimit.maxW != null ? caps.powerLimit.maxW : wanted);
  out.gpu = clamped == null
    ? { ok: false, error: 'No NVIDIA power control on this PC.' }
    : await helper.setPowerLimit(clamped);
  if (p.overlay) out.overlay = setOverlay(true);
  return { ok: true, results: out };
}
async function applyPreset(id) {
  const p = PRESETS.find((x) => x.id === id); if (!p) return { ok: false, error: 'Preset not found.' };
  saveSettings({ theme: p.theme, position: p.position, scale: p.scale, opacity: p.opacity, autoHide: p.autoHide });
  setOverlay(true); applyOverlayLook();
  const pr = await applyProfile(p.profile);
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
function fireAlert(a) {
  send('alert', a);
  notify(`REDLINE: ${ALERT_NAME[a.key]} is hot`, `${ALERT_NAME[a.key]} reached ${Math.round(a.tempC)}°C (limit ${a.limit}°C).`);
}
// systeminformation shells out to PowerShell/WMI on Windows; if one of those calls never returns, the loop used to wait on it
// forever and the monitor froze with no message. A sample that takes longer than this is dropped and the next one starts.
const SAMPLE_TIMEOUT_MS = 8000;
function sampleWithTimeout() {
  let t = null;
  return Promise.race([engine.sample(), new Promise((_, reject) => { t = setTimeout(() => reject(new Error('sample timed out after ' + SAMPLE_TIMEOUT_MS + ' ms')), SAMPLE_TIMEOUT_MS); })])
    .finally(() => clearTimeout(t));
}
let lastTickError = '';
// A text report for bug reports: what was asked most often in the repo's own CI diagnostics, gathered in one click. The person's
// user name and home folder are replaced before anything leaves this function, because the report is meant to be pasted
// into a public issue.
async function buildDiagnostics() {
  const esc = (t) => String(t).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const names = [os.homedir()];
  try { const u = os.userInfo().username; if (u && u.length >= 3) names.push(u); } catch { /* no user info on this system */ }
  const scrub = (t) => names.reduce((acc, n, i) => acc.replace(new RegExp(esc(n), 'gi'), i === 0 ? '~' : '<user>'), String(t));
  const part = async (fn) => { try { return await fn(); } catch (e) { return 'unavailable: ' + String((e && e.message) || e); } };
  const info = await part(() => engine.staticInfo());
  const caps = await part(() => engine.capabilities());
  const hp = await part(() => helper.status());
  const s = settings();
  let tail = '';
  try { tail = fs.readFileSync(path.join(app.getPath('userData'), 'startup.log'), 'utf8').trim().split(/\r?\n/).slice(-40).join('\n'); } catch { tail = '(no startup.log)'; }
  const L = [];
  L.push('REDLINE diagnostics');
  L.push(`version ${app.getVersion()} - ${app.isPackaged ? 'installed' : 'development'} - electron ${process.versions.electron || '?'} chrome ${process.versions.chrome || '?'} node ${process.versions.node}`);
  L.push(`os ${os.platform()} ${os.release()} ${os.arch()} - ${typeof info === 'object' && info ? info.os : ''}`);
  if (typeof info === 'object' && info) {
    L.push(`cpu ${info.cpu && info.cpu.brand} - ${info.cpu && info.cpu.threads} threads - ram ${info.ram && info.ram.totalGB} GB`);
    L.push('gpu ' + ((info.gpus || []).map((g) => `${g.model}${g.vramMB ? ' (' + g.vramMB + ' MB)' : ''}`).join(' | ') || 'none reported'));
  } else L.push('hardware: ' + info);
  L.push('capabilities ' + (typeof caps === 'object' ? JSON.stringify(caps) : caps));
  L.push('helper ' + (typeof hp === 'object' && hp ? [hp.state, hp.error, hp.reason].filter(Boolean).join(' - ') || (hp.ok ? 'up' : 'unknown') : hp));
  const note = helper.installNote ? helper.installNote() : '';
  if (note) L.push('installer note ' + note);
  L.push(`settings theme=${s.theme} position=${s.position} display=${s.display} scale=${s.scale} opacity=${s.opacity} autoHide=${s.autoHide} alerts=${s.alerts && s.alerts.enabled ? 'on ' + s.alerts.cpuTemp + '/' + s.alerts.gpuTemp : 'off'}`);
  L.push(`per-game fps (PresentMon) ${engine.presentMonPath() ? 'bundled' : 'missing'} - hotkeys taken: ${hotkeysTaken.join(', ') || 'none'}`);
  L.push('--- startup.log (last 40 lines) ---'); L.push(tail);
  return { ok: true, text: scrub(L.join('\n')) };
}
const hotkeysTaken = [];
function startLoop() {
  const tick = async () => {
    try {
      const s = await sampleWithTimeout(); s.fps = lastFps; lastTickError = '';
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
        if (pid) { const r = await applyProfile(pid); send('auto-profile', { game, profile: pid, ok: r.ok }); }
      }
    } catch (e) {
      // Skip this tick, but leave one line per distinct failure in startup.log so "the monitor froze" can be read from a file.
      const m = String((e && e.message) || e);
      if (m !== lastTickError) { lastTickError = m; trace('sample-failed ' + m); }
    }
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
  session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
  session.defaultSession.setPermissionCheckHandler(() => false);
  // Only the main window may call the backend (the overlay window never needs to).
  const handle = (ch, fn) => ipcMain.handle(ch, (e, ...a) => {
    if (!win || win.isDestroyed() || e.sender !== win.webContents) throw new Error('Blocked: untrusted sender');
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
  handle('perms', async () => {
    const rows = PERMS.map(([key, label, url, kind]) => ({ key, label, state: permState(kind, key), canOpen: !!url && process.platform === 'win32' }));
    // The app itself never runs elevated now, so "am I an administrator" is always no and tells nobody anything. What the
    // row stands for (GPU power limit, clock lock) works if the REDLINE helper is installed, so that is what it reports.
    const admin = rows.find((r) => r.key === 'admin');
    if (admin && process.platform === 'win32') {
      try { const st = await helper.status(); admin.state = st && (st.ok || st.state === 'helper-stopped') ? 'allowed' : 'denied'; } catch { admin.state = 'unknown'; }
    }
    return rows;
  });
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
    try { const c = require('child_process').spawn(p, [], { detached: true, stdio: 'ignore', cwd: path.dirname(p) }); c.on('error', () => {}); c.unref(); return { ok: true }; }
    catch (e) { return { ok: false, error: String(e.message || e) }; }
  });
  handle('info', () => engine.staticInfo());
  handle('caps', () => engine.capabilities());
  let benching = false;
  const bfile = () => path.join(dir(), 'benchmarks.json');
  const bload = () => { try { const a = JSON.parse(fs.readFileSync(bfile(), 'utf8')); return Array.isArray(a) ? a : []; } catch { return []; } };
  handle('bench', async () => {
    if (benching) return { error: 'A benchmark is already running.' };
    benching = true;
    try {
      const r = await engine.benchmark((step) => send('bench-step', step));
      // Compare with the previous run before this one is added, and keep the last few so the trend is visible.
      const hist = bload();
      r.delta = engine.benchDelta(hist.length ? hist[hist.length - 1] : null, r); r.runs = hist.length + 1;
      writeJsonAtomic(bfile(), engine.pushBenchHistory(hist, r));
      writeJsonAtomic(path.join(dir(), 'last-benchmark.json'), r);
      return r;
    } catch (e) { return { error: String((e && e.message) || e) }; } finally { benching = false; }
  });
  handle('bench-history', () => bload());
  handle('bench-export', () => {
    const list = bload();
    if (!list.length) return { ok: false, error: 'No benchmark has been run yet.' };
    const d = path.join(app.getPath('documents'), 'REDLINE');
    try { fs.mkdirSync(d, { recursive: true }); const f = path.join(d, 'benchmarks.csv'); fs.writeFileSync(f, engine.benchHistoryCsv(list)); return { ok: true, file: f, runs: list.length }; }
    catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
  });
  handle('diagnostics', () => buildDiagnostics());
  handle('diagnostics-copy', async () => {
    const r = await buildDiagnostics();
    if (!clipboard || typeof clipboard.writeText !== 'function') return { ok: false, error: 'The clipboard is not available.' };
    clipboard.writeText(r.text); return { ok: true, bytes: r.text.length };
  });
  handle('top-procs', (_e, n) => engine.topProcesses(n));
  handle('displays', () => listDisplays());
  handle('hotkeys-taken', () => hotkeysTaken.slice());
  handle('profiles', () => profiles.load(dir()));
  handle('profile-save', (_e, p) => profiles.upsert(dir(), p));
  handle('profile-apply', (_e, id) => applyProfile(id));
  handle('profile-delete', (_e, id) => {
    const r = profiles.remove(dir(), id);
    if (r.ok) {
      // a game assigned to a deleted profile would keep pointing at nothing
      const cur = settings().autoProfiles, keep = {}; let changed = false;
      for (const k of Object.keys(cur)) { if (cur[k] === id) { changed = true; continue; } Object.defineProperty(keep, k, { value: cur[k], enumerable: true, writable: true, configurable: true }); }
      if (changed) { saveSettings({ autoProfiles: keep }); send('settings', settings()); }
    }
    return r;
  });
  // Privileged controls go through the helper, never through this process: the app is asInvoker and stays that way.
  // The helper answers with a named state when it cannot, so the UI can say which piece is missing.
  handle('helper-state', () => helper.status());
  handle('gpu-power', (_e, w) => {
    if (!Number.isFinite(Number(w))) return { ok: false, error: 'Power limit must be a number.' };
    return helper.setPowerLimit(Number(w));
  });
  handle('gpu-reset', async () => {
    const c = await engine.capabilities();
    return helper.resetGpu(c.powerLimit ? c.powerLimit.defaultW : null);
  });
  handle('gpu-lock', (_e, a, b) => helper.setClockLock([Number(a), Number(b)]));
  handle('overlay', (_e, on) => setOverlay(on));
  handle('themes', () => ({ themes: themes.THEMES, positions: themes.POSITIONS, settings: settings(), presets: PRESETS }));
  // The page may change the look of the overlay and the alert limits, nothing else: an arbitrary key from the renderer
  // (trayHint, a future internal flag) is dropped here instead of being written into settings.json.
  const OVERLAY_KEYS = ['theme', 'position', 'custom', 'display', 'scale', 'opacity', 'autoHide', 'alerts'];
  handle('overlay-set', (_e, p) => {
    const clean = {};
    if (p && typeof p === 'object') for (const k of OVERLAY_KEYS) if (hasOwn(p, k)) clean[k] = p[k];
    // choosing a monitor while the overlay sits at a dragged spot moves it to that monitor's default corner
    if (hasOwn(clean, 'display') && !hasOwn(clean, 'position') && settings().position === 'custom') { clean.position = DEF.position; clean.custom = null; }
    const s = saveSettings(clean); applyOverlayLook(); return s;
  });
  handle('preset', (_e, id) => applyPreset(id));
  handle('move', (_e, on) => setMoveMode(on));
  handle('log-start', () => startLog());
  handle('log-stop', () => stopLog());
  handle('log-open', async () => {
    const d = path.join(app.getPath('documents'), 'REDLINE');
    try { fs.mkdirSync(d, { recursive: true }); } catch (e) { return { ok: false, error: `Cannot create ${d}: ${e.message}` }; }
    const err = await shell.openPath(d);
    return err ? { ok: false, error: String(err) } : { ok: true, folder: d };
  });
  handle('assign', (_e, game, pid) => {
    if (typeof game !== 'string' || !game || game.length > 260) return settings();
    const m = Object.assign({}, settings().autoProfiles);
    if (pid && profiles.load(dir()).some((p) => p.id === pid)) Object.defineProperty(m, game, { value: pid, enumerable: true, writable: true, configurable: true }); else delete m[game];
    return saveSettings({ autoProfiles: m });
  });
  handle('alert-test', () => notify('REDLINE: test alert', 'Temperature alerts are working.'));
  // The window translates its own UI; the tray menu takes its labels from there so it speaks the same language.
  handle('tray-labels', (_e, l) => {
    if (l && typeof l === 'object') {
      const pick = (v, d) => (typeof v === 'string' && v.trim() ? v : d);
      trayLabels = { show: pick(l.show, trayLabels.show), start: pick(l.start, trayLabels.start), quit: pick(l.quit, trayLabels.quit) };
      buildTray();
    }
    return true;
  });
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
  else showLaunch(() => {
    winWanted = true; trace('launch-done painted=' + winPainted);
    if (winPainted) showWin();
    else setTimeout(showWin, 2500); // a page that never paints must still not leave the app invisible
  });
  if (process.env.REDLINE_DEMO === '1' || process.env.OVERDRIVE_DEMO === '1') startDemo();
  startLoop();
  // register() answers false (it does not throw) when another program already owns the key, so a taken hotkey used to fail in
  // silence: the page said "Ctrl+Shift+F shows the overlay" and nothing happened. The taken ones are kept and shown.
  const reg = (k, f) => {
    let ok = false;
    try { ok = globalShortcut.register(k, f) !== false; } catch (e) { ok = false; }
    if (!ok) hotkeysTaken.push(k.replace('CommandOrControl', process.platform === 'darwin' ? 'Cmd' : 'Ctrl'));
  };
  reg('CommandOrControl+Shift+F', () => setOverlay(!overlay));
  reg('CommandOrControl+Shift+L', () => (log ? stopLog() : startLog()));
  reg('CommandOrControl+Shift+T', cycleTheme);
  reg('CommandOrControl+Shift+M', () => setMoveMode(!moveMode));
});
// app.quit() (the tray's Quit) closes the windows and goes straight to will-quit: window-all-closed is NOT emitted, so the
// cleanup that only lived there never ran and PresentMon was left behind as an orphan process. Both paths share it now.
function shutdown() {
  clearTimeout(timer); timer = null;
  if (pm) { try { pm.stop(); } catch { /* already gone */ } pm = null; }
  stopLog(); engine.stopMonitors(); globalShortcut.unregisterAll();
}
app.on('before-quit', () => { quitting = true; });
app.on('window-all-closed', () => {
  if (tray && !quitting) { trace('window-all-closed: tray keeps the app alive'); return; }
  shutdown(); app.quit();
});
app.on('will-quit', shutdown);
// macOS: clicking the Dock icon while the window is hidden in the tray must bring it back.
app.on('activate', () => { if (typeof app.isReady === 'function' && !app.isReady()) return; openWindow(); });

