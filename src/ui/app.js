const $ = (id) => document.getElementById(id);
// Escape anything that came from a user or a file before it goes into innerHTML (profile names, game names).
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
document.querySelectorAll('.msg:not(#mach)').forEach((m) => { m.setAttribute('role', m.getAttribute('role') || 'status'); m.setAttribute('aria-live', 'polite'); });
[['cpuC', 'CPU load history'], ['gpuC', 'GPU load history'], ['ramC', 'RAM usage history'], ['dC', 'Disk activity history']].forEach(([id, t]) => { const c = $(id); if (c) { c.setAttribute('role', 'img'); c.setAttribute('aria-label', t); } });
if (window.odLangs) {
  const sel = $('lselapp');
  sel.innerHTML = window.odLangs().map((c) => `<option value="${esc(c)}">${esc(window.odLangName(c))}</option>`).join('');
  sel.value = window.odLang();
  sel.onchange = () => window.odSetLang(sel.value);
}
if (od.winMin) {
  $('wcMin').onclick = () => od.winMin();
  $('wcMax').onclick = () => od.winMax();
  $('wcClose').onclick = () => od.winClose();
  if (od.onWinState) od.onWinState((m) => { $('wcMax').textContent = m ? '❐' : '□'; });
}
const fmt = (v, u, d = 0) => (typeof v !== 'number' || !Number.isFinite(v) ? 'n/a' : `${v.toFixed(d)} ${u}`);
document.querySelectorAll('nav button').forEach((b) => b.onclick = () => {
  document.querySelectorAll('nav button,.tab').forEach((x) => x.classList.remove('on'));
  b.classList.add('on'); $(b.dataset.t).classList.add('on');
  // the storage figures are measured when the screen is opened, not on a timer
  if (b.dataset.t === 'set' && typeof storageRefresh === 'function') storageRefresh();
  // the runs are read when the monitor is opened, so a run recorded a minute ago is there without a restart
  if (b.dataset.t === 'mon' && typeof tlLoad === 'function') tlLoad();
  // the tabs are different heights, so the window follows the content instead of leaving empty glass under it
  if (od.uiFit) setTimeout(() => od.uiFit(), 40);
});
const hist = { cpu: [], gpu: [], ram: [], disk: [] };
function spark(id, arr, max = 100) {
  const c = $(id), w = c.width = c.clientWidth * 2, h = c.height = Math.max(120, Math.round((c.clientHeight || 60) * 2)), x = c.getContext('2d');
  x.clearRect(0, 0, w, h); x.strokeStyle = '#FF8A1F'; x.lineWidth = 3; x.beginPath();
  arr.forEach((v, i) => { const px = (i / 59) * w, py = h - (Math.min(v, max) / max) * (h - 6) - 3; i ? x.lineTo(px, py) : x.moveTo(px, py); }); x.stroke();
}
function push(k, v) { hist[k].push(v ?? 0); if (hist[k].length > 60) hist[k].shift(); }
od.onSample((s) => {
  $('cpuL').textContent = s.cpu.load.toFixed(0) + '%'; $('cpuB').style.width = s.cpu.load + '%';
  $('cpuN').textContent = s.cpu.perCore.length + (s.cpu.perCore.length === 1 ? ' thread' : ' threads'); $('cpuT').textContent = fmt(s.cpu.tempC, '°C'); $('cpuK').textContent = fmt(s.cpu.clockGHz, 'GHz', 2);
  const g = s.gpus[0];
  if (g) {
    $('gpuL').textContent = g.load === null ? 'n/a' : g.load + '%'; $('gpuB').style.width = (g.load || 0) + '%'; $('gpuN').textContent = g.model;
    $('gpuT').textContent = fmt(g.tempC, '°C'); $('gpuK').textContent = `${fmt(g.coreMHz, 'MHz')} / ${fmt(g.memMHz, 'MHz')}`;
    $('gpuV').textContent = g.vramUsedMB === null ? 'n/a' : `${g.vramUsedMB} / ${g.vramTotalMB} MB`;
    $('gpuP').textContent = g.powerW === null ? 'n/a' : `${g.powerW} W` + (g.powerLimitW ? ` of ${g.powerLimitW} W` : ''); $('gpuF').textContent = fmt(g.fanPct, '%');
    push('gpu', g.load);
  } else { $('gpuL').textContent = 'n/a'; $('gpuN').textContent = 'No GPU detected'; }
  $('ramL').textContent = s.ram.pct.toFixed(0) + '%'; $('ramB').style.width = s.ram.pct + '%'; $('ramN').textContent = `${s.ram.usedGB} / ${s.ram.totalGB} GB`;
  $('dR').textContent = s.disk ? fmt(s.disk.readMBs, 'MB/s', 1) : 'n/a'; $('dW').textContent = s.disk ? fmt(s.disk.writeMBs, 'MB/s', 1) : 'n/a';
  $('nR').textContent = fmt(s.net.rxKBs, 'KB/s', 1); $('nT').textContent = fmt(s.net.txKBs, 'KB/s', 1);
  push('cpu', s.cpu.load); push('ram', s.ram.pct); spark('cpuC', hist.cpu); spark('gpuC', hist.gpu); spark('ramC', hist.ram);
  // Disk activity chart only when the OS really reports it (never a flat fake line).
  $('dC').style.display = s.disk ? '' : 'none';
  if (s.disk) { push('disk', s.disk.readMBs + s.disk.writeMBs); spark('dC', hist.disk, Math.max(10, ...hist.disk)); }
  const hot = s.hot || {};
  $('cpuT').classList.toggle('hot', !!hot.cpu); $('gpuT').classList.toggle('hot', !!hot.gpu);
  const hm = $('hotMsg'), ht = hot.cpu && hot.gpu ? 'CPU and GPU reached their temperature limits.' : hot.cpu ? 'CPU reached its temperature limit.' : hot.gpu ? 'GPU reached its temperature limit.' : '';
  if (hm.dataset.k !== ht) { hm.dataset.k = ht; hm.textContent = ht; hm.hidden = !ht; }
});
od.info().then((i) => { $('mach').textContent = `${i.machine} · ${i.cpu.brand} · ${i.ram.totalGB} GB RAM · ${i.os}`; });
od.caps().then((c) => {
  $('capList').innerHTML = [['NVIDIA GPU control', c.nvidia], ['GPU power limit', !!c.powerLimit], ['Clock lock', c.lockClocks], ['Power plans', c.powerPlans], ['Per-game FPS (PresentMon)', c.perGameFps], ['GPU fan control', c.fanControl]]
    .map(([n, v]) => `<div class="row"><span>${n}</span><span style="color:${v ? 'var(--ok)' : 'var(--warn)'}">${v ? 'Supported' : 'Not available'}</span></div>`).join('') + '<p class="sub">' + c.notes.join(' ') + '</p>';
  if (c.powerLimit) { $('plInfo').textContent = `${c.powerLimit.gpu}: ${c.powerLimit.minW}-${c.powerLimit.maxW} W (default ${c.powerLimit.defaultW} W)`; $('plW').value = c.powerLimit.defaultW; }
  else $('plInfo').textContent = 'No NVIDIA GPU with power control found on this PC.';
  // A control that cannot do anything is not shown at all. An empty number field and a live Apply button on a machine
  // with no NVIDIA card reads as a broken app, which is worse than reading as an unsupported feature: the card says
  // why, once, and there is nothing to press.
  const unavailable = (ctlId, msgId, available, text) => {
    const ctl = $(ctlId);
    if (ctl) ctl.hidden = !available;
    if (!available) { const m = $(msgId); if (m) { m.textContent = text; m.dataset.unavailable = '1'; } }
  };
  // The power-limit card explains itself in plInfo, above. The clock-lock card has no such line, so without one it
  // would be a heading over empty space - a card that says nothing is not a clean unavailable state either.
  unavailable('plCtl', 'plMsg', !!c.powerLimit, '');
  unavailable('lkCtl', 'lkMsg', !!c.lockClocks, 'Needs an NVIDIA GPU. This PC does not have one.');
});
// Every way the privileged helper can be absent has its own sentence, and the card says which one it is. A
// generic "Failed: unknown" tells the user nothing they can act on.
const HELPER_STATE_MSG = {
  'helper-missing': 'Needs the REDLINE helper, which is not installed. Reinstalling REDLINE adds it back.',
  'helper-task-failed': 'The REDLINE helper task could not be started. Re-enable "REDLINE Helper" in Task Scheduler.',
  'helper-did-not-start': 'The REDLINE helper did not start. Its log is in %ProgramData%\\REDLINE\\helper.log.',
  'helper-refused': 'The REDLINE helper refused this app. Reinstalling REDLINE fixes that.',
  'helper-bad-answer': 'The REDLINE helper answered with something unreadable.',
  'no-driver': 'No NVIDIA driver answered, so nothing was applied.',
  'driver-refused': 'The driver refused the value.'
};
const helperText = (r) => ((r && r.state && HELPER_STATE_MSG[r.state]) || (r && r.error) || 'unknown') + (r && r.reason ? ' ' + r.reason : ''); // reason: why the installer did not register the helper
const say = (el, r, ok) => { $(el).textContent = r.ok ? ok : helperText(r); };
// At load, say up front whether the privileged controls can work at all, instead of waiting for a click to fail.
if (od.helperState) od.helperState().then((s) => {
  if (!s || s.ok || s.state === 'helper-stopped') return;
  const t = helperText(s);
  // Only on a card whose hardware could actually do the job: on a machine with no NVIDIA card the reason is the card,
  // and telling the user to reinstall for a helper they would not need is noise.
  if (t && t !== 'unknown') {
    if (!$('plMsg').dataset.unavailable) $('plMsg').textContent = t;
    if (!$('lkMsg').dataset.unavailable) $('lkMsg').textContent = t;
  }
}).catch(() => {});
// The card reads the limit back after writing it, so the sentence can name the number the card holds rather than the
// number that was typed. A write the card did not take comes back ok:false and the helper's own sentence is shown.
$('plSet').onclick = async () => { const r = await od.gpuPower(+$('plW').value); say('plMsg', r, TF('Power limit applied and read back from the card: %s W.', r.applied)); };
$('plReset').onclick = async () => say('plMsg', await od.gpuReset(), 'GPU reset to defaults.');
// A clock lock has no read-back in nvidia-smi, so this does not say "locked": it says what the card is running at and
// that the lock itself was not read back.
$('lkSet').onclick = async () => { const r = await od.gpuLock(+$('lkMin').value, +$('lkMax').value); say('lkMsg', r, TF('The card accepted the clock range; it is running at %s MHz now, which is not a readback of the lock.', r.clockNowMHz == null ? '?' : r.clockNowMHz)); };

