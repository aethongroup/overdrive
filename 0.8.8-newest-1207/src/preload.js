const { contextBridge, ipcRenderer } = require('electron');
const inv = (c) => (...a) => ipcRenderer.invoke(c, ...a);
const on = (c) => (f) => ipcRenderer.on(c, (_e, s) => f(s));
contextBridge.exposeInMainWorld('od', {
  info: inv('info'), caps: inv('caps'), bench: inv('bench'), profiles: inv('profiles'), saveProfile: inv('profile-save'), applyProfile: inv('profile-apply'),
  helperState: inv('helper-state'), gpuPower: inv('gpu-power'), gpuReset: inv('gpu-reset'), gpuLock: inv('gpu-lock'), overlay: inv('overlay'), themes: inv('themes'), setOverlay: inv('overlay-set'),
  preset: inv('preset'), move: inv('move'), logStart: inv('log-start'), logStop: inv('log-stop'), logOpen: inv('log-open'), assign: inv('assign'),
  alertTest: inv('alert-test'), perms: inv('perms'), permOpen: inv('perm-open'),  games: inv('games'), gameAdd: inv('game-add'), gameRemove: inv('game-remove'), gameLaunch: inv('game-launch'),
  onSample: on('sample'), onBenchStep: on('bench-step'), onTheme: on('theme'), onSettings: on('settings'), onMove: on('movemode'), onLog: on('log-state'),
  onGame: on('game'), onAlert: on('alert'), onAutoProfile: on('auto-profile'), onOverlayState: on('overlay-state'),
  benchExport: inv('bench-export'), diagnostics: inv('diagnostics'), copyDiagnostics: inv('diagnostics-copy'), hotkeysTaken: inv('hotkeys-taken'), deleteProfile: inv('profile-delete'), benchHistory: inv('bench-history'), topProcs: inv('top-procs'), displays: inv('displays'),
  winMin: inv('win-min'), winMax: inv('win-max'), winClose: inv('win-close'), onWinState: on('win-state'), trayLabels: inv('tray-labels')
});
