let theme = null, scale = 1, last = null, scene = null, revealed = false;
// main.js sizes the window by `scale`. Draw at 1x inside a box 1/scale as big, then scale the box up with a transform,
// so text, bars and graphs grow with the window instead of leaving empty space around unchanged content.
// A full-screen look is the display, so its scale is 1 whatever the saved scale says: the bars are pinned to the
// screen's own edges and scaling them would move them off it.
function paint() {
  const o = document.getElementById('o'), k = theme && theme.fullscreen ? 1 : (scale > 0 ? scale : 1);
  OVR.draw(o, theme, last, 1);
  // draw() rewrites className and cssText, so everything the directions carry is re-applied after it.
  o.classList.toggle('reveal', !!revealed);
  o.classList.toggle('settle', settled);
  if (theme && theme.layout === 'ink' && scene) {
    o.style.setProperty('--ink', scene.ink);
    o.style.setProperty('--inkh', scene.halo);
    o.dataset.contrast = scene.contrast;
  }
  o.style.transformOrigin = '0 0'; o.style.transform = k === 1 ? '' : `scale(${k})`;
  o.style.width = (100 / k) + '%'; o.style.height = (100 / k) + '%';
}
// ONE NUMBER folds to a bar once the frame rate has been steady for eight seconds, and any movement brings it back.
// Steady means eight consecutive samples within two percent of the one before: a spike resets the count, so the
// plate is only ever out of the way while there is nothing to read.
let settled = false, steady = 0, prevFps = null;
function settle(s) {
  const f = s && s.fps ? s.fps.fps : null;
  if (theme && theme.layout !== 'one') { settled = false; steady = 0; prevFps = null; return; }
  if (!f) { settled = false; steady = 0; prevFps = null; return; }
  if (prevFps != null && prevFps > 0 && Math.abs(f - prevFps) / prevFps < 0.02) steady++; else steady = 0;
  prevFps = f;
  settled = steady >= 8;
}
od.onTheme((m) => { theme = m.theme; scale = Number(m.scale) || 1; if (last) paint(); });
od.onSample((s) => { last = s; settle(s); if (theme) paint(); });
od.onScene((m) => { scene = m; if (theme && theme.layout === 'ink') paint(); });
od.onReveal((on) => { revealed = !!on; if (theme && (theme.layout === 'one' || theme.layout === 'quiet')) paint(); });
