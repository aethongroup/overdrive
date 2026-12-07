// Test: the opening screen leaves on the app's report, and leaves on its own backstop when the report never comes.
//
// A launch hand-off can starve requestAnimationFrame while timers keep running: an Android WebView delivered the app's
// own "I am up" report on time into a frame loop that had already stopped, and the mark sat until the backstop. A local
// browser always runs rAF, so the old shape passed every local test. This is the only local test that reproduces the
// device condition: requestAnimationFrame returns 0 and never calls back, and the announcement arrives from a timer.
//
// Three runs, because three different things can keep a mark on screen:
//   A starved frames, report by timer  - must hide on the report, before the 3 s dead-page path can take the credit,
//                                        otherwise the test would go green on a mechanism that does not work on a
//                                        device either.
//   B frames running, no report ever   - the dead-page path is cleared by the first frame, so only the absolute
//                                        backstop can take the mark down. This is the run that proves the backstop is
//                                        reachable at all: it was armed from the first painted frame before, so a page
//                                        that painted nothing armed nothing and the mark stayed forever.
//   C starved frames, no report ever   - the worst case: no frame, no report. It must still end in a page, not a mark.
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const SRC_PATH = process.env.REDLINE_OPEN_SRC || path.join(ROOT, 'web', 'redline-open.js');
const SRC = fs.readFileSync(SRC_PATH, 'utf8');

function el(tag) {
  const e = {
    tagName: tag, id: '', children: [], parentNode: null, offsetWidth: 1,
    style: new Proxy({}, { get: (t, k) => (k in t ? t[k] : ''), set: (t, k, v) => { t[k] = v; return true; } }),
    attrs: {},
    setAttribute(k, v) { this.attrs[k] = v; },
    getAttribute(k) { return this.attrs[k] === undefined ? null : this.attrs[k]; },
    hasAttribute(k) { return this.attrs[k] !== undefined; },
    appendChild(c) { c.parentNode = this; this.children.push(c); return c; },
    removeChild(c) { this.children = this.children.filter((x) => x !== c); c.parentNode = null; },
    remove() { if (this.parentNode) this.parentNode.removeChild(this); },
    addEventListener() {}, removeEventListener() {},
  };
  return e;
}

function makeCtx(rafStarved) {
  const doc = el('#document');
  const head = el('head');
  const body = el('body');
  const scriptTag = el('script');
  scriptTag.attrs['data-bg'] = '#0e0e10';
  doc.appendChild(head);
  doc.appendChild(body);
  doc.currentScript = scriptTag;
  doc.visibilityState = 'visible';
  doc.head = head;
  doc.body = body;
  doc.documentElement = doc;
  doc.createElement = el;
  doc.createElementNS = (ns, tag) => el(tag);
  doc.getElementById = () => null;
  doc.addEventListener = () => {};
  doc.removeEventListener = () => {};
  const listeners = {};
  const ctx = {
    console, setTimeout, clearTimeout, setInterval, clearInterval, Date, Math, JSON, Image: function () {},
    performance: { now: () => Date.now() - ctx.__t0, timeOrigin: Date.now(), getEntriesByType: () => [] },
    innerWidth: 1024, innerHeight: 720,
    document: doc,
    matchMedia: () => ({ matches: false }),
    localStorage: { getItem: () => null, setItem: () => {} },
    addEventListener: (k, f) => { (listeners[k] = listeners[k] || []).push(f); },
    removeEventListener: (k, f) => { listeners[k] = (listeners[k] || []).filter((x) => x !== f); },
    dispatchEvent: (e) => { (listeners[e.type] || []).forEach((f) => f(e)); return true; },
    Event: function (t) { this.type = t; },
    // The device condition: no callback is ever delivered, and the handle is 0.
    requestAnimationFrame: rafStarved ? () => 0 : (f) => setTimeout(() => f(Date.now() - ctx.__t0), 16),
    cancelAnimationFrame: () => {},
  };
  ctx.__t0 = Date.now();
  ctx.window = ctx;
  ctx.__listeners = listeners;
  ctx.__overlay = () => [doc, head, body].reduce((hit, p) => hit || p.children.find((c) => c.id === 'redlineopen'), undefined);
  return ctx;
}

// opts: { rafStarved, reportAt (ms or null), waitMs }
function run(opts) {
  return new Promise((resolve) => {
    const ctx = makeCtx(opts.rafStarved);
    const started = Date.now();
    vm.runInNewContext(SRC, ctx, { filename: 'redline-open.js' });
    const overlay = ctx.__overlay();
    if (!overlay) return resolve({ ok: false, why: 'the overlay was never added to the document' });
    ctx.dispatchEvent({ type: 'redline-surface-shown' });
    if (opts.reportAt != null) {
      setTimeout(() => {
        ctx.REDLINEAppUp = opts.reportAt;
        ctx.dispatchEvent({ type: 'redline-app-up' });
      }, opts.reportAt);
    }
    // When the overlay actually left, polled, so the number in the report is measured rather than assumed.
    let goneAt = null;
    const poll = setInterval(() => { if (!ctx.__overlay() && goneAt === null) goneAt = Date.now() - started; }, 25);
    setTimeout(() => {
      clearInterval(poll);
      const paint = ctx.REDLINEPaint || {};
      resolve({
        ok: !ctx.__overlay(),
        goneAt: goneAt === null ? (ctx.__overlay() ? null : Date.now() - started) : goneAt,
        frames: paint.frames || 0,
        backstop: paint.backstop || false,
        backstopMs: paint.backstopMs || 0,
        appUp: paint.appUp || 0,
      });
    }, opts.waitMs);
  });
}

(async () => {
  const starvedReport = await run({ rafStarved: true, reportAt: 1500, waitMs: 2500 });
  const noReport = await run({ rafStarved: false, reportAt: null, waitMs: 8600 });
  const starvedNoReport = await run({ rafStarved: true, reportAt: null, waitMs: 4500 });

  const fails = [];
  if (!starvedReport.ok) fails.push('A: with requestAnimationFrame starved the mark did not hide within 2.5 s (frames=' + starvedReport.frames + ')');
  if (starvedReport.frames !== 0) fails.push('A: the starved run still counted ' + starvedReport.frames + ' frames, so the starvation did not happen');
  if (starvedReport.backstop) fails.push('A: the starved run hid on the backstop, not on the app report');

  if (!noReport.ok) fails.push('B: with frames running and no report ever arriving the mark was still there at 8.6 s');
  if (!noReport.backstop) fails.push('B: the mark left without the backstop, so the backstop was never proved');
  if (noReport.backstopMs && (noReport.backstopMs < 7800 || noReport.backstopMs > 8400)) fails.push('B: the backstop fired at ' + noReport.backstopMs + ' ms, not at 8000');
  if (noReport.frames === 0) fails.push('B: no frames ran, so this run did not clear the dead-page path');

  if (!starvedNoReport.ok) fails.push('C: with no frame and no report the mark was still there at 4.5 s');

  if (fails.length) {
    console.error('open-mark-hide: ' + fails.length + ' problem(s)');
    for (const f of fails) console.error('  - ' + f);
    process.exit(1);
  }
  console.log('open-mark-hide: ok');
  console.log('  A frames=0, report at 1500 ms  -> mark gone at ' + starvedReport.goneAt + ' ms, backstop not used');
  console.log('  B frames=' + noReport.frames + ', no report ever   -> mark gone at ' + noReport.goneAt + ' ms, backstop fired at ' + noReport.backstopMs + ' ms');
  console.log('  C frames=0, no report ever    -> mark gone at ' + starvedNoReport.goneAt + ' ms');
})();