// The frame limiter card. One button, one run of the separate driver program, and only the numbers that program
// reports: the value the driver held, what it held before, what it was put back to, and the frame rate that was read
// while the cap was on. A cap that does not come back from the driver shows no control at all.
const fcRow = (k, v) => `<div class="row"><span>${esc(k)}</span><span dir="ltr">${esc(v)}</span></div>`;
const fcFps = (f) => (f && typeof f.fps === 'number' ? `${f.fps} fps` : 'no game running');
const fcCap = (v) => (v == null ? 'no cap set' : `${v} fps`);
// Sentences carry no numbers, so each one is a fixed string the language table can translate; the numbers live in
// the labelled rows underneath.
function fcShow(msg, rows) {
  $('fcMsg').textContent = msg;
  $('fcOut').innerHTML = (rows || []).join('');
}
function fcRender(r) {
  if (r.verdict === 'no-driver') {
    $('fcCtl').hidden = true;
    fcShow('No NVIDIA driver answered on this PC, so there is no driver limiter here to test.');
    return;
  }
  if (r.verdict === 'refused') {
    $('fcCtl').hidden = true;
    fcShow('The driver did not take the value, so no control is shown.', [
      fcRow('Before the test', fcCap(r.capBefore)),
      fcRow('Reason', r.reason || 'the driver gave no reason'),
    ]);
    return;
  }
  const held = r.verdict === 'held';
  const out = [];
  out.push(fcRow('Driver held', fcCap(r.capAfter)));
  out.push(fcRow('Before the test', fcCap(r.capBefore)));
  out.push(fcRow('FPS before', fcFps(r.fpsBefore)));
  out.push(fcRow('FPS with the cap', fcFps(r.fpsAfter)));
  if (r.fpsBefore && r.fpsBefore.app) out.push(fcRow('Game', r.fpsBefore.app));
  out.push(fcRow('Put back to', r.restored ? fcCap(r.restoreReadback) : 'not confirmed'));
  out.push('<p class="sub">The driver reads this setting when an application starts, so a game that is already running keeps its frame rate until it restarts. The FPS above is this PC\'s own reading, not a measurement of the cap. The cap stays in the driver until you turn it off here or in NVIDIA\'s own control panel, and it applies to every application.</p>');
  fcShow(held ? 'The driver took the cap and read it back.' : 'The driver accepted the value but does not hold it. No control is shown.', out);
  $('fcCtl').hidden = !held;
  if (held) $('fcFps').value = r.capAfter;
}
$('fcTest').onclick = async () => {
  $('fcTest').disabled = true;
  fcShow('Testing the driver limiter...');
  try { fcRender(await od.fpscapTest()); }
  catch (e) { fcShow('The test did not run.', [fcRow('Reason', String((e && e.message) || e))]); }
  finally { $('fcTest').disabled = false; }
};
$('fcSet').onclick = async () => {
  const r = await od.fpscapSet(+$('fcFps').value);
  if (r && r.ok && r.limiter) fcShow('FPS cap set, read back from the driver.', [fcRow('Driver held', fcCap(r.limiter.cap))]);
  else fcShow('The driver did not take the value.', [fcRow('Reason', (r && (r.reason || r.verdict)) || 'the driver did not answer')]);
};
$('fcClear').onclick = async () => {
  const r = await od.fpscapClear();
  if (r && r.ok) fcShow('FPS cap removed, read back from the driver.', [fcRow('Driver held', fcCap(r.capAfter))]);
  else fcShow('The FPS cap was not removed.', [fcRow('Reason', (r && (r.reason || r.verdict)) || 'the driver did not answer')]);
};
// The per-game limiter card. One button finds the game that is drawing frames, the next puts the cap inside that
// process, and every number shown afterwards is the DLL's own report from inside the game - never the value that
// was asked for. When it cannot apply the cap it says so in a sentence and shows no control.
let fcgPid = null;
const fcgRow = (k, v) => `<div class="row"><span>${esc(k)}</span><span dir="ltr">${esc(v)}</span></div>`;
function fcgShow(msg, rows) { $('fcgMsg').textContent = msg; $('fcgOut').innerHTML = (rows || []).join(''); }
function fcgState(r) {
  if (!r || !r.ok) { $('fcgCtl').hidden = true; fcgShow((r && r.reason) || 'The game could not be reached.'); return; }
  const held = r.hooked && (r.hooked.opengl || r.hooked.dxgi);
  const rows = [fcgRow('Cap', r.cap ? `${r.cap} fps` : 'no cap'), fcgRow('Measured in the game', r.fps ? `${r.fps} fps` : 'nothing yet')];
  if (r.hooked) rows.push(fcgRow('Hooked', [r.hooked.opengl ? 'OpenGL' : null, r.hooked.dxgi ? 'DirectX' : null].filter(Boolean).join(' and ') || 'nothing yet'));
  fcgShow(held ? 'The FPS cap is inside the game and the game is holding it.' : 'The FPS cap is in the game but the game has not drawn a frame since, so nothing is being held yet.', rows);
}
$('fcgPick').onclick = async () => {
  $('fcgPick').disabled = true;
  try {
    const g = await od.fpscapGame();
    if (!g || !g.ok) { $('fcgCtl').hidden = true; fcgShow((g && g.reason) || 'No game is running, so there is no FPS cap to set.'); }
    else {
      fcgPid = g.pid;
      $('fcgWho').textContent = `${g.app} (${g.pid})`;
      $('fcgCtl').hidden = false;
      if (g.fps) $('fcgFps').value = Math.max(20, Math.min(1000, Math.round(g.fps / 2)));
      fcgShow('The game was found. Set an FPS cap and apply it.');
    }
  } catch (e) { fcgShow('The game could not be found.', [fcgRow('Reason', String((e && e.message) || e))]); }
  finally { $('fcgPick').disabled = false; }
};
$('fcgOn').onclick = async () => {
  if (!fcgPid) { fcgShow('Find the game first.'); return; }
  const r = await od.fpscapAttach({ pid: fcgPid, fps: +$('fcgFps').value });
  if (r && r.ok) { fcgState(r); setTimeout(async () => { try { fcgState(await od.fpscapGameStatus(fcgPid)); } catch (e) {} }, 2000); }
  else fcgShow((r && r.reason) || 'The FPS cap could not be applied to this game.');
};
$('fcgOff').onclick = async () => {
  if (!fcgPid) { fcgShow('Find the game first.'); return; }
  const r = await od.fpscapGameDetach(fcgPid);
  fcgShow(r && r.ok ? 'The FPS cap was removed from the game.' : ((r && r.reason) || 'The FPS cap could not be removed.'));
};
// Text the app writes at run time goes through the same table the page uses, so a sentence built in code is not left
// in English while the rest of the window is translated. %s is filled after the lookup, so word order stays the
// translator's to choose.
const T = (s) => (typeof window.odT === 'function' ? window.odT(s) : s);
const TF = (s, ...vals) => { let out = T(s); for (const v of vals) out = out.replace('%s', String(v)); return out; };

