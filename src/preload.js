const { contextBridge, ipcRenderer } = require('electron');
const inv = (c) => (...a) => ipcRenderer.invoke(c, ...a);
const on = (c) => (f) => ipcRenderer.on(c, (_e, s) => f(s));
// The first line of our code the renderer runs, before the page exists. The opening script compares its own start
// against this, so the log separates Chromium's startup from the page's.
try { contextBridge.exposeInMainWorld('odPre', { at: Date.now(), origin: Math.round(performance.timeOrigin), now: Math.round(performance.now()) }); } catch (e) {}
contextBridge.exposeInMainWorld('od', {
  info: inv('info'), caps: inv('caps'), bench: inv('bench'), profiles: inv('profiles'), saveProfile: inv('profile-save'), applyProfile: inv('profile-apply'),
  helperState: inv('helper-state'), gpuPower: inv('gpu-power'), gpuReset: inv('gpu-reset'), gpuLock: inv('gpu-lock'), fpscapTest: inv('fpscap-test'), fpscapSet: inv('fpscap-set'), fpscapClear: inv('fpscap-clear'), fpscapGame: inv('fpscap-game'), fpscapAttach: inv('fpscap-attach'), fpscapGameStatus: inv('fpscap-game-status'), fpscapGameDetach: inv('fpscap-game-detach'), overlay: inv('overlay'), themes: inv('themes'), setOverlay: inv('overlay-set'),
  preset: inv('preset'), move: inv('move'), logStart: inv('log-start'), logStop: inv('log-stop'), logOpen: inv('log-open'), sessions: inv('sessions'), session: inv('session'), assign: inv('assign'),
  alertTest: inv('alert-test'), perms: inv('perms'), permOpen: inv('perm-open'),  games: inv('games'), gameAdd: inv('game-add'), gameRemove: inv('game-remove'), gameLaunch: inv('game-launch'),
  onSample: on('sample'), onScene: on('scene'), onReveal: on('reveal'), onBenchStep: on('bench-step'), onTheme: on('theme'), onSettings: on('settings'), onMove: on('movemode'), onLog: on('log-state'),
  onGame: on('game'), onAlert: on('alert'), onAutoProfile: on('auto-profile'), onOverlayState: on('overlay-state'),
  uiFit: inv('ui-fit'), winMin: inv('win-min'), winMax: inv('win-max'), winClose: inv('win-close'), onWinState: on('win-state'), trayLabels: inv('tray-labels'), uiLang: inv('ui-lang'),
  // The hardware confirmation is drawn by the main process, so it gets the window's words the same way the tray does.
  hwLabels: inv('hw-labels'),
  // Capture: a screenshot, a recording, the folder, and the state the main process reports back.
  capShot: inv('capture-shot'), capStart: inv('capture-start'), capStop: inv('capture-stop'),
  capDir: inv('capture-dir'), storage: inv('storage'), capPick: inv('capture-pick'), capOpen: inv('capture-open'), capState: inv('capture-state'),
  onCapture: on('capture-state')
});
