// Shared by the real overlay and the theme previews. Builds the overlay DOM for a theme from one sample.
(function () {
  const v = (x, u = '') => (x === null || x === undefined ? 'n/a' : x + u);
  function rows(t, s) {
    const g = (s.gpus && s.gpus[0]) || {};
    const f = s.fps;
    const map = {
      fps: ['FPS', f ? f.fps : '--', f ? 'fps' : '', f ? Math.min(100, f.fps / 1.44) : 0],
      frame: ['Frame', f ? f.frameMs : 'n/a', f ? 'ms' : '', 0],
      cpu: ['CPU', Math.round(s.cpu.load), '%', s.cpu.load],
      cputemp: ['CPU temp', v(s.cpu.tempC), s.cpu.tempC == null ? '' : '°C', s.cpu.tempC || 0],
      gpu: ['GPU', v(g.load), g.load == null ? '' : '%', g.load || 0],
      gputemp: ['GPU temp', v(g.tempC), g.tempC == null ? '' : '°C', g.tempC || 0],
      vram: ['VRAM', g.vramUsedMB == null ? 'n/a' : Math.round(g.vramUsedMB / 102.4) / 10, g.vramUsedMB == null ? '' : 'GB', g.vramTotalMB ? (g.vramUsedMB / g.vramTotalMB) * 100 : 0],
      ram: ['RAM', Math.round(s.ram.pct), '%', s.ram.pct],
      power: ['GPU power', v(g.powerW), g.powerW == null ? '' : 'W', 0],
      clock: ['GPU clock', v(g.coreMHz), g.coreMHz == null ? '' : 'MHz', 0],
      time: ['Time', new Date().toTimeString().slice(0, 5), '', 0]
    };
    return t.fields.map((k) => ({ k, label: map[k][0], val: map[k][1], unit: map[k][2], pct: map[k][3] }));
  }
  function draw(el, t, s, scale) {
    const c = t.css; el.className = 'ov ' + t.layout;
    el.style.cssText = `--bg:${c.bg};--fg:${c.fg};--ac:${c.accent};--bd:${c.border};--ft:${c.font};--r:${c.radius};zoom:${scale || 1}`;
    const r = rows(t, s); const brand = '<div class="brand">OVERDRIVE<small>AETHON</small></div>';
    const item = (x) => `<div class="it ${x.k}"><span class="l">${x.label}</span><span class="n">${x.val}<i>${x.unit}</i></span>${t.layout === 'hud' && x.pct ? `<span class="b"><u style="width:${Math.min(100, x.pct)}%"></u></span>` : ''}</div>`;
    if (t.layout === 'big') el.innerHTML = `<div class="fpsbig">${r[0].val}<small>FPS</small></div>`;
    else el.innerHTML = (t.layout === 'bar' || t.layout === 'side' ? '' : brand) + r.map(item).join('');
  }
  window.OVR = { draw };
})();
