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

  // ---- the wider look library: each entry builds its own shape from the same rows ----
  const at = (r, k) => r.find((x) => x.k === k) || { label: '', val: '', unit: '', pct: 0 };
  const gr = (s) => (s.fps && s.fps.graph) || [];
  const NEW = {};
  NEW.arc = (t, r, s) => {
    const f = at(r, 'fps'), p = Math.min(100, f.pct || 0), LEN = 283;
    return `<div class="ar"><svg viewBox="0 0 200 106"><path class="tr" d="M10,96 A90,90 0 0 1 190,96"/><path class="fl" d="M10,96 A90,90 0 0 1 190,96" stroke-dasharray="${(p / 100 * LEN).toFixed(1)} ${LEN}"/></svg><div class="ar-c"><b>${f.val}</b><i>FPS</i></div></div><div class="ar-k">${r.slice(1).map((x) => `<span>${x.label} <b>${x.val}${x.unit}</b></span>`).join('')}</div>`;
  };
  NEW.ring = (t, r, s) => {
    const f = at(r, 'fps'), p = Math.min(100, f.pct || 0), C = 390;
    return `<div class="rg"><svg viewBox="0 0 160 160"><circle class="tr" cx="80" cy="80" r="62"/><circle class="fl" cx="80" cy="80" r="62" stroke-dasharray="${(p / 100 * C).toFixed(1)} ${C}"/></svg><div class="rg-c"><b>${f.val}</b><i>FPS</i></div></div><div class="rg-k">${r.slice(1).map((x) => `<span>${x.label}<b>${x.val}${x.unit}</b></span>`).join('')}</div>`;
  };
  NEW.dial = (t, r, s) => {
    const f = at(r, 'fps'), p = Math.min(100, f.pct || 0), a = -90 + p * 1.8;
    const ticks = Array.from({ length: 21 }, (_, i) => `<u style="transform:rotate(${-90 + i * 9}deg)"></u>`).join('');
    return `<div class="dl"><div class="dl-f">${ticks}<i class="nd" style="transform:rotate(${a.toFixed(1)}deg)"></i><s></s></div><div class="dl-n"><b>${f.val}</b><small>FPS</small></div></div><div class="dl-k">${r.slice(1).map((x) => `<span>${x.label} <b>${x.val}${x.unit}</b></span>`).join('')}</div>`;
  };
  NEW.wheel = (t, r, s) => {
    const f = at(r, 'fps'), v = r.slice(1, 4), rs = [64, 47, 30];
    return `<div class="wh"><svg viewBox="0 0 160 160">${v.map((x, i) => { const C = 2 * Math.PI * rs[i]; return `<circle class="tr" cx="80" cy="80" r="${rs[i]}"/><circle class="fl f${i}" cx="80" cy="80" r="${rs[i]}" stroke-dasharray="${(Math.min(100, x.pct || 0) / 100 * C).toFixed(1)} ${C.toFixed(1)}"/>`; }).join('')}</svg><div class="wh-c"><b>${f.val}</b><i>FPS</i></div></div><div class="wh-k">${v.map((x, i) => `<span class="k${i}">${x.label} <b>${x.val}${x.unit}</b></span>`).join('')}</div>`;
  };
  NEW.bars = (t, r, s) => `<div class="bs">${r.map((x) => `<div class="b"><b>${x.val}${x.unit}</b><u style="height:${Math.max(4, Math.min(100, x.pct || 0))}%"></u><span>${x.label}</span></div>`).join('')}</div>`;
  NEW.ruler = (t, r, s) => `<div class="rl">${r.map((x, i) => `<div class="t" style="padding-left:${i * 14}px"><i></i><span>${x.label}</span><b>${x.val}${x.unit}</b></div>`).join('')}</div>`;
  NEW.mirror = (t, r, s) => `<div class="mr">${r.map((x) => `<div class="m"><span>${x.label}</span><div class="mb"><i style="width:${Math.min(100, x.pct || 0)}%"></i></div><b>${x.val}${x.unit}</b></div>`).join('')}</div>`;
  NEW.segments = (t, r, s) => `<div class="sg">${r.map((x) => `<div class="s"><b>${x.val}<i>${x.unit}</i></b><span>${x.label}</span><u style="width:${Math.min(100, x.pct || 0)}%"></u></div>`).join('')}</div>`;
  NEW.tabs = (t, r, s) => `<div class="tbs">${r.map((x, i) => `<b class="${i === 0 ? 'on' : ''}">${x.label}</b>`).join('')}</div><div class="tbl">${r.map((x) => `<span>${x.val}<i>${x.unit}</i></span>`).join('')}</div>`;
  NEW.table = (t, r, s) => `<div class="tbt"><div class="h"><span>reading</span><span>now</span></div>${r.map((x) => `<div class="rw"><span>${x.label}</span><span>${x.val}<i>${x.unit}</i></span></div>`).join('')}</div>`;
  NEW.split = (t, r, s) => `<div class="sp"><div class="sp-l"><b>${r[0].val}</b><i>FPS</i></div><div class="sp-r">${r.slice(1).map((x) => `<div class="q"><span>${x.label}</span><b>${x.val}${x.unit}</b></div>`).join('')}</div></div>`;
  NEW.cells = (t, r, s) => `<div class="cl">${r.map((x) => `<div class="c"><span>${x.label}</span><b>${x.val}<i>${x.unit}</i></b></div>`).join('')}</div>`;
  NEW.pill = (t, r, s) => `<div class="pl"><b>${r[0].val}</b><i>FPS</i><span class="d">${r.slice(1).map((x) => `<u>${x.val}</u>`).join('')}</span></div>`;
  NEW.stack = (t, r, s) => `<div class="st">${r.map((x) => `<div class="p"><span>${x.label}</span><b>${x.val}${x.unit}</b></div>`).join('')}</div>`;
  NEW.orbit = (t, r, s) => {
    const pos = [[42, 2], [2, 74], [76, 74]];
    return `<div class="or"><div class="c"><b>${r[0].val}</b><i>FPS</i></div>${r.slice(1).map((x, i) => `<div class="s" style="left:${pos[i][0]}%;top:${pos[i][1]}%"><b>${x.val}${x.unit}</b><span>${x.label}</span></div>`).join('')}</div>`;
  };
  NEW.tags = (t, r, s) => `<div class="tg"><i class="an"></i>${r.map((x, i) => `<div class="g" style="top:${6 + i * 34}px"><span>${x.label}</span><b>${x.val}${x.unit}</b></div>`).join('')}</div>`;
  NEW.editorial = (t, r, s) => `<div class="ed"><b>${r[0].val}</b><i>${r[0].label}</i><hr><div class="u">${r.slice(1).map((x) => `<span>${x.label} <b>${x.val}${x.unit}</b></span>`).join('')}</div></div>`;
  NEW.score = (t, r, s) => `<div class="sc"><div class="n"><b>${r[0].val}</b><i>FPS</i></div><div class="c">${r.slice(1).map((x) => `<div><b>${x.val}${x.unit}</b><span>${x.label}</span></div>`).join('')}</div></div>`;
  NEW.block = (t, r, s) => `<div class="bk"><b>${r[0].val}</b><i>FPS</i></div><div class="bk2">${r.slice(1).map((x) => `<span>${x.label} <b>${x.val}${x.unit}</b></span>`).join('')}</div>`;
  NEW.ladder = (t, r, s) => `<div class="ld">${r.map((x, i) => `<div class="rw" style="padding-left:${i * 18}px"><span>${x.label}</span><b>${x.val}${x.unit}</b></div>`).join('')}</div>`;
  NEW.axis = (t, r, s) => {
    const g = gr(s), mx = Math.max(33, ...g, 1), W = 132, H = 58;
    const pts = g.length > 1 ? g.map((m, i) => `${((i / (g.length - 1)) * W).toFixed(1)},${(H - (Math.min(m, mx) / mx) * (H - 2) - 1).toFixed(1)}`).join(' ') : '';
    return `<div class="ax"><svg viewBox="0 0 160 76"><path class="axl" d="M22,2 V${H} H156"/><text x="0" y="10">${Math.round(mx)}</text><text x="6" y="${H + 4}">0</text>${pts ? `<polyline points="${pts}" transform="translate(22,2)"/>` : ''}</svg><div class="ax-k">${r.map((x) => `<span>${x.label} <b>${x.val}${x.unit}</b></span>`).join('')}</div></div>`;
  };
  NEW.wave = (t, r, s) => {
    const g = gr(s), mx = Math.max(33, ...g, 1), W = 200, H = 48;
    const d = g.length > 1 ? g.map((m, i) => `${i ? 'L' : 'M'}${((i / (g.length - 1)) * W).toFixed(1)},${(H - (Math.min(m, mx) / mx) * (H - 4) - 2).toFixed(1)}`).join(' ') : `M0,${H / 2} L${W},${H / 2}`;
    return `<div class="wv"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><path d="${d}"/></svg><div class="wv-n"><b>${r[0].val}</b><i>FPS</i></div></div>`;
  };
  NEW.tape = (t, r, s) => `<div class="tp">${r.map((x) => `<span>${x.label} <b>${x.val}${x.unit}</b></span>`).join('<i>/</i>')}</div>`;
  NEW.strip = (t, r, s) => `<div class="sr"><div class="fr">${Array.from({ length: 14 }, (_, i) => `<u style="height:${24 + ((i * 37) % 11) * 4}%"></u>`).join('')}</div><div class="cp">${r.map((x) => `<span>${x.label} <b>${x.val}${x.unit}</b></span>`).join('')}</div></div>`;
  NEW.hex = (t, r, s) => `<div class="hx"><div class="h"><b>${r[0].val}</b><i>FPS</i></div><div class="hc">${r.slice(1).map((x) => `<div class="c"><span>${x.label}</span><b>${x.val}${x.unit}</b></div>`).join('')}</div></div>`;
  NEW.notch = (t, r, s) => `<div class="nt"><b>${r[0].val}</b><i>FPS</i><div class="k">${r.slice(1).map((x) => `<span>${x.label} <b>${x.val}${x.unit}</b></span>`).join('')}</div></div>`;
  NEW.term = (t, r, s) => `<div class="tm"><div class="hd">redline@local:~$</div>${r.map((x) => `<div class="ln"><i>&gt;</i><span>${x.label}</span><b>${x.val}${x.unit}</b></div>`).join('')}<div class="cur"></div></div>`;
  NEW.matrix = (t, r, s) => `<div class="mx"><div class="dots">${Array.from({ length: 40 }, (_, i) => `<u class="${i % 3 ? '' : 'on'}"></u>`).join('')}</div><div class="n"><b>${r[0].val}</b><i>FPS</i></div><div class="k">${r.slice(1).map((x) => `<span>${x.label} <b>${x.val}${x.unit}</b></span>`).join('')}</div></div>`;
  NEW.bracket = (t, r, s) => `<div class="br"><i class="c1"></i><i class="c2"></i><i class="c3"></i><i class="c4"></i><b>${r[0].val}</b><i class="u">FPS</i><div class="k">${r.slice(1).map((x) => `<span>${x.label} <b>${x.val}${x.unit}</b></span>`).join('')}</div></div>`;
  NEW.columns = (t, r, s) => `<div class="cm">${r.map((x) => `<div class="c"><b>${x.val}<i>${x.unit}</i></b><span>${x.label}</span></div>`).join('')}</div>`;

  function draw(el, t, s, scale) {
    const c = t.css; el.className = 'ov ' + t.layout;
    el.dataset.theme = t.id || '';
    el.style.cssText = `--bg:${c.bg};--fg:${c.fg};--ac:${c.accent};--ac2:${c.accentText || c.accent};--bd:${c.border};--ft:${c.font};--r:${c.radius};--gl:${c.glow};--lb:${c.labelAlpha};--ho:${c.haloShadow};zoom:${scale || 1}`;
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
    else if (NEW[L]) el.innerHTML = NEW[L](t, r, s);
    else el.innerHTML = (L === 'bar' || L === 'side' ? '' : brand) + r.map(item).join('');
  }
  window.OVR = { draw };
})();
