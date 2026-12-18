// Shared by the real overlay and the style previews. Builds the overlay DOM for a style from one sample.
(function () {
  const v = (x, u = '') => (x === null || x === undefined ? 'n/a' : x + u);
  function rows(t, s) {
    const g = (s.gpus && s.gpus[0]) || {}, f = s.fps, b = s.battery;
    const map = {
      fps: ['FPS', f ? f.fps : '--', '', f ? Math.min(100, f.fps / 1.44) : 0],
      frame: ['Frame', f ? f.frameMs : 'n/a', f ? 'ms' : '', 0],
      avg: ['Avg', f ? f.avg : 'n/a', '', 0],
      low1: ['1% low', f ? f.low1 : 'n/a', '', 0],
      low01: ['0.1% low', f ? f.low01 : 'n/a', '', 0],
      minavgmax: ['Min / Avg / Max', f ? `${f.min} / ${f.avg} / ${f.max}` : 'n/a', '', 0],
      graph: ['', '', '', 0],
      cpu: ['CPU', Math.round(s.cpu.load), '%', s.cpu.load],
      cputemp: ['CPU temp', v(s.cpu.tempC), s.cpu.tempC == null ? '' : '°C', s.cpu.tempC || 0],
      cores: ['', '', '', 0],
      gpu: ['GPU', v(g.load), g.load == null ? '' : '%', g.load || 0],
      gputemp: ['GPU temp', v(g.tempC), g.tempC == null ? '' : '°C', g.tempC || 0],
      vram: ['VRAM', g.vramUsedMB == null ? 'n/a' : Math.round(g.vramUsedMB / 102.4) / 10, g.vramUsedMB == null ? '' : 'GB', g.vramTotalMB ? (g.vramUsedMB / g.vramTotalMB) * 100 : 0],
      ram: ['RAM', Math.round(s.ram.pct), '%', s.ram.pct],
      power: ['GPU power', v(g.powerW), g.powerW == null ? '' : 'W', 0],
      clock: ['GPU clock', v(g.coreMHz), g.coreMHz == null ? '' : 'MHz', 0],
      battery: ['Battery', b ? v(b.pct) : 'n/a', b ? '%' + (b.charging ? ' ⚡' : '') : '', b ? b.pct : 0],
      time: ['Time', new Date().toTimeString().slice(0, 5), '', 0]
    };
    return t.fields.map((k) => ({ k, label: map[k][0], val: map[k][1], unit: map[k][2], pct: map[k][3] }));
  }
  function graphSvg(f) {
    if (!f || !f.graph || f.graph.length < 2) return '<div class="gr"><span class="na">frame-time graph: needs PresentMon + a running game</span></div>';
    const g = f.graph, mx = Math.max(33, ...g), w = 120, h = 30;
    const pts = g.map((m, i) => `${(i / (g.length - 1)) * w},${h - (Math.min(m, mx) / mx) * (h - 2) - 1}`).join(' ');
    return `<div class="gr"><svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none"><polyline points="${pts}" fill="none" stroke="var(--ac)" stroke-width="1.3" vector-effect="non-scaling-stroke"/></svg></div>`;
  }
  function coresHtml(s) {
    const c = (s.cpu.perCore || []).slice(0, 16);
    return `<div class="cores">${c.map((p) => `<u style="height:${Math.max(6, p)}%"></u>`).join('')}</div>`;
  }
  function draw(el, t, s, scale) {
    const c = t.css; el.className = 'ov ' + t.layout;
    el.dataset.theme = t.id || '';
    el.style.cssText = `--bg:${c.bg};--fg:${c.fg};--ac:${c.accent};--bd:${c.border};--ft:${c.font};--r:${c.radius};--gl:${c.glow};--lb:${c.labelAlpha};--ho:${c.haloShadow};zoom:${scale || 1}`;
    const r = rows(t, s); const brand = '<div class="brand">REDLINE</div>';
    const item = (x) => {
      if (x.k === 'graph') return graphSvg(s.fps);
      if (x.k === 'cores') return coresHtml(s);
      return `<div class="it ${x.k}"><span class="l">${x.label}</span><span class="n">${x.val}<i>${x.unit}</i></span>${t.layout === 'hud' && x.pct ? `<span class="b"><u style="width:${Math.min(100, x.pct)}%"></u></span>` : ''}</div>`;
    };
    const L = t.layout;
    if (L === 'big') el.innerHTML = `<div class="fpsbig">${r[0].val}<small>FPS</small></div>`;
    else if (L === 'hero') el.innerHTML = `<div class="fpsbig">${r[0].val}<small>FPS</small></div>` + graphSvg(s.fps) + r.slice(1).filter((x) => x.k !== 'graph').map(item).join('');
    else if (L === 'outline') el.innerHTML = r.map((x) => `<div class="it ${x.k}"><span class="l">${x.label}</span><span class="n">${x.val}<i>${x.unit}</i></span></div>`).join('');
    else if (L === 'cards' || L === 'column' || L === 'dock' || L === 'ribbon' || L === 'duo') el.innerHTML = (L === 'dock' || L === 'ribbon' ? '' : brand) + r.map(item).join('');
    else el.innerHTML = (L === 'bar' || L === 'side' ? '' : brand) + r.map(item).join('');
  }
  window.OVR = { draw };
})();
