// REDLINE — AURORA GLASS: the one thing CSS cannot read for itself.
// The program already writes each reading's share into its bar (width: 41%). The ring gauge is a
// conic-gradient that needs that number as an angle, so this file copies the bar's width onto the
// card as --v (0..1). It writes nothing else and it never touches a reading: if a bar is absent or
// unreadable the ring simply stays empty rather than inventing a value.
'use strict';
(function () {
  function sync() {
    document.querySelectorAll('#mon .grid > .card').forEach((card) => {
      const bar = card.querySelector('.bar > i');
      if (!bar) return;
      const w = bar.style.width || '';
      const m = /^([0-9.]+)%$/.exec(w);
      if (!m) return;
      const v = Math.max(0, Math.min(1, parseFloat(m[1]) / 100));
      if (card.style.getPropertyValue('--v') !== String(v)) card.style.setProperty('--v', String(v));
    });
  }
  function boot() {
    sync();
    // the bars are written on every sample, so follow the DOM rather than a timer
    if (window.MutationObserver) {
      const mo = new MutationObserver(sync);
      document.querySelectorAll('#mon .grid .bar > i').forEach((i) => mo.observe(i, { attributes: true, attributeFilter: ['style'] }));
    }
    setInterval(sync, 1000);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
