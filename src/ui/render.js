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


  // ---- the ten directions, 2026-12-20. Each one answers a different question about what an overlay is for, so
  // none of them is a repaint of the one above it. Everything here is drawn from the same live sample the rest of
  // the gallery uses, so a direction shows the machine's real readings and never a mock-up. ----
  const DIR = {};
  // A frame-time line as an SVG path across w x h, clamped to the worst frame in the window.
  const line = (g, w, h, pad) => {
    if (!g || g.length < 2) return '';
    const mx = Math.max(33, ...g), top = pad || 1;
    return g.map((m, i) => `${i ? 'L' : 'M'}${((i / (g.length - 1)) * w).toFixed(1)} ${(h - top - (Math.min(m, mx) / mx) * (h - top * 2)).toFixed(1)}`).join(' ');
  };
  const big = (r, k) => at(r, k);
  const rest = (r, keys) => keys.map((k) => { const x = at(r, k); return `<span>${x.label} <b>${x.val}${x.unit}</b></span>`; }).join('');

  // 01 ONE NUMBER: the frame rate alone on an opaque plate. The rest is behind a held key, and after eight seconds
  // of steady frames the plate folds to a bar.
  DIR.one = (t, r, s) => {
    const f = r[0];
    return `<div class="o1n"><b>${f.val}</b><i>fps</i></div>` +
      `<div class="o1k">${rest(r, ['low1', 'gpu', 'cpu', 'gputemp'])}</div>` +
      `<div class="o1h">HOLD CTRL+SHIFT+O FOR THE REST</div>`;
  };
  // 02 LOUPE: the frame trace under a magnifier, the number at the centre of the glass.
  DIR.loupe = (t, r, s) => {
    const f = r[0], fr = at(r, 'frame');
    const ticks = Array.from({ length: 60 }, (_, i) => { const a = (i / 60) * Math.PI * 2, r1 = 97, r2 = i % 5 ? 92 : 88; return `<line x1="${(100 + Math.cos(a) * r1).toFixed(1)}" y1="${(100 + Math.sin(a) * r1).toFixed(1)}" x2="${(100 + Math.cos(a) * r2).toFixed(1)}" y2="${(100 + Math.sin(a) * r2).toFixed(1)}"/>`; }).join('');
    return `<div class="lp"><div class="rim"></div><svg class="tk" viewBox="0 0 200 200">${ticks}</svg><div class="face">` +
      `<svg viewBox="0 0 100 40" preserveAspectRatio="none"><polyline points="${(gr(s) || []).map((m, i, a) => `${(i / Math.max(1, a.length - 1) * 100).toFixed(1)},${(38 - Math.min(m, 33) / 33 * 34).toFixed(1)}`).join(' ')}"/></svg>` +
      `<div class="cen"><b>${f.val}</b><i>FPS</i><s>${fr.val}${fr.unit ? ' ' + fr.unit : ''}</s></div></div></div>`;
  };
  // 03 BASELINE: one quiet line at the bottom edge over a scrim.
  DIR.base = (t, r, s) => {
    const f = r[0], fr = at(r, 'frame'), g = at(r, 'gpu'), c = at(r, 'cpu');
    return `<div class="bl"><b>${f.val}<i>fps</i></b><span>FRAME <u>${fr.val}${fr.unit}</u></span>` +
      `<span>GPU <u>${g.val}${g.unit}</u></span><span>CPU <u>${c.val}${c.unit}</u></span></div>`;
  };
  // 04 TRACE: every frame as one outlined line, with a dark under-stroke so it needs no plate behind it.
  DIR.trace = (t, r, s) => {
    const f = r[0], fr = at(r, 'frame'), low = at(r, 'low1'), W = 560, H = 150;
    const g = gr(s) || [];
    const mx = Math.max(33, ...g), peak = g.length ? Math.max(...g) : 0;
    return `<div class="tc"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">` +
      `<path class="u" d="${line(g, W, H, 10)}"/><path class="p" d="${line(g, W, H, 10)}"/></svg>` +
      `<div class="th"><b>${f.val}</b><i>FPS</i></div>` +
      `<div class="tn">${fr.val}${fr.unit ? ' ' + fr.unit : ''}${peak ? ' · WORST ' + peak.toFixed(1) + ' ms' : ''}</div>` +
      `<div class="tf">1% LOW ${low.val}${low.unit}</div></div>`;
  };
  // 05 SHELF: a soft card holding the number, a sparkline and one pill.
  DIR.shelf = (t, r, s) => {
    const f = r[0], g = at(r, 'gputemp'), W = 300, H = 34;
    return `<div class="sh"><b>${f.val}<i>fps</i></b><div class="pill"><u></u>${g.val}${g.unit}</div></div>` +
      `<div class="spk"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><path d="${line(gr(s), W, H, 3)}"/></svg></div>` +
      `<div class="ft"><span>${rest(r, ['low1', 'cpu'])}</span><span>LIVE</span></div>`;
  };
  // 06 VERDICT: a paper card that says the thing in words, with the numbers under it.
  DIR.verdict = (t, r, s) => {
    const f = r[0], low = at(r, 'low1'), fr = at(r, 'frame'), n = Number(f.val);
    const head = n >= 120 ? 'Holding ' + f.val + ' fps' : n >= 60 ? 'Holding ' + f.val + ' fps' : n > 0 ? 'Down to ' + f.val + ' fps' : 'No frame data yet';
    const why = n >= 120 ? 'Frames are landing on time. Nothing to fix.' : n >= 60 ? 'Playable. The 1% low is where it stutters.' : n > 0 ? 'Below 60. Check the 1% low and the frame time.' : 'PresentMon is not running, so there is nothing to judge.';
    return `<div class="vd">${head}</div><div class="vs">${why}</div>` +
      `<div class="vr"><div><b>${fr.val}</b><span>FRAME ${fr.unit || 'MS'}</span></div><div><b>${low.val}</b><span>1% LOW</span></div><div><b>${at(r, 'gpu').val}${at(r, 'gpu').unit}</b><span>GPU</span></div></div>`;
  };
  // 07 GAUGE: a needle instrument, 270 degrees of travel, the number under the hub.
  DIR.gauge = (t, r, s) => {
    // The dial is an instrument, so its scale is the frame rate's own: 0 to 240 fps across 270 degrees, not a
    // percentage of some other bar's ceiling.
    const f = r[0], fps = Number(f.val);
    const p = isFinite(fps) ? Math.max(0, Math.min(100, (fps / 240) * 100)) : 0;
    const cx = 100, cy = 100, R = 78, a0 = 135, sweep = 270;
    const pt = (a, r0) => [cx + r0 * Math.cos((a * Math.PI) / 180), cy + r0 * Math.sin((a * Math.PI) / 180)];
    const arc = (from, to, r0) => { const [x1, y1] = pt(from, r0), [x2, y2] = pt(to, r0); return `M${x1.toFixed(1)} ${y1.toFixed(1)} A${r0} ${r0} 0 ${to - from > 180 ? 1 : 0} 1 ${x2.toFixed(1)} ${y2.toFixed(1)}`; };
    const ticks = Array.from({ length: 11 }, (_, i) => { const a = a0 + (sweep * i) / 10, [x1, y1] = pt(a, R - 12), [x2, y2] = pt(a, R - 20); return `<line class="tk" x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}"/>`; }).join('');
    const na = a0 + (sweep * p) / 100, [nx, ny] = pt(na, R - 26);
    return `<div class="gg"><svg viewBox="0 0 200 210"><path class="arc" d="${arc(a0, a0 + sweep, R)}"/><path class="fill" d="${arc(a0, na, R)}"/>${ticks}` +
      `<line class="nd" x1="${cx}" y1="${cy}" x2="${nx.toFixed(1)}" y2="${ny.toFixed(1)}"/><circle class="hub" cx="${cx}" cy="${cy}" r="3.4"/>` +
      `<text x="${cx}" y="${cy + 22}" text-anchor="middle" font-size="9" fill="currentColor" opacity=".5" letter-spacing="2">FPS</text></svg>` +
      `<div class="gn"><b>${f.val}</b><i>FRAME RATE</i></div></div>` +
      `<div class="gk">${rest(r, ['gputemp', 'cputemp'])}</div>`;
  };
  // 08 RAILS: the letterbox bars carry every reading and the frame-time strip. The centre of the frame is empty by
  // construction, so the overlay cannot cover the game.
  DIR.rails = (t, r, s) => {
    const f = r[0], fr = at(r, 'frame'), low = at(r, 'low1'), g = at(r, 'gpu'), c = at(r, 'cpu'), gt = at(r, 'gputemp');
    const W = 400, H = 12;
    return `<div class="rail t"><div class="k fps"><b>${f.val}</b>FPS</div>` +
      `<div class="k">FRAME <b>${fr.val}<i>${fr.unit}</i></b></div><div class="k">1% LOW <b>${low.val}</b></div>` +
      `<div class="k">GPU <b>${g.val}<i>${g.unit}</i></b></div><div class="k">CPU <b>${c.val}<i>${c.unit}</i></b></div>` +
      `<div class="k">TEMP <b>${gt.val}<i>${gt.unit}</i></b></div><div class="rt">REDLINE</div></div>` +
      `<div class="rail b"><div class="k">FRAME TIME</div><div class="strip"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><polyline points="${(gr(s) || []).map((m, i, a) => `${(i / Math.max(1, a.length - 1) * W).toFixed(1)},${(H - Math.min(m, 33) / 33 * H).toFixed(1)}`).join(' ')}"/></svg></div>` +
      `<div class="rt">${f.app ? String(f.app).toUpperCase() : 'LIVE'}</div></div>`;
  };
  // 09 QUIET: a dot at the edge that says nothing until the reveal key is held.
  DIR.quiet = (t, r, s) => `<div class="qt"></div><div class="qc">${r.slice(0, 4).map((x) => `<div class="r"><span>${x.label}</span><b>${x.val}${x.unit}</b></div>`).join('')}</div>`;
  // 10 INK: no plate. The ink colour is measured from the scene by the main process and set on this element.
  DIR.ink = (t, r, s) => {
    const f = r[0], fr = at(r, 'frame');
    return `<div class="ik"><b>${f.val}</b><i>FPS</i></div><div class="ir">` +
      `<span>FRAME <b>${fr.val}${fr.unit}</b></span><span>1% <b>${at(r, 'low1').val}</b></span><span>GPU <b>${at(r, 'gpu').val}${at(r, 'gpu').unit}</b></span></div>`;
  };

  // 11 AURORA GLASS: the sheet's own words are "the overlay is a single glass bar; the same material as the app,
  // so the two feel like one object". So it is one bar, the readings in a row, and nothing else: the same glass
  // paint the dashboard uses, the frame rate first, then the two temperatures and the frame time.
  DIR.aurora = (t, r, s) => {
    const f = at(r, 'fps'), fr = at(r, 'frame'), gt = at(r, 'gputemp'), ct = at(r, 'cputemp');
    const cell = (x, cls) => `<div class="au-c ${cls}"><b>${x.val}<i>${x.unit}</i></b><span>${x.label}</span></div>`;
    return `<div class="au">` + cell(f, 'lead') + cell(ct, '') + cell(gt, '') + cell(fr, '') + `</div>`;
  };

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
    else if (DIR[L]) el.innerHTML = DIR[L](t, r, s);
    else if (NEW[L]) el.innerHTML = NEW[L](t, r, s);
    else el.innerHTML = (L === 'bar' || L === 'side' ? '' : brand) + r.map(item).join('');
  }
  window.OVR = { draw, DIR, line };
})();
