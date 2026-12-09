const net = require('net');
const s = net.connect('\\\\.\\pipe\\redline-probe');
s.on('connect', () => s.write('ping\n'));
s.on('data', (d) => { console.log('CLIENT-GOT ' + String(d).trim()); process.exit(0); });
s.on('error', (e) => { console.log('CLIENT-ERR ' + e.message); process.exit(1); });
setTimeout(() => { console.log('CLIENT-TIMEOUT'); process.exit(2); }, 9000);
