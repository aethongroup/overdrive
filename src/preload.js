const { contextBridge, ipcRenderer } = require('electron');
const inv = (c) => (...a) => ipcRenderer.invoke(c, ...a);
contextBridge.exposeInMainWorld('od', {
  info: inv('info'), caps: inv('caps'), bench: inv('bench'), profiles: inv('profiles'), saveProfile: inv('profile-save'), applyProfile: inv('profile-apply'),
  gpuPower: inv('gpu-power'), gpuReset: inv('gpu-reset'), gpuLock: inv('gpu-lock'), overlay: inv('overlay'), themes: inv('themes'), setOverlay: inv('overlay-set'), onTheme: (f) => ipcRenderer.on('theme', (_e, s) => f(s)),
  onSample: (f) => ipcRenderer.on('sample', (_e, s) => f(s)), onBenchStep: (f) => ipcRenderer.on('bench-step', (_e, s) => f(s))
});
