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


// ---- legibility ----------------------------------------------------------------------------------------------
// The card's colour and opacity are not worked out here. src/legibility.js owns that derivation and src/themes.js
// applies it when it builds the gallery, so the colours this file writes are the desktop's own fitted colours and the
// two screens cannot drift apart. (Until 10 Dec the app raised every card to at least 92 percent opaque, which made
// every style nearly solid and still left the two Glass styles with white text on a white card at 1.00:1.)
// test/android-overlay-contrast.py measures the result independently and fails the suite below 4.5:1.

const themes = require(THEMES).THEMES;
if (!Array.isArray(themes) || themes.length === 0) throw new Error('themes.js has no THEMES');
// A look is deliberately two themes under one name: the night paint and the day paint, which the picker tells
// apart with its own day marker. So the uniqueness check is per id, and per name within each half of the pair.
// The fault it exists to catch is a theme copied by accident, and a night/day pair is not that: until this was
// fixed the check threw on the first look and the whole suite stopped there, so the phone's list could not be
// regenerated at all and Styles.kt had drifted behind the gallery.
const names = new Set();
const ids = new Set();
for (const t of themes) {
  if (!t || typeof t.name !== 'string' || !t.name.trim()) throw new Error('a theme has no name: ' + JSON.stringify(t && t.id));
  if (ids.has(t.id)) throw new Error('two themes share the id ' + JSON.stringify(t.id));
  ids.add(t.id);
  const key = t.name + (t.day ? '|day' : '');
  if (names.has(key)) throw new Error('two themes share the name ' + JSON.stringify(t.name) + (t.day ? ' (day)' : ''));
  names.add(key);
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
lines.push(' * theme\'s as fitted by src/legibility.js, raised only as far as the text needs to reach 4.5:1 over any');
lines.push(' * wallpaper, so the desktop and the phone draw one set of colours instead of two.');
lines.push(' */');
lines.push('data class OStyle(val name: String, val bg: Int, val fg: Int, val accent: Int, val halo: Int)');
lines.push('');
const adjusted = [];
lines.push('val STYLES = listOf(');
themes.forEach((t, i) => {
  const bg = argb(t.css.bg, [255, 14, 14, 16]);
  const fg = argb(t.css.fg, [255, 233, 220, 254]);
  const accent = argb(t.css.accent, [255, 255, 59, 48]);
  for (const note of (t.legibility && t.legibility.notes) || []) adjusted.push(t.name + ': ' + note);
  lines.push('    OStyle(' + JSON.stringify(t.name) + ', ' + hex(bg) + ', ' + hex(fg) + ', ' + hex(accent) + ', ' + (t.css.halo || 0) + ')' + (i === themes.length - 1 ? '' : ','));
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
