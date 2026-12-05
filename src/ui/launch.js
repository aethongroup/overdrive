// Launch film. Plays once, closes on a tap, on the end of the clip, or at the hard ceiling.
// Reduced motion: no video, the first frame only, and it closes itself.
const v = document.getElementById('v');
const bridge = window.launchBridge || { src: '', still: '', done: () => {} };
const q = new URLSearchParams(location.search);
const still = document.getElementById('still');
const CEILING_MS = 6000;      // never holds anyone up, whatever the clip does
const STILL_MS = 1800;        // reduced motion: still frame, then straight in
let closed = false;
function finish() { if (closed) return; closed = true; try { bridge.done(); } catch (e) { /* window already gone */ } }
const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
setTimeout(finish, CEILING_MS);
document.addEventListener('click', finish, true);
document.addEventListener('keydown', finish, true);
v.addEventListener('ended', finish);
v.addEventListener('error', finish);
const src = bridge.src || q.get('src') || '';
const stillSrc = bridge.still || q.get('still') || '';
if (src) v.src = src;
if (reduce) {
  // the still is a plain image, so the page background matches it exactly (no visible box)
  document.documentElement.style.background = '#0E0E10'; document.body.style.background = '#0E0E10';
  v.style.display = 'none';
  if (stillSrc) { still.src = stillSrc; still.hidden = false; }
  setTimeout(finish, STILL_MS);
}
else { const p = v.play(); if (p && p.catch) p.catch(finish); }
