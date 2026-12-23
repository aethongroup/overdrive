// REDLINE — the Look picker. Everything the user can change about the look lives here and nowhere else:
// the in-game overlay look, the dashboard layout, and day/night. Each choice applies on click, with no
// restart and no game restart, and each is remembered per program (localStorage for the two that are
// renderer-only; the overlay look is saved by the main process through od.setOverlay, the same store the
// Styles grid already uses).
'use strict';
(function () {
  const $ = (id) => document.getElementById(id);
  const KEY_MODE = 'rl.look.mode', KEY_DASH = 'rl.look.dash';
  // The picker reads the look list off the themes themselves (themes.js marks each look), so a new
  // look is added in one place and appears here with its own name and note. Order is the table's order.
  const looks = () => {
    const l = window.__OVTHEMES || window.ALL_THEMES || [];
    return l.filter((x) => x.look && !/-l$/.test(x.id)).sort((a, b) => (a.order || 0) - (b.order || 0));
  };
  const DASH = [
    ['aurora', 'Aurora Glass', 'Frosted glass on coloured light, every reading a ring'],
    ['timeline', 'Timeline', 'The frame-time line is the page, four cards under it'],
    ['wall', 'Wall', 'Every reading at once as a grid of cards'],
    ['monitor', 'Monitor', 'One dense table of rows, fastest to scan']
  ];
  // Look names and notes live in themes.js in English; the program's own dictionaries carry the rest.
  // The tile translates its own text so a look added here is never left in English inside an Arabic UI.
  const tr = (x) => {
    try { const d = window.I18N_DATA && window.I18N_DATA[window.odLang ? odLang() : 'en']; return (d && d[x]) || x; } catch (e) { return x; }
  };
  const mode = () => localStorage.getItem(KEY_MODE) === 'light' ? 'light' : 'dark';
  const dash = () => localStorage.getItem(KEY_DASH) || 'aurora';
  const lookId = (id) => mode() === 'light' ? id + '-l' : id;
  const sample = () => ({
    cpu: { load: 41, tempC: 58, clockGHz: 4.9, perCore: [38, 44, 39, 51, 33, 47, 42, 36] },
    gpus: [{ load: 98, tempC: 67, vramUsedMB: 7372, vramTotalMB: 8192, powerW: 214, coreMHz: 2630, fanPct: 61, model: 'NVIDIA GeForce RTX 4070' }],
    ram: { pct: 59, usedGB: 9.4, totalGB: 16 },
    net: { rxKBs: 41, txKBs: 12 },
    disk: { readMBs: 12.4, writeMBs: 3.1 },
    fps: { fps: 142, frameMs: 7.0, avg: 142, low1: 118, low01: 104, min: 96, avg2: 142, max: 189, app: 'game.exe',
      graph: Array.from({ length: 40 }, (_, i) => 5 + ((i * 37) % 11) * 0.6) },
    battery: { pct: 84, charging: false }
  });

  function applyMode() {
    document.body.dataset.mode = mode();
    const b = $('lkModeDark'), l = $('lkModeLight');
    if (b && l) { b.classList.toggle('on', mode() === 'dark'); l.classList.toggle('on', mode() === 'light'); }
  }
  function applyDash() {
    document.body.dataset.look = dash();
    document.querySelectorAll('#lkDash button').forEach((x) => x.classList.toggle('on', x.dataset.dash === dash()));
    if (window.od && od.uiFit) setTimeout(() => od.uiFit(), 40);
  }

  function build() {
    const host = $('lkLooks');
    if (!host) return;
    host.innerHTML = '';
    looks().forEach((th) => {
      const id = th.id, name = th.name, note = th.note || '';
      const d = document.createElement('div');
      d.className = 'lk'; d.dataset.id = id;
      d.innerHTML = '<h4 dir="auto">' + tr(name) + '</h4><div class="pv"></div><small dir="auto">' + tr(note) + '</small>';
      host.appendChild(d);
      const pv = d.querySelector('.pv');
      // The preview is the look at its real pixel size, scaled to fit by a transform. A wrapper carries the
      // scaled size so the tile can centre it, and the look's own box never changes size or gets cropped:
      // a tall look shrinks to fit its card, a wide one keeps its proportions, and a phone tile is a
      // smaller copy of the same shape rather than a window cut out of it.
      const wrap = document.createElement('div');
      wrap.className = 'pvw'; pv.appendChild(wrap);
      const ov = document.createElement('div');
      ov.className = 'ov'; wrap.appendChild(ov);
      const list = window.__OVTHEMES || window.ALL_THEMES || [];
      const t = list.find((x) => x.id === lookId(id)) || list.find((x) => x.id === id);
      if (t && window.OVR) {
        OVR.draw(ov, t, sample(), 1);
        ov.style.zoom = '1';
        ov.style.width = t.size[0] + 'px';
        ov.style.height = t.size[1] + 'px';
        // Fit from the tile as it is now, and again whenever the tile changes size: the picker reflows
        // between one and two columns, and a window resize must not leave a preview sized for the old tile.
        let last = -1;
        const fit = () => {
          const w = Math.max(t.size[0], ov.scrollWidth), h = Math.max(t.size[1], ov.scrollHeight);
          // THE BOX FOLLOWS THE LOOK, SO THE FIT IS MEASURED ON WIDTH ALONE. Fitting to pv.clientHeight made the
          // preview a function of a height that the preview itself sets: every short look was scaled down into a
          // 150px box and left the rest of the tile empty. The width is what the column decides; the height is the
          // look's own, scaled by the same factor.
          const k = Math.min(1, (pv.clientWidth - 14) / w);
          if (Math.abs(k - last) < 0.001) return;
          last = k;
          ov.style.transformOrigin = '0 0';
          ov.style.transform = 'scale(' + k + ')';
          wrap.style.width = (w * k) + 'px';
          wrap.style.height = (h * k) + 'px';
        };
        fit();
        requestAnimationFrame(fit);
        if (window.ResizeObserver) { const ro = new ResizeObserver(fit); ro.observe(pv); }
      }
      d.onclick = async () => {
        const chosen = lookId(id);
        if (window.od && od.setOverlay) { try { await od.setOverlay({ theme: chosen }); } catch (e) {} }
        document.querySelectorAll('#lkLooks .lk').forEach((x) => x.classList.toggle('on', x.dataset.id === id));
        const s = $('lkMsg'); if (s) s.textContent = name + ' applied to the overlay, ' + mode() + '.';
      };
    });
    const dh = $('lkDash');
    if (dh) {
      dh.innerHTML = '';
      DASH.forEach(([id, name, note]) => {
        const b = document.createElement('button');
        b.className = 'ghost'; b.dataset.dash = id; b.innerHTML = '<b>' + tr(name) + '</b><br><span style="font-size:11px;opacity:.7">' + tr(note) + '</span>';
        b.onclick = () => { localStorage.setItem(KEY_DASH, id); applyDash(); };
        dh.appendChild(b);
      });
    }
    applyMode(); applyDash();
  }

  // Mode buttons exist in the Settings tab; wire them once the document is ready.
  document.addEventListener('DOMContentLoaded', () => {
    const b = $('lkModeDark'), l = $('lkModeLight');
    if (b) b.onclick = () => { localStorage.setItem(KEY_MODE, 'dark'); applyMode(); build(); };
    if (l) l.onclick = () => { localStorage.setItem(KEY_MODE, 'light'); applyMode(); build(); };
    applyMode(); applyDash();
  });
  // app.js fills the Styles grid from od.themes(); keep the same list for the Look previews.
  window.addEventListener('load', () => {
    const fill = () => {
      if (window.__OVTHEMES || window.ALL_THEMES) return build();
      if (window.od && od.themes) {
        od.themes().then((m) => { window.ALL_THEMES = m.themes; build(); }).catch(() => build());
      } else build();
    };
    fill();
  });
  window.RL_LOOK = { build, mode, dash };
})();
