// Guard: the first frame the window paints must draw the mark from the file itself, never from a fetch.
//
// PRISM's overlay took a mark path from its page, fetched and decoded it on every launch, painted its fill first
// and drew the mark when the fetch landed. The embedded copy it already had was unreachable, so every fix to it
// was dead code and nothing changed. Ours had the same shape: the page passed data-mark, play() preferred it, and
// the first frame drew a 4,718-byte webp thumbnail at about 1.75x upscale and sharpened when the 18,649-byte file
// arrived. Not a blank window, but a fetch on the first frame and a mark that looked cheap on every open.
//
// So: the mark is one generated constant (tools/make-open-mark.py from web/redline-mark.svg), no page may pass a
// mark path, play() throws if one is handed to it, and the two copies of the opening script must stay identical.
// A silent fallback is where a fix goes to die; this fails the build instead.
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const OPEN = path.join(ROOT, 'web', 'redline-open.js');
const OPEN_COPY = path.join(ROOT, 'src', 'ui', 'redline-open.js');
const ART = path.join(ROOT, 'web', 'redline-mark.svg');
const PAGES = [path.join(ROOT, 'src', 'ui', 'index.html'), path.join(ROOT, 'web', 'index.html')];

const fails = [];
const ok = (cond, msg) => { if (!cond) fails.push(msg); };

const src = fs.readFileSync(OPEN, 'utf8');
const copy = fs.readFileSync(OPEN_COPY, 'utf8');
// Compared with CRLF folded to LF. The file is LF in git (.gitattributes pins it), but a Windows checkout without that
// file, or with autocrlf forced on, hands this test CRLF bytes and the guard then fails on a file nobody changed. That
// happened: the Windows job of run 47756173104 failed here while the same commit passed on Linux. A guard that fails
// for a line ending is worse than no guard, because the next real failure looks the same.
const svg = Buffer.from(fs.readFileSync(ART, 'utf8').replace(/\r\n/g, '\n'));

ok(src === copy, 'web/redline-open.js and src/ui/redline-open.js differ; the page and the live site must run the same file');

const m = src.match(/var MARK = 'data:image\/svg\+xml;base64,([A-Za-z0-9+/=]+)';/);
ok(!!m, 'the embedded mark constant (var MARK = data:image/svg+xml;base64,...) is missing from the opening script');
if (m) {
  const got = Buffer.from(m[1], 'base64');
  ok(got.equals(svg), 'the embedded mark does not decode to web/redline-mark.svg; run python3 tools/make-open-mark.py');
}

for (const p of PAGES) {
  const html = fs.readFileSync(p, 'utf8');
  const rel = path.relative(ROOT, p);
  ok(!/data-mark/i.test(html), rel + ' still passes data-mark: the page must not hand the overlay a mark file');
  ok(/data-bg=/.test(html), rel + ' no longer marks the overlay script with data-bg, so it will not self-start');
  // The mark is a data: URI in a CSS background. Without img-src data: the page's CSP blocks it, the first frame has
  // no mark at all, and the failure looks exactly like a fix that changed nothing.
  const csp = (html.match(/Content-Security-Policy" content="([^"]+)"/) || [])[1] || '';
  ok(/img-src[^;]*data:/.test(csp), rel + ' CSP does not allow data: images, so the embedded mark cannot render');
}

ok(/if \(o\.mark\) \{\s*throw new Error\('redline-open: play\(\) was given a mark path/.test(src),
  'play() must throw when it is given a mark path, not ignore it');
ok(!/new Image\(\)/.test(src), 'the opening script still creates an Image, so something is still fetched or decoded');
ok(!/redline-mark\.(png|webp)/.test(src), 'the opening script still names a mark file');
ok(/background:url\("' \+ MARK \+ '"\)/.test(src), 'the mark layer does not draw the embedded constant');

// How long the mark stays. It holds until the app reports itself up, never on a timer, and a backstop that fires is a
// failure the run has to be able to see - not a quiet pass.
ok(/redline-app-up/.test(src), "the opening screen does not listen for the app's own up report");
ok(/PT\.backstop = true/.test(src), "the backstop firing is not reported, so a stuck page would read as a clean run");
ok(!/if \(t >= DUR\) \{ finish\(\)/.test(src), "the opening screen still leaves on a timer instead of on the app reporting up");
// The hide must not depend on a frame. During a launch hand-off the frame loop can stop delivering callbacks while
// timers keep running - an Android WebView delivered the app's own report on time into a loop that had already stopped,
// and the mark sat until the backstop. So the leave is a timer, window.REDLINEAppUp is polled as a second path, and the
// frame loop only draws and counts itself. test/open-mark-hide.js runs this with requestAnimationFrame killed outright.
ok(/setInterval\(function \(\) \{[\s\S]{0,240}window\.REDLINEAppUp/.test(src),
  'the opening screen does not poll window.REDLINEAppUp, so a missed event holds the mark until the backstop');
ok(/PT\.frames = \(PT\.frames \|\| 0\) \+ 1/.test(src),
  'the frame loop does not count its frames, so a starved loop cannot be seen in the run');
const frameBody = (src.match(/var frame = function \(now\) \{[\s\S]*?\n      \};/) || [''])[0];
ok(!!frameBody, 'the frame function is gone, so the drawing and the counting cannot be checked');
ok(!/leaveNow\(|leaveAt =/.test(frameBody),
  'the frame loop still decides the leave; with a starved frame loop the mark would hold until the backstop');
ok(/if \(done \|\| hideTimer \|\| leaveAt >= 0\) return;/.test(src),
  'scheduleLeave no longer guards itself, so the report and the poll could arm two leaves');
// The site is its own app: its page must report itself up too, or every visit waits for the 8 s backstop or a tap.
const webhtml = fs.readFileSync(path.join(ROOT, 'web', 'index.html'), 'utf8');
ok(/redline-app-up/.test(webhtml),
  'web/index.html never dispatches redline-app-up, so the site\'s opening screen can only leave on the backstop or a tap');
ok(/REDLINEAppUp/.test(webhtml),
  'web/index.html never sets window.REDLINEAppUp, so the second path the overlay polls is missing on the site');
const appjs = fs.readFileSync(path.join(ROOT, 'src', 'ui', 'app.js'), 'utf8');
ok(/dispatchEvent\(new Event\('redline-app-up'\)\)/.test(appjs), "app.js never reports itself up, so the mark would always wait for the backstop");

// Every call site: the overlay self-starts from its tag, and nothing may call play() with a mark.
const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
  if (d.name === 'node_modules' || d.name === 'dist' || d.name === '.git') return [];
  const p = path.join(dir, d.name);
  return d.isDirectory() ? walk(p) : [p];
});
for (const f of walk(ROOT)) {
  if (!/\.(html|js|mjs|kt)$/.test(f) || f === OPEN || f === OPEN_COPY) continue;
  const text = fs.readFileSync(f, 'utf8');
  const hit = text.match(/\.play\(\s*\{[^}]*\bmark\s*:/);
  if (hit) fails.push(path.relative(ROOT, f) + ': a play() call passes a mark (' + hit[0].replace(/\s+/g, ' ').slice(0, 80) + ')');
}

if (fails.length) {
  console.error('open-mark-embedded: ' + fails.length + ' problem(s)');
  for (const f of fails) console.error('  - ' + f);
  process.exit(1);
}
console.log('open-mark-embedded: ok - the mark is embedded, generated from the artwork, and no call site fetches it');