// Capture: one button each. The main process reports the file it wrote, or why it could not, and the card says it in
// a sentence that can be translated, with the file name and its numbers on their own line underneath - a name and a
// size read the same in every language.
let capTimer = null, capStarted = 0;
function capSay(msg) { const el = $('capMsg'); if (el) el.textContent = msg; }
function capDetail(t) { const el = $('capDetail'); if (el) el.textContent = t || ''; }
function capLabel(rec) { const b = $('capRec'); if (b) b.textContent = rec ? T('Stop recording') : T('Start recording'); }
function capClock() {
  const s = Math.max(0, Math.floor((Date.now() - capStarted) / 1000));
  capDetail(`${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`);
}
function capShowDir(r) { const el = $('capDirLine'); if (el && r && r.dir) el.textContent = r.exists === false ? TF('Folder will be made: %s', r.dir) : TF('Saving to %s', r.dir); }
async function capRefresh() { try { capShowDir(await od.capDir()); } catch (e) { capSay(T('The folder could not be read.')); } }
const CAP_REASON = {
  'did-not-start': 'The recording did not start.',
  'page-stopped': 'The recording page stopped.',
  'page-closed': 'The recording page closed.',
  'stop-failed': 'The recording could not be stopped.',
  'recorder-failed': 'The recorder failed.',
  'no-screen': 'The screen could not be read.',
  'empty-screen': 'The screen came back empty.',
  'already-running': 'A recording is already running.',
  'none-running': 'No recording is running.',
  'no-recorder': 'This build has no recorder.',
  'screen-not-named': 'The screen was not named.',
};
function capOnState(st) {
  if (!st) return;
  if (st.recording) {
    capLabel(true); capStarted = st.startedAt || Date.now();
    capSay(T('Recording your main screen. Press stop when you are done.'));
    if (capTimer) clearInterval(capTimer);
    capClock(); capTimer = setInterval(capClock, 1000);
    return;
  }
  if (capTimer) { clearInterval(capTimer); capTimer = null; }
  capLabel(false);
  if (st.path && st.clock) { capSay(T('The clip was saved.')); capDetail(`${st.name} - ${st.sizeText}, ${st.clock}`); }
  else if (st.path) { capSay(T('The screenshot was saved.')); capDetail(`${st.name} - ${st.width} x ${st.height}, ${st.sizeText}`); }
  else if (st.code === 'write-failed' || st.code === 'folder-failed') {
    capSay(TF(st.code === 'write-failed' ? 'The file could not be written: %s' : 'The folder could not be made: %s', st.detail || ''));
    capDetail('');
  }
  else if (st.code || st.error) { capSay(T(CAP_REASON[st.code] || 'Nothing was saved.')); capDetail(st.detail || st.error || ''); }
}
if ($('capShot')) {
  $('capShot').onclick = async () => {
    $('capShot').disabled = true;
    try { capOnState(await od.capShot()); } catch (e) { capSay(T('Nothing was saved.')); capDetail(String((e && e.message) || e)); }
    finally { $('capShot').disabled = false; }
  };
  $('capRec').onclick = async () => {
    try {
      const st = await od.capState();
      if (st && st.recording) { await od.capStop(); return; }
      const r = await od.capStart({ quality: $('capQ') ? $('capQ').value : 'high60' });
      if (!r || !r.ok) { capSay(T('The recording did not start.')); capDetail((r && r.error) || ''); }
    } catch (e) { capSay(T('The recording did not start.')); capDetail(String((e && e.message) || e)); }
  };
  $('capOpen').onclick = async () => {
    try { const r = await od.capOpen(); if (!r || !r.ok) capSay(T('The folder could not be opened.')); }
    catch (e) { capSay(T('The folder could not be opened.')); }
  };
  $('capPick').onclick = async () => {
    try { const r = await od.capPick(); if (r && r.ok) capShowDir({ dir: r.dir, exists: true }); } catch (e) { capSay(T('The folder was not changed.')); }
  };
  capRefresh();
  if (od.onCapture) od.onCapture(capOnState);
  (async () => { try { capOnState(await od.capState()); } catch (e) {} })();
}
$('ovOn').onclick = async () => { const r = await od.overlay(true); $('ovMsg').textContent = r.perGameFps ? T('Overlay on, with per-game FPS.') : r.error ? TF('Overlay on. Per-game FPS is off: %s', r.error) : T('Overlay on. FPS needs PresentMon, which is not running here, so FPS shows n/a.'); };
if (od.onOverlayState) od.onOverlayState((st) => { if (st && st.error && !st.perGameFps) $('ovMsg').textContent = TF('Per-game FPS stopped: %s', st.error); });
$('ovOff').onclick = async () => { await od.overlay(false); $('ovMsg').textContent = T('Overlay off.'); };
od.onBenchStep((s) => { $('bMsg').textContent = 'Testing ' + s + '...'; });
$('bRun').onclick = async () => {
  $('bRun').disabled = true; $('bOut').innerHTML = ''; $('bMsg').textContent = '';
  try {
    const r = await od.bench(); if (r.error) throw new Error(r.error);
    $('bMsg').textContent = 'Done.';
    $('bOut').innerHTML = `<div class="big">${r.score} <span class="sub">points</span></div>
  <div class="row"><span>CPU single thread</span><span>${r.cpu.singleMBs} MB/s hashing</span></div><div class="row"><span>CPU multi thread (${r.cpu.threads})</span><span>${r.cpu.multiMBs} MB/s hashing</span></div>
  <div class="row"><span>RAM copy</span><span>${r.ram.copyGBs} GB/s</span></div><div class="row"><span>Disk write / read</span><span>${r.disk.writeMBs} / ${r.disk.readMBs} MB/s</span></div><div class="sub">${esc(r.disk.note)}</div>`;
  } catch (e) { $('bMsg').textContent = 'Benchmark failed: ' + ((e && e.message) || e); } finally { $('bRun').disabled = false; } // the button never stays disabled
};
async function drawProfiles() {
  const l = await od.profiles();
  // A profile can wear a look of its own instead of a preset (the VALORANT profile wears the glass bar), and the row
  // says which one, by the name the Styles screen gives it, so the list reads the same as the screen it comes from.
  let names = new Map();
  try { names = new Map(((await od.themes()).themes || []).map((t) => [t.id, t.name])); } catch { /* no list: the id stands in */ }
  $('pList').innerHTML = l.map((p) => `<div class="row"><span><b>${esc(p.name)}</b> · ${esc(p.powerPlan)} · GPU ${esc(p.gpuPowerPct)}%${p.overlay ? ' · <i>overlay</i>' : ''}${p.powerLimitW ? ' · ' + esc(p.powerLimitW) + ' W' : ''}${p.clockLock ? ' · ' + esc(p.clockLock.min) + '-' + esc(p.clockLock.max) + ' MHz' : ''}${p.preset ? ' · <i>preset</i> ' + esc(p.preset) : ''}${p.theme ? ' · <i>' + esc(T('Look')) + '</i> ' + esc(names.get(p.theme) || p.theme) : ''}${p.log ? ' · <i>log</i>' : ''}</span><button class="ghost" data-id="${esc(p.id)}">Apply</button></div>`).join('');
  $('pList').querySelectorAll('button').forEach((b) => b.onclick = async () => {
    const r = await od.applyProfile(b.dataset.id); const x = r.results || {};
    // Every number in this line is the card's own answer: the limit it reports holding, and the clock it reports
    // running at. A lock has no read-back, so it is named as accepted plus the clock, never as "locked".
    const gpu = x.gpu ? (x.gpu.ok ? TF('applied, the card holds %s W', x.gpu.applied) : x.gpu.error) : '';
    const lock = x.clockLock ? (x.clockLock.ok
      ? TF('accepted %s, running at %s MHz now', JSON.stringify(x.clockLock.applied), x.clockLock.clockNowMHz == null ? '?' : x.clockLock.clockNowMHz)
      : x.clockLock.reason) : '';
    $('pMsg').textContent = r.ok
      ? `Plan: ${x.plan.ok ? 'applied' : x.plan.error}. GPU: ${gpu}.${lock ? ' Clock lock: ' + lock + '.' : ''}`
      : r.error;
  });
}
$('pSave').onclick = async () => {
  const name = $('pName').value.trim(); if (!name) { $('pMsg').textContent = 'Enter a profile name.'; return; }
  // No id from the page: the backend builds one that works for every script (Arabic, Cyrillic, CJK...) and never collides on "-".
  // Watts and a clock range are optional: blank means the profile uses the percentage, or leaves the clocks alone.
  const watts = $('pWatts').value.trim() === '' ? null : +$('pWatts').value;
  const lo = $('pClkMin').value.trim(), hi = $('pClkMax').value.trim();
  const clockLock = lo !== '' && hi !== '' ? { min: +lo, max: +hi } : null;
  await od.saveProfile({ name, powerPlan: $('pPlan').value, gpuPowerPct: +$('pPct').value, overlay: $('pOv').checked, log: $('pLog').checked, preset: $('pPreset').value || null, powerLimitW: watts, clockLock });
  $('pName').value = ''; $('pWatts').value = ''; $('pClkMin').value = ''; $('pClkMax').value = '';
  $('pMsg').textContent = 'Profile saved.'; drawProfiles(); drawAssign();
};
drawProfiles();

