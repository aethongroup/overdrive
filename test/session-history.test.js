'use strict';
const assert = require('assert');
const history = require('../src/analysis/session-history.js');
const store = new Map();
const storage = { getItem: (key) => store.has(key) ? store.get(key) : null, setItem: (key, value) => store.set(key, value) };
const samples = [
  { t: 1000, cpu: { load: 30, tempC: 50 }, ram: { pct: 40 }, gpus: [{ load: 60 }], fps: { app: 'game.exe', fps: 120, low1: 80, frameMs: 8.3 } },
  { t: 2000, cpu: { load: 50, tempC: 70 }, ram: { pct: 60 }, gpus: [{ load: 80 }], fps: { app: 'game.exe', fps: 100, low1: 70, frameMs: 10 } },
  { t: 3000, cpu: { load: NaN, tempC: null }, ram: { pct: Infinity }, gpus: [], fps: { app: 'bad.exe', fps: -1 } }
];
const a = history.summarize(samples, 4000);
assert.strictEqual(a.samples, 3);
assert.strictEqual(a.durationMs, 2000);
assert.strictEqual(a.cpu.avg, 40);
assert.strictEqual(a.ram.avg, 50);
assert.strictEqual(a.games.length, 1);
assert.strictEqual(a.games[0].name, 'game.exe');
assert.strictEqual(a.games[0].fps.avg, 110);
assert.strictEqual(a.games[0].p95FrameMs, 10);
assert.strictEqual(a.games[0].spikeCount, 0);
assert.deepStrictEqual(a.games[0].timeline.map((point) => point.t), [1000, 2000]);
const frameAnalysis = history.analyzeGameFrames([{ frameMs: 8, t: 1 }, { frameMs: 9, t: 2 }, { frameMs: 40, t: 3 }, { frameMs: 60, t: 4 }, { frameMs: NaN }]);
assert.strictEqual(frameAnalysis.spikeCount, 2);
assert.strictEqual(frameAnalysis.severeSpikeCount, 1);
assert.strictEqual(frameAnalysis.p99FrameMs, 60);
assert.strictEqual(frameAnalysis.timeline.length, 4);
history.save(a, storage);
const b = history.summarize([{ t: 5000, cpu: { load: 60 }, ram: { pct: 70 }, gpus: [{ load: 90 }] }], 6000);
history.save(b, storage);
assert.strictEqual(history.load(storage).length, 2);
assert.strictEqual(history.compare(a, b).cpu, 20);
assert.strictEqual(history.compare(a, b).ram, 20);
const gameDelta = history.compareGame(a, { ...a, games: [{ ...a.games[0], fps: { ...a.games[0].fps, avg: 130 }, medianFrameMs: 7, p95FrameMs: 9, p99FrameMs: 10, spikeRatePct: 1 }] }, 'game.exe');
assert.strictEqual(gameDelta.fps, 20);
assert.ok(Math.abs(gameDelta.medianFrameMs + 1.3) < 1e-9);
assert.strictEqual(gameDelta.availableInBoth, true);
const imported = history.importPayload({ product: 'REDLINE', schema: 1, reports: [a, { id: 'bad', savedAt: 2, games: 'invalid' }] }, storage);
assert.strictEqual(imported.imported, 1);
assert.strictEqual(imported.skipped, 1);
assert.ok(history.load(storage).some((r) => r.id === `import-${a.id}`));
assert.throws(() => history.importPayload({ product: 'OTHER', schema: 1, reports: [] }, storage), /Unsupported/);
assert.throws(() => history.importPayload({ product: 'REDLINE', schema: 1, reports: Array(501).fill(a) }, storage), /too many/);
history.remove(`import-${a.id}`, storage);
assert.strictEqual(history.load(storage).length, 2);
for (let i = 0; i < 35; i++) history.save({ id: `r${i}`, savedAt: 7000 + i }, storage);
assert.strictEqual(history.load(storage).length, history.MAX_REPORTS);
console.log('PASS session history: finite metrics, per-game aggregation, local persistence, comparison, deletion and bounded retention');
