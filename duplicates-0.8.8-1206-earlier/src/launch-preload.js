// Launch screen bridge: only "I am finished", nothing else.
const { contextBridge, ipcRenderer } = require('electron');
const q = new URLSearchParams(location.search);
contextBridge.exposeInMainWorld('launchBridge', {
  src: q.get('src') || '',
  still: q.get('still') || '',
  done: () => ipcRenderer.send('launch-done')
});
