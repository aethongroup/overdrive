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
  if (layout === 'ribbon') return [Math.max(430, n * 112), 68];
  if (layout === 'cards') return [286, 40 + n * 40];
  if (layout === 'column') return [236, 22 + n * 44];
  if (layout === 'hero') return [430, 214];
  if (layout === 'outline') return [400, 116];
  if (layout === 'duo') return [348, 136];
  if (layout === 'arc') return [300, 150];
  if (layout === 'ring') return [200, 200];
  if (layout === 'dial') return [300, 196];
  if (layout === 'wheel') return [230, 230];
  if (layout === 'bars') return [240, 130];
  if (layout === 'ruler') return [168, 168];
  if (layout === 'mirror') return [380, 120];
  if (layout === 'segments') return [400, 100];
  if (layout === 'tabs') return [340, 80];
  if (layout === 'table') return [300, 170];
  if (layout === 'split') return [430, 150];
  if (layout === 'cells') return [470, 74];
  if (layout === 'pill') return [220, 64];
  if (layout === 'stack') return [230, 170];
  if (layout === 'orbit') return [250, 250];
  if (layout === 'tags') return [310, 170];
  if (layout === 'editorial') return [384, 152];
  if (layout === 'score') return [350, 150];
  if (layout === 'block') return [268, 136];
  if (layout === 'ladder') return [270, 170];
  if (layout === 'axis') return [350, 170];
  if (layout === 'wave') return [430, 120];
  if (layout === 'tape') return [520, 48];
  if (layout === 'strip') return [430, 100];
  if (layout === 'hex') return [276, 162];
  if (layout === 'notch') return [290, 130];
  if (layout === 'term') return [352, 126];
  if (layout === 'matrix') return [302, 104];
  if (layout === 'bracket') return [250, 130];
  if (layout === 'columns') return [330, 140];
  if (layout === 'aurora') return [520, 62];
  return [262, 44 + (n - (g ? 1 : 0) - (c ? 1 : 0)) * 21 + g + c];
}
const mk = (id, name, layout, fieldKey, pal) => {
  const f = Array.isArray(fieldKey) ? fieldKey : FIELDS[fieldKey], p = PAL[pal];
  // The colours here are the palette's, fitted so the text reads over any wallpaper. src/legibility.js owns that
  // derivation for both screens: the phone's Styles.kt is generated from these fitted colours, not from PAL.
  const fit = derive({ bg: p.bg, fg: p.fg, accent: p.ac });
  return { id, name, layout, fields: f, size: size(layout, f), legibility: fit, css: { bg: fit.bg, fg: fit.fg, accent: fit.accent, accentText: fit.accentText, border: p.bd, font: p.font, radius: p.r, glow: p.glow, labelAlpha: fit.labelAlpha, halo: fit.halo, haloShadow: fit.halo ? '0 0 5px ' + fit.haloColor : 'none' } };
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
  tealL: X('Teal Day', 'rgba(247,253,252,.96)', '#0f2422', '#1f8a78', 'rgba(15,36,34,.12)'),
  violetD: X('Violet', 'rgba(18,12,30,.94)', '#efeaf9', '#b39ddb', 'rgba(255,255,255,.10)'),
  violetL: X('Violet Day', 'rgba(252,250,255,.96)', '#221a33', '#6b4fa0', 'rgba(34,26,51,.12)'),
  copperD: X('Copper', 'rgba(24,14,8,.94)', '#f6e9dd', '#d98f5a', 'rgba(255,255,255,.10)'),
  copperL: X('Copper Day', 'rgba(255,251,247,.96)', '#2b1a0e', '#a3622f', 'rgba(43,26,14,.12)'),
  steelD: X('Steel', 'rgba(12,16,22,.94)', '#e6edf5', '#7d93ad', 'rgba(255,255,255,.12)'),
  steelL: X('Steel Day', 'rgba(249,251,253,.96)', '#141b24', '#44607e', 'rgba(20,27,36,.14)'),
  limeD: X('Lime', 'rgba(12,16,6,.94)', '#eef7d8', '#a9d04a', 'rgba(255,255,255,.10)'),
  limeL: X('Lime Day', 'rgba(252,255,244,.96)', '#1d2410', '#5f7f18', 'rgba(29,36,16,.12)'),
  roseD: X('Rose', 'rgba(26,12,18,.94)', '#f9e8ef', '#e08aa8', 'rgba(255,255,255,.10)'),
  roseL: X('Rose Day', 'rgba(255,250,252,.96)', '#2c1520', '#a8496c', 'rgba(44,21,32,.12)'),
  sandD: X('Sand', 'rgba(24,21,14,.94)', '#f4efe0', '#cbb27a', 'rgba(255,255,255,.10)'),
  sandL: X('Sand Day', 'rgba(255,253,246,.96)', '#2a2417', '#8a7440', 'rgba(42,36,23,.12)'),
  plumD: X('Plum', 'rgba(20,10,22,.94)', '#f3e8f5', '#c58ad4', 'rgba(255,255,255,.10)'),
  plumL: X('Plum Day', 'rgba(254,250,255,.96)', '#241328', '#7a4a8c', 'rgba(36,19,40,.12)'),
  mossD: X('Moss', 'rgba(14,18,12,.94)', '#e9f0e2', '#9bb87a', 'rgba(255,255,255,.10)'),
  mossL: X('Moss Day', 'rgba(251,253,247,.96)', '#1d2417', '#5d7541', 'rgba(29,36,23,.12)'),
  iceD: X('Ice', 'rgba(10,18,24,.94)', '#e3f4fb', '#7fc8e0', 'rgba(255,255,255,.12)'),
  iceL: X('Ice Day', 'rgba(248,253,255,.96)', '#0f2028', '#2c7f9c', 'rgba(15,32,40,.12)'),
  rustD: X('Rust', 'rgba(24,12,8,.94)', '#f7e6dd', '#c9704a', 'rgba(255,255,255,.10)'),
  rustL: X('Rust Day', 'rgba(255,250,247,.96)', '#2b150f', '#96452a', 'rgba(43,21,15,.12)'),
  indigoD: X('Indigo', 'rgba(10,12,28,.94)', '#e6e9f8', '#7f8ce0', 'rgba(255,255,255,.12)'),
  indigoL: X('Indigo Day', 'rgba(249,250,255,.96)', '#141833', '#3f4a9e', 'rgba(20,24,51,.12)'),
  ochreD: X('Ochre', 'rgba(22,18,8,.94)', '#f6efd9', '#d4b055', 'rgba(255,255,255,.10)'),
  ochreL: X('Ochre Day', 'rgba(255,252,244,.96)', '#282010', '#8f6f1f', 'rgba(40,32,16,.12)'),
  auroraN: P('Aurora Glass Night', 'rgba(12,16,26,.52)', '#f2f6fb', '#5ff0d8', 'rgba(255,255,255,.24)', 'Segoe UI, system-ui, sans-serif', '22px'),
  auroraD: P('Aurora Glass Day', 'rgba(255,255,255,.62)', '#101828', '#0f9d8a', 'rgba(16,24,40,.16)', 'Segoe UI, system-ui, sans-serif', '22px')
});
const LOOKS = [
  ['look-aurora', 'Aurora Glass', 'aurora', ['fps', 'cputemp', 'gputemp', 'frame'], 'auroraN', 'auroraD', 'Frosted glass on coloured light: every reading is a ring with a thin numeral inside it'],
  ['look-04', '04 · Pin Cards', 'cards', ['fps', 'graph', 'gpu', 'cpu'], 'ink', 'inkL'],
  ['look-dock', 'T1 · Dock', 'dock', ['fps', 'gpu', 'cpu', 'ram'], 'amberD', 'amberL'],
  ['look-column', 'T2 · Column', 'column', ['fps', 'gpu', 'cpu', 'ram', 'vram'], 'sageD', 'sageL'],
  ['look-hero', 'T3 · Hero', 'hero', ['fps', 'graph', 'gpu', 'cpu', 'ram'], 'slateD', 'slateL'],
  ['look-outline', 'T4 · Outline', 'outline', ['fps', 'gpu', 'cpu', 'ram'], 'bareD', 'bareL'],
  ['look-ribbon', 'T5 · Ribbon', 'ribbon', ['fps', 'frame', 'gpu', 'cpu', 'ram'], 'coralD', 'coralL'],
  ['look-duo', 'T6 · Duo', 'duo', ['fps', 'gpu', 'cpu'], 'tealD', 'tealL'],
  ['look-arc', 'G1 · Arc', 'arc', ['fps', 'gpu', 'cpu'], 'violetD', 'violetL', 'Semicircle gauge, the frame rate in the mouth of it'],
  ['look-ring', 'G2 · Ring', 'ring', ['fps', 'gpu', 'ram'], 'copperD', 'copperL', 'One full ring, readings pinned around it'],
  ['look-dial', 'G3 · Dial', 'dial', ['fps', 'gputemp', 'cputemp'], 'steelD', 'steelL', 'A needle dial, temperatures under the glass'],
  ['look-wheel', 'G4 · Wheel', 'wheel', ['fps', 'cpu', 'gpu', 'ram'], 'limeD', 'limeL', 'Three rings inside each other, load in each band'],
  ['look-bars', 'M1 · Bars', 'bars', ['fps', 'cpu', 'gpu', 'ram'], 'roseD', 'roseL', 'Four vertical bars, height is the reading'],
  ['look-ruler', 'M2 · Ruler', 'ruler', ['fps', 'cpu', 'gpu', 'ram'], 'sandD', 'sandL', 'A ruler down the screen edge, ticks are the readings'],
  ['look-mirror', 'M3 · Mirror', 'mirror', ['fps', 'low1', 'low01'], 'plumD', 'plumL', 'Two bars meeting in the middle, frame time on both sides'],
  ['look-segments', 'M4 · Segments', 'segments', ['fps', 'cpu', 'gpu', 'ram', 'vram'], 'mossD', 'mossL', 'One segmented strip, each block a different reading'],
  ['look-tabs', 'P1 · Tabs', 'tabs', ['fps', 'gpu', 'cpu', 'ram'], 'iceD', 'iceL', 'A tab strip on top, the value line under it'],
  ['look-table', 'P2 · Table', 'table', ['fps', 'frame', 'cpu', 'cputemp', 'gpu', 'gputemp', 'vram', 'ram'], 'indigoD', 'indigoL', 'A small table with a header row, everything at once'],
  ['look-split', 'P3 · Split', 'split', ['fps', 'gpu', 'cpu', 'ram', 'power'], 'rustD', 'rustL', 'Split panel: frame rate on one side, the rest on the other'],
  ['look-cells', 'P4 · Cells', 'cells', ['fps', 'gpu', 'cpu', 'ram', 'cputemp'], 'ochreD', 'ochreL', 'Cells in a row, hairline between each'],
  ['look-pill', 'D1 · Pill', 'pill', ['fps', 'gpu', 'cpu', 'ram'], 'ink', 'inkL', 'A single pill, three dots for everything else'],
  ['look-stack', 'D2 · Stack', 'stack', ['fps', 'gpu', 'cpu', 'ram'], 'amberD', 'amberL', 'Separate pills, one reading each, stacked'],
  ['look-orbit', 'D3 · Orbit', 'orbit', ['fps', 'cpu', 'gpu', 'ram'], 'violetD', 'violetL', 'Frame rate at the centre, readings orbiting it'],
  ['look-tags', 'D4 · Tags', 'tags', ['fps', 'gputemp', 'cputemp', 'power'], 'coralD', 'coralL', 'Loose tags with leader lines back to one anchor'],
  ['look-editorial', 'E1 · Editorial', 'editorial', ['fps', 'low1', 'gpu', 'cpu'], 'bareD', 'bareL', 'One huge number over a rule, labels under it'],
  ['look-score', 'E2 · Score', 'score', ['fps', 'cpu', 'gpu', 'ram'], 'slateD', 'slateL', 'Scoreboard: number, unit, three columns beneath'],
  ['look-block', 'E3 · Block', 'block', ['fps', 'gpu'], 'tealD', 'tealL', 'One solid block of colour, the number knocked out of it'],
  ['look-ladder', 'E4 · Ladder', 'ladder', ['fps', 'frame', 'low1', 'cpu', 'gpu'], 'sageD', 'sageL', 'Rows stepping to the right like a ladder'],
  ['look-axis', 'S1 · Axis', 'axis', ['fps', 'graph', 'low1'], 'copperD', 'copperL', 'A small chart with drawn axes and their labels'],
  ['look-wave', 'S2 · Wave', 'wave', ['fps', 'graph'], 'iceD', 'iceL', 'The frame line as a wave, the number riding it'],
  ['look-tape', 'S3 · Tape', 'tape', ['fps', 'cpu', 'gpu', 'ram', 'time'], 'ink', 'inkL', 'One ticker tape of readings, dashed between them'],
  ['look-strip', 'S4 · Strip', 'strip', ['fps', 'frame', 'low1', 'gpu'], 'plumD', 'plumL', 'A film strip of frames with a caption row'],
  ['look-hex', 'X1 · Hex', 'hex', ['fps', 'gpu', 'cpu', 'ram'], 'limeD', 'limeL', 'A hexagon holding the frame rate, chips beside it'],
  ['look-notch', 'X2 · Notch', 'notch', ['fps', 'gpu', 'cpu'], 'rustD', 'rustL', 'A card with one corner cut away, accent on the cut'],
  ['look-term', 'X3 · Term', 'term', ['fps', 'frame', 'cpu', 'gpu', 'ram'], 'mossD', 'mossL', 'A terminal block, one line per reading, prompt and cursor'],
  ['look-matrix', 'X4 · Matrix', 'matrix', ['fps', 'cpu', 'gpu'], 'steelD', 'steelL', 'A dot-matrix readout, the number spelled in dots'],
  ['look-bracket', 'X5 · Bracket', 'bracket', ['fps', 'gpu', 'cpu', 'ram'], 'sandD', 'sandL', 'Corner brackets only, readings inside them'],
  ['look-columns', 'X6 · Columns', 'columns', ['fps', 'gpu', 'cpu'], 'indigoD', 'indigoL', 'Three columns of numbers, dividers between']
];
const LOOK_THEMES = [];
LOOKS.forEach(([id, name, layout, fields, dark, light, note], i) => {
  // The picker reads these three fields straight off the theme, so a look exists in one place only.
  const a = mk(id, name, layout, fields, dark); a.look = true; a.note = note || ''; a.order = i;
  // The day half carries the SAME name as the night half and says it is the day one with a separate
  // marker. Composing the label here - name + ' (day)' - built a string no dictionary has a key for, so
  // the light tile of every look rendered in English in all 97 languages while the dark tile beside it
  // read as translated. A tile is now two pieces of text the translator can see: the look's own name, and
  // the word for day.
  const b = mk(id + '-l', name, layout, fields, light); b.look = true; b.note = a.note; b.order = i; b.day = true;
  LOOK_THEMES.push(a, b);
});
// The default look is 04, so it leads the list the Styles grid and the Look picker both read.
THEMES.unshift(...LOOK_THEMES);
// ---------------------------------------------------------------------------------------------------
// The ten directions, 2026-12-20. He asked for all ten inside the program rather than as pictures, so each
// one is a real overlay shape with its own night and day paint, picked in Settings like every other look.
// Each is a different answer to what an overlay is for; none is a repaint of the one before it. Five of them
// (TRACE, GAUGE, RAILS, INK, ONE NUMBER) are also one-click presets.
const Y = (name, bg, fg, ac, bd, r) => P(name, bg, fg, ac, bd, 'Segoe UI, system-ui, sans-serif', r || '14px');
Object.assign(PAL, {
  oneN: Y('One Night', 'rgba(14,16,19,.97)', '#F5F2EA', '#FF8A1F', 'rgba(255,255,255,.10)', '10px'),
  oneD: Y('One Day', 'rgba(245,242,234,.99)', '#0B0C0E', '#C2410C', 'rgba(11,12,14,.14)', '10px'),
  loupeN: Y('Loupe Night', 'rgba(10,11,14,.86)', '#EEF2F6', '#58C8B4', 'rgba(255,255,255,.14)', '50%'),
  loupeD: Y('Loupe Day', 'rgba(255,255,255,.90)', '#10161C', '#1F8A78', 'rgba(16,22,28,.16)', '50%'),
  baseN: Y('Baseline Night', 'rgba(0,0,0,.62)', '#FFFFFF', '#FFD166', 'rgba(255,255,255,.16)', '0'),
  baseD: Y('Baseline Day', 'rgba(255,255,255,.72)', '#10161C', '#B45309', 'rgba(16,22,28,.14)', '0'),
  traceN: Y('Trace Night', 'rgba(0,0,0,.62)', '#F2F4F7', '#FFB020', 'rgba(255,255,255,.16)', '0'),
  traceD: Y('Trace Day', 'rgba(255,255,255,.72)', '#0E141A', '#B45309', 'rgba(14,20,26,.14)', '0'),
  shelfN: Y('Shelf Night', 'rgba(20,18,26,.94)', '#F4F1EE', '#A78BFA', 'rgba(255,255,255,.10)', '18px'),
  shelfD: Y('Shelf Day', 'rgba(251,250,248,.98)', '#14121A', '#6E56CF', 'rgba(20,18,26,.12)', '18px'),
  verdN: Y('Verdict Night', 'rgba(24,25,28,.97)', '#F2F1EC', '#6FCF97', 'rgba(255,255,255,.12)', '12px'),
  verdD: Y('Verdict Day', 'rgba(250,249,245,.99)', '#14161A', '#2F6B4F', 'rgba(20,22,26,.14)', '12px'),
  gauN: Y('Gauge Night', 'rgba(12,14,18,.94)', '#E8EDF3', '#FF6B35', 'rgba(255,255,255,.12)', '16px'),
  gauD: Y('Gauge Day', 'rgba(250,251,253,.97)', '#12161C', '#C2410C', 'rgba(18,22,28,.14)', '16px'),
  railN: Y('Rails Night', 'rgba(4,5,10,.97)', '#E9EEF5', '#FF8A1F', 'rgba(255,255,255,.14)', '0'),
  railD: Y('Rails Day', 'rgba(250,250,252,.97)', '#0B0D12', '#C2410C', 'rgba(11,13,18,.14)', '0'),
  quietN: Y('Quiet Night', 'rgba(10,12,16,.92)', '#EDF1F6', '#8FB3D9', 'rgba(255,255,255,.14)', '12px'),
  quietD: Y('Quiet Day', 'rgba(255,255,255,.95)', '#10141A', '#2F6B8F', 'rgba(16,20,26,.14)', '12px'),
  inkN: Y('Ink Night', 'rgba(0,0,0,.62)', '#F4F6F8', '#FFFFFF', 'rgba(255,255,255,.18)', '0'),
  inkD: Y('Ink Day', 'rgba(255,255,255,.72)', '#0B0D10', '#0B0D10', 'rgba(11,13,16,.16)', '0')
});
const DIRS = [
  ['dir-one', 'D1 · One Number', 'one', ['fps', 'low1', 'gpu', 'cpu', 'gputemp'], 'oneN', 'oneD', [212, 96], 'One reading on an opaque plate. Hold Ctrl+Shift+O for the rest; it folds to a bar when frames are steady'],
  ['dir-loupe', 'D2 · Loupe', 'loupe', ['fps', 'frame', 'graph'], 'loupeN', 'loupeD', [300, 300], 'A magnifier over the frame trace, the frame rate at the centre of the glass'],
  ['dir-base', 'D3 · Baseline', 'base', ['fps', 'frame', 'gpu', 'cpu'], 'baseN', 'baseD', [430, 46], 'One quiet line at the bottom edge over a scrim, nothing else on the frame'],
  ['dir-trace', 'D4 · Trace', 'trace', ['fps', 'frame', 'graph', 'low1'], 'traceN', 'traceD', [560, 150], 'Every frame as one outlined line, with a dark under-stroke so it needs no plate'],
  ['dir-shelf', 'D5 · Shelf', 'shelf', ['fps', 'graph', 'gputemp', 'low1', 'cpu'], 'shelfN', 'shelfD', [330, 128], 'A soft card: the number, a sparkline and one pill'],
  ['dir-verdict', 'D6 · Verdict', 'verdict', ['fps', 'frame', 'low1', 'gpu'], 'verdN', 'verdD', [360, 132], 'A paper card that says in words whether it is holding, with the numbers under it'],
  ['dir-gauge', 'D7 · Gauge', 'gauge', ['fps', 'gputemp', 'cputemp'], 'gauN', 'gauD', [250, 212], 'A needle instrument: the reading is a position you catch in peripheral vision'],
  ['dir-rails', 'D8 · Rails', 'rails', ['fps', 'frame', 'low1', 'gpu', 'cpu', 'gputemp', 'graph'], 'railN', 'railD', [1600, 900], 'Letterbox bars carry the readings and the frame-time strip; the centre of the frame is never touched'],
  ['dir-quiet', 'D9 · Quiet', 'quiet', ['fps', 'frame', 'gpu', 'cpu'], 'quietN', 'quietD', [240, 120], 'A dot at the edge of the frame that says nothing until the reveal key is held'],
  ['dir-ink', 'D10 · Ink', 'ink', ['fps', 'frame', 'low1', 'gpu'], 'inkN', 'inkD', [300, 84], 'No plate at all: the ink is measured from the scene every quarter second and held above 4.5:1']
];
const DIR_THEMES = [];
DIRS.forEach(([id, name, layout, fields, dark, light, sz, note], i) => {
  const a = mk(id, name, layout, fields, dark); a.look = true; a.note = note; a.order = 40 + i; a.size = sz; a.direction = i + 1;
  const b = mk(id + '-l', name, layout, fields, light); b.look = true; b.note = note; b.order = 40 + i; b.size = sz; b.day = true; b.direction = i + 1;
  // Rails is the one shape that is the whole screen by design: the window is the display, and the middle of it is
  // empty. src/main.js sizes the window from this flag instead of from the look's own box.
  if (layout === 'rails') { a.fullscreen = true; b.fullscreen = true; }
  // The two shapes that answer a held key. The window has to be the size of what they expand into, so the box is
  // the expanded one and the dot or the plate sits inside it.
  if (layout === 'one' || layout === 'quiet') { a.hold = true; b.hold = true; }
  DIR_THEMES.push(a, b);
});
THEMES.unshift(...DIR_THEMES);

