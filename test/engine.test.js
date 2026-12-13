const assert = require('assert');
const e = require('../src/engine');
(async () => {
  const info = await e.staticInfo(); assert(info.cpu.threads > 0); assert(info.ram.totalGB > 0);
  const s = await e.sample(); assert(s.cpu.load >= 0 && s.cpu.load <= 100); assert(s.ram.totalGB > 0);
  const caps = await e.capabilities(); assert(Array.isArray(caps.notes));
  const r = await e.benchCpu(500); assert(r.singleMBs > 0 && r.multiMBs > 0);
  assert(e.benchRam().copyGBs > 0); const d = await e.benchDisk(); assert(d.writeMBs > 0);
  const t = e.createFpsTracker(); for (let i = 0; i < 999; i++) t.push('game.exe', 10, 1000 + i * 10); t.push('game.exe', 100, 11000);
  const f = t.read(11050); assert(f.app === 'game.exe' && f.avg > 95 && f.min === 10 && f.max === 100 && f.low1 === 100 && f.low01 === 10 && f.graph.length === 90, JSON.stringify(f));
  const lg = e.createSessionLog(); lg.push({ t: 0, cpu: { load: 1, tempC: null }, ram: { pct: 2 }, gpus: [], fps: f }); assert(lg.toCsv().split('\n').length === 3);
  const cols = 'Application,ProcessID,msBetweenPresents'.split(','); const p = e.parsePresentMonLine('game.exe,123,8.33', cols); assert(p.ms === 8.33); assert(e.parsePresentMonLine('g.exe,1,9.5', 'Application,ProcessID,MsBetweenPresents'.split(',')).ms === 9.5);
  // A quoted process name carries its comma with it, so the frame time still comes from the frame-time column.
  const q = e.parsePresentMonLine('"Game, The.exe",123,7.5', cols); assert(q && q.app === 'Game, The.exe' && q.ms === 7.5, JSON.stringify(q));
  assert(e.parsePresentMonLine('"say ""hi"".exe",9,6', cols).app === 'say "hi".exe', 'doubled quotes are one quote');
  assert(e.parsePresentMonLine('"unterminated.exe,9,6', cols) === null, 'an unterminated quote is not a record');
  // PresentMon writes a byte-order mark on the header line, which used to make the first column unmatchable.
  const bom = ['\uFEFFApplication', 'ProcessID', 'msBetweenPresents']; assert(e.parsePresentMonLine('g.exe,1,9', bom).ms === 9);
  assert(e.parsePresentMonLine('g.exe,1,notanumber', cols) === null, 'a non-numeric frame time is dropped, not read as 0');
  const th=require('../src/themes'); assert(th.THEMES.length>=50 && new Set(th.THEMES.map(x=>x.id)).size===th.THEMES.length); console.log('themes', th.THEMES.length); console.log('PASS', JSON.stringify({ cpu: info.cpu.brand, load: s.cpu.load, bench: r, ram: e.benchRam(), disk: d, nvidia: caps.nvidia }));
  // The Windows disk helper keeps a PowerShell child; stop it so the process ends (CI would otherwise hang).
  if (typeof e.stopMonitors === 'function') e.stopMonitors();
  process.exit(0);
})().catch((x) => { console.error('FAIL', x); process.exit(1); });
