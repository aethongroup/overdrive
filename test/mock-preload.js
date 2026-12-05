// Test-only preload: fills the UI with realistic demo data using the real theme and preset lists (no hardware).
const { contextBridge } = require('electron');
const themes = require('../src/themes'); const { PRESETS } = require('../src/presets'); const profiles = require('../src/profiles');
let cfg = { theme: 'overdrive', position: 'top-left', custom: null, scale: 1, opacity: 1, autoHide: false, autoProfiles: {}, alerts: { enabled: false, cpuTemp: 90, gpuTemp: 85 } };
let games = [{ name: 'DemoGame', path: 'C:\\Games\\DemoGame\\demo.exe' }, { name: 'AnotherVeryLongGameNameForLayoutCheck', path: 'C:\\Program Files (x86)\\Some Publisher\\Very Long Folder Name\\Another\\game.exe' }];
const ok = async () => ({ ok: true, results: { plan: { ok: true }, gpu: { ok: true } }, profile: { plan: { ok: true }, gpu: { ok: true } }, perGameFps: false });
const cbs = {};
contextBridge.exposeInMainWorld('od', {
  info: async () => ({ machine: 'DEMO-PC', cpu: { brand: 'Demo CPU 8-core' }, ram: { totalGB: 32 }, os: 'Demo OS' }),
  caps: async () => ({ nvidia: true, powerLimit: { gpu: 'Demo GPU', minW: 100, maxW: 320, defaultW: 250 }, lockClocks: true, powerPlans: true, perGameFps: false, notes: ['Demo data for layout tests.', 'Fan control is not supported.'] }),
  bench: async () => ({ score: 1234, cpu: { singleMBs: 500, multiMBs: 3000, threads: 16 }, ram: { copyGBs: 12.5 }, disk: { writeMBs: 800, readMBs: 1200, note: 'Demo' } }),
  profiles: async () => profiles.DEFAULTS, saveProfile: async () => profiles.DEFAULTS, applyProfile: ok, gpuPower: ok, gpuReset: ok, gpuLock: ok, overlay: ok,
  themes: async () => ({ themes: themes.THEMES, positions: themes.POSITIONS, settings: cfg, presets: PRESETS }),
  setOverlay: async (p) => (cfg = Object.assign(cfg, p)), alertTest: async () => true, preset: ok, move: async (o) => o, logStart: ok, logStop: ok, logOpen: ok, assign: ok,
  perms: async () => [{ key: 'camera', label: 'Camera', state: 'allowed', canOpen: true }, { key: 'location', label: 'Location', state: 'unknown', canOpen: true }, { key: 'admin', label: 'Administrator rights', state: 'denied', canOpen: false }], permOpen: async () => true,
  
  games: async () => games, gameAdd: async () => ({ ok: true }), gameRemove: async (p) => { games = games.filter((g) => g.path !== p); return true; }, gameLaunch: async () => ({ ok: true }),
  onSample: (f) => { const mk = () => ({ cpu: { load: 42, perCore: new Array(16).fill(1), tempC: 61, clockGHz: 4.2 }, gpus: [{ model: 'Demo GPU', load: 77, tempC: 70, coreMHz: 1800, memMHz: 7000, vramUsedMB: 4000, vramTotalMB: 12000, powerW: 180, powerLimitW: 250, fanPct: 55 }], ram: { pct: 55, usedGB: 17.6, totalGB: 32 }, disk: { readMBs: 12, writeMBs: 3 }, net: { rxKBs: 100, txKBs: 20 } }); try { f(mk()); } catch (e) { console.error('sample handler failed: ' + e.message); } setInterval(() => f(mk()), 400); }, onBenchStep: () => {}, onTheme: () => {}, onSettings: () => {}, onMove: () => {}, onLog: () => {}, onGame: () => {}, onAutoProfile: () => {}, onOverlayState: () => {}, onAlert: () => {},
  winMin: async () => true, winMax: async () => true, winClose: async () => true, onWinState: () => {},
  _x: 1
});
