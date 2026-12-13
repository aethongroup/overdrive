'use strict';
const assert = require('assert');
const { analyze } = require('../src/analysis/adaptive-intelligence');
const report = (savedAt, fps, p95, spikes, count = 100) => ({ savedAt, games: [{
  name: 'ExampleGame.exe', fps: { avg: fps, count }, p95FrameMs: p95, spikeRatePct: spikes
}] });
const regression = analyze([report(1000, 100, 20, 2), report(2000, 82, 24, 9)]);
assert.strictEqual(regression.length, 1);
assert.strictEqual(regression[0].status, 'possible-performance-regression');
assert.strictEqual(regression[0].fpsChangePct, -18);
assert.strictEqual(regression[0].confidence, 'moderate');
const improvement = analyze([report(1000, 70, 30, 12), report(2000, 84, 25, 4)]);
assert.strictEqual(improvement[0].status, 'possible-performance-improvement');
const stable = analyze([report(1000, 100, 20, 2), report(2000, 101, 20.2, 2.5)]);
assert.strictEqual(stable[0].status, 'stable-or-inconclusive');
assert.strictEqual(analyze([report(1000, 100, 20, 2)]).length, 0);
assert.strictEqual(analyze([report(1000, 100, 20, 2, 4), report(2000, 80, 30, 20, 4)]).length, 0);
assert.deepStrictEqual(analyze(null), []); // Non-array input is safely treated as empty.
console.log('PASS adaptive intelligence regression, improvement, stable, insufficient-history and input handling');
