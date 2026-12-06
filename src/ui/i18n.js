// REDLINE desktop i18n: offline engine. English is the source; Arabic hand-written;
// other languages machine-translated. Dictionaries bundled in i18n-data.js (no network).
(function () {
  const RTLS = ["ar", "he", "fa", "ur", "ps", "ku", "sd", "yi"];
  let L = "en";
  try { L = localStorage.getItem("redline-tl") || "en"; } catch (e) {}
  window.odLang = () => L;
  window.odSetLang = (c) => { try { localStorage.setItem("redline-tl", c); } catch (e) {} location.reload(); };
  window.odLangs = () => ["en"].concat(Object.keys(window.I18N_DATA || {}));
  // Look up a string that never appears in the DOM (tray menu labels live in the main process).
  window.odT = (t) => { const DD = (window.I18N_DATA || {})[L]; return L === "en" || !DD ? t : (DD[t] || t); };
  function lname(c) { try { const n = new Intl.DisplayNames([c], { type: "language" }).of(c); return n.charAt(0).toUpperCase() + n.slice(1); } catch (e) { return c; } }
  window.odLangName = lname;
  const D = (window.I18N_DATA || {})[L];
  if (L !== "en" && D) {
    document.documentElement.lang = L;
    if (RTLS.includes(L)) document.documentElement.dir = "rtl";
    const norm = (s) => s.replace(/\s+/g, " ").trim();
    const conv = (s) => {
      const m = s.match(/^(\s*)([\s\S]*?)(\s*)$/), k = norm(m[2]);
      if (!k || !/[A-Za-z]{2}/.test(k)) return null;
      const v = D[k];
      return v == null ? null : m[1] + v + m[3];
    };
    const walk = () => {
      const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      let n;
      while ((n = w.nextNode())) {
        if (n.parentNode && n.parentNode.closest && n.parentNode.closest("select,script,style,[translate=no]")) continue;
        const v = conv(n.data);
        if (v != null) n.data = v;
      }
      document.querySelectorAll("[placeholder],[title],[aria-label]").forEach((e) => {
        ["placeholder", "title", "aria-label"].forEach((a) => {
          if (e.hasAttribute(a)) { const v = conv(e.getAttribute(a)); if (v != null) e.setAttribute(a, v); }
        });
      });
      const t = conv(document.title); if (t) document.title = t;
    };
    document.addEventListener("DOMContentLoaded", walk);
    // dynamic content: observe and translate added nodes
    document.addEventListener("DOMContentLoaded", () => {
      new MutationObserver((ms) => {
        ms.forEach((m) => m.addedNodes.forEach((n) => {
          if (n.nodeType === 3) { const v = conv(n.data); if (v != null) n.data = v; }
          else if (n.nodeType === 1) {
            const w = document.createTreeWalker(n, NodeFilter.SHOW_TEXT);
            let x;
            while ((x = w.nextNode())) { if (x.parentNode && x.parentNode.closest && x.parentNode.closest("select,script,style,[translate=no]")) continue; const v = conv(x.data); if (v != null) x.data = v; }
          }
        }));
      }).observe(document.body, { childList: true, subtree: true, characterData: true });
    });
  }
})();