// ---- Overlay styles, presets, logging, auto profiles ----
let cfg = null, lastS = null, lastGame = null, allThemes = [], moving = false;
const SAMPLE = { cpu: { load: 42, tempC: 61, perCore: [30, 55, 20, 80, 45, 60, 25, 70] }, ram: { pct: 55 }, battery: { pct: 76, charging: false }, gpus: [{ load: 78, tempC: 68, vramUsedMB: 4200, vramTotalMB: 8192, powerW: 180, coreMHz: 1900 }],
  fps: { fps: 144, frameMs: 6.9, avg: 141, min: 98, max: 160, low1: 112, low01: 90, graph: Array.from({ length: 90 }, (_, i) => 6.5 + Math.abs(Math.sin(i / 5)) * 2 + (i % 31 === 0 ? 14 : 0)) } };
od.onSample((s) => { lastS = s; if (s.fps) lastGame = s.fps.app; $('gName').textContent = lastGame || 'none'; renderPacing(s.fps); if ($('fps').classList.contains('on')) document.querySelectorAll('.tc .ov').forEach((el) => OVR.draw(el, el._t, s.fps ? s : Object.assign({}, s, { fps: null }), el._z)); });
// Frame pacing card. Everything here is measured from the same frame times as the 1% low; when there is no game
// the numbers read n/a instead of a zero, and the strip stays empty rather than drawing a flat line that looks calm.
function renderPacing(f) {
  const set = (id, v) => { const el = $(id); if (el) el.textContent = v; };
  const strip = $('pStrip');
  if (!f || typeof f.fps !== 'number') {
    set('pLow1', 'n/a'); set('pLow01', 'n/a'); set('pStut', 'n/a'); set('pPace', 'n/a');
    if (strip) strip.innerHTML = '';
    return;
  }
  set('pLow1', f.low1 + ' fps'); set('pLow01', f.low01 + ' fps');
  set('pStut', String(f.stutter == null ? 'n/a' : f.stutter));
  set('pPace', f.pacingPct == null ? 'n/a' : f.pacingPct + '%');
  if (strip) {
    const med = f.medianMs || 0, floor = Math.max(med * 2, med + 4);
    strip.innerHTML = (f.graph || []).map((ms) => {
      const h = Math.max(4, Math.min(100, med > 0 ? (med / ms) * 100 : 50));
      return `<u class="${ms > floor ? 'bad' : ''}" style="height:${h.toFixed(0)}%"></u>`;
    }).join('');
  }
}
function drawGrid() {
  const q = $('tFind').value.trim().toLowerCase(); $('tGrid').innerHTML = '';
  const list = allThemes.filter((t) => !q || (t.name + (t.day ? ' day' : '') + ' ' + t.layout).toLowerCase().includes(q));
  // The count never reads zero over an empty grid: either the styles have not arrived, or the filter matched none,
  // and in both cases the card says which in words and leaves a way back.
  if (!allThemes.length) {
    $('tCount').textContent = '';
    $('tGrid').innerHTML = '<p class="msg">The styles have not loaded yet. If this stays empty, close and reopen REDLINE.</p>';
    return;
  }
  $('tCount').textContent = allThemes.length;
  if (!list.length) {
    $('tGrid').innerHTML = `<p class="msg">No style matches "${esc(q)}". <button class="ghost" id="tClear">Show all ${allThemes.length} styles</button></p>`;
    $('tClear').onclick = () => { $('tFind').value = ''; drawGrid(); };
    return;
  }
  list.forEach((t) => {
    const d = document.createElement('div'); d.className = 'tc' + (t.id === cfg.theme ? ' on' : ''); d.dataset.id = t.id;
    // Two spans, not one sentence: the look's name and the day marker are translated separately, so the
    // day tile of a look reads in the same language as its night tile. The shape (the third field of the
    // look table) is an identifier and is never translated.
    d.innerHTML = `<h4><span>${esc(t.name)}</span>${t.day ? ' <span class="daytag">(day)</span>' : ''}</h4><div class="pv"><div class="ov"></div></div>`;
    const o = d.querySelector('.ov'); o._t = t; o._z = Math.min(1, 290 / t.size[0]); OVR.draw(o, t, SAMPLE, o._z);
    d.onclick = async () => { cfg = await od.setOverlay({ theme: t.id }); document.querySelectorAll('.tc').forEach((x) => x.classList.toggle('on', x.dataset.id === t.id)); };
    $('tGrid').appendChild(d);
  });
}
function syncAlerts() { const a = (cfg && cfg.alerts) || { enabled: false, cpuTemp: 90, gpuTemp: 85 }; $('alOn').checked = !!a.enabled; $('alCpu').value = a.cpuTemp; $('alGpu').value = a.gpuTemp; }
function syncCfg() { $('ovPos').value = cfg.position; $('ovScale').value = cfg.scale; $('ovOp').value = cfg.opacity; $('ahide').checked = !!cfg.autoHide; syncAlerts(); syncOverlayState(); }
// The Settings screen shows the overlay's live state: the same values the overlay itself is using,
// read from the settings the main process sends back, never a copy kept here.
function syncOverlayState() {
  const p = (id, v) => { const el = $(id); if (el) el.textContent = v; };
  p('ovStPos', cfg.position === 'custom' && cfg.custom ? `${Math.round(cfg.custom.x)}, ${Math.round(cfg.custom.y)}` : String(cfg.position || '-').replace('-', ' '));
  p('ovStScale', Math.round((cfg.scale || 1) * 100) + '%');
  p('ovStOp', Math.round((cfg.opacity == null ? 1 : cfg.opacity) * 100) + '%');
  p('ovStHide', cfg.autoHide ? '\u2713' : '-');
}
// What the logs and the captures take on disk, measured in the main process.
function bytesTxt(n) {
  if (!n) return '0 MB';
  const mb = n / 1048576;
  return mb < 1 ? (n / 1024).toFixed(0) + ' KB' : mb.toFixed(mb < 10 ? 1 : 0) + ' MB';
}
async function storageRefresh() {
  try {
    const r = await od.storage();
    const p = (id, v) => { const el = $(id); if (el) el.textContent = v; };
    p('stLogsPath', r.logs.dir); p('stLogsUse', bytesTxt(r.logs.bytes));
    p('stCapPath', r.captures.dir); p('stCapUse', bytesTxt(r.captures.bytes));
  } catch (e) { const el = $('stMsg'); if (el) el.textContent = String(e.message || e); }
}
// ---- Temperature alerts ----
$('alSave').onclick = async () => {
  cfg = await od.setOverlay({ alerts: { enabled: $('alOn').checked, cpuTemp: +$('alCpu').value, gpuTemp: +$('alGpu').value } });
  syncAlerts(); $('alMsg').textContent = cfg.alerts.enabled ? 'Alerts are on.' : 'Alerts are off.';
};
$('alTest').onclick = async () => { $('alMsg').textContent = (await od.alertTest()) ? 'Test alert sent.' : 'Notifications are not supported on this system.'; };
od.onAlert((a) => { $('alMsg').textContent = `${a.key.toUpperCase()} reached ${Math.round(a.tempC)} °C (limit ${a.limit} °C).`; });
od.themes().then((m) => {
  cfg = m.settings; allThemes = m.themes;
  $('ovPos').innerHTML = m.positions.map((p) => `<option value="${p}">${p.replace('-', ' ')}</option>`).join('') + '<option value="custom">custom (dragged)</option>';
  syncCfg(); drawGrid(); drawAssign();
  $('pPreset').innerHTML = '<option value="">no preset</option>' + m.presets.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('');
  $('pGrid').innerHTML = m.presets.map((p) => `<div class="pc" data-id="${p.id}"><b>${p.name}</b><span>${p.desc}</span></div>`).join('');
  // Picking a preset in the profile form pre-ticks the session log when that preset logs, so the two controls agree
  // before the profile is saved. Unticking it afterwards still wins: the profile keeps what the person chose.
  $('pPreset').onchange = () => {
    const pr = (m.presets || []).find((x) => x.id === $('pPreset').value);
    if (pr && typeof pr.logging === 'boolean') $('pLog').checked = pr.logging;
  };
  $('pGrid').querySelectorAll('.pc').forEach((c) => c.onclick = async () => {
    $('presetMsg').textContent = 'Applying...'; const r = await od.preset(c.dataset.id); cfg = (await od.themes()).settings; syncCfg(); drawGrid();
    const x = r.profile || {}; $('presetMsg').textContent = r.ok ? `Preset applied. Power plan: ${x.plan && x.plan.ok ? 'set' : (x.plan && x.plan.error) || 'n/a'}. GPU limit: ${x.gpu && x.gpu.ok ? 'set' : (x.gpu && x.gpu.error) || 'n/a'}.${r.logging ? ' Session log is recording.' : ''}` : r.error;
  });
});
od.onSettings((s) => { cfg = s; syncCfg(); drawGrid(); });
$('tFind').oninput = () => drawGrid();
$('ovPos').onchange = async () => { cfg = await od.setOverlay({ position: $('ovPos').value }); };
$('ovScale').onchange = async () => { cfg = await od.setOverlay({ scale: +$('ovScale').value }); };
$('ovOp').onchange = async () => { cfg = await od.setOverlay({ opacity: +$('ovOp').value }); };
$('ahide').onchange = async () => { cfg = await od.setOverlay({ autoHide: $('ahide').checked }); };
$('mvBtn').onclick = async () => { await od.overlay(true); moving = await od.move(!moving); $('mvBtn').textContent = moving ? 'Done moving' : 'Move overlay (drag)'; };
od.onMove((on) => { moving = on; $('mvBtn').textContent = on ? 'Done moving' : 'Move overlay (drag)'; });
let logging = false;
$('logBtn').onclick = async () => { const r = logging ? await od.logStop() : await od.logStart(); logging = r.on; };
od.onLog((s) => { logging = s.on; $('logBtn').textContent = s.on ? 'Stop session log' : 'Start session log'; $('logMsg').textContent = s.on ? 'Recording one row per second...' : s.file ? `Saved ${s.rows} rows: ${s.file}` : 'No rows recorded.'; });
$('logOpen').onclick = () => od.logOpen();
// per-game auto profiles
async function drawAssign() {
  const [pl, m] = await Promise.all([od.profiles(), od.themes()]); const map = m.settings.autoProfiles || {};
  $('gProf').innerHTML = pl.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('');
  $('gList').innerHTML = Object.keys(map).map((g) => `<div class="row"><span>${esc(g)} → ${esc((pl.find((p) => p.id === map[g]) || { name: map[g] }).name)}</span><button class="ghost" data-g="${esc(g)}">Remove</button></div>`).join('') || '<div class="sub">No games assigned yet.</div>';
  $('gList').querySelectorAll('button').forEach((b) => b.onclick = async () => { await od.assign(b.dataset.g, null); drawAssign(); });
}
$('gAssign').onclick = async () => { if (!lastGame) { $('gMsg').textContent = 'No game detected yet. Start a game with the overlay on (PresentMon needed).'; return; } await od.assign(lastGame, $('gProf').value); $('gMsg').textContent = `${lastGame} will use this profile.`; drawAssign(); };
od.onAutoProfile((r) => { $('gMsg').textContent = r.ok ? `Applied profile for ${r.game}.` : `Could not apply profile for ${r.game}.`; });

