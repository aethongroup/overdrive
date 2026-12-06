// Who is on the other end of this pipe. Fail closed: if the native module is missing or errors, every request is
// refused. A helper that silently trusts the caller when its check cannot load is worse than no helper.
const path = require('path');
let native = null, loadError = null;
try { native = require('callerid'); }
catch (e1) {
  try { native = require(path.join(__dirname, '..', '..', 'native', 'callerid', 'build', 'Release', 'callerid.node')); }
  catch (e2) { loadError = (e1 && e1.message) || String(e1); }
}

function callerFor(socket) {
  if (!native) return { ok: false, reason: 'caller-check-unavailable: ' + (loadError || 'not loaded') };
  let pid = 0, image = '';
  try {
    pid = native.clientPid(socket._handle ? socket._handle.fd : -1);
    if (!pid) return { ok: false, reason: 'caller-pid-unknown' };
    image = native.imagePath(pid);
  } catch (e) {
    return { ok: false, reason: 'caller-check-failed: ' + ((e && e.message) || e) };
  }
  if (!image) return { ok: false, reason: 'caller-image-unknown pid=' + pid };
  return { ok: true, pid, image };
}

module.exports = { callerFor, available: () => !!native, loadError };
