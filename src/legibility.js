'use strict';
// Overlay legibility: one derivation, used by both screens.
//
// The overlay floats over whatever the person is doing, so a style is only worth offering if its text stays
// readable over a white page, a black game and a bright photo. Each style's card opacity, its label opacity, its
// accent and its halo are worked out here from the style's own colours. src/themes.js calls derive() when it builds
// the gallery, so the desktop carries the result; tools/gen-android-styles.js reads those same fitted colours for the
// phone. One derivation, so the two screens cannot drift apart, and one place to change it.
//
// The numbers are WCAG 2.1 and they are two bars, by role, not one: TARGET is the 4.5:1 floor for text at body
// size, which is everything the overlay draws except the FPS number, and ACCENT_TARGET is the 3:1 floor for large
// text, which is the only size the accent is allowed to draw. MARGIN and ACCENT_MARGIN are what the derivation aims
// for, so rounding to 8-bit channels cannot land under either floor. A blur or a backdrop is not counted as help:
// over a flat wallpaper a blur changes nothing, and a wallpaper can be flat.
//
// A card that cannot carry its own text at the opacity its design asks for has two ways out. Raising the opacity
// makes the card solid and loses the glass. A halo, the card's own colour drawn behind the glyphs, keeps the card
// where the design put it and puts the card's colour under the text instead. This file prefers the halo, and falls
// back to the opacity only when the halo cannot carry the text on its own.
const TARGET = 4.5;
const MARGIN = 4.6;
const ACCENT_TARGET = 3.0;
const ACCENT_MARGIN = 3.1;

// What a card may be drawn over: a grey ramp, black, white, and the saturated primaries and secondaries.
const WALLPAPERS = [];
for (let g = 0; g <= 255; g += 5) WALLPAPERS.push([g, g, g]);   // a fine ramp: a coarse one misses the worst grey
WALLPAPERS.push([255, 255, 255], [255, 0, 0], [0, 255, 0], [0, 0, 255], [0, 255, 255], [255, 0, 255], [255, 255, 0]);

// A halo is a blur, and a blur does not put its full alpha on the pixel beside a stroke: it has fallen off by then.
// Counting only part of it keeps the derivation honest, and the frame measurement in android/e2e is what confirms
// the number on real pixels.
const HALO_COVERAGE = 0.7;
// Past this a halo is a scrim, and a solid patch behind the text is a bigger change than the opacity it avoids.
const HALO_MAX = 235;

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
// haloAlpha is the card's own colour drawn behind the text: it changes what the text sits on, not the text.
function worstText(cardRgb, cardAlpha, textRgb, textAlpha, haloAlpha) {
  const a = cardAlpha / 255, t = textAlpha / 255;
  const h = haloAlpha ? (haloAlpha / 255) * HALO_COVERAGE : 0;
  let worst = Infinity;
  for (const wall of WALLPAPERS) {
    const card = [0, 1, 2].map((i) => a * cardRgb[i] + (1 - a) * wall[i]);
    const behind = h ? [0, 1, 2].map((i) => h * cardRgb[i] + (1 - h) * card[i]) : card;
    const text = [0, 1, 2].map((i) => t * textRgb[i] + (1 - t) * behind[i]);
    const r = ratio(lum(text), lum(behind));
    if (r < worst) worst = r;
  }
  return worst;
}

// The least opacity at which this text reaches its floor, starting from the weight the design asks for.
function fitTextAlpha(cardRgb, cardAlpha, textRgb, start, haloAlpha, target) {
  let t = start;
  while (t < 255 && worstText(cardRgb, cardAlpha, textRgb, t, haloAlpha) < target) t++;
  return t;
}

// The accent keeps its hue and moves along its own line toward black or white, whichever direction reaches the
// floor with the smaller change. A colour that is unreadable on its own card is a design defect, not a taste.
function fitAccent(cardRgb, cardAlpha, accentRgb, haloAlpha) {
  if (worstText(cardRgb, cardAlpha, accentRgb, 255, haloAlpha) >= ACCENT_MARGIN) return { rgb: accentRgb, change: 0 };
  const dirs = [[0, 0, 0], [255, 255, 255]];
  let best = null;
  for (const target of dirs) {
    for (let step = 1; step <= 100; step++) {
      const t = step / 100;
      const rgb = [0, 1, 2].map((i) => Math.round(accentRgb[i] + (target[i] - accentRgb[i]) * t));
      if (worstText(cardRgb, cardAlpha, rgb, 255, haloAlpha) >= ACCENT_MARGIN) {
        if (!best || t < best.change) best = { rgb, change: t };
        break;
      }
    }
  }
  if (!best) throw new Error('no accent fits: this style cannot be made legible');
  return best;
}

