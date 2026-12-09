// Probe: with the addon owning the pipe, does a client's bytes reach it and can it answer? The client is ordinary
// Node (net.connect), because that is what the app is.
const c = require('callerid');
const PIPE = '\\\\.\\pipe\\redline-probe';
const h = c.createPipe(PIPE);
if (!h) { console.log('CREATE-FAIL'); process.exit(3); }
(async () => {
  const handle = await c.accept(h);
  console.log('accepted handle ' + handle + ' (' + c.diagnose(handle) + ')');
  const first = await c.read(handle);
  console.log('SERVER-GOT ' + (first === null ? '<eof>' : Buffer.from(first).toString('utf8').trim()));
  await c.write(handle, Buffer.from('pong\n', 'utf8'));
  const second = await c.read(handle);
  console.log('SERVER-END ' + (second === null ? '<eof>' : Buffer.from(second).toString('utf8').trim()));
  c.close(handle);
  process.exit(0);
})().catch((e) => { console.log('ACCEPT-FAIL ' + ((e && e.message) || e)); process.exit(3); });