// ---- Games library ----
async function loadGames() {
  const g = await od.games(); const l = $('libList'); l.textContent = '';
  if (!g.length) { l.textContent = 'No games yet.'; l.className = 'glist sub'; return; } l.className = 'glist';
  g.forEach((x) => {
    const r = document.createElement('div'); r.className = 'it';
    const n = document.createElement('span'); const nb = document.createElement('b'); nb.textContent = x.name; const np = document.createElement('div'); np.className = 'sub'; np.textContent = x.path; n.append(nb, np); n.title = x.path;
    const b = document.createElement('span');
    const run = document.createElement('button'); run.className = 'act'; run.textContent = 'Launch'; run.onclick = async () => { const m = await od.gameLaunch(x.path); $('libMsg').textContent = m.ok ? 'Launched ' + x.name : (m.error || 'Could not launch'); };
    const del = document.createElement('button'); del.className = 'ghost'; del.textContent = 'Remove'; del.onclick = async () => { await od.gameRemove(x.path); loadGames(); };
    b.append(run, ' ', del); r.append(n, b); l.append(r);
  });
}
$('libAdd').onclick = async () => { const m = await od.gameAdd(); if (m && m.error) $('libMsg').textContent = m.error; loadGames(); };
loadGames();

(function () {
  const L = { allowed: 'ALLOWED', denied: 'DENIED', unknown: 'NOT REPORTED', 'not-needed': 'NOT NEEDED ON THIS SYSTEM' };
  async function perms() {
    const l = document.getElementById('permList'); if (!l) return; l.textContent = '';
    const rows = await od.perms();
    for (const r of rows) {
      const d = document.createElement('div'); d.className = 'row';
      const sp = document.createElement('span');
      const lab = document.createElement('span'); lab.textContent = r.label;
      const st = document.createElement('span'); st.textContent = L[r.state];
      sp.appendChild(lab); sp.appendChild(document.createTextNode(': ')); sp.appendChild(st); d.appendChild(sp);
      if (r.canOpen) { const b = document.createElement('button'); b.className = 'ghost'; b.textContent = 'Open settings'; b.onclick = async () => { await od.permOpen(r.key); document.getElementById('permMsg').textContent = 'Settings opened. Change it, come back and press Refresh.'; }; d.appendChild(b); }
      l.appendChild(d);
    }
  }
  document.getElementById('permRefresh').onclick = perms;
  document.querySelector('nav button[data-t="perms"]').addEventListener('click', perms);
  perms();
})();


