(function (root) {
  'use strict';
  const finite = (v) => Number.isFinite(v);
  const pctChange = (before, after) => finite(before) && before > 0 && finite(after) ? ((after - before) / before) * 100 : null;
  function analyze(reports) {
    const validReports = (Array.isArray(reports) ? reports : [])
      .filter((r) => r && finite(r.savedAt) && Array.isArray(r.games))
      .slice().sort((a, b) => a.savedAt - b.savedAt);
    const byGame = new Map();
    for (const report of validReports) {
      for (const game of report.games) {
        if (!game || typeof game.name !== 'string' || !game.name.trim()) continue;
        const fps = game.fps && game.fps.avg;
        const count = game.fps && game.fps.count;
        if (!finite(fps) || fps <= 0 || !finite(count) || count < 10) continue;
        if (!byGame.has(game.name)) byGame.set(game.name, []);
        byGame.get(game.name).push({ report, game });
      }
    }
    const results = [];
    for (const [name, sessions] of byGame) {
      if (sessions.length < 2) continue;
      const previous = sessions[sessions.length - 2];
      const latest = sessions[sessions.length - 1];
      const fpsChangePct = pctChange(previous.game.fps.avg, latest.game.fps.avg);
      const p95ChangePct = pctChange(previous.game.p95FrameMs, latest.game.p95FrameMs);
      const spikeDeltaPp = finite(previous.game.spikeRatePct) && finite(latest.game.spikeRatePct)
        ? latest.game.spikeRatePct - previous.game.spikeRatePct : null;
      const degradedSignals = [
        fpsChangePct !== null && fpsChangePct <= -8,
        p95ChangePct !== null && p95ChangePct >= 10,
        spikeDeltaPp !== null && spikeDeltaPp >= 5
      ].filter(Boolean).length;
      const improvedSignals = [
        fpsChangePct !== null && fpsChangePct >= 8,
        p95ChangePct !== null && p95ChangePct <= -10,
        spikeDeltaPp !== null && spikeDeltaPp <= -5
      ].filter(Boolean).length;
      let status = 'stable-or-inconclusive';
      if ((fpsChangePct !== null && fpsChangePct <= -12) || degradedSignals >= 2) status = 'possible-performance-regression';
      else if ((fpsChangePct !== null && fpsChangePct >= 12) || improvedSignals >= 2) status = 'possible-performance-improvement';
      const sampleCount = Math.min(previous.game.fps.count, latest.game.fps.count);
      const confidence = sampleCount >= 60 && (degradedSignals >= 2 || improvedSignals >= 2) ? 'moderate' : 'low';
      const recommendations = status === 'possible-performance-regression'
        ? ['Repeat the same game scene and graphics settings.', 'Compare background apps, driver version, power mode and temperatures.', 'Check whether resolution, frame cap or synchronization changed.']
        : status === 'possible-performance-improvement'
          ? ['Keep the same test scene and settings to confirm the improvement.', 'Save another report to verify the trend across more sessions.']
          : ['Collect another report using the same scene, resolution and graphics settings.'];
      results.push({ name, status, confidence, previousAt: previous.report.savedAt, latestAt: latest.report.savedAt,
        sessionsCompared: sessions.length, sampleCount, fpsBefore: previous.game.fps.avg, fpsAfter: latest.game.fps.avg,
        fpsChangePct: fpsChangePct === null ? null : +fpsChangePct.toFixed(1),
        p95ChangePct: p95ChangePct === null ? null : +p95ChangePct.toFixed(1),
        spikeDeltaPp: spikeDeltaPp === null ? null : +spikeDeltaPp.toFixed(1), recommendations });
    }
    return results.sort((a, b) => {
      const rank = (x) => x.status === 'possible-performance-regression' ? 0 : x.status === 'possible-performance-improvement' ? 1 : 2;
      return rank(a) - rank(b) || a.name.localeCompare(b.name);
    });
  }
  const api = { analyze };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.RedlineAdaptiveIntelligence = api;
})(typeof window !== 'undefined' ? window : globalThis);
