'use strict';
// Overlay legibility: one derivation, used by both screens.
//
// The overlay floats over whatever the person is doing, so a style is only worth offering if its text stays
// readable over a white page, a black game and a bright photo. Each style's card opacity, its label opacity and
// its accent are worked out here from the style's own colours. src/themes.js calls derive() when it builds the
// gallery, so the desktop carries the result; tools/gen-android-styles.js reads those same fitted colours for the
// phone. One derivation, so the two screens cannot drift apart, and one place to change it.
//
// The numbers are WCAG 2.1 and they are two bars, by role, not one: TARGET is the 4.5:1 floor for text at body
// size, which is everything the overlay draws except the FPS number, and ACCENT_TARGET is the 3:1 floor for large
// text, which is the only size the accent is allowed to draw. MARGIN and ACCENT_MARGIN are what the derivation aims
// for, so rounding to 8-bit channels cannot land under either floor. A blur or a backdrop is not counted as help:
// over a flat wallpaper a blur changes nothing, and a wallpaper can be flat.
const TARGET = 4.5;
const MARGIN = 4.6;
const ACCENT_TARGET = 3.0;
const ACCENT_MARGIN = 3.1;

// What a card may be drawn over: a grey ramp, black, white, and the saturated primaries and secondaries.
const WALLPAPERS = [];
for (let g = 0; g <= 255; g += 5) WALLPAPERS.push([g, g, g]);   // a fine ramp: a coarse one misses the worst grey
WALLPAPERS.push([255, 255, 255], [255, 0, 0], [0, 255, 0], [0, 0, 255], [0, 255, 255], [255, 0, 255], [255, 255, 0]);

const lin = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
const lum = (rgb) => 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2]);
const ratio = (a, b) => { const hi = Math.max(a, b), lo = Math.min(a, b); return (hi + 0.05) / (lo + 0.05); };

// [alpha, r, g, b], alpha 0-255. Understands #rgb, #rrggbb, #rrggbbaa, rgb() and rgba().
function parse(value) {
  const v = String(value == null ? '' : value).trim();
  let m = /^#([0-9a-f]{3})$/i.exec(v);
  if (m) { const h = m[1]; return [255, parseInt(h[0] + h[0], 16), parseInt(h[1] + h[1], 16), parseInt(h[2] + h[2], 16)]; }
  m = /^#([0-9a-f]{6})$/i.exec(v);
  if (m) { const n = parseInt(m[1], 16); return [255, (n >> 16) & 255, (n >> 8) & 255, n & 255]; }
  m = /^#([0-9a-f]{8})$/i.exec(v);
  if (m) { const n = parseInt(m[1], 16); return [n & 255, (n >> 24) & 255, (n >> 16) & 255, (n >> 8) & 255]; }
  m = /^rgba?\(([^)]+)\)$/i.exec(v);
  if (m) {
    const p = m[1].split(',').map((s) => parseFloat(s.trim()));
    return [p.length > 3 ? Math.round(p[3] * 255) : 255, Math.round(p[0]) & 255, Math.round(p[1]) & 255, Math.round(p[2]) & 255];
  }
  throw new Error('unreadable colour: ' + JSON.stringify(value));
}

function css(parts) {
  const [a, r, g, b] = parts;
  if (a >= 255) return '#' + [r, g, b].map((c) => c.toString(16).padStart(2, '0')).join('');
  return 'rgba(' + r + ',' + g + ',' + b + ',' + (Math.round((a / 255) * 1000) / 1000) + ')';
}

// The worst contrast between a text colour drawn at textAlpha over a card and the card itself, over every
// wallpaper. The card is composited first, then the text over the card, which is what the pixels actually are.
function worstText(cardRgb, cardAlpha, textRgb, textAlpha) {
  const a = cardAlpha / 255, t = textAlpha / 255;
  let worst = Infinity;
  for (const wall of WALLPAPERS) {
    const card = [0, 1, 2].map((i) => a * cardRgb[i] + (1 - a) * wall[i]);
    const text = [0, 1, 2].map((i) => t * textRgb[i] + (1 - t) * card[i]);
    const r = ratio(lum(text), lum(card));
    if (r < worst) worst = r;
  }
  return worst;
}