// The tray menu is built in the main process; give it the same words the window is using.
document.addEventListener('DOMContentLoaded', () => {
  try {
    const t = (x) => (window.odT ? window.odT(x) : x);
    if (window.od && window.od.trayLabels) window.od.trayLabels({ show: t('Show REDLINE'), start: t('Start REDLINE at login'), quit: t('Quit REDLINE') });
    // The notifications the main process raises on its own go through the same dictionary, so it needs the language.
    if (window.od && window.od.uiLang) window.od.uiLang(window.odLang ? window.odLang() : 'en');
    // The confirmation for a power-plan or GPU change is drawn by the main process, so it gets the window's words.
    if (window.od && window.od.hwLabels) window.od.hwLabels({ title: t('Confirm hardware changes'), apply: t('Apply changes'), cancel: t('Cancel'), message: t('%s can change your Windows power plan and NVIDIA GPU power limit.'), detail: t('REDLINE does not apply these settings on its own when a game starts. Continue only if you want this change now.') });
  } catch (e) { /* the tray keeps its English labels */ }
});

// The app's own "I am up" report. The opening screen holds until this fires, so it must mean what it says: the chrome
// is built and a frame carrying it has been committed. Two frames, not one - the first callback can run before the
// frame it schedules is on screen. A timer here would be a guess; this is the app answering for itself.
try {
  requestAnimationFrame(() => requestAnimationFrame(() => {
    try {
      window.REDLINEAppUp = Math.round(performance.now());
      window.dispatchEvent(new Event('redline-app-up'));
    } catch (e) { /* the opening screen falls back to its backstop */ }
  }));
} catch (e) { /* ditto */ }

