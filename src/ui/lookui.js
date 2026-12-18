// REDLINE — the Look picker. Everything the user can change about the look lives here and nowhere else:
// the in-game overlay look, the dashboard layout, and day/night. Each choice applies on click, with no
// restart and no game restart, and each is remembered per program (localStorage for the two that are
// renderer-only; the overlay look is saved by the main process through od.setOverlay, the same store the
// Styles grid already uses).
'use strict';
(function () {
  const $ = (id) => document.getElementById(id);
  const KEY_MODE = 'rl.look.mode', KEY_DASH = 'rl.look.dash';
  const LOOKS = [
    ['look-04', '04 · Pin Cards', 'Four floating cards, drag and pin, 12% when idle'],
    ['look-dock', 'T1 · Dock', 'One raised dock at the bottom centre'],
    ['look-column', 'T2 · Column', 'One narrow column on the left edge'],
    ['look-hero', 'T3 · Hero', 'Frame rate huge, three chips under it'],
    ['look-outline', 'T4 · Outline', 'Hairlines only, nothing filled'],
    ['look-ribbon', 'T5 · Ribbon', 'One ribbon across the top edge'],
    ['look-duo', 'T6 · Duo', 'Two cards only: frame rate and temperatures']
  ];
  const DASH = [
    ['timeline', 'Timeline', 'The frame-time line is the page, four cards under it'],
    ['wall', 'Wall', 'Every reading at once as a grid of cards'],
    ['monitor', 'Monitor', 'One dense table of rows, fastest to scan']
  ];
  const mode = () => localStorage.getItem(KEY_MODE) === 'light' ? 'light' : 'dark';
  const dash = () => localStorage.getItem(KEY_DASH) || 'timeline';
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
    LOOKS.forEach(([id, name, note]) => {
      const d = document.createElement('div');
      d.className = 'lk'; d.dataset.id = id;
      d.innerHTML = '<h4>' + name + '</h4><div class="pv"></div><small>' + note + '</small>';
      const pv = d.querySelector('.pv');
      const ov = document.createElement('div');
      ov.className = 'ov'; pv.appendChild(ov);
      const list = window.__OVTHEMES || window.ALL_THEMES || [];
      const t = list.find((x) => x.id === lookId(id)) || list.find((x) => x.id === id);
      if (t && window.OVR) {
        const k = Math.min(1, 186 / t.size[0], 104 / t.size[1]);
        OVR.draw(ov, t, sample(), k);
      }
      d.onclick = async () => {
        const chosen = lookId(id);
        if (window.od && od.setOverlay) { try { await od.setOverlay({ theme: chosen }); } catch (e) {} }
        document.querySelectorAll('#lkLooks .lk').forEach((x) => x.classList.toggle('on', x.dataset.id === id));
        const s = $('lkMsg'); if (s) s.textContent = name + ' applied to the overlay, ' + mode() + '.';
      };
      host.appendChild(d);
    });
    const dh = $('lkDash');
    if (dh) {
      dh.innerHTML = '';
      DASH.forEach(([id, name, note]) => {
        const b = document.createElement('button');
        b.className = 'ghost'; b.dataset.dash = id; b.innerHTML = '<b>' + name + '</b><br><span style="font-size:11px;opacity:.7">' + note + '</span>';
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
