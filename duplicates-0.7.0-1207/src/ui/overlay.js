let theme = null, scale = 1, last = null;
// main.js sizes the window by `scale`. Draw at 1x inside a box 1/scale as big, then scale the box up with a transform,
// so text, bars and graphs grow with the window instead of leaving empty space around unchanged content.
function paint() {
  const o = document.getElementById('o'), k = scale > 0 ? scale : 1;
  OVR.draw(o, theme, last, 1);
  o.style.transformOrigin = '0 0'; o.style.transform = k === 1 ? '' : `scale(${k})`;
  o.style.width = (100 / k) + '%'; o.style.height = (100 / k) + '%';
}
od.onTheme((m) => { theme = m.theme; scale = Number(m.scale) || 1; if (last) paint(); });
od.onSample((s) => { last = s; if (theme) paint(); });