// ---- Timeline: the runs on disk, read back as they were recorded -------------------------------------------
// Nothing on this screen is inferred. A run exists because the program wrote it, the ribbon is drawn at the
// resolution the log has (one cell per second, or a bucket the screen names), and a run recorded before event
// pins existed says so rather than showing an empty pin row that reads as a quiet run.
const tl = { runs: [], current: null, series: null };
const DIFF_CLASS = ['down', 'up'];   // index 0 = worse, 1 = better; a class name, never shown as text
const fmtDur = (sec) => {
  const s = Math.max(0, Math.round(sec || 0));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return h ? `${h}h ${m}m` : m ? `${m}m ${r}s` : `${r}s`;
};
function tlSay(text) { const el = $('tlMsg'); if (el) el.textContent = text || ''; }
function tlDrawRuns() {
  const host = $('tlRuns');
  if (!host) return;
  host.innerHTML = '';
  if (!tl.runs.length) {
    const p = document.createElement('div');
    p.className = 'tlempty';
    // One short line, then the button: a longer explanation here would be a sentence the machine translators
    // cannot write without inventing something ("Logging is off." came back as "Golden Week ended." in Japanese),
    // and a wrong line is worse than no line when the button already says what to do.
    p.textContent = 'Nothing recorded yet.';
    const b = document.createElement('button');
    b.className = 'act'; b.textContent = 'Start recording';
    b.onclick = async () => { const r = await od.logStart(); tlSay(r && r.on ? '' : 'Recording did not start.'); setTimeout(tlLoad, 800); };
    const wrap = document.createElement('div'); wrap.appendChild(p); wrap.appendChild(b);
    host.appendChild(wrap);
    $('tlBody').hidden = true;
    return;
  }
  tl.runs.slice(0, 8).forEach((r) => {
    const d = document.createElement('div');
    d.className = 'tlrun-chip' + (tl.current === r.file ? ' on' : '');
    const b = document.createElement('b');
    b.textContent = r.avgFps === null ? '-' : `${r.avgFps} fps`;
    const s1 = document.createElement('small');
    s1.textContent = fmtDur(r.seconds);
    const s2 = document.createElement('small');
    s2.textContent = (r.started || '').replace('T', ' ').replace('Z', '');
    d.appendChild(b); d.appendChild(s1); d.appendChild(s2);
    d.onclick = () => tlOpen(r.file);
    host.appendChild(d);
  });
}
function tlPaintHeat() {
  const c = $('tlHeat');
  const s = tl.series;
  if (!c || !s || !s.cells || !s.cells.length) return;
  const w = c.width = c.clientWidth * 2, h = c.height = 128;
  const x = c.getContext('2d');
  x.clearRect(0, 0, w, h);
  const vals = s.cells.map((p) => p.frameMs).filter((v) => v !== null);
  const sorted = vals.slice().sort((a, b) => a - b);
  const median = sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;
  const worst = sorted.length ? sorted[sorted.length - 1] : 0;
  const cw = Math.max(1, w / s.cells.length);
  // A gap in the log is drawn in the theme's own line colour, so it reads as "nothing recorded here" in both themes.
  const gapColour = (getComputedStyle(document.body).getPropertyValue('--line') || '').trim() || 'rgba(128,128,128,.35)';
  s.cells.forEach((p, i) => {
    const v = p.frameMs;
    // A cell with no frame time is drawn as absent, not as a good frame: a gap in the log is a gap on the screen.
    if (v === null) { x.fillStyle = gapColour; x.fillRect(i * cw, 0, Math.ceil(cw), h); return; }
    const t = median ? Math.min(1, Math.max(0, (v - median) / Math.max(1, worst - median))) : 0;
    const r = Math.round(70 + 185 * t), g = Math.round(200 - 140 * t), b = Math.round(120 - 90 * t);
    x.fillStyle = `rgb(${r},${g},${b})`;
    x.fillRect(i * cw, 0, Math.ceil(cw), h);
  });
}
function tlPaintPins() {
  const host = $('tlPins');
  if (!host) return;
  host.innerHTML = '';
  const s = tl.series;
  if (!s) return;
  if (!s.events) { tlSay('This run was recorded before events were logged, so it carries no pins.'); return; }
  tlSay(s.bucket > 1 ? `One cell per ${s.bucket} seconds - the log records one row per second.` : 'One cell per second.');
  const first = s.cells[0] && s.cells[0].t, last = s.cells[s.cells.length - 1] && s.cells[s.cells.length - 1].t;
  if (!first || !last) return;
  const t0 = Date.parse(first), t1 = Date.parse(last);
  if (!Number.isFinite(t0) || !Number.isFinite(t1) || t1 <= t0) return;
  s.events.forEach((e) => {
    const t = Date.parse(e.time);
    if (!Number.isFinite(t) || t < t0 || t > t1) return;
    const d = document.createElement('div');
    d.className = 'tlpin' + (e.kind === 'alert' ? ' alert' : '');
    d.style.left = ((t - t0) / (t1 - t0)) * 100 + '%';
    d.title = `${e.time} ${e.kind}${e.detail ? ': ' + e.detail : ''}`;
    host.appendChild(d);
  });
}
function tlNum(label, value) {
  const d = document.createElement('div'); d.className = 'tlnum';
  const s = document.createElement('span'); s.textContent = label;
  const b = document.createElement('b'); b.textContent = value;
  d.appendChild(s); d.appendChild(b); return d;
}
function tlPaintNums() {
  const host = $('tlNums'); const s = tl.series; const r = tl.runs.find((x) => x.file === tl.current);
  if (!host || !r) return;
  host.innerHTML = '';
  host.appendChild(tlNum('Average', r.avgFps === null ? '-' : r.avgFps + ' fps'));
  host.appendChild(tlNum('1% low', r.low1Fps === null ? '-' : r.low1Fps + ' fps'));
  host.appendChild(tlNum('Stutters', String(r.stutters)));
  host.appendChild(tlNum('CPU max', r.cpuTempMax === null ? '-' : r.cpuTempMax + ' \u00b0C'));
  host.appendChild(tlNum('GPU max', r.gpuTempMax === null ? '-' : r.gpuTempMax + ' \u00b0C'));
  host.appendChild(tlNum('Length', fmtDur(r.seconds)));
}
function tlPaintDiff() {
  const sel = $('tlCompare'); const out = $('tlDiff');
  if (!sel || !out) return;
  const others = tl.runs.filter((r) => r.file !== tl.current);
  sel.innerHTML = others.length
    ? others.slice(0, 8).map((r) => `<option value="${esc(r.file)}">${esc((r.started || r.file).replace('T', ' ').replace('Z', ''))}</option>`).join('')
    : '<option value="">no earlier run</option>';
  const paint = () => {
    const a = tl.runs.find((x) => x.file === tl.current);
    const b = tl.runs.find((x) => x.file === sel.value);
    out.innerHTML = '';
    if (!a || !b) { out.innerHTML = '<p class="tlempty">No earlier run to compare.</p>'; return; }
    const row = (label, av, bv, unit, better) => {
      if (av === null || bv === null) return;
      const d = av - bv;
      const good = better === 'up' ? d > 0 : d < 0;
      const el = document.createElement('div'); el.className = 'diffrow';
      const l = document.createElement('span'); l.textContent = label;
      const v = document.createElement('i');
      // The class is styling, not text: it is picked from a list so no word here can be read as a label to translate.
      v.className = d === 0 ? '' : DIFF_CLASS[good ? 1 : 0];
      v.textContent = `${av}${unit} vs ${bv}${unit} (${d > 0 ? '+' : ''}${Math.round(d * 10) / 10})`;
      el.appendChild(l); el.appendChild(v); out.appendChild(el);
    };
    row('Average', a.avgFps, b.avgFps, ' fps', 'up');
    row('1% low', a.low1Fps, b.low1Fps, ' fps', 'up');
    row('Stutters', a.stutters, b.stutters, '', 'down');
    row('CPU max', a.cpuTempMax, b.cpuTempMax, ' \u00b0C', 'down');
    row('GPU max', a.gpuTempMax, b.gpuTempMax, ' \u00b0C', 'down');
  };
  sel.onchange = paint;
  paint();
}
async function tlOpen(file) {
  tl.current = file;
  tlDrawRuns();
  tl.series = await od.session(file);
  $('tlBody').hidden = false;
  tlPaintHeat(); tlPaintPins(); tlPaintNums(); tlPaintDiff();
}
async function tlLoad() {
  try {
    const r = await od.sessions();
    tl.runs = r.runs || [];
    tlDrawRuns();
    if (tl.runs.length) await tlOpen(tl.runs[0].file);
  } catch (e) { tlSay('The runs could not be read.'); }
}
