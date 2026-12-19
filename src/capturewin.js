'use strict';

// Screenshots and screen recordings.
//
// Nothing here runs until the app asks for one: no timer, no window, no encoder, no capture device open at startup.
// The recording is made by a hidden page of the app's own Chromium, which reads the screen through desktopCapturer
// and hands the encoded chunks to this process, which writes them to disk. That means the encoder is Chromium's own -
// the same one the browser uses - and not something this program implements or a driver extension it depends on.
//
// The page is the only thing in the app allowed to ask for a capture device, and it exists only while a recording is
// running (see allowPermission below).

const fs = require('fs');
const path = require('path');

function create(deps) {
  const { app, BrowserWindow, desktopCapturer, screen, settings, capture, send } = deps;
  let rec = null; // { win, stream, file, name, dir, mime, startedAt, bytes, done, finish }

  function videosPath() { try { return app.getPath('videos'); } catch (e) { return ''; } }
  function dirOf() { return capture.dirFor(settings(), { videos: videosPath(), home: app.getPath('home') }); }
  function ensure(p) { try { fs.mkdirSync(p, { recursive: true }); return true; } catch (e) { return false; } }
  function taken(p) { try { return fs.readdirSync(p); } catch (e) { return []; } }
  function displaySize() {
    const d = screen.getPrimaryDisplay();
    return {
      id: d.id,
      width: Math.max(1, Math.round(d.size.width * d.scaleFactor)),
      height: Math.max(1, Math.round(d.size.height * d.scaleFactor)),
    };
  }
  async function sourceFor(size) {
    let srcs = [];
    try { srcs = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: size, fetchWindowIcons: false }); }
    catch (e) { return { code: 'no-screen', detail: String((e && e.message) || e) }; }
    const d = screen.getPrimaryDisplay();
    const src = srcs.find((s) => String(s.display_id) === String(d.id)) || srcs[0];
    if (!src) return { code: 'no-screen', detail: '' };
    return { src };
  }

  // One screenshot of the whole main screen, written at its real resolution.
  async function shot() {
    const dir = dirOf();
    if (!ensure(dir)) return { ok: false, code: 'folder-failed', detail: dir };
    const size = displaySize();
    const got = await sourceFor(size);
    if (got.error) return { ok: false, code: got.code || 'no-screen', detail: got.detail || '' };
    const src = got.src;
    if (!src.thumbnail || src.thumbnail.isEmpty()) return { ok: false, code: 'empty-screen', detail: '' };
    const name = capture.uniqueName(capture.shotName(new Date()), taken(dir));
    const file = path.join(dir, name);
    try { fs.writeFileSync(file, src.thumbnail.toPNG()); }
    catch (e) { return { ok: false, code: 'write-failed', detail: String((e && e.message) || e) }; }
    let bytes = 0;
    try { bytes = fs.statSync(file).size; } catch (e) { bytes = 0; }
    const sz = src.thumbnail.getSize();
    return { ok: true, path: file, dir, name, width: sz.width, height: sz.height, bytes, sizeText: capture.sizeText(bytes) };
  }

  // Only the recording page may ask for the screen. The app's own windows, and anything else that ends up in this
  // session, are refused exactly as before.
  function allowPermission(wc, permission, details) {
    if (!rec || !rec.win || rec.win.isDestroyed() || wc !== rec.win.webContents) return false;
    if (permission !== 'media' && permission !== 'display-capture') return false;
    if (permission === 'display-capture') return true;
    const types = details && details.mediaTypes;
    return !types || types.length === 0 || types.indexOf('video') >= 0;
  }

  // A failure is a code plus the raw detail. The card turns the code into a sentence in the reader's language; the
  // detail is a diagnostic and stays as the machine wrote it.
  function fail(code, detail) {
    if (!rec) return;
    const r = rec;
    rec = null;
    try { if (r.stream) r.stream.end(); } catch (e) { /* already closed */ }
    try { if (r.win && !r.win.isDestroyed()) r.win.destroy(); } catch (e) { /* already gone */ }
    if (r.finish) r.finish({ ok: false, code, detail: detail || '', error: detail || code, dir: r.dir });
  }

  async function start(opts) {
    if (rec) return { ok: false, code: 'already-running' };
    const dir = dirOf();
    if (!ensure(dir)) return { ok: false, code: 'folder-failed', detail: dir };
    const q = capture.quality(opts && opts.quality);
    const size = displaySize();
    const got = await sourceFor({ width: 1, height: 1 });
    if (got.error) return { ok: false, code: got.code || 'no-screen', detail: got.detail || '' };
    const startedAt = Date.now();
    const win = new BrowserWindow({
      width: 320, height: 200, show: false, skipTaskbar: true, frame: false,
      webPreferences: { preload: path.join(__dirname, 'cap-preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: false, backgroundThrottling: false },
    });
    rec = { win, stream: null, file: null, name: null, dir, mime: '', startedAt, bytes: 0, finish: null, timer: null };
    const qs = new URLSearchParams({ src: String(got.src.id), fps: String(q.fps), kbps: String(q.kbps), mimes: JSON.stringify(capture.MIMES.map((m) => m.mime)) });
    const done = new Promise((resolve) => {
      rec.finish = resolve;
      // A recording that never starts, or one left running, is stopped rather than allowed to sit there.
      rec.timer = setTimeout(() => fail('did-not-start'), 12000);
    });
    // The window that asked for the recording hears how it ended, with the file, the size and the length, or why not.
    done.then((r) => { try { send('capture-state', Object.assign({ recording: false }, r)); } catch (e) { /* no window to tell */ } });
    win.loadFile(path.join(__dirname, 'ui', 'capture.html'), { search: qs.toString() });
    win.webContents.on('render-process-gone', () => fail('page-stopped'));
    win.on('closed', () => { if (rec && rec.win === win) fail('page-closed'); });
    return { ok: true, startedAt, dir };
  }

  function onBegin(_e, info) {
    if (!rec) return;
    const mime = String((info && info.mime) || '');
    rec.mime = mime;
    const ext = mime.indexOf('video/mp4') === 0 ? 'mp4' : 'webm';
    const name = capture.uniqueName(capture.clipName(new Date()), taken(rec.dir));
    const file = path.join(rec.dir, name);
    try { rec.stream = fs.createWriteStream(file); }
    catch (e) { return fail('write-failed', String((e && e.message) || e)); }
    rec.stream.on('error', (e) => fail('write-failed', String((e && e.message) || e)));
    rec.file = file; rec.name = name;
    if (rec.timer) { clearTimeout(rec.timer); rec.timer = null; }
    // A clip stops itself at the guard length rather than growing without end.
    rec.timer = setTimeout(() => stop(), capture.MAX_CLIP_SECONDS * 1000);
  }

  function onChunk(_e, data) {
    if (!rec || !rec.stream) return;
    const buf = Buffer.from(data);
    rec.bytes += buf.length;
    try { rec.stream.write(buf); } catch (e) { fail('write-failed', String((e && e.message) || e)); }
  }

  function onError(_e, msg) {
    const o = (msg && typeof msg === 'object') ? msg : { code: 'recorder-failed', detail: String(msg || '') };
    fail(String(o.code || 'recorder-failed'), String(o.detail || ''));
  }

  function onFinal() {
    if (!rec) return;
    const r = rec;
    rec = null;
    if (r.timer) clearTimeout(r.timer);
    const finish = (extra) => {
      const seconds = Math.max(0, (Date.now() - r.startedAt) / 1000);
      let bytes = r.bytes;
      try { if (r.file) bytes = fs.statSync(r.file).size; } catch (e) { /* keep what was counted */ }
      try { if (r.win && !r.win.isDestroyed()) r.win.destroy(); } catch (e) { /* already gone */ }
      if (r.finish) r.finish(Object.assign({ ok: true, path: r.file, dir: r.dir, name: r.name, mime: r.mime, bytes, sizeText: capture.sizeText(bytes), seconds, clock: capture.clockText(seconds) }, extra || {}));
    };
    if (r.stream) { r.stream.end(finish); } else { finish(); }
  }

  function stop() {
    if (!rec) return { ok: false, code: 'none-running' };
    try { rec.win.webContents.send('cap-stop'); } catch (e) { fail('stop-failed', String((e && e.message) || e)); }
    return { ok: true };
  }

  function state() {
    return rec ? { recording: true, startedAt: rec.startedAt, dir: rec.dir, name: rec.name } : { recording: false, dir: dirOf() };
  }

  return { shot, start, stop, state, allowPermission, onBegin, onChunk, onError, onFinal, dirOf };
}

module.exports = { create };
