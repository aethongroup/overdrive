// Minimal CDP one-shot: node cdp.js "<js expression>" [port]
const http = require('http');
const WebSocket = require('ws');
const expr = process.argv[2];
const port = process.argv[3] || '9333';
const get = (u) => new Promise((r, j) => http.get(u, (s) => { let d = ''; s.on('data', (c) => d += c); s.on('end', () => r(d)); }).on('error', j));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  let t = null;
  for (let i = 0; i < 90; i++) {
    try { const l = JSON.parse(await get(`http://127.0.0.1:${port}/json`)); t = l.find((x) => x.type === 'page' && x.url.includes('index.html')); if (t) break; } catch (e) {}
    await sleep(1000);
  }
  if (!t) { console.log('NO-TARGET'); process.exit(2); }
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r) => ws.on('open', r));
  let id = 0; const pend = {};
  ws.on('message', (m) => { m = JSON.parse(m); if (m.id && pend[m.id]) { pend[m.id](m); delete pend[m.id]; } });
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend[i] = r; ws.send(JSON.stringify({ id: i, method, params })); });
  let ctx = null;
  if (process.argv.includes('--sandbox')) {
    // the preload's isolated world is the only one that has `process` in a sandboxed renderer
    const seen = [];
    ws.on('message', (m) => { m = JSON.parse(m); if (m.method === 'Runtime.executionContextCreated') seen.push(m.params.context); });
    await send('Runtime.enable');
    await sleep(1200);
    const iso = seen.find((c) => c.auxData && c.auxData.isDefault === false) || seen.find((c) => (c.name || '').toLowerCase().includes('isolated')) || seen[seen.length - 1];
    ctx = iso ? iso.id : null;
    console.log('contexts=' + JSON.stringify(seen.map((c) => ({ id: c.id, name: c.name, def: c.auxData && c.auxData.isDefault }))));
  }
  const params = { expression: expr, awaitPromise: true, returnByValue: true };
  if (ctx) params.contextId = ctx;
  const res = await send('Runtime.evaluate', params);
  console.log(JSON.stringify(res.result && res.result.result ? res.result.result.value : res));
  ws.close(); process.exit(0);
})().catch((e) => { console.log('ERR ' + e.message); process.exit(3); });
