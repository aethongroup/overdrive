(function (root) {
  'use strict';
  const finite = Number.isFinite;
  function percentile(values, p) {
    const sorted = values.filter(finite).sort((a, b) => a - b);
    if (!sorted.length) return null;
    return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
  }
  function analyze(report, gameName, bucketCount = 12) {
    if (!report || !Array.isArray(report.games) || typeof gameName !== 'string') {
      return { status: 'insufficient-data', buckets: [], sampleCount: 0, message: 'Choose a saved report containing frame-time samples.' };
    }
    const game = report.games.find((item) => item && item.name === gameName);
    const timeline = game && Array.isArray(game.timeline) ? game.timeline : [];
    const valid = timeline.filter((item) => item && finite(item.frameMs) && item.frameMs > 0 && item.frameMs <= 1000);
    const count = Math.max(3, Math.min(24, Number.isInteger(bucketCount) ? bucketCount : 12));
    if (valid.length < count) {
      return { status: 'insufficient-data', buckets: [], sampleCount: valid.length,
        message: `Need at least ${count} valid frame-time samples; this report has ${valid.length}.` };
    }
    const times = valid.map((item) => item.t).filter(finite);
    const hasClock = times.length === valid.length && Math.max(...times) > Math.min(...times);
    const start = hasClock ? Math.min(...times) : 0;
    const end = hasClock ? Math.max(...times) : valid.length - 1;
    const span = Math.max(1, end - start);
    const buckets = Array.from({ length: count }, () => []);
    valid.forEach((item, index) => {
      const position = hasClock ? (item.t - start) / span : index / Math.max(1, valid.length - 1);
      const slot = Math.min(count - 1, Math.max(0, Math.floor(position * count)));
      buckets[slot].push(item);
    });
    const results = buckets.map((items, index) => {
      const frames = items.map((item) => item.frameMs);
      const avgFrameMs = frames.length ? frames.reduce((a, b) => a + b, 0) / frames.length : null;
      const threshold = Math.max(33.3, percentile(frames, 50) * 2 || 33.3);
      const spikes = frames.filter((value) => value >= threshold).length;
      const fpsValues = items.map((item) => finite(item.fps) && item.fps >= 0 ? item.fps : (item.frameMs > 0 ? 1000 / item.frameMs : null)).filter(finite);
      return {
        index, samples: items.length,
        avgFps: fpsValues.length ? +(fpsValues.reduce((a, b) => a + b, 0) / fpsValues.length).toFixed(1) : null,
        avgFrameMs: avgFrameMs === null ? null : +avgFrameMs.toFixed(2),
        p95FrameMs: percentile(frames, 95),
        spikeRatePct: frames.length ? +(spikes / frames.length * 100).toFixed(1) : null
      };
    });
    const populated = results.filter((bucket) => bucket.samples > 0);
    const allFps = populated.map((bucket) => bucket.avgFps).filter(finite);
    const peak = populated.reduce((best, item) => !best || item.p95FrameMs > best.p95FrameMs ? item : best, null);
    const firstHalf = populated.filter((item) => item.index < count / 2).map((item) => item.avgFps).filter(finite);
    const secondHalf = populated.filter((item) => item.index >= count / 2).map((item) => item.avgFps).filter(finite);
    const avg = (arr) => arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null;
    const firstAvg = avg(firstHalf), secondAvg = avg(secondHalf);
    const trendPct = firstAvg > 0 && secondAvg !== null ? +((secondAvg - firstAvg) / firstAvg * 100).toFixed(1) : null;
    return {
      status: 'analyzed', sampleCount: valid.length, buckets: results,
      averageFps: allFps.length ? +(avg(allFps)).toFixed(1) : null,
      worstBucket: peak ? peak.index + 1 : null,
      worstP95FrameMs: peak ? peak.p95FrameMs : null,
      firstHalfFps: firstAvg === null ? null : +firstAvg.toFixed(1),
      secondHalfFps: secondAvg === null ? null : +secondAvg.toFixed(1),
      trendPct,
      message: trendPct !== null && trendPct <= -10
        ? 'Average FPS was lower in the second half of this session; this is a trend indicator, not proof of thermal or hardware throttling.'
        : trendPct !== null && trendPct >= 10
          ? 'Average FPS was higher in the second half of this session; confirm with another run.'
          : 'No large first-half versus second-half FPS shift was detected in this session.'
    };
  }
  const api = { analyze };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.RedlinePerformanceTimeline = api;
})(typeof window !== 'undefined' ? window : globalThis);
