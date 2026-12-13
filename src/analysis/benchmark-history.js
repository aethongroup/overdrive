(function (root) {
  'use strict';
  const KEY = 'redline.benchmarkHistory.v1';
  const MAX_RUNS = 20;
  const METRICS = ['score', 'cpuSingleMBs', 'cpuMultiMBs', 'ramCopyGBs', 'diskWriteMBs', 'diskReadMBs'];
  function finite(v) { return typeof v === 'number' && Number.isFinite(v) && v >= 0; }
  function normalize(result, now = Date.now()) {
    if (!result || typeof result !== 'object' || !result.cpu || !result.ram || !result.disk) throw new TypeError('Invalid benchmark result');
    const values = {
      score: result.score,
      cpuSingleMBs: result.cpu.singleMBs,
      cpuMultiMBs: result.cpu.multiMBs,
      ramCopyGBs: result.ram.copyGBs,
      diskWriteMBs: result.disk.writeMBs,
      diskReadMBs: result.disk.readMBs
    };
    if (!METRICS.every((key) => finite(values[key]))) throw new TypeError('Benchmark result contains invalid metrics');
    const threads = result.cpu.threads;
    if (!Number.isInteger(threads) || threads < 1 || threads > 32) throw new TypeError('Invalid CPU thread count');
    const when = typeof result.when === 'string' && Number.isFinite(Date.parse(result.when)) ? new Date(result.when).toISOString() : new Date(now).toISOString();
    return { id: `bench-${now}-${Math.random().toString(36).slice(2, 8)}`, savedAt: now, when, ...values, threads,
      diskNote: typeof result.disk.note === 'string' ? result.disk.note.slice(0, 300) : '' };
  }
  function valid(run) {
    return !!run && typeof run.id === 'string' && run.id.length <= 160 && Number.isFinite(run.savedAt) &&
      METRICS.every((key) => finite(run[key])) && Number.isInteger(run.threads) && run.threads >= 1 && run.threads <= 32;
  }
  function load(storage) {
    try { const parsed = JSON.parse(storage.getItem(KEY) || '[]'); return Array.isArray(parsed) ? parsed.filter(valid).sort((a, b) => b.savedAt - a.savedAt).slice(0, MAX_RUNS) : []; }
    catch (_) { return []; }
  }
  function save(result, storage, now = Date.now()) {
    const run = normalize(result, now); const runs = [run, ...load(storage).filter((r) => r.id !== run.id)].slice(0, MAX_RUNS);
    storage.setItem(KEY, JSON.stringify(runs)); return { run, runs };
  }
  function compare(a, b) {
    if (!valid(a) || !valid(b)) throw new TypeError('Two valid benchmark runs are required');
    const delta = {};
    for (const key of METRICS) delta[key] = b[key] - a[key];
    return delta;
  }
  function remove(id, storage) { const runs = load(storage).filter((r) => r.id !== id); storage.setItem(KEY, JSON.stringify(runs)); return runs; }
  const api = { KEY, MAX_RUNS, METRICS, normalize, valid, load, save, compare, remove };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.RedlineBenchmarkHistory = api;
})(typeof window !== 'undefined' ? window : globalThis);
