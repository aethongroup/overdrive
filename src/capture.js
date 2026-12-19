'use strict';

// Names, sizes and limits for screenshots and clips.
//
// Nothing in here touches Electron or the disk, so the app and the tests agree on what a clip is called and which
// encoder was picked without either of them having to run a window. The parts that need a screen live in main.js.

const pad = (n) => String(n).padStart(2, '0');

// 2026-12-19_05-30-12: sorts by time in a plain folder listing, and no character a file name cannot hold.
function stamp(d) {
  const t = d instanceof Date && !isNaN(d.getTime()) ? d : new Date();
  return `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}_${pad(t.getHours())}-${pad(t.getMinutes())}-${pad(t.getSeconds())}`;
}

function shotName(d, ext) { return `shot-${stamp(d)}.${ext || 'png'}`; }
function clipName(d, ext) { return `clip-${stamp(d)}.${ext || 'mp4'}`; }

// Two presses in the same second are normal (a screenshot, then a recording). The second one gets -2, -3, and so on
// rather than overwriting the file the first one wrote.
function uniqueName(name, taken) {
  const has = (n) => Array.isArray(taken) && taken.indexOf(n) >= 0;
  if (!has(name)) return name;
  const dot = name.lastIndexOf('.');
  const base = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : '';
  for (let i = 2; i < 1000; i++) if (!has(`${base}-${i}${ext}`)) return `${base}-${i}${ext}`;
  return `${base}-${Date.now()}${ext}`;
}

// What the quality choice means. The bitrate is a ceiling the encoder is given, not a promise: a still screen comes
// out far smaller, and a busy one approaches it. 60 fps costs more of both, which is why the small option is 30.
const QUALITY = {
  high60: { fps: 60, kbps: 16000 },
  high30: { fps: 30, kbps: 12000 },
  small30: { fps: 30, kbps: 4000 },
};
function quality(id) { return QUALITY[id] || QUALITY.high60; }

// The encoders Chromium may offer, best first. MP4 with H.264 is the one people can send to a friend or drop in an
// editor; WebM is the fallback when a build's Chromium has no MP4. The probe is passed in so the test can decide.
const MIMES = [
  { mime: 'video/mp4;codecs=avc1.42E01E', ext: 'mp4' },
  { mime: 'video/mp4', ext: 'mp4' },
  { mime: 'video/webm;codecs=vp9', ext: 'webm' },
  { mime: 'video/webm', ext: 'webm' },
];
function pickMime(supported) {
  for (const m of MIMES) {
    let ok = false;
    try { ok = !!supported(m.mime); } catch (e) { ok = false; }
    if (ok) return { mime: m.mime, ext: m.ext };
  }
  return { mime: '', ext: 'webm' };
}

// Where files go: the folder he picked, or Videos/REDLINE. Resolved here so the folder shown on screen and the folder
// written to cannot drift apart.
function dirFor(settings, paths) {
  const picked = settings && typeof settings.captureDir === 'string' ? settings.captureDir : '';
  if (picked) return picked;
  const base = paths && typeof paths.videos === 'string' && paths.videos ? paths.videos : (paths && paths.home) || '';
  return base ? `${base}/REDLINE` : 'REDLINE';
}

// A file size a person can read, for the line under the button. Whole megabytes above 1 MB, whole kilobytes above
// 1 KB, bytes below that.
function sizeText(bytes) {
  const n = Number(bytes);
  if (!isFinite(n) || n < 0) return '';
  if (n >= 1024 * 1024) return `${Math.round(n / (1024 * 1024))} MB`;
  if (n >= 1024) return `${Math.round(n / 1024)} KB`;
  return `${Math.round(n)} B`;
}

// Seconds as m:ss, for the recording line. A clip longer than an hour is refused rather than shown wrongly.
function clockText(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  return `${Math.floor(s / 60)}:${pad(s % 60)}`;
}

// A recording stops itself at this length. It is a guard against leaving one running by accident, not a limit he
// should ever meet: an hour of a screen is already a very large file.
const MAX_CLIP_SECONDS = 60 * 60;

module.exports = { stamp, shotName, clipName, uniqueName, quality, QUALITY, pickMime, MIMES, dirFor, sizeText, clockText, MAX_CLIP_SECONDS };
