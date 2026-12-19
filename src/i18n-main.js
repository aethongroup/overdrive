'use strict';
// The main process's translator. The window has one (src/ui/i18n.js, window.odT) and the main process had none, so
// every notification this process raised was English in every language - including the two sentences a person sees
// from the tray with no window in front of them, which are the only words in the app that cannot be translated by
// adding a key.
//
// Same dictionary file the window loads, read here rather than copied: a second copy of 97 languages is a second
// thing to keep in step with the first. The lookup is the window's, deliberately - English is the source, a language
// with no entry for a key shows the English sentence, and a dictionary that cannot be read at all leaves every string
// English rather than blank. So wiring a string costs nothing before its translation exists: it reads as English
// until the key lands.
//
// This is code that makes the program work in the reader's language, not a look: the rule on this tree is that
// nobody changes a look he chose. Nothing here touches a style, a colour, a layout or an icon - it only lets the
// four strings the main process raises speak the language the window is already in.
const fs = require('fs');

function load(file) {
  const w = {};
  try {
    // The file is our own bundle and assigns window.I18N_DATA; a local window keeps the parse off the real global.
    new Function('window', fs.readFileSync(file, 'utf8'))(w);
    return (w.I18N_DATA && typeof w.I18N_DATA === 'object') ? w.I18N_DATA : {};
  } catch { return {}; }
}

function create(file) {
  const data = load(file);
  let lang = 'en';
  const has = (c) => c === 'en' || Object.prototype.hasOwnProperty.call(data, c);
  return {
    // The same lookup as window.odT in src/ui/i18n.js.
    t(s) { const D = data[lang]; return lang === 'en' || !D ? s : (D[s] || s); },
    // Only a language the dictionary actually carries is accepted, so a renderer that sends a typo cannot leave the
    // process with no dictionary at all.
    setLang(c) { if (typeof c === 'string' && has(c)) lang = c; return lang; },
    get lang() { return lang; },
    languages() { return ['en'].concat(Object.keys(data)); },
    loaded() { return Object.keys(data).length; }
  };
}

module.exports = { create, load };
