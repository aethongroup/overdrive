// Probe: does a pipe created by the native addon carry asynchronous I/O once wrapped with net.Socket({fd})?
// Prints one line and exits; the workflow asserts on the pair of lines.
const net = require('net');
const c = require('callerid');
const PIPE = '\\\\.\\pipe\\redline-probe';
const h = c.createPipe(PIPE);
if (!h) { console.log('CREATE-FAIL'); process.exit(3); }
c.accept(h).then((handle) => {
  // A raw handle is not a Node fd on Windows; the conversion is what the probe is testing.
  const fd = c.toFd ? c.toFd(handle) : -1;
  console.log('handle ' + handle + ' -> fd ' + fd);
  if (fd < 0) { console.log('TOFD-FAIL'); process.exit(3); }
  const s = new net.Socket({ fd });
  s.on('data', (d) => { console.log('SERVER-GOT ' + String(d).trim()); s.write('pong\n'); });
  s.on('error', (e) => console.log('SERVER-ERR ' + e.message));
  setTimeout(() => process.exit(0), 9000);
}).catch((e) => { console.log('ACCEPT-FAIL ' + e.message); process.exit(3); });
