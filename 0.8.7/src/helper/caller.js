// Who is on the other end of this pipe. Fail closed: if the native module is missing or errors, every request is
// refused. A helper that silently trusts the caller when its check cannot load is worse than no helper.
//
// The pipe itself is created and read here, in the addon, so the handle the process id is read from is the very
// handle the client is connected to. Two measurements ruled out the socket route: a raw handle is not a Node
// descriptor ("Unsupported fd type: UNKNOWN"), and converting it with _open_osfhandle did not change that answer.
// So the addon owns the pipe and this module moves bytes.
const path = require('path');
let native = null, loadError = null;
try { native = require('callerid'); }
catch (e1) {
  try { native = require(path.join(__dirname, '..', '..', 'native', 'callerid', 'build', 'Release', 'callerid.node')); }
  catch (e2) { loadError = (e1 && e1.message) || String(e1); }
}

const missing = () => new Error('caller-check-unavailable: ' + (loadError || 'not loaded'));

function createPipe(name) {
  if (!native) return 0;
  try { return native.createPipe(name); } catch { return 0; }
}

function accept(handle) {
  if (!native) return Promise.reject(missing());
  return Promise.resolve(native.accept(handle));
}

// Resolves with a Buffer of bytes read, or null at end of input.
function read(handle) {
  if (!native) return Promise.reject(missing());
  return Promise.resolve(native.read(handle));
}

// Resolves with the number of bytes written.
function write(handle, text) {
  if (!native) return Promise.reject(missing());
  return Promise.resolve(native.write(handle, Buffer.from(String(text), 'utf8')));
}

// Resolves once the answer has left this process, so a refusal reaches the caller instead of dying in the buffer.
function flush(handle) {
  if (!native || typeof native.flush !== 'function') return Promise.resolve(0);
  return Promise.resolve(native.flush(handle));
}

function close(handle) {
  if (!native) return false;
  try { return native.close(handle); } catch { return false; }
}

function diagnose(handle) {
  if (!native || typeof native.diagnose !== 'function') return 'no-diagnose';
  try { return native.diagnose(handle); } catch (e) { return 'diagnose-failed: ' + ((e && e.message) || e); }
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

module.exports = { callerFor, createPipe, accept, read, write, flush, close, diagnose, available: () => !!native, loadError };
