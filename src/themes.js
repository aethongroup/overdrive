'use strict';
// Overlay themes. layout: stack (rows), bar (one line), big (huge FPS), hud (FPS + graph + bars), side (narrow column).
// fields: fps, frame, cpu, cputemp, gpu, gputemp, vram, ram, power, clock, time
const T = (id, name, layout, fields, css, size) => ({ id, name, layout, fields, css, size });
const THEMES = [
  T('minimal', 'Minimal', 'bar', ['fps'], { bg: 'rgba(0,0,0,.35)', fg: '#ffffff', accent: '#ffffff', border: 'transparent', font: 'Segoe UI, sans-serif', radius: '8px' }, [120, 44]),
  T('fps-big', 'FPS Big', 'big', ['fps'], { bg: 'transparent', fg: '#ffffff', accent: '#4de1ff', border: 'transparent', font: 'Segoe UI, sans-serif', radius: '0' }, [220, 100]),
  T('compact-bar', 'Compact Bar', 'bar', ['fps', 'cpu', 'gpu', 'ram'], { bg: 'rgba(6,8,15,.78)', fg: '#e8ecf8', accent: '#4de1ff', border: '#4de1ff55', font: 'Consolas, monospace', radius: '10px' }, [360, 44]),
  T('full-stats', 'Full Stats', 'stack', ['fps', 'frame', 'cpu', 'cputemp', 'gpu', 'gputemp', 'vram', 'ram', 'power', 'clock'], { bg: 'rgba(6,8,15,.8)', fg: '#e8ecf8', accent: '#4de1ff', border: '#4de1ff55', font: 'Consolas, monospace', radius: '12px' }, [250, 300]),
  T('gaming-hud', 'Gaming HUD', 'hud', ['fps', 'frame', 'cpu', 'gpu', 'ram'], { bg: 'rgba(8,10,20,.82)', fg: '#e8ecf8', accent: '#3ddc97', border: '#3ddc9766', font: 'Bahnschrift, Segoe UI, sans-serif', radius: '6px' }, [280, 190]),
  T('streamer', 'Streamer', 'stack', ['fps', 'cpu', 'gpu', 'ram', 'time'], { bg: 'rgba(24,16,48,.85)', fg: '#f3ecff', accent: '#b388ff', border: '#b388ff88', font: 'Segoe UI, sans-serif', radius: '16px' }, [230, 170]),
  T('neon-cyan', 'Neon Cyan', 'stack', ['fps', 'cpu', 'gpu', 'ram'], { bg: 'rgba(0,12,20,.7)', fg: '#c9f6ff', accent: '#00e5ff', border: '#00e5ff', font: 'Consolas, monospace', radius: '4px' }, [220, 140]),
  T('neon-pink', 'Neon Pink', 'stack', ['fps', 'cpu', 'gpu', 'ram'], { bg: 'rgba(20,0,14,.7)', fg: '#ffd6ee', accent: '#ff3da6', border: '#ff3da6', font: 'Consolas, monospace', radius: '4px' }, [220, 140]),
  T('retro-terminal', 'Retro Terminal', 'stack', ['fps', 'frame', 'cpu', 'gpu', 'ram'], { bg: 'rgba(0,10,0,.85)', fg: '#33ff66', accent: '#33ff66', border: '#33ff6688', font: 'Consolas, Courier New, monospace', radius: '0' }, [240, 160]),
  T('glass', 'Glass', 'stack', ['fps', 'cpu', 'gpu', 'ram'], { bg: 'rgba(255,255,255,.14)', fg: '#ffffff', accent: '#ffffff', border: 'rgba(255,255,255,.35)', font: 'Segoe UI, sans-serif', radius: '18px' }, [220, 140]),
  T('crimson', 'Crimson Racing', 'hud', ['fps', 'frame', 'cpu', 'gpu', 'ram'], { bg: 'rgba(18,4,6,.85)', fg: '#ffe3e6', accent: '#ff3b4e', border: '#ff3b4e88', font: 'Bahnschrift, Segoe UI, sans-serif', radius: '6px' }, [280, 190]),
  T('sidebar', 'Sidebar', 'side', ['fps', 'cpu', 'cputemp', 'gpu', 'gputemp', 'ram'], { bg: 'rgba(6,8,15,.78)', fg: '#e8ecf8', accent: '#8b5cff', border: '#8b5cff55', font: 'Segoe UI, sans-serif', radius: '10px' }, [130, 250]),
  T('mono-white', 'Mono White', 'stack', ['fps', 'cpu', 'gpu', 'ram'], { bg: 'rgba(255,255,255,.92)', fg: '#10131c', accent: '#10131c', border: '#10131c33', font: 'Segoe UI, sans-serif', radius: '10px' }, [220, 140]),
  T('temps', 'Temps Focus', 'stack', ['fps', 'cputemp', 'gputemp', 'power'], { bg: 'rgba(20,10,0,.8)', fg: '#ffe9cc', accent: '#ffb84d', border: '#ffb84d77', font: 'Consolas, monospace', radius: '10px' }, [220, 140]),
  T('overdrive', 'OVERDRIVE', 'hud', ['fps', 'frame', 'cpu', 'gpu', 'ram'], { bg: 'rgba(6,8,15,.85)', fg: '#e8ecf8', accent: '#4de1ff', border: '#8b5cff99', font: 'Bahnschrift, Segoe UI, sans-serif', radius: '12px' }, [280, 190])
];
const POSITIONS = ['top-left', 'top-right', 'bottom-left', 'bottom-right'];
function get(id) { return THEMES.find((t) => t.id === id) || THEMES.find((t) => t.id === 'overdrive'); }
function place(display, size, pos, scale) {
  const w = Math.round(size[0] * scale), h = Math.round(size[1] * scale), a = display.workArea, m = 16;
  const x = pos.endsWith('right') ? a.x + a.width - w - m : a.x + m;
  const y = pos.startsWith('bottom') ? a.y + a.height - h - m : a.y + m;
  return { x, y, width: w, height: h };
}
module.exports = { THEMES, POSITIONS, get, place };