// Small text drawn in the accent is the one case the 3:1 accent floor cannot carry: at 10 to 14px the bar is 4.5:1.
// Rather than ban the accent there (the small readings are the look's own colour language), the accent is fitted a
// second time, further along the same line, until it clears the body floor. Same hue, the same look a shade deeper or
// lighter where the card needs it, and the change is reported so it is never silent.
function fitAccentText(cardRgb, cardAlpha, accentRgb, haloAlpha) {
  if (worstText(cardRgb, cardAlpha, accentRgb, 255, haloAlpha) >= MARGIN) return { rgb: accentRgb, change: 0 };
  const dirs = [[0, 0, 0], [255, 255, 255]];
  let best = null;
  for (const target of dirs) {
    for (let step = 1; step <= 100; step++) {
      const t = step / 100;
      const rgb = [0, 1, 2].map((i) => Math.round(accentRgb[i] + (target[i] - accentRgb[i]) * t));
      if (worstText(cardRgb, cardAlpha, rgb, 255, haloAlpha) >= MARGIN) {
        if (!best || t < best.change) best = { rgb, change: t };
        break;
      }
    }
  }
  if (!best) throw new Error('no accent text fits: this style cannot carry small accent text');
  return best;
}

// Everything a style needs to be readable, from its own three colours.
function derive(style) {
  const bg0 = parse(style.bg), fg0 = parse(style.fg), ac0 = parse(style.accent);
  const fgRgb = [fg0[1], fg0[2], fg0[3]];
  const acRgb = [ac0[1], ac0[2], ac0[3]];
  const LABEL_START = 178;    // the label and the unit: the weight the overlay has always drawn them at
  const notes = [];
  let cardRgb = [bg0[1], bg0[2], bg0[3]];

  // 1. The card. Its own colour at its own opacity. If no opacity can carry the text at all (white on white), the
  //    card's colour is changed to the dark or the light that can, and the change is named so it is never silent.
  if (worstText(cardRgb, 255, fgRgb, 255, 0) < MARGIN) {
    cardRgb = lum(fgRgb) > 0.4 ? [16, 18, 22] : [250, 248, 242];
    notes.push('card colour changed: the text cannot be read on its own colour at any opacity');
  }
  // The three changes are tried in the order that costs the picture least: a label drawn a little heavier is
  // invisible next to a change of card colour, and a halo is invisible next to a card that has gone solid. A card
  // whose own colour had to be replaced is not offered a halo: its problem is the colour, not the opacity, and the
  // colour change already settles it.
  const designAlpha = bg0[0];
  const recoloured = cardRgb[0] !== bg0[1] || cardRgb[1] !== bg0[2] || cardRgb[2] !== bg0[3];
  let alpha = designAlpha, halo = 0;
  const valueOk = (a, h) => worstText(cardRgb, a, fgRgb, 255, h) >= MARGIN;
  const labelOk = (a, h) => worstText(cardRgb, a, fgRgb, LABEL_START, h) >= MARGIN;
  if (!valueOk(alpha, 0)) {
    let h = recoloured ? HALO_MAX + 1 : 1;
    while (h <= HALO_MAX && !(valueOk(alpha, h) && labelOk(alpha, h))) h++;
    if (h <= HALO_MAX) {
      halo = h;
      notes.push('halo ' + h + '/255 of the card colour behind the text, card opacity kept at ' + alpha);
    } else {
      while (alpha < 255 && !valueOk(alpha, 0)) alpha++;
      notes.push('card opacity ' + designAlpha + ' -> ' + alpha);
    }
  }

  // 2. The label and the unit, drawn at reduced weight: raised only as far as they need to be.
  const labelAlpha = fitTextAlpha(cardRgb, alpha, fgRgb, LABEL_START, halo, MARGIN);

  // 3. The accent, which carries the FPS number and nothing else: large text, so 3:1. The brand line is drawn in
  //    the value colour at the label weight, because a small line drawn in the accent could not reach 4.5:1 at any
  //    size, and exempting it would be the same defect with a note attached.
  const acFit = fitAccent(cardRgb, alpha, acRgb, halo);
  if (acFit.change) notes.push('accent ' + css([255].concat(acRgb)) + ' -> ' + css([255].concat(acFit.rgb)));
  // The same accent again, at the body floor, for the small readings that carry it.
  const acTextFit = fitAccentText(cardRgb, alpha, acRgb, halo);
  if (acTextFit.change) notes.push('small-text accent ' + css([255].concat(acRgb)) + ' -> ' + css([255].concat(acTextFit.rgb)));

  return {
    bg: css([alpha].concat(cardRgb)),
    fg: css([255].concat(fgRgb)),
    accent: css([255].concat(acFit.rgb)),
    accentText: css([255].concat(acTextFit.rgb)),
    labelAlpha: labelAlpha / 255,
    halo,
    // What a text-shadow or a setShadowLayer needs: the card's own colour, at the halo's alpha.
    haloColor: halo ? css([halo].concat(cardRgb)) : 'transparent',
    worst: Math.min(worstText(cardRgb, alpha, fgRgb, 255, halo), worstText(cardRgb, alpha, fgRgb, labelAlpha, halo)),
    worstAccent: worstText(cardRgb, alpha, acFit.rgb, 255, halo),
    worstAccentText: worstText(cardRgb, alpha, acTextFit.rgb, 255, halo),
    notes
  };
}

module.exports = { derive, parse, css, worstText, lum, ratio, fitAccentText, WALLPAPERS, TARGET, MARGIN, ACCENT_TARGET, ACCENT_MARGIN, HALO_COVERAGE, HALO_MAX };
