const assert = require('assert');
const e = require('../src/engine');
(async () => {
  const info = await e.staticInfo(); assert(info.cpu.threads > 0); assert(info.ram.totalGB > 0);
  const s = await e.sample(); assert(s.cpu.load >= 0 && s.cpu.load <= 100); assert(s.ram.totalGB > 0);
  const caps = await e.capabilities(); assert(Array.isArray(caps.notes));
  const r = await e.benchCpu(500); assert(r.singleMBs > 0 && r.multiMBs > 0);
  assert(e.benchRam().copyGBs > 0); const d = await e.benchDisk(); assert(d.writeMBs > 0);
  const t = e.createFpsTracker(); for (let i = 0; i < 60; i++) t.push('game.exe', 16.67, 1000 + i * 16);
  const f = t.read(1990); assert(f.app === 'game.exe' && f.fps === 60, JSON.stringify(f));
  const cols = 'Application,ProcessID,msBetweenPresents'.split(','); const p = e.parsePresentMonLine('game.exe,123,8.33', cols); assert(p.ms === 8.33); assert(e.parsePresentMonLine('g.exe,1,9.5', 'Application,ProcessID,MsBetweenPresents'.split(',')).ms === 9.5);
  const th=require('../src/themes'); assert(th.THEMES.length>=12 && new Set(th.THEMES.map(x=>x.id)).size===th.THEMES.length); console.log('themes', th.THEMES.length); console.log('PASS', JSON.stringify({ cpu: info.cpu.brand, load: s.cpu.load, bench: r, ram: e.benchRam(), disk: d, nvidia: caps.nvidia }));
})().catch((x) => { console.error('FAIL', x); process.exit(1); });
