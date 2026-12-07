/* FORGE opening screen - the one screen before the app.
 *
 * REDLINE's own mark on REDLINE's own dark (#0e0e10) in REDLINE's lime (#ff3b30).
 * First painted frame = the Android launch drawable: background, mark at 29.6% of the short side,
 * centred, nothing else. Everything else starts invisible.
 *
 * Three styles, a different one on every open (the user's rule, 2026-11-30):
 *   0 strike - a lime bar drops across the mark once and throws sparks
 *   1 sparks - embers rise past the mark and cool
 *   2 heat   - the mark heats up from the bottom, a lime rim closing around it
 *
 * Self-starting from its own script tag (data-mark / data-bg), no inline call needed.
 */
(function () {
  // ---- First-paint timing ------------------------------------------------------------------------------------
  // Every start-sequence run logs these numbers, so "why does the first frame take three seconds" is answered by
  // the artifact instead of by guessing. Nothing here changes what is drawn.
  var PT = { origin: 0, marks: {}, paint: {}, long: [] };
  try {
    PT.origin = Math.round(performance.timeOrigin || 0);
    PT.marks.script = Math.round(performance.now());
    PT.marks.readyState = document.readyState;
    PT.marks.bodyPresent = !!document.body;
    if (window.PerformanceObserver) {
      new PerformanceObserver(function (l) {
        var es = l.getEntries();
        for (var i = 0; i < es.length && PT.long.length < 24; i++) {
          PT.long.push([Math.round(es[i].startTime), Math.round(es[i].duration)]);
        }
      }).observe({ entryTypes: ['longtask'] });
    }
  } catch (e) {}
  try { window.REDLINEPaint = PT; } catch (e) {}
  var STYLE_KEY = 'redline.open.style';
  var COUNT = 3;
  var LIME = '#ff3b30';

  var THUMB = 'data:image/webp;base64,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';

  function nextStyle() {
    var last = -1;
    try {
      var v = parseInt(localStorage.getItem(STYLE_KEY), 10);
      if (v >= 0 && v < COUNT) last = v;
    } catch (e) {}
    var i = last < 0 ? Math.floor(Math.random() * COUNT) : (last + 1) % COUNT;
    try { localStorage.setItem(STYLE_KEY, String(i)); } catch (e) {}
    return i;
  }

  var cl = function (v, a, b) { return v < a ? a : (v > b ? b : v); };
  var sg = function (t, a, b) { return cl((t - a) / (b - a), 0, 1); };
  var eo = function (x) { return 1 - Math.pow(1 - x, 3); };
  var eio = function (x) { return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };

  function play(o) {
    o = o || {};
    var done = false, root = null, raf = 0, t0 = 0, hard = 0;

    try {
      var calm = false;
      try { calm = matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) {}

      var idx = (typeof o.style === 'number') ? o.style : nextStyle();
      var mark = o.mark || '/redline-mark.png';
      var BG = o.bg || '#0e0e10';

      var W0 = Math.round(Math.min(innerWidth, innerHeight) * 0.296);
      var H0 = Math.round(W0 * 396 / 510);
      // One timeline on every surface: first painted frame 0.00, settled 0.50, fade 0.70-0.90, gone 1.15.
      var DUR = 1.15, SETTLE = 0.50, FADE0 = 0.70, FADE1 = 0.90;
      // The shell paints the same mark in the same place before this document exists, and closes it as this screen
      // appears. So the first HOLD seconds are the mark alone: nothing lights it, nothing crosses it. Anything that
      // starts at zero shows up as a flash at the swap, which is the same pop in a different coat.
      var HOLD = 0.22;

      root = document.createElement('div');
      root.id = 'redlineopen';
      root.setAttribute('aria-hidden', 'true');
      root.style.cssText =
        'position:fixed;inset:0;z-index:2147483000;background:' + BG +
        ';overflow:hidden;touch-action:manipulation;opacity:1;transition:opacity .40s ease;will-change:opacity';

      var glow = document.createElement('div');
      glow.style.cssText =
        'position:absolute;left:50%;top:50%;width:' + Math.round(W0 * 3) + 'px;height:' +
        Math.round(W0 * 3) + 'px;margin:' + Math.round(-W0 * 1.5) + 'px 0 0 ' + Math.round(-W0 * 1.5) +
        'px;border-radius:50%;background:radial-gradient(circle,rgba(255,59,48,.20),rgba(255,59,48,.05) 45%,transparent 70%);opacity:0';

      /* the strike bar (style 0): a thin lime line that crosses the mark */
      var bar = document.createElement('div');
      bar.style.cssText =
        'position:absolute;left:0;right:0;top:50%;height:2px;background:linear-gradient(to right,transparent,' +
        LIME + ',transparent);box-shadow:0 0 18px 4px rgba(255,59,48,.55);opacity:0;will-change:transform';

      /* the rim (style 2): a lime ring that closes around the mark. SVG, because REDLINE's own CSS
         resets border-radius, and an ellipse cannot be flattened by it. */
      var NS = 'http://www.w3.org/2000/svg';
      var svg = document.createElementNS(NS, 'svg');
      svg.setAttribute('viewBox', '0 0 ' + innerWidth + ' ' + innerHeight);
      svg.setAttribute('width', innerWidth);
      svg.setAttribute('height', innerHeight);
      svg.style.cssText = 'position:absolute;inset:0;overflow:visible;pointer-events:none';
      var RCX = innerWidth / 2, RCY = innerHeight / 2;
      var rim = document.createElementNS(NS, 'ellipse');
      rim.setAttribute('cx', RCX); rim.setAttribute('cy', RCY);
      rim.setAttribute('rx', Math.round(W0 * 0.95)); rim.setAttribute('ry', Math.round(H0 * 0.95));
      rim.setAttribute('fill', 'none');
      rim.setAttribute('stroke', LIME);
      rim.setAttribute('stroke-width', 1.6);
      rim.setAttribute('opacity', '0');
      svg.appendChild(rim);

      var box = document.createElement('div');
      box.style.cssText =
        'position:absolute;left:50%;top:50%;width:' + W0 + 'px;height:' + H0 + 'px;margin-top:' + (-H0 / 2) + 'px;margin-left:' + (-W0 / 2) + 'px;will-change:transform';

      var mk = document.createElement('div');
      mk.style.cssText =
        'position:absolute;inset:0;background:url(' + THUMB + ') center/contain no-repeat;opacity:1;' +
        'will-change:transform;transform-origin:50% 50%';
      box.appendChild(mk);

      /* sparks: eight small embers, placed once, invisible until their moment */
      var sparks = [];
      for (var s = 0; s < 8; s++) {
        var sp = document.createElement('div');
        var sz = 2 + (s % 3);
        sp.style.cssText =
          'position:absolute;left:50%;top:50%;width:' + sz + 'px;height:' + sz + 'px;margin:' + (-sz / 2) +
          'px 0 0 ' + (-sz / 2) + 'px;border-radius:50%;background:' + LIME + ';opacity:0;will-change:transform';
        sparks.push(sp);
      }

      root.appendChild(glow);
      root.appendChild(svg);
      root.appendChild(bar);
      for (var k = 0; k < sparks.length; k++) root.appendChild(sparks[k]);
      root.appendChild(box);
      (document.body || document.documentElement).appendChild(root);
      try { PT.marks.attached = Math.round(performance.now()); } catch (e) {}

      // The fade and the hide are a compositor animation, not a timer. If the page's main thread is blocked - a shell
      // loading, a large layout - no timer and no frame callback can run, and a screen whose whole timeline is
      // JavaScript would stay up for seconds. This animation runs on the compositor whether or not JavaScript does and
      // it ends in visibility:hidden, so the surface leaves even if nothing else ever executes. The mark's own motion
      // stays in the frame loop, where it belongs.
      try {
        var sty = document.createElement('style');
        sty.textContent = '@keyframes redlineOpenOut{from{opacity:1;visibility:visible}to{opacity:0;visibility:hidden}}' +
          '#redlineopen{animation:redlineOpenOut .20s linear .70s forwards}';
        (document.head || document.documentElement).appendChild(sty);
      } catch (e) {}
      function armCss() {
        try {
          root.style.animation = 'none';
          void root.offsetWidth;
          root.style.animation = 'redlineOpenOut .20s linear .70s forwards';
        } catch (e) {}
      }

      try {
        var full = new Image();
        full.onload = function () { try { mk.style.backgroundImage = 'url(' + mark + ')'; } catch (e) {} };
        full.src = mark;
      } catch (e) {}

      function finish() {
        if (done) return;
        done = true;
        cancelAnimationFrame(raf);
        clearTimeout(hard);
        clearTimeout(dead);
        try { document.removeEventListener('visibilitychange', onVis); } catch (e) {}
        try { window.removeEventListener('redline-surface-shown', onShown); } catch (e) {}
        try {
          root.style.opacity = '0';
          setTimeout(function () {
            try { root.remove(); } catch (e) {}
            if (o.onDone) o.onDone();
          }, 430);
        } catch (e) { if (o.onDone) o.onDone(); }
      }

      root.addEventListener('click', finish);
      root.addEventListener('touchstart', finish, { passive: true });

      // The clock runs while the surface is on screen, not while the page merely exists. The desktop app builds its
      // window hidden and shows it on the first painted frame, and a tab can be opened in the background: in both cases
      // the opening screen would spend its time unseen and be half over, or over entirely, before anyone saw it. So
      // while the document is hidden the clock stands still and the 4 s ceiling is not armed at all; both start when
      // the surface becomes visible. Nothing here may depend on wall time before the first visible frame.
      var hiddenAt = 0, hiddenFor = 0, painted = false;
      function pnow() { return (window.performance && performance.now) ? performance.now() : Date.now(); }
      function elapsed(now) {
        var e = now - t0 - hiddenFor;
        if (hiddenAt) e -= (now - hiddenAt);
        return e > 0 ? e : 0;
      }
      // The 2.5 s ceiling is a ceiling on the opening screen, so it is armed by the first painted frame - never by the
      // page load. A window the app builds hidden, or a tab opened in the background, cannot spend it unseen.
      function armHard() {
        if (hard) { clearTimeout(hard); hard = 0; }
        if (!painted || document.visibilityState === 'hidden') return;
        var left = 2500 - elapsed(pnow());
        hard = setTimeout(finish, left > 250 ? left : 250);
      }
      function onVis() {
        if (document.visibilityState === 'hidden') {
          if (!hiddenAt) hiddenAt = pnow();
          if (hard) { clearTimeout(hard); hard = 0; }
        } else if (hiddenAt) {
          hiddenFor += pnow() - hiddenAt;
          hiddenAt = 0;
          armHard();
        }
      }
      try { document.addEventListener('visibilitychange', onVis); } catch (e) {}
      if (document.visibilityState === 'hidden') hiddenAt = pnow();

      // The desktop app builds its window hidden and shows it a moment later, and the page reports itself visible the
      // whole time, so by the document's own account nothing is wrong while the clock runs before anyone can see it.
      // The app says when its surface is really on screen; the opening screen starts then, once. A page in a browser
      // never receives this and behaves exactly as before.
      var shownAt = 0;
      function onShown() {
        if (shownAt || done) return;
        shownAt = pnow();
        if (painted) {
          t0 = 0; hiddenFor = 0; hiddenAt = 0;
          if (hard) { clearTimeout(hard); hard = 0; }
          armCss();
        }
      }
      try { window.addEventListener('redline-surface-shown', onShown); } catch (e) {}

      // A surface that never paints must never leave the opening screen in front of the app - but a surface nobody is
      // looking at has no deadline. While the document says it is hidden this check only waits; the three seconds start
      // when the document says it is visible. That is a failure path, not the opening screen's timing: a tab opened in
      // the background keeps its opening screen and plays it when it is looked at.
      var dead = 0;
      function watchDead() {
        if (done || painted) return;
        if (document.visibilityState === 'hidden') { dead = setTimeout(watchDead, 1000); return; }
        dead = setTimeout(function () { if (!painted) finish(); }, 3000);
      }
      watchDead();

      var frame = function (now) {
        if (done) return;
        if (!t0) { t0 = now; painted = true; clearTimeout(dead); armHard(); armCss(); }
        var t = elapsed(now) / 1000;
        var u = t > HOLD ? t - HOLD : 0;   // the effect clock: the mark is bare until HOLD
        try { window.REDLINEOpenState = { vis: document.visibilityState, ms: Math.round(elapsed(now)), w: innerWidth, h: innerHeight }; } catch (e) {}
        // The mark is never faded: motion moves it and nothing else touches it, so the surface's fade takes the
        // opening screen away and leaves the app's own mark underneath in the same place and at the same size.
        var fade = 1 - sg(t, FADE0, FADE1);
        var push = calm ? 0 : (1 - eio(sg(t, 0, SETTLE)));
        var S = 1 + 0.10 * push;

        box.style.transform = 'scale(' + S + ')';
        glow.style.opacity = 0.95 * eo(sg(u, 0.08, SETTLE)) * (1 - sg(t, FADE0, FADE1));

        if (idx === 0) {
          /* strike: the bar drops through the mark, then the embers fly */
          var d = eo(sg(u, 0.10, 0.42));
          bar.style.opacity = d > 0 && d < 1 ? String(1 - 0.35 * d) : '0';
          bar.style.transform = 'translateY(' + (-H0 * 1.1 + d * H0 * 2.2) + 'px)';
          rim.setAttribute('opacity', '0');
          for (var i = 0; i < sparks.length; i++) {
            var q = sg(u, 0.26 + i * 0.025, 0.80 + i * 0.025);
            var ang = (i / sparks.length) * Math.PI * 2;
            var rr = 20 + q * (W0 * 0.9);
            sparks[i].style.opacity = (q > 0 && q < 1) ? String(0.95 * (1 - q)) : '0';
            sparks[i].style.transform = 'translate(' + (Math.cos(ang) * rr) + 'px,' + (Math.sin(ang) * rr) + 'px)';
          }
          mk.style.filter = 'none';
        } else if (idx === 1) {
          /* sparks: embers rise past the mark and cool */
          bar.style.opacity = 0;
          rim.setAttribute('opacity', '0');
          for (var j = 0; j < sparks.length; j++) {
            var p = sg(u, 0.12 + j * 0.03, 0.80 + j * 0.03);
            var dx = ((j % 4) - 1.5) * W0 * 0.30;
            var dy = H0 * 0.55 - p * H0 * 1.9;
            sparks[j].style.opacity = (p > 0 && p < 1) ? String(0.95 * (1 - p)) : '0';
            sparks[j].style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
          }
          mk.style.filter = 'none';
        } else {
          /* heat: the rim closes and the mark warms from the bottom */
          bar.style.opacity = 0;
          var h = eo(sg(u, 0.10, SETTLE));
          rim.setAttribute('opacity', String(0.8 * eo(sg(u, 0.10, SETTLE)) * (1 - sg(t, FADE0, FADE1))));
          var rs = 1.55 - 0.55 * h;
          rim.setAttribute('transform', 'translate(' + RCX + ' ' + RCY + ') scale(' + rs + ') translate(' + (-RCX) + ' ' + (-RCY) + ')');
          for (var m = 0; m < sparks.length; m++) sparks[m].style.opacity = '0';
          mk.style.filter = 'brightness(' + (1 + 0.5 * h * (1 - sg(t, 0.55, 0.95))) + ')';
        }

        root.style.opacity = fade;
        if (t >= DUR) { finish(); return; }
        raf = requestAnimationFrame(frame);
      };

      raf = requestAnimationFrame(function (ts) {
        try { PT.marks.frame1 = Math.round(performance.now()); } catch (e) {}
        requestAnimationFrame(function () {
          try {
            PT.marks.frame2 = Math.round(performance.now());
            var pe = performance.getEntriesByType('paint');
            for (var pi = 0; pi < pe.length; pi++) PT.paint[pe[pi].name] = Math.round(pe[pi].startTime);
          } catch (e) {}
        });
        frame(ts);
      });
    } catch (err) {
      try { if (window.console && console.error) console.error('redline-open failed: ' + (err && (err.stack || err.message))); } catch (e) {}
      try { if (root && root.parentNode) root.parentNode.removeChild(root); } catch (e) {}
      if (o.onDone) { try { o.onDone(); } catch (e) {} }
    }
  }

  window.REDLINEOpen = { play: play, nextStyle: nextStyle };

  try {
    var cs = document.currentScript;
    if (cs && cs.getAttribute('data-mark')) {
      play({
        mark: cs.getAttribute('data-mark') || undefined,
        bg: cs.getAttribute('data-bg') || undefined
      });
    }
  } catch (e) {}
})();
