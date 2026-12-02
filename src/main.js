'use strict';
const { app, BrowserWindow, ipcMain, Menu, globalShortcut, screen, shell, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const engine = require('./engine');
const profiles = require('./profiles');
const themes = require('./themes');
const { PRESETS } = require('./presets');
const { systemPreferences, Notification } = require('electron');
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
if (process.platform === 'linux') app.commandLine.appendSwitch('no-sandbox'); // AppImage cannot use the setuid sandbox
let win, overlay, pm = null, timer = null, lastFps = null, lastFpsAt = 0, curGame = null, log = null, logFile = null, moveMode = false, demo = null;
const pre = path.join(__dirname, 'preload.js');
const dir = () => app.getPath('userData');
const DEF = { theme: 'overdrive', position: 'top-left', custom: null, scale: 1, opacity: 1, autoHide: false, autoProfiles: {} };
const sfile = () => path.join(dir(), 'settings.json');
function settings() { try { return Object.assign({}, DEF, JSON.parse(fs.readFileSync(sfile(), 'utf8'))); } catch { return Object.assign({}, DEF); } }
function saveSettings(p) {
  const s = Object.assign(settings(), p);
  s.theme = themes.get(s.theme).id; if (s.position !== 'custom' && !themes.POSITIONS.includes(s.position)) s.position = DEF.position;
  s.scale = Math.min(2, Math.max(0.6, Number(s.scale) || 1)); s.opacity = Math.min(1, Math.max(0.3, Number(s.opacity) || 1));
  fs.mkdirSync(dir(), { recursive: true }); fs.writeFileSync(sfile(), JSON.stringify(s, null, 2)); return s;
}
const send = (ch, d) => { if (win && !win.isDestroyed()) win.webContents.send(ch, d); };

function createWindow() {
  win = new BrowserWindow({ width: 1180, height: 760, minWidth: 900, minHeight: 600, backgroundColor: '#0E0E10', title: 'REDLINE', icon: require('path').join(__dirname,'../build/icon.png'), autoHideMenuBar: true, frame: false,
    webPreferences: { preload: pre, contextIsolation: true, nodeIntegration: false } });
  Menu.setApplicationMenu(null);
  win.loadFile(path.join(__dirname, 'ui', 'index.html'));
  win.on('closed', () => { win = null; if (overlay) overlay.close(); });
  win.on('maximize', () => send('win-state', true));
  win.on('unmaximize', () => send('win-state', false));
}
function applyOverlayLook() {
  if (!overlay || overlay.isDestroyed()) return;
  const s = settings(), t = themes.get(s.theme);
  overlay.setBounds(themes.place(screen.getPrimaryDisplay(), t.size, s.position, s.scale, s.custom));
  overlay.setOpacity(s.opacity);
  overlay.webContents.send('theme', { theme: t, scale: 1 });
}
function toggleOverlay(on) {
  if (!on) { if (overlay) { overlay.close(); overlay = null; } moveMode = false; return false; }
  if (overlay) return true;
  overlay = new BrowserWindow({ width: 270, height: 190, frame: false, transparent: true, alwaysOnTop: true, focusable: false, skipTaskbar: true, resizable: false, hasShadow: false,
    webPreferences: { preload: pre, contextIsolation: true } });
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
function setOverlay(on) {
  const r = toggleOverlay(on);
  if (r && !pm && !demo) { const h = engine.startPresentMon((f) => { if (f) { lastFps = f; lastFpsAt = Date.now(); } else if (Date.now() - lastFpsAt > 3000) lastFps = null; }); if (h.ok) pm = h; }
  if (!r && pm) { pm.stop(); pm = null; lastFps = null; }
  send('overlay-state', { on: r, perGameFps: !!pm || !!demo });
  return { on: r, perGameFps: !!pm || !!demo };
}
// ---- session logging ----
function startLog() {
  if (log) return { on: true };
  log = engine.createSessionLog();
  const d = path.join(app.getPath('documents'), 'REDLINE'); fs.mkdirSync(d, { recursive: true });
  logFile = path.join(d, `session-${new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19)}.csv`);
  send('log-state', { on: true, file: logFile }); return { on: true, file: logFile };
}
function stopLog() {
  if (!log) return { on: false };
  const n = log.count(), f = logFile;
  if (n > 0) fs.writeFileSync(f, log.toCsv());
  log = null; logFile = null; send('log-state', { on: false, file: n > 0 ? f : null, rows: n }); return { on: false, file: n > 0 ? f : null, rows: n };
}
// ---- profiles ----
async function applyProfile(id) {
  const p = profiles.load(dir()).find((x) => x.id === id); if (!p) return { ok: false, error: 'Profile not found.' };
  const out = { plan: await engine.setPowerPlan(p.powerPlan) };
  const caps = await engine.capabilities();
  out.gpu = caps.powerLimit ? await engine.setGpuPowerLimit(caps.powerLimit.defaultW * p.gpuPowerPct / 100) : { ok: false, error: 'No NVIDIA power control on this PC.' };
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
function startLoop() {
  const tick = async () => {
    try {
      const s = await engine.sample(); s.fps = lastFps;
      send('sample', s);
      if (overlay && !overlay.isDestroyed()) {
        overlay.webContents.send('sample', s);
        const st = settings();
        if (st.autoHide && (pm || demo) && !moveMode) {
          const idle = !lastFps;
          if (idle && overlay.isVisible()) overlay.hide(); else if (!idle && !overlay.isVisible()) overlay.showInactive();
        } else if (!overlay.isVisible()) overlay.showInactive();
      }
      if (log) log.push(s);
      const game = lastFps ? lastFps.app : null;
      if (game !== curGame) {
        curGame = game; send('game', game);
        const pid = game && settings().autoProfiles[game];
        if (pid) { const r = await applyProfile(pid); send('auto-profile', { game, profile: pid, ok: r.ok }); }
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
app.whenReady().then(() => {
  // Games library: saved list of .exe paths, launched detached. Absolute .exe paths only.
  const gfile = () => path.join(dir(), 'games.json');
  const gload = () => { try { const a = JSON.parse(fs.readFileSync(gfile(), 'utf8')); return Array.isArray(a) ? a : []; } catch { return []; } };
  const gsave = (a) => fs.writeFileSync(gfile(), JSON.stringify(a, null, 1));
  const okExe = (p) => typeof p === 'string' && path.isAbsolute(p) && path.extname(p).toLowerCase() === '.exe' && fs.existsSync(p);
  ipcMain.handle('win-min', () => { if (win && !win.isDestroyed()) win.minimize(); });
  ipcMain.handle('win-max', () => { if (!win || win.isDestroyed()) return; if (win.isMaximized()) win.unmaximize(); else win.maximize(); });
  ipcMain.handle('win-close', () => { if (win && !win.isDestroyed()) win.close(); });
  ipcMain.handle('perms', () => PERMS.map(([key, label, url, kind]) => ({ key, label, state: permState(kind, key), canOpen: !!url && process.platform === 'win32' })));
  ipcMain.handle('perm-open', (_e, key) => { const r = PERMS.find((x) => x[0] === key); if (!r || !r[2] || process.platform !== 'win32') return false; shell.openExternal(r[2]); return true; });
  ipcMain.handle('games', () => gload());
  ipcMain.handle('game-add', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Add a game', properties: ['openFile'], filters: [{ name: 'Programs', extensions: ['exe'] }] });
    if (r.canceled || !r.filePaths[0]) return { ok: false };
    const p = r.filePaths[0]; if (!okExe(p)) return { ok: false, error: 'Pick an .exe file' };
    const a = gload(); if (!a.some((x) => x.path === p)) { a.push({ name: path.basename(p, path.extname(p)), path: p }); gsave(a); } return { ok: true };
  });
  ipcMain.handle('game-remove', (_e, p) => { gsave(gload().filter((x) => x.path !== p)); return true; });
  ipcMain.handle('game-launch', (_e, p) => {
    if (!gload().some((x) => x.path === p) || !okExe(p)) return { ok: false, error: 'Not in your library or file is missing' };
    try { const c = require('child_process').spawn(p, [], { detached: true, stdio: 'ignore', cwd: path.dirname(p) }); c.on('error', () => {}); c.unref(); return { ok: true }; }
    catch (e) { return { ok: false, error: String(e.message || e) }; }
  });
  ipcMain.handle('info', () => engine.staticInfo());
  ipcMain.handle('caps', () => engine.capabilities());
  ipcMain.handle('bench', async () => {
    const r = await engine.benchmark((step) => send('bench-step', step));
    fs.mkdirSync(dir(), { recursive: true }); fs.writeFileSync(path.join(dir(), 'last-benchmark.json'), JSON.stringify(r, null, 2));
    return r;
  });
  ipcMain.handle('profiles', () => profiles.load(dir()));
  ipcMain.handle('profile-save', (_e, p) => profiles.upsert(dir(), p));
  ipcMain.handle('profile-apply', (_e, id) => applyProfile(id));
  ipcMain.handle('gpu-power', (_e, w) => engine.setGpuPowerLimit(w));
  ipcMain.handle('gpu-reset', () => engine.resetGpu());
  ipcMain.handle('gpu-lock', (_e, a, b) => engine.lockGpuClocks(a, b));
  ipcMain.handle('overlay', (_e, on) => setOverlay(on));
  ipcMain.handle('themes', () => ({ themes: themes.THEMES, positions: themes.POSITIONS, settings: settings(), presets: PRESETS }));
  ipcMain.handle('overlay-set', (_e, p) => { const s = saveSettings(p); applyOverlayLook(); return s; });
  ipcMain.handle('preset', (_e, id) => applyPreset(id));
  ipcMain.handle('move', (_e, on) => setMoveMode(on));
  ipcMain.handle('log-start', () => startLog());
  ipcMain.handle('log-stop', () => stopLog());
  ipcMain.handle('log-open', () => shell.openPath(path.join(app.getPath('documents'), 'REDLINE')));
  ipcMain.handle('assign', (_e, game, pid) => { const s = settings(); const m = Object.assign({}, s.autoProfiles); if (pid) m[game] = pid; else delete m[game]; return saveSettings({ autoProfiles: m }); });
  createWindow();
  if (process.env.OVERDRIVE_DEMO === '1') startDemo();
  startLoop();
  const reg = (k, f) => { try { globalShortcut.register(k, f); } catch (e) { /* key taken by another app */ } };
  reg('CommandOrControl+Shift+F', () => setOverlay(!overlay));
  reg('CommandOrControl+Shift+L', () => (log ? stopLog() : startLog()));
  reg('CommandOrControl+Shift+T', cycleTheme);
  reg('CommandOrControl+Shift+M', () => setMoveMode(!moveMode));
});
app.on('window-all-closed', () => { clearTimeout(timer); if (pm) pm.stop(); stopLog(); globalShortcut.unregisterAll(); app.quit(); });
app.on('will-quit', () => globalShortcut.unregisterAll());

