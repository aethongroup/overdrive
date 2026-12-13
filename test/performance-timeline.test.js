'use strict';
const assert = require('assert');
const { analyze } = require('../src/analysis/performance-timeline');
const report = { games: [{ name: 'Game.exe', timeline: Array.from({ length: 120 }, (_, i) => ({
  t: i * 100, fps: i < 60 ? 100 : 70, frameMs: i < 60 ? 10 : 14.3
})) }] };
const result = analyze(report, 'Game.exe', 12);
assert.strictEqual(result.status, 'analyzed');
assert.strictEqual(result.sampleCount, 120);
assert.strictEqual(result.buckets.length, 12);
assert.strictEqual(result.trendPct, -30);
assert.match(result.message, /lower in the second half/);
assert.strictEqual(analyze(report, 'Missing.exe').status, 'insufficient-data');
assert.strictEqual(analyze({ games: [{ name: 'Game.exe', timeline: [{ frameMs: 12 }] }] }, 'Game.exe').status, 'insufficient-data');
assert.strictEqual(analyze(null, 'Game.exe').status, 'insufficient-data');
assert.strictEqual(analyze(report, 'Game.exe', 99).buckets.length, 24);
console.log('PASS performance timeline bucketing, trend, missing data, invalid input and bounded bucket count');
