'use strict';
const assert = require('assert');
const diagnostics = require('../src/analysis/performance-diagnostics.js');
const make = (cpu, gpu, cpuTemp = 65, gpuTemp = 65, extra = {}) => ({ cpu: { load: cpu, tempC: cpuTemp, ...extra }, gpus: [{ load: gpu, tempC: gpuTemp, coreMHz: 1800 }] });
assert.strictEqual(diagnostics.analyze([]).assessment, 'insufficient-data');
const cpu = diagnostics.analyze(Array.from({ length: 40 }, () => make(95, 35)));
assert.strictEqual(cpu.assessment, 'possible-cpu-pressure'); assert.strictEqual(cpu.confidence, 'moderate');
const gpu = diagnostics.analyze(Array.from({ length: 40 }, () => make(30, 98)));
assert.strictEqual(gpu.assessment, 'possible-gpu-pressure');
const both = diagnostics.analyze(Array.from({ length: 40 }, () => make(96, 96)));
assert.strictEqual(both.assessment, 'high-load-both');
const thermal = diagnostics.analyze(Array.from({ length: 10 }, () => make(50, 50, 95, 88)));
assert.deepStrictEqual(thermal.thermal.map((x) => x.component), ['CPU', 'GPU']);
assert.strictEqual(thermal.thermalSummary, 'high-thermal-indicator');
assert.deepStrictEqual(thermal.thermal.map((x) => x.severity), ['high', 'high']);
assert.strictEqual(thermal.thermalRecommendations.length, 2);
const unavailableTemps = diagnostics.analyze([make(20, 20, null, null)]);
assert.strictEqual(unavailableTemps.thermalSummary, 'temperature-data-unavailable');
const briefHeat = diagnostics.analyze([make(20, 20, 95, 60), make(20, 20, 60, 60), make(20, 20, 60, 60), make(20, 20, 60, 60), make(20, 20, 60, 60), make(20, 20, 60, 60)]);
assert.strictEqual(briefHeat.thermal.length, 0); // one hot sample is below the 20% persistence gate
const perCore = diagnostics.analyze(Array.from({ length: 5 }, (_, i) => make(65, 55, 70, 65, { perCore: [20 + i, 90 - i, null, 45], perCoreClockGHz: [3.2, 4.1, null, 2.8], clockGHz: 3.6 })));
assert.strictEqual(perCore.perCoreCount, 3);
assert.strictEqual(perCore.topCores[0].index, 2);
assert.strictEqual(perCore.topCores[0].medianClockGHz, 4.1);
assert.strictEqual(perCore.frequency.cpuMedianGHz, 3.6);
assert.strictEqual(perCore.frequency.gpuMedianMHz, 1800);
const noClocks = diagnostics.analyze([make(40, 40, 65, 65, { perCore: [40], perCoreClockGHz: [], clockGHz: null })]);
assert.strictEqual(noClocks.frequency.cpuMedianGHz, null);
assert.strictEqual(noClocks.topCores[0].medianClockGHz, null);
const partial = diagnostics.analyze([make(95, null), make(90, undefined)]);
assert.strictEqual(partial.pairedCount, 0);
assert.throws(() => diagnostics.analyze({}), /array/);
assert.match(cpu.disclaimer, /not a confirmed/);

const cpuSpikeSamples = Array.from({ length: 20 }, (_, i) => ({
  cpu: { load: i < 5 ? 96 : 35 }, gpus: [{ load: i < 5 ? 38 : 68 }],
  ram: { pct: 55 }, fps: { frameMs: i < 5 ? 48 : 14 }
}));
const cpuFrameResult = diagnostics.analyze(cpuSpikeSamples).framePressure;
assert.strictEqual(cpuFrameResult.status, 'analyzed');
assert.strictEqual(cpuFrameResult.spikeCount, 5);
assert.strictEqual(cpuFrameResult.signal, 'cpu-load-associated-spikes');
assert.strictEqual(cpuFrameResult.cpuDelta, 61);
const gpuSpikeSamples = Array.from({ length: 20 }, (_, i) => ({
  cpu: { load: 35 }, gpus: [{ load: i < 5 ? 98 : 50 }],
  ram: { pct: 55 }, fps: { frameMs: i < 5 ? 48 : 14 }
}));
assert.strictEqual(diagnostics.analyzeFramePressure(gpuSpikeSamples).signal, 'gpu-load-associated-spikes');
const ramSpikeSamples = Array.from({ length: 20 }, (_, i) => ({
  cpu: { load: 40 }, gpus: [{ load: 45 }],
  ram: { pct: i < 5 ? 96 : 65 }, fps: { frameMs: i < 5 ? 48 : 14 }
}));
assert.strictEqual(diagnostics.analyzeFramePressure(ramSpikeSamples).signal, 'ram-load-associated-spikes');
assert.strictEqual(diagnostics.analyzeFramePressure([{ fps: { frameMs: 20 } }]).status, 'insufficient-data');
assert.match(cpuFrameResult.disclaimer, /not proof of causation/);

console.log('PASS performance diagnostics: pressure, per-core load, clock snapshots, missing data and bounded claims');
