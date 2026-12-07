// Test: the opening screen hides without a single animation frame.
//
// A launch hand-off can starve requestAnimationFrame while timers keep running: an Android WebView delivered the app's
// own "I am up" report on time into a frame loop that had already stopped, and the mark sat until the backstop. A local
// browser always runs rAF, so the old shape passed every local test. This is the only local test that reproduces the
// device condition: requestAnimationFrame returns 0 and never calls back, and the announcement arrives from a timer.
//
// It must hide anyway, and it must hide before the 3 s dead-page path can take the credit - otherwise the test would go
// green on a mechanism that does not work on a device either.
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

function run(rafStarved) {
  return new Promise((resolve) => {
    const ctx = makeCtx(rafStarved);
    vm.runInNewContext(SRC, ctx, { filename: 'redline-open.js' });
    const overlay = ctx.__overlay();
    if (!overlay) return resolve({ ok: false, why: 'the overlay was never added to the document' });
    // The app says its surface is on screen, then reports itself up from a timer, exactly as a device does.
    ctx.dispatchEvent({ type: 'redline-surface-shown' });
    setTimeout(() => {
      ctx.REDLINEAppUp = 1500;
      ctx.dispatchEvent({ type: 'redline-app-up' });
    }, 1500);
    // The 3 s dead-page path would also remove it; check before that can take the credit.
    setTimeout(() => {
      const gone = !ctx.__overlay();
      const frames = (ctx.REDLINEPaint && ctx.REDLINEPaint.frames) || 0;
      resolve({ ok: gone, frames, backstop: !!(ctx.REDLINEPaint && ctx.REDLINEPaint.backstop), appUp: ctx.REDLINEPaint && ctx.REDLINEPaint.appUp });
    }, 2500);
  });
}

(async () => {
  const starved = await run(true);
  const normal = await run(false);
  const fails = [];
  if (!starved.ok) fails.push('with requestAnimationFrame starved the mark did not hide within 2.5 s (frames=' + starved.frames + ')');
  if (starved.frames !== 0) fails.push('the starved run still counted ' + starved.frames + ' frames, so the starvation did not happen');
  if (starved.backstop) fails.push('the starved run hid on the backstop, not on the app report');
  if (!normal.ok) fails.push('with requestAnimationFrame running the mark did not hide within 2.5 s');
  if (fails.length) {
    console.error('open-mark-hide: ' + fails.length + ' problem(s)');
    for (const f of fails) console.error('  - ' + f);
    process.exit(1);
  }
  console.log('open-mark-hide: ok - the mark hides on the app report with frames=0 (starved) and normally (frames=' + normal.frames + ')');
})();