// The least opacity at which this text reaches the floor, starting from the weight the design asks for.
function fitTextAlpha(cardRgb, cardAlpha, textRgb, start) {
  let t = start;
  while (t < 255 && worstText(cardRgb, cardAlpha, textRgb, t) < MARGIN) t++;
  return t;
}

// The accent keeps its hue and moves along its own line toward black or white, whichever direction reaches the
// floor with the smaller change. A colour that is unreadable on its own card is a design defect, not a taste.
function fitAccent(cardRgb, cardAlpha, accentRgb) {
  if (worstText(cardRgb, cardAlpha, accentRgb, 255) >= ACCENT_MARGIN) return { rgb: accentRgb, change: 0 };
  const dirs = [[0, 0, 0], [255, 255, 255]];
  let best = null;
  for (const target of dirs) {
    for (let step = 1; step <= 100; step++) {
      const t = step / 100;
      const rgb = [0, 1, 2].map((i) => Math.round(accentRgb[i] + (target[i] - accentRgb[i]) * t));
      if (worstText(cardRgb, cardAlpha, rgb, 255) >= ACCENT_MARGIN) {
        if (!best || t < best.change) best = { rgb, change: t };
        break;
      }
    }
  }
  if (!best) throw new Error('no accent fits: this style cannot be made legible');
  return best;
}

// Everything a style needs to be readable, from its own three colours.
function derive(style) {
  const bg0 = parse(style.bg), fg0 = parse(style.fg), ac0 = parse(style.accent);
  const fgRgb = [fg0[1], fg0[2], fg0[3]];
  const acRgb = [ac0[1], ac0[2], ac0[3]];
  const notes = [];
  let cardRgb = [bg0[1], bg0[2], bg0[3]];

  // 1. The card. Its own colour at its own opacity, raised only as far as this style's own text needs. If no
  //    opacity can carry the text (white on white), the card's colour is changed to the dark or the light that
  //    can, and the change is named so it is never silent.
  if (worstText(cardRgb, 255, fgRgb, 255) < MARGIN) {
    cardRgb = lum(fgRgb) > 0.4 ? [16, 18, 22] : [250, 248, 242];
    notes.push('card colour changed: the text cannot be read on its own colour at any opacity');
  }
  let alpha = bg0[0];
  while (alpha < 255 && worstText(cardRgb, alpha, fgRgb, 255) < MARGIN) alpha++;
  if (alpha !== bg0[0]) notes.push('card opacity ' + bg0[0] + ' -> ' + alpha);

  // 2. The label and the unit, drawn at reduced weight: raised only as far as they need to be.
  const labelAlpha = fitTextAlpha(cardRgb, alpha, fgRgb, 178);

  // 3. The accent, which carries the FPS number and nothing else: large text, so 3:1. The brand line is drawn in
  //    the value colour at the label weight, because a small line drawn in the accent could not reach 4.5:1 at any
  //    size, and exempting it would be the same defect with a note attached.
  const acFit = fitAccent(cardRgb, alpha, acRgb);
  if (acFit.change) notes.push('accent ' + css([255].concat(acRgb)) + ' -> ' + css([255].concat(acFit.rgb)));

  const worstText45 = Math.min(
    worstText(cardRgb, alpha, fgRgb, 255),
    worstText(cardRgb, alpha, fgRgb, labelAlpha)
  );
  return {
    bg: css([alpha].concat(cardRgb)),
    fg: css([255].concat(fgRgb)),
    accent: css([255].concat(acFit.rgb)),
    labelAlpha: labelAlpha / 255,
    worst: worstText45,
    worstAccent: worstText(cardRgb, alpha, acFit.rgb, 255),
    notes
  };
}

module.exports = { derive, parse, css, worstText, lum, ratio, WALLPAPERS, TARGET, MARGIN, ACCENT_TARGET, ACCENT_MARGIN };
