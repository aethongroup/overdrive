'use strict';
// One-click presets per use case. Each sets a style, position, size, a profile and options.
const PRESETS = [
  // The five strongest of the ten directions (2026-12-20), ready to click. Each sets the look, where it sits and
  // what it needs, so a person gets the direction as designed instead of a look with the wrong position.
  { id: 'trace', name: 'TRACE', desc: 'Every frame as one outlined line, no plate. Reads over rain and bright sky.', theme: 'dir-trace', position: 'bottom-left', scale: 1, opacity: 1, profile: 'balanced', autoHide: false, logging: false },
  { id: 'gauge', name: 'GAUGE', desc: 'A needle instrument bottom right. The reading is a position, not a number.', theme: 'dir-gauge', position: 'bottom-right', scale: 1, opacity: 1, profile: 'balanced', autoHide: false, logging: false },
  { id: 'rails', name: 'RAILS', desc: 'Letterbox bars carry the readings and the frame-time strip. The centre of the frame stays clear.', theme: 'dir-rails', position: 'top-left', scale: 1, opacity: 1, profile: 'balanced', autoHide: false, logging: false },
  { id: 'ink', name: 'INK', desc: 'No plate: the ink is measured from the scene and held above 4.5:1 on any frame.', theme: 'dir-ink', position: 'top-left', scale: 1, opacity: 1, profile: 'balanced', autoHide: false, logging: false },
  { id: 'one-number', name: 'ONE NUMBER', desc: 'One opaque reading. Hold Ctrl+Shift+O for the rest. Folds to a bar when frames are steady.', theme: 'dir-one', position: 'bottom-left', scale: 1, opacity: 1, profile: 'balanced', autoHide: false, logging: false },
  { id: 'competitive', name: 'Competitive', desc: 'Small bar: FPS, 1% low, CPU, GPU. Hides when no game runs. High performance plan.', theme: 'competitive', position: 'top-left', scale: 1, opacity: 0.85, profile: 'gaming', autoHide: true, logging: false },
  { id: 'streaming', name: 'Streaming', desc: 'Streamer card top right, balanced power so the encoder keeps headroom.', theme: 'streamer', position: 'top-right', scale: 1, opacity: 1, profile: 'balanced', autoHide: false, logging: false },
  { id: 'benchmark', name: 'Benchmarking', desc: 'Frame-time graph, min/avg/max, 1% and 0.1% lows, power and clock. Logs a CSV session.', theme: 'benchmark', position: 'top-left', scale: 1, opacity: 0.95, profile: 'gaming', autoHide: false, logging: true },
  { id: 'stutter', name: 'Find stutter', desc: 'Large frame-time graph with lows. Spikes show as peaks.', theme: 'frametime-graph', position: 'top-left', scale: 1.2, opacity: 0.95, profile: 'balanced', autoHide: false, logging: true },
  { id: 'battery', name: 'Laptop battery', desc: 'FPS, temps, GPU power and battery. Power saver plan and GPU power at 60%.', theme: 'battery-saver', position: 'bottom-left', scale: 1, opacity: 0.9, profile: 'battery', autoHide: false, logging: false },
  { id: 'everyday', name: 'Everyday', desc: 'Slim bar with FPS, CPU, GPU and RAM. Balanced plan.', theme: 'overdrive-bar-lows', position: 'top-center', scale: 1, opacity: 0.8, profile: 'balanced', autoHide: true, logging: false }
];
module.exports = { PRESETS };
