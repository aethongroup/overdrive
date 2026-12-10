#!/usr/bin/env node
// Writes the phone's overlay styles from the desktop gallery's theme list.
//
// The desktop carries 58 overlay styles and the phone used to carry eight of its own, so the same product
// offered a different set on each screen. The phone draws its overlay with a simpler shape than the desktop
// window, but the colours and the names are the same thing, so they are read from src/themes.js and written
// into Kotlin instead of being typed out a second time. A name that drifts there and not here is a bug, and
// --check is what catches it.
//
//   node tools/gen-android-styles.js            # rewrite the Kotlin file
//   node tools/gen-android-styles.js --check    # exit 1 if the Kotlin file is not what themes.js says

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const THEMES = path.join(ROOT, 'src', 'themes.js');
const OUT = path.join(ROOT, 'android', 'app', 'src', 'main', 'java', 'group', 'aethon', 'overdrive', 'Styles.kt');

// The eight styles the phone shipped before this file was generated, in the order it stored them. A pick made
// on an older build is an index into this list, so each one names the style that replaces it.
const LEGACY = ['REDLINE', 'Neon Pink HUD', 'Matrix Graph', 'Amber CRT Pro', 'Esports Red Stack', 'Royal Graph', 'Paper Big FPS', 'Stealth Bar'];

