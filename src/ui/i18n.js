// REDLINE desktop i18n: offline engine. English is the source; Arabic hand-written;
// other languages machine-translated. Dictionaries bundled in i18n-data.js (no network).
//
// The UI redraws itself constantly (the monitor panel every second, lists on every state message), so
// translating once at load is not enough: anything drawn afterwards comes back in English even though the
// dictionary has the entry. This translates text nodes, the text inside selects and options, and the
// placeholder/title/aria-label/value attributes, and it keeps doing so as the page changes: new nodes,
// text rewritten in place, and attributes set later are all covered. Each node remembers what it was
// translated to, so a value is never translated twice and a node that is rewritten is translated again.
(function () {
  const RTLS = ["ar", "he", "fa", "ur", "ps", "ku", "sd", "yi"];
  // The device decides when nothing is stored: exact tag, then base tag, then English. A stored choice still wins.
  // Starting at "en" and only ever replacing it with a stored value is what opened an Arabic phone in English.
  const AVAILABLE = ["en"].concat(Object.keys(window.I18N_DATA || {}));
  function pickLang() {
    try { const s = localStorage.getItem("redline-tl"); if (s && AVAILABLE.indexOf(s) >= 0) return s; } catch (e) {}
    let tags = [];
    try { tags = (navigator.languages && navigator.languages.length) ? Array.prototype.slice.call(navigator.languages) : [navigator.language || "en"]; }
    catch (e) { tags = ["en"]; }
    for (let i = 0; i < tags.length; i++) {
      const t = String(tags[i] || "");
      if (AVAILABLE.indexOf(t) >= 0) return t;
      const b = t.split("-")[0];
      if (AVAILABLE.indexOf(b) >= 0) return b;
    }
    return "en";
  }
  let L = "en";
  try { L = pickLang(); } catch (e) { L = "en"; }
  window.odLang = () => L;
  window.odSetLang = (c) => { try { localStorage.setItem("redline-tl", c); } catch (e) {} location.reload(); };
  window.odLangs = () => ["en"].concat(Object.keys(window.I18N_DATA || {}));
  // Look up a string that never appears in the DOM (tray menu labels live in the main process).
  window.odT = (t) => { const DD = (window.I18N_DATA || {})[L]; return L === "en" || !DD ? t : (DD[t] || t); };
  function lname(c) { try { const n = new Intl.DisplayNames([c], { type: "language" }).of(c); return n.charAt(0).toUpperCase() + n.slice(1); } catch (e) { return c; } }
  window.odLangName = lname;
  const D = (window.I18N_DATA || {})[L];
  const ATTRS = ["placeholder", "title", "aria-label", "value", "alt"];
  const SKIP = "script,style,[translate=no],#redline-brand";
  if (L === "en" || !D) return;
  document.documentElement.lang = L;
  if (RTLS.includes(L)) document.documentElement.dir = "rtl";
  const norm = (s) => s.replace(/\s+/g, " ").trim();
  // what each node was translated to, so the same text is not translated twice
  const done = new WeakMap();
  function conv(s) {
    const m = String(s).match(/^(\s*)([\s\S]*?)(\s*)$/);
    const k = norm(m[2]);
    if (!k || !/[A-Za-z]{2}/.test(k)) return null;
    const v = D[k];
    return v == null ? null : m[1] + v + m[3];
  }
  function textNode(n) {
    if (!n || n.nodeType !== 3) return;
    const p = n.parentNode;
    if (!p || (p.closest && p.closest(SKIP))) return;
    const prev = done.get(n);
    if (prev != null && n.data === prev) return; // already translated, nothing changed
    const v = conv(n.data);
    if (v == null) { done.delete(n); return; }
    n.data = v;
    done.set(n, v);
  }
  function attrs(el) {
    if (!el || el.nodeType !== 1) return;
    ATTRS.forEach((a) => {
      if (!el.hasAttribute(a)) return;
      const cur = el.getAttribute(a);
      const key = "a:" + a;
      let rec = done.get(el);
      if (rec && rec[key] === cur) return;
      const v = conv(cur);
      if (v == null) return;
      el.setAttribute(a, v);
      rec = rec || {}; rec[key] = v; done.set(el, rec);
    });
  }
  function walk(root) {
    if (!root) return;
    if (root.nodeType === 3) { textNode(root); return; }
    if (root.nodeType !== 1 && root.nodeType !== 9 && root.nodeType !== 11) return;
    if (root.nodeType === 1) { attrs(root); if (root.closest && root.closest(SKIP)) return; }
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    let n;
    while ((n = w.nextNode())) {
      if (n.nodeType === 3) textNode(n);
      else { attrs(n); }
    }
    const t = root.nodeType === 9 ? conv(document.title) : null;
    if (t) document.title = t;
  }
  function start() {
    walk(document.body);
    const t = conv(document.title); if (t) document.title = t;
    new MutationObserver((ms) => {
      for (const m of ms) {
        if (m.type === "characterData") textNode(m.target);
        else if (m.type === "attributes") attrs(m.target);
        else m.addedNodes.forEach((n) => walk(n));
      }
    }).observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
