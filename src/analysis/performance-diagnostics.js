(function (root) {
  'use strict';
  const finite = (v) => typeof v === 'number' && Number.isFinite(v);
  const pct = (v) => finite(v) && v >= 0 && v <= 100;
  const median = (values) => {
    if (!values.length) return null;
    const a = values.slice().sort((x, y) => x - y), m = Math.floor(a.length / 2);
    return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
  };
  function analyzeFramePressure(samples) {
    if (!Array.isArray(samples)) throw new TypeError('Samples must be an array');
    const rows = samples.map((s) => ({
      frameMs: s && s.fps && s.fps.frameMs,
      cpu: s && s.cpu && s.cpu.load,
      gpu: s && s.gpus && s.gpus[0] && s.gpus[0].load,
      ram: s && s.ram && s.ram.pct
    })).filter((r) => finite(r.frameMs) && r.frameMs > 0 && r.frameMs <= 1000);
    if (rows.length < 5) return {
      status: 'insufficient-data', sampleCount: rows.length, spikeCount: 0,
      thresholdMs: null, spikeRatePct: null, signal: 'insufficient-data',
      cpuSpikeAvg: null, cpuNormalAvg: null, gpuSpikeAvg: null, gpuNormalAvg: null,
      ramSpikeAvg: null, ramNormalAvg: null,
      explanation: 'Collect at least five valid frame-time and hardware samples while the game is running.'
    };
    const baseline = median(rows.map((r) => r.frameMs));
    const thresholdMs = Math.max(33.3, baseline * 2);
    const spikes = rows.filter((r) => r.frameMs >= thresholdMs);
    const normal = rows.filter((r) => r.frameMs < thresholdMs);
    const avg = (arr, key) => {
      const values = arr.map((r) => r[key]).filter(pct);
      return values.length ? +(values.reduce((a, b) => a + b, 0) / values.length).toFixed(1) : null;
    };
    const cpuSpikeAvg = avg(spikes, 'cpu'), cpuNormalAvg = avg(normal, 'cpu');
    const gpuSpikeAvg = avg(spikes, 'gpu'), gpuNormalAvg = avg(normal, 'gpu');
    const ramSpikeAvg = avg(spikes, 'ram'), ramNormalAvg = avg(normal, 'ram');
    const delta = (a, b) => a === null || b === null ? null : +(a - b).toFixed(1);
    const cpuDelta = delta(cpuSpikeAvg, cpuNormalAvg);
    const gpuDelta = delta(gpuSpikeAvg, gpuNormalAvg);
    const ramDelta = delta(ramSpikeAvg, ramNormalAvg);
    let signal = 'no-clear-correlation';
    let explanation = 'Frame-time spikes were found, but the available samples do not isolate a likely component.';
    if (!spikes.length) {
      explanation = 'No frame-time spikes crossed the heuristic threshold in this sample window.';
    } else {
      const candidates = [
        { key: 'cpu', delta: cpuDelta, condition: cpuDelta !== null && cpuDelta >= 15 },
        { key: 'gpu', delta: gpuDelta, condition: gpuDelta !== null && gpuDelta >= 15 },
        { key: 'ram', delta: ramDelta, condition: ramDelta !== null && ramSpikeAvg >= 85 && ramDelta >= 10 }
      ].filter((x) => x.condition).sort((a, b) => b.delta - a.delta);
      if (candidates.length) {
        signal = `${candidates[0].key}-load-associated-spikes`;
        const names = { cpu: 'CPU utilization', gpu: 'GPU utilization', ram: 'RAM utilization' };
        explanation = `${names[candidates[0].key]} was higher during frame-time spikes than during normal frames. This is an association, not proof of a bottleneck.`;
      } else if (spikes.length / rows.length >= 0.2) {
        signal = 'frequent-frame-time-spikes';
        explanation = 'Frame-time spikes are frequent, but the available utilization samples do not reliably attribute them to CPU, GPU or memory pressure.';
      }
    }
    return {
      status: 'analyzed', sampleCount: rows.length, spikeCount: spikes.length,
      thresholdMs: +thresholdMs.toFixed(1), spikeRatePct: +(spikes.length / rows.length * 100).toFixed(1),
      cpuSpikeAvg, cpuNormalAvg, cpuDelta, gpuSpikeAvg, gpuNormalAvg, gpuDelta,
      ramSpikeAvg, ramNormalAvg, ramDelta, signal, explanation,
      disclaimer: 'Correlation is heuristic, not proof of causation. One-second sampling can miss short events; game engine, drivers, storage, background tasks, frame caps and synchronization can affect results.'
    };
  }
  function analyze(samples, options = {}) {
    if (!Array.isArray(samples)) throw new TypeError('Samples must be an array');
    const cpuHigh = finite(options.cpuHigh) ? options.cpuHigh : 85;
    const gpuHigh = finite(options.gpuHigh) ? options.gpuHigh : 90;
    const gpuLow = finite(options.gpuLow) ? options.gpuLow : 75;
    const cpuLow = finite(options.cpuLow) ? options.cpuLow : 70;
    const cpuTempHigh = finite(options.cpuTempHigh) ? options.cpuTempHigh : 90;
    const gpuTempHigh = finite(options.gpuTempHigh) ? options.gpuTempHigh : 85;
    const paired = samples.map((s) => ({ cpu: s && s.cpu && s.cpu.load, gpu: s && s.gpus && s.gpus[0] && s.gpus[0].load }))
      .filter((s) => pct(s.cpu) && pct(s.gpu));
    const cpuTemps = samples.map((s) => s && s.cpu && s.cpu.tempC).filter((v) => finite(v) && v >= 0 && v <= 150);
    const gpuTemps = samples.map((s) => s && s.gpus && s.gpus[0] && s.gpus[0].tempC).filter((v) => finite(v) && v >= 0 && v <= 150);
    const cpuAvg = paired.length ? paired.reduce((n, s) => n + s.cpu, 0) / paired.length : null;
    const gpuAvg = paired.length ? paired.reduce((n, s) => n + s.gpu, 0) / paired.length : null;
    const cpuHighPct = paired.length ? paired.filter((s) => s.cpu >= cpuHigh).length / paired.length * 100 : null;
    const gpuHighPct = paired.length ? paired.filter((s) => s.gpu >= gpuHigh).length / paired.length * 100 : null;
    const cpuHighShare = cpuHighPct !== null && cpuHighPct >= 30;
    const gpuHighShare = gpuHighPct !== null && gpuHighPct >= 30;
    let assessment = 'insufficient-data', confidence = 'low', explanation = 'Collect at least five paired CPU and GPU utilization samples while the game is running.';
    if (paired.length >= 5) {
      if (cpuHighShare && !gpuHighShare && gpuAvg <= gpuLow) {
        assessment = 'possible-cpu-pressure'; confidence = paired.length >= 30 ? 'moderate' : 'low';
        explanation = 'CPU utilization is frequently high while GPU utilization remains comparatively low. This can indicate CPU-side pressure, but per-core load, frame pacing and game-engine behavior also matter.';
      } else if (gpuHighShare && !cpuHighShare && cpuAvg <= cpuLow) {
        assessment = 'possible-gpu-pressure'; confidence = paired.length >= 30 ? 'moderate' : 'low';
        explanation = 'GPU utilization is frequently high while CPU utilization remains comparatively lower. This can indicate GPU-side pressure; resolution, graphics settings and frame caps can affect this pattern.';
      } else if (cpuHighShare && gpuHighShare) {
        assessment = 'high-load-both'; confidence = paired.length >= 30 ? 'moderate' : 'low';
        explanation = 'Both CPU and GPU are frequently heavily utilized. The samples do not isolate one limiting component.';
      } else { assessment = 'no-clear-signal'; confidence = 'low'; explanation = 'The collected utilization pattern does not show a clear CPU- or GPU-pressure signal.'; }
    }
    const coreValues = samples.flatMap((s) => s && s.cpu && Array.isArray(s.cpu.perCore) ? s.cpu.perCore.filter(pct) : []);
    const coreCount = Math.max(0, ...samples.map((s) => s && s.cpu && Array.isArray(s.cpu.perCore) ? s.cpu.perCore.length : 0));
    const perCore = Array.from({ length: coreCount }, (_, index) => {
      const loads = samples.map((s) => s && s.cpu && Array.isArray(s.cpu.perCore) ? s.cpu.perCore[index] : null).filter(pct);
      const clocks = samples.map((s) => s && s.cpu && Array.isArray(s.cpu.perCoreClockGHz) ? s.cpu.perCoreClockGHz[index] : null).filter((v) => finite(v) && v > 0 && v < 20);
      return { index: index + 1, samples: loads.length, avgLoad: loads.length ? +(loads.reduce((a, b) => a + b, 0) / loads.length).toFixed(1) : null,
        peakLoad: loads.length ? +Math.max(...loads).toFixed(1) : null, medianClockGHz: clocks.length ? +median(clocks).toFixed(2) : null };
    }).filter((c) => c.samples > 0);
    const topCores = perCore.slice().sort((a, b) => (b.avgLoad ?? -1) - (a.avgLoad ?? -1)).slice(0, 8);
    const cpuClocks = samples.map((s) => s && s.cpu && s.cpu.clockGHz).filter((v) => finite(v) && v > 0 && v < 20);
    const gpuClocks = samples.map((s) => s && s.gpus && s.gpus[0] && s.gpus[0].coreMHz).filter((v) => finite(v) && v > 0 && v < 10000);
    const thermal = [];
    const cpuHot = cpuTemps.length ? cpuTemps.filter((v) => v >= cpuTempHigh).length / cpuTemps.length * 100 : null;
    const gpuHot = gpuTemps.length ? gpuTemps.filter((v) => v >= gpuTempHigh).length / gpuTemps.length * 100 : null;
    const addThermal = (component, thresholdC, samplePct) => {
      if (samplePct === null || samplePct < 20) return;
      const severity = samplePct >= 50 ? 'high' : 'elevated';
      thermal.push({ component, thresholdC, samplePct: +samplePct.toFixed(1), severity,
        recommendation: component === 'CPU'
          ? 'Check cooler mounting, heatsink dust and case airflow; compare temperatures under a repeatable workload.'
          : 'Check GPU fans, heatsink dust and case airflow; reduce graphics load temporarily if temperatures keep rising.' });
    };
    addThermal('CPU', cpuTempHigh, cpuHot);
    addThermal('GPU', gpuTempHigh, gpuHot);
    const thermalSummary = thermal.length
      ? (thermal.some((item) => item.severity === 'high') ? 'high-thermal-indicator' : 'elevated-thermal-indicator')
      : (cpuTemps.length || gpuTemps.length ? 'no-sustained-high-temperature-indicator' : 'temperature-data-unavailable');
    const thermalRecommendations = [...new Set(thermal.map((item) => item.recommendation))];
    const frequency = {
      cpuMedianGHz: cpuClocks.length ? +median(cpuClocks).toFixed(2) : null,
      gpuMedianMHz: gpuClocks.length ? +median(gpuClocks).toFixed(0) : null,
      cpuClockSamples: cpuClocks.length, gpuClockSamples: gpuClocks.length,
      note: 'Observed clock readings are snapshots. Compare only under similar workload, power mode and temperature; no throttling state is inferred.'
    };
    const framePressure = analyzeFramePressure(samples);
    return { framePressure, sampleCount: samples.length, pairedCount: paired.length, cpuAvg: cpuAvg === null ? null : +cpuAvg.toFixed(1), gpuAvg: gpuAvg === null ? null : +gpuAvg.toFixed(1),
      cpuHighPct: cpuHighPct === null ? null : +cpuHighPct.toFixed(1), gpuHighPct: gpuHighPct === null ? null : +gpuHighPct.toFixed(1),
      cpuTempMedian: median(cpuTemps), gpuTempMedian: median(gpuTemps), thermal, thermalSummary, thermalRecommendations, assessment, confidence, explanation,
      perCoreCount: coreValues.length ? perCore.length : 0, topCores, frequency,
      disclaimer: 'Heuristic indicators only, not a confirmed bottleneck or thermal-throttling diagnosis. Temperature and frequency limits vary by CPU/GPU model and manufacturer.' };
  }
  const api = { analyze, analyzeFramePressure };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.RedlinePerformanceDiagnostics = api;
})(typeof window !== 'undefined' ? window : globalThis);