function argb(value, fallback) {
  const v = String(value == null ? '' : value).trim();
  let m = /^#([0-9a-f]{3})$/i.exec(v);
  if (m) {
    const h = m[1];
    return [255, parseInt(h[0] + h[0], 16), parseInt(h[1] + h[1], 16), parseInt(h[2] + h[2], 16)];
  }
  m = /^#([0-9a-f]{6})$/i.exec(v);
  if (m) {
    const n = parseInt(m[1], 16);
    return [255, (n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  m = /^#([0-9a-f]{8})$/i.exec(v);
  if (m) {
    const n = parseInt(m[1], 16);
    return [n & 255, (n >> 24) & 255, (n >> 16) & 255, (n >> 8) & 255];
  }
  m = /^rgba?\(([^)]+)\)$/i.exec(v);
  if (m) {
    const parts = m[1].split(',').map((s) => parseFloat(s.trim()));
    const a = parts.length > 3 ? Math.round(parts[3] * 255) : 255;
    return [a, Math.round(parts[0]) & 255, Math.round(parts[1]) & 255, Math.round(parts[2]) & 255];
  }
  if (fallback) return fallback;
  throw new Error('unreadable colour: ' + JSON.stringify(value));
}

function hex(parts) {
  const n = ((parts[0] & 255) * 0x1000000) + ((parts[1] & 255) * 0x10000) + ((parts[2] & 255) * 0x100) + (parts[3] & 255);
  return '0x' + n.toString(16).toUpperCase().padStart(8, '0') + '.toInt()';
}


// ---- legibility on the phone ----------------------------------------------------------------------------------
// The overlay sits over whatever the person is doing: a white web page, a black game, a bright photo. A style is only
// worth offering if its text stays readable over all of those, so each card's opacity is worked out here from its
// own colours rather than guessed, and nothing in the app raises it afterwards. (Until 10 Dec the app raised every
// card to at least 92 percent opaque, which made every style nearly solid and still left the two Glass styles with
// white text on a white card at 1.00:1.) test/android-overlay-contrast.py measures the result independently and fails
// the suite below TARGET.
const TARGET = 4.5;          // WCAG AA body text: the floor
const MARGIN = 4.6;          // what the generator aims for, so rounding to 8 bits cannot land under the floor
const WALLPAPERS = [];       // a grey ramp and the saturated primaries and secondaries: what a card may be drawn over
for (let g = 0; g <= 255; g += 15) WALLPAPERS.push([g, g, g]);
WALLPAPERS.push([255, 255, 255], [255, 0, 0], [0, 255, 0], [0, 0, 255], [0, 255, 255], [255, 0, 255], [255, 255, 0]);
const lin = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
const lum = (r, g, b) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
const ratio = (a, b) => { const hi = Math.max(a, b), lo = Math.min(a, b); return (hi + 0.05) / (lo + 0.05); };
function worstContrast(bgRgb, alpha, fgRgb) {
  const a = alpha / 255; const lf = lum(fgRgb[0], fgRgb[1], fgRgb[2]); let worst = Infinity;
  for (const w of WALLPAPERS) {
    const c = [0, 1, 2].map((i) => a * bgRgb[i] + (1 - a) * w[i]);
    worst = Math.min(worst, ratio(lf, lum(c[0], c[1], c[2])));
  }
  return worst;
}
// The card's colour and alpha for the phone. The theme's alpha is the start; it is raised only as far as this style's
// text needs. If no opacity can carry the text (white text on a white card), the card's own colour is changed to the
// dark or light that can, and the change is named in the output so it is never silent.
function legible(name, bg, fg) {
  const fgRgb = [fg[1], fg[2], fg[3]]; let rgb = [bg[1], bg[2], bg[3]]; let note = '';
  if (worstContrast(rgb, 255, fgRgb) < MARGIN) {
    rgb = lum(fgRgb[0], fgRgb[1], fgRgb[2]) > 0.4 ? [16, 18, 22] : [250, 248, 242];
    note = 'card colour changed: the text cannot be read on its own colour at any opacity';
  }
  let a = bg[0];
  while (a < 255 && worstContrast(rgb, a, fgRgb) < MARGIN) a++;
  if (a !== bg[0] || note) note = (note ? note + '; ' : '') + 'opacity ' + bg[0] + ' -> ' + a;
  return { argb: [a, rgb[0], rgb[1], rgb[2]], note };
}

const themes = require(THEMES).THEMES;
if (!Array.isArray(themes) || themes.length === 0) throw new Error('themes.js has no THEMES');
const names = new Set();
for (const t of themes) {
  if (!t || typeof t.name !== 'string' || !t.name.trim()) throw new Error('a theme has no name: ' + JSON.stringify(t && t.id));
  if (names.has(t.name)) throw new Error('two themes share the name ' + JSON.stringify(t.name));
  names.add(t.name);
  if (!t.css) throw new Error('theme ' + t.name + ' has no css');
}
for (const legacy of LEGACY) {
  if (!names.has(legacy)) throw new Error('the style that replaces an old phone pick is gone from themes.js: ' + JSON.stringify(legacy));
}

const lines = [];
lines.push('package group.aethon.overdrive');
lines.push('');
lines.push('import android.content.SharedPreferences');
lines.push('import android.graphics.Color');
lines.push('');
lines.push('/** Overlay styles: background, text, accent.');
lines.push(' *');
lines.push(' * Written from src/themes.js by tools/gen-android-styles.js: the desktop gallery\'s styles, the same names');
lines.push(' * and the same colours, so the phone and the desktop offer one list instead of two. Do not edit this file by');
lines.push(' * hand. Change the theme in src/themes.js and run the generator. The card colour and opacity here are the');
lines.push(' * theme\'s, raised only as far as the text needs to reach 4.5:1 over any wallpaper (see the generator).');
lines.push(' */');
lines.push('data class OStyle(val name: String, val bg: Int, val fg: Int, val accent: Int)');
lines.push('');
const adjusted = [];
lines.push('val STYLES = listOf(');
themes.forEach((t, i) => {
  const fg = argb(t.css.fg, [255, 233, 220, 254]);
  const fit = legible(t.name, argb(t.css.bg, [255, 14, 14, 16]), fg);
  const bg = fit.argb;
  if (fit.note) adjusted.push(t.name + ': ' + fit.note);
  const accent = argb(t.css.accent, [255, 255, 59, 48]);
  lines.push('    OStyle(' + JSON.stringify(t.name) + ', ' + hex(bg) + ', ' + hex(fg) + ', ' + hex(accent) + ')' + (i === themes.length - 1 ? '' : ','));
});
lines.push(')');
lines.push('');
lines.push('/** The styles this phone shipped before the list above, in the order it stored them as an index. */');
lines.push('val LEGACY_STYLES = listOf(');
LEGACY.forEach((n, i) => lines.push('    ' + JSON.stringify(n) + (i === LEGACY.length - 1 ? '' : ',')));
lines.push(')');
lines.push('');
lines.push('/** The style the user picked, by name, so a reordered or longer list never silently changes it. */');
lines.push('fun styleOf(p: SharedPreferences): OStyle {');
lines.push('    val saved = p.getString("styleName", null)');
lines.push('    if (saved != null) STYLES.firstOrNull { it.name == saved }?.let { return it }');
lines.push('    val old = p.getInt("style", -1)');
lines.push('    if (old in LEGACY_STYLES.indices) STYLES.firstOrNull { it.name == LEGACY_STYLES[old] }?.let { return it }');
lines.push('    return STYLES[0]');
lines.push('}');
lines.push('');
lines.push('fun saveStyle(p: SharedPreferences, name: String) {');
lines.push('    p.edit().putString("styleName", name).apply()');
lines.push('}');
lines.push('');

const text = lines.join('\n');
if (process.argv.includes('--check')) {
  const now = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : '';
  if (now !== text) {
    console.error('Styles.kt is not what src/themes.js says (' + themes.length + ' styles). Run: node tools/gen-android-styles.js');
    process.exit(1);
  }
  console.log('Styles.kt matches src/themes.js: ' + themes.length + ' styles, same names and colours');
  process.exit(0);
}
fs.writeFileSync(OUT, text);
adjusted.forEach((l) => console.log('  legibility: ' + l));
console.log('wrote ' + themes.length + ' styles to ' + path.relative(ROOT, OUT));
