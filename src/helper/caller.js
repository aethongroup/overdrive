// Who is on the other end of this pipe. Fail closed: if the native module is missing or errors, every request is
// refused. A helper that silently trusts the caller when its check cannot load is worse than no helper.
//
// The pipe itself is created and accepted by the addon, so the handle the process id is read from is the very
// handle the client is connected to. Node's own descriptor for a pipe is not the Win32 handle, and asking about
// the wrong one answers "nobody".
const path = require('path');
let native = null, loadError = null;
try { native = require('callerid'); }
catch (e1) {
  try { native = require(path.join(__dirname, '..', '..', 'native', 'callerid', 'build', 'Release', 'callerid.node')); }
  catch (e2) { loadError = (e1 && e1.message) || String(e1); }
}

function createPipe(name) {
  if (!native) return 0;
  try { return native.createPipe(name); } catch { return 0; }
}

// Node's fd is a C runtime descriptor on Windows, so the handle has to be converted before net.Socket sees it.
function toFd(handle) {
  if (!native || typeof native.toFd !== 'function') return -1;
  try { return native.toFd(handle); } catch { return -1; }
}

function accept(handle) {
  if (!native) return Promise.reject(new Error('caller-check-unavailable: ' + (loadError || 'not loaded')));
  return Promise.resolve(native.accept(handle));
}

// The argument is the connected pipe handle, not a socket and not a file descriptor.
function callerFor(handle) {
  if (!native) return { ok: false, reason: 'caller-check-unavailable: ' + (loadError || 'not loaded') };
  let pid = 0, image = '';
  try {
    pid = native.clientPid(handle);
    if (!pid) return { ok: false, reason: 'caller-pid-unknown' };
    image = native.imagePath(pid);
  } catch (e) {
    return { ok: false, reason: 'caller-check-failed: ' + ((e && e.message) || e) };
  }
  if (!image) return { ok: false, reason: 'caller-image-unknown pid=' + pid };
  return { ok: true, pid, image };
}

module.exports = { callerFor, createPipe, accept, toFd, available: () => !!native, loadError };
