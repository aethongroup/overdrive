'use strict';
const { app, BrowserWindow, ipcMain, Menu } = require('electron');
const path = require('path');
const fs = require('fs');
const engine = require('./engine');
const profiles = require('./profiles');
const themes = require('./themes');

let win, overlay, pm = null, timer = null, lastFps = null;
const DEF = { theme: 'overdrive', position: 'top-left', scale: 1, opacity: 1 };
const sfile = () => path.join(app.getPath('userData'), 'settings.json');
function settings() { try { return Object.assign({}, DEF, JSON.parse(fs.readFileSync(sfile(), 'utf8'))); } catch { return Object.assign({}, DEF); } }
function saveSettings(p) {
  const s = Object.assign(settings(), p);
  s.theme = themes.get(s.theme).id; if (!themes.POSITIONS.includes(s.position)) s.position = DEF.position;
  s.scale = Math.min(2, Math.max(0.6, Number(s.scale) || 1)); s.opacity = Math.min(1, Math.max(0.3, Number(s.opacity) || 1));
  fs.mkdirSync(app.getPath('userData'), { recursive: true }); fs.writeFileSync(sfile(), JSON.stringify(s, null, 2)); return s;
}
function applyOverlayLook() {
  if (!overlay) return;
  const s = settings(), t = themes.get(s.theme);
  const { screen } = require('electron');
  overlay.setBounds(themes.place(screen.getPrimaryDisplay(), t.size, s.position, s.scale));
  overlay.setOpacity(s.opacity);
  overlay.webContents.send('theme', { theme: t, scale: s.scale });
}
const dir = () => app.getPath('userData');
const pre = path.join(__dirname, 'preload.js');

function createWindow() {
  win = new BrowserWindow({ width: 1180, height: 760, minWidth: 900, minHeight: 600, backgroundColor: '#06080f', title: 'OVERDRIVE', autoHideMenuBar: true,
    webPreferences: { preload: pre, contextIsolation: true, nodeIntegration: false } });
  Menu.setApplicationMenu(null);
  win.loadFile(path.join(__dirname, 'ui', 'index.html'));
  win.on('closed', () => { win = null; if (overlay) overlay.close(); });
}
function toggleOverlay(on) {
  if (!on) { if (overlay) { overlay.close(); overlay = null; } return false; }
  if (overlay) return true;
  overlay = new BrowserWindow({ width: 270, height: 190, frame: false, transparent: true, alwaysOnTop: true, focusable: false, skipTaskbar: true, resizable: false, hasShadow: false,
    webPreferences: { preload: pre, contextIsolation: true } });
  overlay.setAlwaysOnTop(true, 'screen-saver'); overlay.setIgnoreMouseEvents(true);
  overlay.loadFile(path.join(__dirname, 'ui', 'overlay.html'));
  overlay.webContents.once('did-finish-load', applyOverlayLook);
  overlay.on('closed', () => { overlay = null; });
  return true;
}
function startLoop() {
  const tick = async () => {
    try {
      const s = await engine.sample(); s.fps = lastFps;
      if (win) win.webContents.send('sample', s);
      if (overlay) overlay.webContents.send('sample', s);
    } catch (e) { /* skip tick */ }
    timer = setTimeout(tick, 1000);
  };
  tick();
}
function setOverlay(on) {
  const r = toggleOverlay(on);
  if (r && !pm) { const h = engine.startPresentMon((f) => { lastFps = f; }); if (h.ok) pm = h; }
  if (!r && pm) { pm.stop(); pm = null; lastFps = null; }
  return { on: r, perGameFps: !!pm };
}
app.whenReady().then(() => {
  ipcMain.handle('info', () => engine.staticInfo());
  ipcMain.handle('caps', () => engine.capabilities());
  ipcMain.handle('bench', async () => {
    const r = await engine.benchmark((step) => win && win.webContents.send('bench-step', step));
    fs.mkdirSync(dir(), { recursive: true });
    fs.writeFileSync(path.join(dir(), 'last-benchmark.json'), JSON.stringify(r, null, 2));
    return r;
  });
  ipcMain.handle('profiles', () => profiles.load(dir()));
  ipcMain.handle('profile-save', (_e, p) => profiles.upsert(dir(), p));
  ipcMain.handle('profile-apply', async (_e, id) => {
    const p = profiles.load(dir()).find((x) => x.id === id); if (!p) return { ok: false, error: 'Profile not found.' };
    const out = { plan: await engine.setPowerPlan(p.powerPlan) };
    const caps = await engine.capabilities();
    out.gpu = caps.powerLimit ? await engine.setGpuPowerLimit(caps.powerLimit.defaultW * p.gpuPowerPct / 100) : { ok: false, error: 'No NVIDIA power control on this PC.' };
    out.overlay = setOverlay(p.overlay);
    return { ok: true, results: out };
  });
  ipcMain.handle('gpu-power', (_e, w) => engine.setGpuPowerLimit(w));
  ipcMain.handle('gpu-reset', () => engine.resetGpu());
  ipcMain.handle('gpu-lock', (_e, a, b) => engine.lockGpuClocks(a, b));
  ipcMain.handle('overlay', (_e, on) => setOverlay(on));
  ipcMain.handle('themes', () => ({ themes: themes.THEMES, positions: themes.POSITIONS, settings: settings() }));
  ipcMain.handle('overlay-set', (_e, p) => { const s = saveSettings(p); applyOverlayLook(); return s; });
  createWindow(); startLoop();
});
app.on('window-all-closed', () => { clearTimeout(timer); if (pm) pm.stop(); app.quit(); });
