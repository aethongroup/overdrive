const { contextBridge, ipcRenderer } = require('electron');
// The recording page's whole surface: hand chunks to the main process, and hear the one message that stops it.
// The channel names are fixed here, so this page cannot send on any other channel even if its own script is
// replaced by something that tries.
const SEND = ['cap-begin', 'cap-chunk', 'cap-error', 'cap-final'];
contextBridge.exposeInMainWorld('cap', {
  send: (ch, data) => { if (SEND.indexOf(ch) >= 0) ipcRenderer.send(ch, data); },
  onStop: (f) => ipcRenderer.on('cap-stop', () => { try { f(); } catch (e) { /* the page decides what to report */ } }),
});
