(function (root) {
  'use strict';
  const KEY = 'redline.sessionReports.v1';
  const MAX_REPORTS = 30;
  function finite(values) {
    const clean = values.filter(Number.isFinite);
    if (!clean.length) return null;
    return { avg: clean.reduce((sum, value) => sum + value, 0) / clean.length, min: Math.min(...clean), max: Math.max(...clean), count: clean.length };
  }
  function percentile(values, p) {
    const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
    if (!sorted.length) return null;
    const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
    return sorted[index];
  }
  function analyzeGameFrames(frames) {
    const valid = (Array.isArray(frames) ? frames : []).filter((f) => f && Number.isFinite(f.frameMs) && f.frameMs > 0 && f.frameMs <= 1000);
    const frameTimes = valid.map((f) => f.frameMs);
    const median = percentile(frameTimes, 50);
    const p95 = percentile(frameTimes, 95);
    const p99 = percentile(frameTimes, 99);
    const thresholdMs = median === null ? null : Math.max(33.3, median * 2);
    const spikes = thresholdMs === null ? [] : valid.filter((f) => f.frameMs >= thresholdMs);
    const severe = valid.filter((f) => f.frameMs >= 50);
    return {
      frameMs: finite(frameTimes), medianFrameMs: median, p95FrameMs: p95, p99FrameMs: p99,
      spikeThresholdMs: thresholdMs, spikeCount: spikes.length, severeSpikeCount: severe.length,
      spikeRatePct: valid.length ? (spikes.length / valid.length) * 100 : null,
      timeline: valid.slice(-10000).map((f) => ({ t: Number.isFinite(f.t) ? f.t : null, fps: Number.isFinite(f.fps) ? f.fps : (f.frameMs > 0 ? 1000 / f.frameMs : null), frameMs: f.frameMs }))
    };
  }
  function summarize(samples, now = Date.now()) {
    const rows = Array.isArray(samples) ? samples : [];
    const times = rows.map((s) => s && s.t).filter(Number.isFinite);
    const games = new Map();
    for (const sample of rows) {
      const fps = sample && sample.fps;
      if (!fps || typeof fps.app !== 'string' || !fps.app.trim() || !Number.isFinite(fps.fps) || fps.fps < 0) continue;
      const name = fps.app.trim().slice(0, 260);
      if (!games.has(name)) games.set(name, []);
      games.get(name).push({ ...fps, t: sample && sample.t });
    }
    const gameReports = [...games.entries()].map(([name, frames]) => ({
      name,
      fps: finite(frames.map((f) => f.fps)),
      low1: finite(frames.map((f) => f.low1).filter(Number.isFinite)),
      ...analyzeGameFrames(frames)
    }));
    const first = times.length ? Math.min(...times) : now;
    const last = times.length ? Math.max(...times) : now;
    return {
      id: `session-${now}-${rows.length}`,
      savedAt: now,
      startedAt: first,
      endedAt: last,
      durationMs: Math.max(0, last - first),
      samples: rows.length,
      cpu: finite(rows.map((s) => s && s.cpu && s.cpu.load).filter(Number.isFinite)),
      ram: finite(rows.map((s) => s && s.ram && s.ram.pct).filter(Number.isFinite)),
      gpu: finite(rows.map((s) => s && s.gpus && s.gpus[0] && s.gpus[0].load).filter(Number.isFinite)),
      cpuTemp: finite(rows.map((s) => s && s.cpu && s.cpu.tempC).filter(Number.isFinite)),
      games: gameReports
    };
  }
  function load(storage) {
    try {
      const parsed = JSON.parse(storage.getItem(KEY) || '[]');
      return Array.isArray(parsed) ? parsed.filter((r) => r && typeof r.id === 'string' && Number.isFinite(r.savedAt)).slice(0, MAX_REPORTS) : [];
    } catch (_) { return []; }
  }
  function save(report, storage) {
    if (!report || typeof report.id !== 'string' || !Number.isFinite(report.savedAt)) throw new TypeError('Invalid session report');
    const reports = load(storage).filter((r) => r.id !== report.id);
    reports.unshift(report);
    storage.setItem(KEY, JSON.stringify(reports.slice(0, MAX_REPORTS)));
    return reports.slice(0, MAX_REPORTS);
  }
  function compare(a, b) {
    const result = {};
    for (const key of ['cpu', 'ram', 'gpu', 'cpuTemp']) {
      const av = a && a[key] && a[key].avg, bv = b && b[key] && b[key].avg;
      result[key] = Number.isFinite(av) && Number.isFinite(bv) ? bv - av : null;
    }
    return result;
  }
  function compareGame(a, b, gameName) {
    const find = (report) => Array.isArray(report && report.games) ? report.games.find((g) => g && g.name === gameName) : null;
    const ga = find(a), gb = find(b);
    const delta = (x, y, key) => Number.isFinite(x && x[key] && x[key].avg) && Number.isFinite(y && y[key] && y[key].avg) ? y[key].avg - x[key].avg : null;
    const scalar = (x, y, key) => Number.isFinite(x && x[key]) && Number.isFinite(y && y[key]) ? y[key] - x[key] : null;
    return {
      availableInBoth: !!(ga && gb),
      fps: delta(ga, gb, 'fps'), low1: delta(ga, gb, 'low1'),
      medianFrameMs: scalar(ga, gb, 'medianFrameMs'), p95FrameMs: scalar(ga, gb, 'p95FrameMs'),
      p99FrameMs: scalar(ga, gb, 'p99FrameMs'), spikeRatePct: scalar(ga, gb, 'spikeRatePct')
    };
  }
  function validateImportedReport(report) {
    if (!report || typeof report !== 'object' || Array.isArray(report) || typeof report.id !== 'string' || !report.id || report.id.length > 160 || !Number.isFinite(report.savedAt)) return false;
    if (!Array.isArray(report.games) || report.games.length > 128) return false;
    for (const key of ['cpu', 'ram', 'gpu', 'cpuTemp']) {
      const metric = report[key];
      if (metric !== null && metric !== undefined && (typeof metric !== 'object' || !Number.isFinite(metric.avg) || !Number.isFinite(metric.min) || !Number.isFinite(metric.max) || !Number.isFinite(metric.count) || metric.count < 0)) return false;
    }
    return report.games.every((g) => g && typeof g.name === 'string' && g.name.length <= 260 && (g.fps == null || (Number.isFinite(g.fps.avg) && Number.isFinite(g.fps.count))));
  }
  function importPayload(payload, storage) {
    if (!payload || payload.product !== 'REDLINE' || payload.schema !== 1 || !Array.isArray(payload.reports)) throw new TypeError('Unsupported REDLINE report file');
    if (payload.reports.length > 500) throw new RangeError('Import contains too many reports (maximum 500)');
    const valid = payload.reports.filter(validateImportedReport);
    if (!valid.length && payload.reports.length) throw new TypeError('No valid reports found in import file');
    let reports = load(storage);
    let imported = 0;
    for (const report of valid) {
      const safe = JSON.parse(JSON.stringify(report));
      const id = safe.id.length > 120 ? safe.id.slice(0, 120) : safe.id;
      safe.id = `import-${id}`;
      safe.savedAt = Number.isFinite(safe.savedAt) ? safe.savedAt : Date.now();
      reports = [safe, ...reports.filter((r) => r.id !== safe.id)].slice(0, MAX_REPORTS);
      imported++;
    }
    storage.setItem(KEY, JSON.stringify(reports));
    return { reports, imported, skipped: payload.reports.length - valid.length };
  }
  function remove(id, storage) {
    const reports = load(storage).filter((r) => r.id !== id);
    storage.setItem(KEY, JSON.stringify(reports));
    return reports;
  }
  const api = { KEY, MAX_REPORTS, summarize, analyzeGameFrames, load, save, compare, compareGame, validateImportedReport, importPayload, remove };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.RedlineSessionHistory = api;
})(typeof window !== 'undefined' ? window : globalThis);
