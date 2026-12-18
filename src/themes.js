'use strict';
// Ready-made overlay styles. Built from hand-picked palettes and layouts, so every style is complete out of the box.
// layout: bar (one line) | stack (rows) | hud (rows with bars) | graph (frame-time graph) | side (narrow column) | big (huge FPS) | cores (per-core bars)
// fields: fps frame avg low1 low01 minavgmax graph cpu cputemp cores gpu gputemp vram ram power clock battery time
const { derive } = require('./legibility');
const P = (name, bg, fg, ac, bd, font, r, glow) => ({ name, bg, fg, ac, bd, font, r, glow: glow || 'none' });
const SEG = 'Segoe UI, system-ui, sans-serif', MONO = 'Consolas, Courier New, monospace', TECH = 'Bahnschrift, Segoe UI, sans-serif', ROUND = 'Trebuchet MS, Segoe UI, sans-serif';
const PAL = {
  overdrive: P('REDLINE', 'rgba(14,14,16,.9)', '#F2EDE8', '#FF8A1F', '#FF3B3099', TECH, '12px', '0 0 12px #FF3B3055'),
  cyan: P('Neon Cyan', 'rgba(0,12,20,.72)', '#c9f6ff', '#00e5ff', '#00e5ff', MONO, '4px', '0 0 10px #00e5ff99'),
  pink: P('Neon Pink', 'rgba(20,0,14,.72)', '#ffd6ee', '#ff3da6', '#ff3da6', MONO, '4px', '0 0 10px #ff3da699'),
  matrix: P('Matrix', 'rgba(0,10,0,.88)', '#33ff66', '#33ff66', '#33ff6688', MONO, '0', '0 0 8px #33ff6688'),
  glass: P('Glass', 'rgba(255,255,255,.14)', '#ffffff', '#ffffff', 'rgba(255,255,255,.35)', SEG, '18px'),
  paper: P('Paper', 'rgba(250,248,242,.94)', '#1d2330', '#d9480f', '#1d233033', SEG, '10px'),
  crimson: P('Crimson', 'rgba(18,4,6,.86)', '#ffe3e6', '#ff3b4e', '#ff3b4e88', TECH, '6px', '0 0 10px #ff3b4e66'),
  amber: P('Amber CRT', 'rgba(14,8,0,.88)', '#ffcf7a', '#ffb000', '#ffb00088', MONO, '2px', '0 0 8px #ffb00077'),
  sunset: P('Sunset', 'rgba(30,10,30,.84)', '#ffe9f1', '#ff8a5c', '#ff5c8a99', ROUND, '16px', '0 0 12px #ff5c8a55'),
  ocean: P('Ocean', 'rgba(2,16,34,.84)', '#d6efff', '#38bdf8', '#38bdf877', SEG, '14px'),
  forest: P('Forest', 'rgba(6,20,12,.86)', '#e0f5e6', '#4ade80', '#4ade8077', SEG, '12px'),
  royal: P('Royal', 'rgba(14,8,34,.86)', '#ece6ff', '#a78bfa', '#a78bfa99', SEG, '14px', '0 0 12px #a78bfa55'),
  ice: P('Ice', 'rgba(220,240,255,.88)', '#0b2540', '#0284c7', '#0284c755', SEG, '12px'),
  graphite: P('Graphite', 'rgba(28,30,36,.9)', '#e4e6ec', '#9aa4b8', '#9aa4b844', SEG, '8px'),
  gold: P('Gold', 'rgba(20,16,4,.88)', '#fff3c4', '#facc15', '#facc1588', 'Georgia, serif', '10px', '0 0 10px #facc1555'),
  toxic: P('Toxic', 'rgba(8,14,0,.86)', '#eaffb0', '#a3e635', '#a3e63599', TECH, '4px', '0 0 10px #a3e63577'),
  vapor: P('Vaporwave', 'rgba(26,8,48,.82)', '#ffe0ff', '#22d3ee', '#f472b6', ROUND, '14px', '0 0 14px #f472b688'),
  esred: P('Esports Red', 'rgba(10,10,12,.92)', '#ffffff', '#ff2d2d', '#ff2d2d', TECH, '0', '0 0 8px #ff2d2d88'),
  esblue: P('Esports Blue', 'rgba(4,10,24,.92)', '#ffffff', '#2d8bff', '#2d8bff', TECH, '0', '0 0 8px #2d8bff88'),
  midnight: P('Midnight', 'rgba(2,2,10,.92)', '#c8cdea', '#6366f1', '#6366f155', SEG, '10px'),
  candy: P('Candy', 'rgba(255,240,248,.92)', '#4a1d3a', '#ec4899', '#ec489966', ROUND, '20px'),
  lava: P('Lava', 'rgba(24,4,0,.88)', '#ffe2cf', '#ff5a1f', '#ff5a1f99', TECH, '8px', '0 0 12px #ff5a1f66'),
  steel: P('Steel', 'rgba(16,22,30,.9)', '#dbe7f5', '#7dd3fc', '#475569', MONO, '3px'),
  mint: P('Mint', 'rgba(232,255,246,.9)', '#063d2c', '#10b981', '#10b98166', SEG, '16px'),
  stealth: P('Stealth', 'rgba(0,0,0,.4)', '#d0d0d0', '#ffffff', 'transparent', SEG, '6px')
};
const FIELDS = {
  min: ['fps'], bar: ['fps', 'cpu', 'gpu', 'ram'], lows: ['fps', 'low1', 'low01', 'cpu', 'gpu'], full: ['fps', 'frame', 'cpu', 'cputemp', 'gpu', 'gputemp', 'vram', 'ram', 'power', 'clock'],
  graph: ['fps', 'graph', 'low1', 'low01', 'minavgmax'], cores: ['fps', 'cpu', 'cores', 'cputemp', 'gpu', 'gputemp', 'ram'], temps: ['fps', 'cputemp', 'gputemp', 'power'],
  stream: ['fps', 'cpu', 'gpu', 'ram', 'time'], side: ['fps', 'cpu', 'cputemp', 'gpu', 'gputemp', 'ram'], hud: ['fps', 'frame', 'low1', 'cpu', 'gpu', 'ram'], battery: ['fps', 'cputemp', 'gputemp', 'power', 'battery']
};
const LAYOUTS = [
  ['Bar', 'bar', 'lows'], ['Stack', 'stack', 'bar'], ['HUD', 'hud', 'hud'], ['Graph', 'graph', 'graph'],
  ['Sidebar', 'side', 'side'], ['Big FPS', 'big', 'min'], ['Cores', 'cores', 'cores'], ['Pro', 'stack', 'full']
];
function size(layout, fields) {
  const n = fields.length, g = fields.includes('graph') ? 46 : 0, c = fields.includes('cores') ? 34 : 0;
  if (layout === 'bar') return [Math.max(130, n * 104), 46];
  if (layout === 'big') return [230, 104];
  if (layout === 'side') return [136, 22 + n * 34];
  if (layout === 'hud') return [290, 46 + n * 29];
  if (layout === 'dock') return [Math.max(420, n * 118), 58];
  if (layout === 'ribbon') return [Math.max(430, n * 108), 52];
  if (layout === 'cards') return [286, 40 + n * 40];
  if (layout === 'column') return [236, 22 + n * 44];
  if (layout === 'hero') return [430, 214];
  if (layout === 'outline') return [400, 116];
  if (layout === 'duo') return [392, 118];
  return [262, 44 + (n - (g ? 1 : 0) - (c ? 1 : 0)) * 21 + g + c];
}
const mk = (id, name, layout, fieldKey, pal) => {
  const f = Array.isArray(fieldKey) ? fieldKey : FIELDS[fieldKey], p = PAL[pal];
  // The colours here are the palette's, fitted so the text reads over any wallpaper. src/legibility.js owns that
  // derivation for both screens: the phone's Styles.kt is generated from these fitted colours, not from PAL.
  const fit = derive({ bg: p.bg, fg: p.fg, accent: p.ac });
  return { id, name, layout, fields: f, size: size(layout, f), legibility: fit, css: { bg: fit.bg, fg: fit.fg, accent: fit.accent, border: p.bd, font: p.font, radius: p.r, glow: p.glow, labelAlpha: fit.labelAlpha, halo: fit.halo, haloShadow: fit.halo ? '0 0 5px ' + fit.haloColor : 'none' } };
};
const THEMES = [
  // Hand-named essentials
  mk('minimal', 'Minimal', 'bar', 'min', 'stealth'),
  mk('fps-big', 'FPS Big', 'big', 'min', 'overdrive'),
  mk('competitive', 'Competitive', 'bar', ['fps', 'low1', 'cpu', 'gpu', 'gputemp'], 'esred'),
  mk('benchmark', 'Benchmark', 'graph', ['fps', 'graph', 'minavgmax', 'low1', 'low01', 'cpu', 'gpu', 'power', 'clock'], 'overdrive'),
  mk('frametime-graph', 'Frame-time Graph', 'graph', 'graph', 'cyan'),
  mk('battery-saver', 'Laptop Battery', 'stack', 'battery', 'forest'),
  mk('streamer', 'Streamer', 'stack', 'stream', 'royal'),
  mk('overdrive', 'REDLINE', 'hud', 'hud', 'overdrive')
];
Object.keys(PAL).forEach((k, i) => {
  [LAYOUTS[i % LAYOUTS.length], LAYOUTS[(i + 3) % LAYOUTS.length]].forEach(([ln, layout, fk]) => {
    const id = `${k}-${layout}-${fk}`; if (!THEMES.some((t) => t.id === id)) THEMES.push(mk(id, `${PAL[k].name} ${ln}`, layout, fk, k));
  });
});
const POSITIONS = ['top-left', 'top-center', 'top-right', 'middle-left', 'middle-right', 'bottom-left', 'bottom-center', 'bottom-right'];
const get = (id) => THEMES.find((t) => t.id === id) || THEMES.find((t) => t.id === 'overdrive');
function place(display, sz, pos, scale, custom) {
  const w = Math.round(sz[0] * scale), h = Math.round(sz[1] * scale), a = display.workArea, m = 16;
  if (pos === 'custom' && custom) return { x: Math.min(Math.max(custom.x, a.x), a.x + a.width - w), y: Math.min(Math.max(custom.y, a.y), a.y + a.height - h), width: w, height: h };
  const [v, hz] = pos.split('-');
  const x = hz === 'right' ? a.x + a.width - w - m : hz === 'center' ? a.x + Math.round((a.width - w) / 2) : a.x + m;
  const y = v === 'bottom' ? a.y + a.height - h - m : v === 'middle' ? a.y + Math.round((a.height - h) / 2) : a.y + m;
  return { x, y, width: w, height: h };
}
module.exports = { THEMES, POSITIONS, PAL, get, place };
// ---------------------------------------------------------------------------------------------------
// Direction 04 looks (his pick). Seven in-game overlay shapes, each in a night and a day palette, so the
// overlay picker offers fourteen states of the same seven looks and the day/night choice never changes
// the shape, only the paint.
const X = (name, bg, fg, ac, bd) => P(name, bg, fg, ac, bd, 'Segoe UI, system-ui, sans-serif', '16px');
Object.assign(PAL, {
  ink: X('Ink', 'rgba(16,21,28,.93)', '#eef2f6', '#58c8b4', 'rgba(255,255,255,.10)'),
  inkL: X('Ink Day', 'rgba(255,255,255,.96)', '#18202a', '#1f8a78', 'rgba(24,34,46,.12)'),
  amberD: X('Amber', 'rgba(26,19,10,.93)', '#f7efe2', '#d8a25e', 'rgba(255,255,255,.10)'),
  amberL: X('Amber Day', 'rgba(255,252,246,.96)', '#2a2113', '#a5702f', 'rgba(42,33,19,.12)'),
  sageD: X('Sage', 'rgba(12,22,18,.93)', '#e8f2ec', '#8fbf9f', 'rgba(255,255,255,.10)'),
  sageL: X('Sage Day', 'rgba(247,252,249,.96)', '#14231d', '#5f9370', 'rgba(20,35,29,.12)'),
  slateD: X('Slate', 'rgba(14,18,28,.93)', '#e9eef8', '#8fa8d8', 'rgba(255,255,255,.10)'),
  slateL: X('Slate Day', 'rgba(250,251,254,.96)', '#161c26', '#45608f', 'rgba(22,28,38,.12)'),
  bareD: X('Bare', 'rgba(10,14,19,.30)', '#e6ebf2', '#dfe6ee', 'rgba(255,255,255,.38)'),
  bareL: X('Bare Day', 'rgba(255,255,255,.34)', '#18202a', '#3c4a5a', 'rgba(24,34,46,.38)'),
  coralD: X('Coral', 'rgba(26,14,12,.93)', '#f8ece8', '#e08878', 'rgba(255,255,255,.10)'),
  coralL: X('Coral Day', 'rgba(255,250,248,.96)', '#2a1714', '#b5563f', 'rgba(42,23,20,.12)'),
  tealD: X('Teal', 'rgba(10,20,20,.93)', '#e6f6f2', '#7fd3c4', 'rgba(255,255,255,.10)'),
  tealL: X('Teal Day', 'rgba(247,253,252,.96)', '#0f2422', '#1f8a78', 'rgba(15,36,34,.12)')
});
const LOOKS = [
  ['look-04', '04 · Pin Cards', 'cards', ['fps', 'graph', 'gpu', 'cpu'], 'ink', 'inkL'],
  ['look-dock', 'T1 · Dock', 'dock', ['fps', 'gpu', 'cpu', 'ram'], 'amberD', 'amberL'],
  ['look-column', 'T2 · Column', 'column', ['fps', 'gpu', 'cpu', 'ram', 'vram'], 'sageD', 'sageL'],
  ['look-hero', 'T3 · Hero', 'hero', ['fps', 'graph', 'gpu', 'cpu', 'ram'], 'slateD', 'slateL'],
  ['look-outline', 'T4 · Outline', 'outline', ['fps', 'gpu', 'cpu', 'ram'], 'bareD', 'bareL'],
  ['look-ribbon', 'T5 · Ribbon', 'ribbon', ['fps', 'frame', 'gpu', 'cpu', 'ram'], 'coralD', 'coralL'],
  ['look-duo', 'T6 · Duo', 'duo', ['fps', 'gpu', 'cpu'], 'tealD', 'tealL']
];
const LOOK_THEMES = [];
LOOKS.forEach(([id, name, layout, fields, dark, light]) => {
  LOOK_THEMES.push(mk(id, name, layout, fields, dark));
  LOOK_THEMES.push(mk(id + '-l', name + ' (day)', layout, fields, light));
});
// The default look is 04, so it leads the list the Styles grid and the Look picker both read.
THEMES.unshift(...LOOK_THEMES);
