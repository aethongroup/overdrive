// Window-control probe, for the release gate (tools/release/dots-audit.sh).
//
// Set REDLINE_DOTS_PROBE=1 and the app measures its own window controls and prints them as JSON lines: the three
// dots' geometry, shape, colour, order and drag regions in English and then in Arabic, then what each dot did to
// the real window, then DOTS_DONE. It quits when it has finished.
//
// It lives inside the app rather than in a test harness because the gate has to measure the packaged build - the
// asar a person downloads - and not a checkout. This file only measures. tools/release/dots-audit.py decides whether
// what it measured is acceptable, and is the thing that can fail.
module.exports = function probeDots({ app, win, showWin, openWindow }) {
  const fs = require('fs');
  const path = require('path');
  const shotDir = process.env.REDLINE_DOTS_SHOT_DIR || '';
  const line = (tag, value) => console.log('DOTS_' + tag + ' ' + value);
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const js = (code) => win.webContents.executeJavaScript(code);

  // Everything the gate needs, read from the live document: the bar and the dot group carry the drag regions, and
  // each dot reports the rectangle a person would actually click.
  const measure = "(()=>{"
    + "const barEl=document.querySelector('.tb'),bar=barEl?barEl.getBoundingClientRect():null;"
    + "const dots=[...document.querySelectorAll('.wcdots button')].map(b=>{const r=b.getBoundingClientRect(),s=getComputedStyle(b);"
    + "return{id:b.id,label:b.getAttribute('aria-label'),x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height),"
    + "radius:s.borderRadius,bg:s.backgroundColor,text:(b.textContent||'').trim(),region:s.webkitAppRegion||''}});"
    + "return JSON.stringify({lang:(function(){try{return localStorage.getItem('redline-tl')||'en'}catch(e){return 'en'}})(),"
    + "dir:getComputedStyle(document.body).direction,viewport:window.innerWidth,"
    + "tb:bar?{x:Math.round(bar.x),w:Math.round(bar.width)}:null,"
    + "tbRegion:barEl?getComputedStyle(barEl).webkitAppRegion||'':null,"
    + "groupRegion:(function(){const g=document.querySelector('.wcdots');return g?getComputedStyle(g).webkitAppRegion||'':null})(),"
    + "dots})})()";

  const shot = async (tag) => {
    if (!shotDir) return;
    try {
      const image = await win.webContents.capturePage();
      fs.mkdirSync(shotDir, { recursive: true });
      fs.writeFileSync(path.join(shotDir, 'dots-' + tag + '.png'), image.toPNG());
    } catch { /* a missing screenshot must not fail the measurement */ }
  };
  const click = (id) => js("try{document.getElementById('" + id + "').click();'clicked'}catch(e){'ERR '+e.message}")
    .catch((e) => 'ERR ' + e.message);

  let loads = 0;
  let finished = false;
  const watchdog = setTimeout(() => {
    if (finished) return;
    line('TIMEOUT', 'after ' + loads + ' page load(s)');
    app.exit(3);
  }, 60000);

  win.webContents.on('did-finish-load', async () => {
    if (finished) return;
    loads += 1;
    try {
      if (loads === 1) {
        // Normalise the stored language first, so the English pass is English whatever the machine had saved.
        await js("localStorage.setItem('redline-tl','en')");
        win.webContents.reload();
        return;
      }
      if (loads === 2) {
        await wait(1200);
        line('EN', await js(measure));
        await shot('en');
        await js("localStorage.setItem('redline-tl','ar')");
        win.webContents.reload();
        return;
      }
      // Third load: Arabic. Measure, then press every dot and report what happened to the real window.
      await wait(1200);
      line('AR', await js(measure));
      await shot('ar');
      const btn = { steps: [], calls: [] };
      // The app's own window methods, wrapped, so the gate can tell "the click never reached the handler" from
      // "the window manager did not honour it" - the two look identical from isMaximized() alone.
      ['maximize', 'unmaximize', 'minimize', 'close', 'restore'].forEach((name) => {
        const original = win[name].bind(win);
        win[name] = (...args) => { btn.calls.push(name); return original(...args); };
      });
      if (win.isMaximized()) { win.unmaximize(); await wait(500); }
      btn.steps.push({ click: 'wcMax', maximized: await click('wcMax').then(() => wait(900)).then(() => win.isMaximized()) });
      btn.steps.push({ click: 'wcMax again', maximized: await click('wcMax').then(() => wait(900)).then(() => win.isMaximized()) });
      btn.steps.push({ click: 'wcMin', minimized: await click('wcMin').then(() => wait(900)).then(() => win.isMinimized()) });
      win.restore(); await wait(400);
      btn.steps.push({
        click: 'wcClose',
        visibleAfter: await click('wcClose').then(() => wait(900)).then(() => win.isVisible()),
        destroyed: win.isDestroyed(),
      });
      // Closing hides the window to the tray instead of quitting, so the way back is the tray's own open path.
      openWindow(); await wait(1200);
      btn.trayReopen = { visible: win.isVisible(), destroyed: win.isDestroyed() };
      line('BTN', JSON.stringify(btn));
      finished = true;
      clearTimeout(watchdog);
      line('DONE', 'ok');
      app.exit(0);
    } catch (e) {
      finished = true;
      clearTimeout(watchdog);
      line('ERR', String((e && e.message) || e));
      app.exit(4);
    }
  });

  showWin();
};
