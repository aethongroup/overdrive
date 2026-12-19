'use strict';

// The page that records the screen. It is created when a recording starts and destroyed when it ends; it is the only
// page in the app that may ask for a capture device, and it asks for one thing: the main screen.
//
// The encoder is Chromium's own MediaRecorder. This page does not encode anything itself and does not care which
// hardware is underneath: it takes the first format the browser says it supports, from best (MP4 with H.264) down to
// WebM, and the main process names the file after the one that was actually used.

const q = new URLSearchParams(location.search);
const srcId = q.get('src') || '';
const fps = Math.max(1, Math.min(240, Number(q.get('fps')) || 60));
const kbps = Math.max(500, Math.min(100000, Number(q.get('kbps')) || 16000));
let mimes = [];
try { mimes = JSON.parse(q.get('mimes') || '[]'); } catch (e) { mimes = []; }
if (!Array.isArray(mimes)) mimes = [];

let mr = null;
let stream = null;
let sent = 0;
let ended = false;

// A code the card can translate, plus the machine's own words as a diagnostic.
function report(code, detail) { try { window.cap.send('cap-error', { code: String(code || 'recorder-failed'), detail: String(detail || '') }); } catch (e) { /* nothing left to report to */ } }

function pick() {
  for (const m of mimes) {
    let ok = false;
    try { ok = !!(window.MediaRecorder && MediaRecorder.isTypeSupported(m)); } catch (e) { ok = false; }
    if (ok) return m;
  }
  return '';
}

async function start() {
  if (!srcId) return report('screen-not-named');
  if (!navigator.mediaDevices || !window.MediaRecorder) return report('no-recorder');
  stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: srcId, maxFrameRate: fps, minFrameRate: 1 } },
  });
  // The bitrate is what the quality choice asks for, lowered to what this resolution can actually carry: an encoder
  // refuses a rate above its own ceiling for the frame size (OpenH264 refused 16 Mbps at 1280x800 outright), and a
  // refused encoder would otherwise look like "recording does not work on this PC".
  const t = (stream.getVideoTracks()[0] && stream.getVideoTracks()[0].getSettings()) || {};
  const budget = Math.round(((t.width || 1920) * (t.height || 1080) * (t.frameRate || fps) * 0.06) / 1000);
  const rate = Math.max(1500, Math.min(kbps, budget));
  const mime = pick();
  const tryMake = (withRate) => {
    const opts = {};
    if (withRate) opts.videoBitsPerSecond = rate * 1000;
    if (mime) opts.mimeType = mime;
    return new MediaRecorder(stream, opts);
  };
  try { mr = tryMake(true); }
  catch (e1) { try { mr = tryMake(false); } catch (e2) { throw e2; } }
  // A chunk is read asynchronously, and the last one is the most important: it carries the end of the file. The stop
  // below waits for every chunk that was started, or the clip is written without its tail (a 3 s recording came out
  // as 0.03 s before this wait existed).
  let pending = 0;
  mr.ondataavailable = (e) => {
    if (!e.data || !e.data.size) return;
    pending++;
    (async () => {
      try {
        const buf = new Uint8Array(await e.data.arrayBuffer());
        sent += buf.byteLength;
        window.cap.send('cap-chunk', buf);
      } catch (err) { report('recorder-failed', err && err.message); }
      finally { pending--; }
    })();
  };
  mr.onerror = (e) => report('recorder-failed', (e && e.error && e.error.message) || '');
  mr.onstop = () => {
    if (ended) return;
    ended = true;
    const giveUp = Date.now() + 4000;
    const finish = () => {
      if (pending > 0 && Date.now() < giveUp) return setTimeout(finish, 60);
      if (stream) { try { stream.getTracks().forEach((t) => t.stop()); } catch (e) { /* already stopped */ } }
      window.cap.send('cap-final', { bytes: sent });
    };
    finish();
  };
  // Told before the first chunk, so the main process knows which extension the file takes before it opens it.
  window.cap.send('cap-begin', { mime: mr.mimeType || mime || '', fps });
  mr.start(1000);
}

window.cap.onStop(() => {
  try { if (mr && mr.state !== 'inactive') mr.stop(); else window.cap.send('cap-final', { bytes: sent }); }
  catch (e) { report('stop-failed', e && e.message); }
});

start().catch((e) => report('did-not-start', (e && e.message) || e));
