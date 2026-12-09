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
});
const hist = { cpu: [], gpu: [], ram: [], disk: [] };
function spark(id, arr, max = 100) {
  const c = $(id), w = c.width = c.clientWidth * 2, h = c.height = 120, x = c.getContext('2d');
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
    $('gpuV').textContent = g.vramUsedMB === null ? 'n/a' : g.vramTotalMB === null ? `${g.vramUsedMB} MB` : `${g.vramUsedMB} / ${g.vramTotalMB} MB`;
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
// ---- CPU cores and battery: data every sample already carried, never shown on this tab before ----
(function () {
  const grid = $('coreGrid'); let n = -1, bars = [];
  od.onSample((s) => {
    const pc = (s.cpu && Array.isArray(s.cpu.perCore)) ? s.cpu.perCore : [];
    if (pc.length !== n) { // built once per core count, then only updated
      n = pc.length; grid.textContent = '';
      bars = pc.map((_, i) => { const c = document.createElement('div'); c.className = 'mcore'; c.title = 'Thread ' + i; const t = document.createElement('div'); t.className = 'mctrack'; const f = document.createElement('i'); t.append(f); const l = document.createElement('span'); c.append(t, l); grid.append(c); return { f, l }; });
    }
    pc.forEach((v, i) => { const p = Math.max(0, Math.min(100, Number(v) || 0)); bars[i].f.style.height = p + '%'; bars[i].l.textContent = String(Math.round(p)); });
    const row = $('batRow'), b = s.battery;
    if (!b || typeof b.pct !== 'number') { row.hidden = true; return; }
    row.hidden = false; $('batV').textContent = b.pct + ' %' + (b.charging ? ' ⚡' : b.ac ? ' AC' : '');
  });
})();
// ---- Top processes: asked only while the Monitor tab is on screen, because the OS query is the slowest one there is. ----
(function () {
  if (!od.topProcs) return;
  let busy = false;
  const fill = (id, list, text) => {
    const el = $(id); el.textContent = '';
    if (!list.length) { const e = document.createElement('div'); e.className = 'sub'; e.textContent = 'n/a'; el.append(e); return; }
    list.forEach((p) => { // names come from other programs: text only, never markup
      const r = document.createElement('div'); r.className = 'row';
      const n = document.createElement('span'); n.textContent = p.name + (p.count > 1 ? ' ×' + p.count : ''); n.title = p.name;
      const v = document.createElement('span'); v.textContent = text(p); r.append(n, v); el.append(r);
    });
  };
  async function poll() {
    if (busy || document.hidden || !$('mon').classList.contains('on')) return;
    busy = true;
    try {
      const r = await od.topProcs(6);
      if (r && r.ok) {
        fill('procCpu', r.byCpu, (p) => p.cpu.toFixed(1) + ' %');
        fill('procMem', r.byMem, (p) => (p.memMB >= 1024 ? (p.memMB / 1024).toFixed(1) + ' GB' : p.memMB + ' MB'));
        $('procMsg').textContent = '';
      } else $('procMsg').textContent = (r && r.error) || 'n/a';
    } catch (e) { $('procMsg').textContent = 'n/a'; } finally { busy = false; }
  }
  setInterval(poll, 3000); poll();
})();
od.info().then((i) => { $('mach').textContent = `${i.machine} · ${i.cpu.brand} · ${i.ram.totalGB} GB RAM · ${i.os}`; });
od.caps().then((c) => {
  $('capList').innerHTML = [['NVIDIA GPU control', c.nvidia], ['GPU power limit', !!c.powerLimit], ['Clock lock', c.lockClocks], ['Power plans', c.powerPlans], ['Per-game FPS (PresentMon)', c.perGameFps], ['GPU fan control', c.fanControl]]
    .map(([n, v]) => `<div class="row"><span>${n}</span><span style="color:${v ? 'var(--ok)' : 'var(--warn)'}">${v ? 'Supported' : 'Not available'}</span></div>`).join('') + '<p class="sub">' + c.notes.join(' ') + '</p>';
  if (c.powerLimit) { $('plInfo').textContent = `${c.powerLimit.gpu}: ${c.powerLimit.minW}-${c.powerLimit.maxW} W (default ${c.powerLimit.defaultW} W)`; $('plW').value = c.powerLimit.defaultW; }
  else $('plInfo').textContent = 'No NVIDIA GPU with power control found on this PC.';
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
  'driver-refused': 'The driver refused the value.',
  'unsupported-platform': 'GPU power limit and clock lock need the REDLINE helper, which exists on Windows only.'
};
const helperText = (r) => ((r && r.state && HELPER_STATE_MSG[r.state]) || (r && r.error) || 'unknown') + (r && r.reason ? ' ' + r.reason : ''); // reason: why the installer did not register the helper
const say = (el, r, ok) => { $(el).textContent = r.ok ? ok : helperText(r); };
// At load, say up front whether the privileged controls can work at all, instead of waiting for a click to fail.
if (od.helperState) od.helperState().then((s) => {
  if (!s || s.ok || s.state === 'helper-stopped') return;
  const t = helperText(s);
  if (t && t !== 'unknown') { $('plMsg').textContent = t; $('lkMsg').textContent = t; }
}).catch(() => {});
$('plSet').onclick = async () => say('plMsg', await od.gpuPower(+$('plW').value), 'Power limit applied.');
$('plReset').onclick = async () => say('plMsg', await od.gpuReset(), 'GPU reset to defaults.');
$('lkSet').onclick = async () => say('lkMsg', await od.gpuLock(+$('lkMin').value, +$('lkMax').value), 'Clocks locked.');
$('ovOn').onclick = async () => { const r = await od.overlay(true); $('ovMsg').textContent = r.perGameFps ? 'Overlay on, with per-game FPS.' : r.error ? 'Overlay on. Per-game FPS is off: ' + r.error : 'Overlay on. FPS needs PresentMon, which is not running here, so FPS shows n/a.'; };
if (od.onOverlayState) od.onOverlayState((st) => { if (st && st.error && !st.perGameFps) $('ovMsg').textContent = 'Per-game FPS stopped: ' + st.error; });
$('ovOff').onclick = async () => { await od.overlay(false); $('ovMsg').textContent = 'Overlay off.'; };
od.onBenchStep((s) => { $('bMsg').textContent = 'Testing ' + s + '...'; });
// Percent change against the previous run. Only numbers are formatted; a part with no previous value is simply left out.
function deltaHtml(d) {
  if (!d) return '<div class="sum">First benchmark on this PC. The next run is compared with it.</div>';
  const pc = (v) => (typeof v === 'number' && Number.isFinite(v) ? `<b class="${v >= 0 ? 'up' : 'down'}">${v >= 0 ? '+' : ''}${v}%</b>` : '<span class="na">n/a</span>');
  return `<div class="sum">Compared with the previous run${d.since ? ' (' + esc(String(d.since).slice(0, 10)) + ')' : ''}: score ${pc(d.score)} · CPU single ${pc(d.cpuSingle)} · CPU multi ${pc(d.cpuMulti)} · RAM ${pc(d.ram)} · disk write ${pc(d.diskWrite)} · disk read ${pc(d.diskRead)}</div>`;
}
async function drawBenchHistory() {
  if (!od.benchHistory) return;
  const box = $('bHist'); let list = [];
  try { list = await od.benchHistory(); } catch (e) { list = []; }
  box.textContent = '';
  list = (Array.isArray(list) ? list : []).filter((h) => h && typeof h.score === 'number').slice(-10).reverse();
  if (!list.length) return;
  const mx = Math.max(...list.map((h) => h.score), 1);
  const t = document.createElement('div'); t.className = 'sub'; t.textContent = 'Previous runs'; box.append(t);
  list.forEach((h) => {
    const r = document.createElement('div'); r.className = 'row';
    const a = document.createElement('span'); a.textContent = h.when ? String(h.when).slice(0, 16).replace('T', ' ') : '';
    const b = document.createElement('b'); b.textContent = String(h.score);
    r.append(a, b); box.append(r);
    const bar = document.createElement('div'); bar.className = 'hbar'; const i = document.createElement('i'); i.style.width = Math.round((h.score / mx) * 100) + '%'; bar.append(i); box.append(bar);
  });
}
drawBenchHistory();
$('bExport').onclick = async () => {
  if (!od.benchExport) return;
  const r = await od.benchExport();
  $('bExpMsg').textContent = r && r.ok ? `${r.file}` : ((r && r.error) || 'Could not export.');
};
$('bRun').onclick = async () => {
  $('bRun').disabled = true; $('bOut').innerHTML = ''; $('bMsg').textContent = '';
  try {
    const r = await od.bench(); if (r.error) throw new Error(r.error);
    $('bMsg').textContent = 'Done.';
    $('bOut').innerHTML = `<div class="big">${r.score} <span class="sub">points</span></div>
  <div class="row"><span>CPU single thread</span><span>${r.cpu.singleMBs} MB/s hashing</span></div><div class="row"><span>CPU multi thread (${r.cpu.threads})</span><span>${r.cpu.multiMBs} MB/s hashing</span></div>
  <div class="row"><span>RAM copy</span><span>${r.ram.copyGBs} GB/s</span></div><div class="row"><span>Disk write / read</span><span>${r.disk.writeMBs} / ${r.disk.readMBs} MB/s</span></div><div class="sub">${esc(r.disk.note)}</div>${deltaHtml(r.delta)}`;
    drawBenchHistory();
  } catch (e) { $('bMsg').textContent = 'Benchmark failed: ' + ((e && e.message) || e); } finally { $('bRun').disabled = false; } // the button never stays disabled
};
$('diagCopy').onclick = async () => {
  const r = od.copyDiagnostics ? await od.copyDiagnostics() : null;
  $('diagMsg').textContent = r && r.ok ? 'Copied to the clipboard.' : ((r && r.error) || 'Could not copy.');
};
const BUILTIN_PROFILES = ['balanced', 'quiet', 'gaming', 'battery']; // the presets point at these, so they cannot be deleted
const stepText = (v) => (v && v.ok ? 'applied' : helperText(v)); // the helper's named states, not a bare "undefined"
async function drawProfiles() {
  const l = await od.profiles();
  $('pList').innerHTML = l.map((p) => `<div class="row"><span><b>${esc(p.name)}</b> · ${esc(p.powerPlan)} · GPU ${esc(p.gpuPowerPct)}%${p.overlay ? ' · overlay' : ''}</span><span><button class="ghost" data-id="${esc(p.id)}">Apply</button> <button class="ghost" data-dup="${esc(p.id)}">Duplicate</button>${od.deleteProfile && !BUILTIN_PROFILES.includes(p.id) ? ` <button class="ghost" data-del="${esc(p.id)}">Delete</button>` : ''}</span></div>`).join('');
  $('pList').querySelectorAll('button[data-id]').forEach((b) => b.onclick = async () => {
    const r = await od.applyProfile(b.dataset.id); const x = r.results || {};
    $('pMsg').textContent = r.ok ? `Plan: ${stepText(x.plan)}. GPU: ${stepText(x.gpu)}.` : r.error;
  });
  $('pList').querySelectorAll('button[data-dup]').forEach((b) => b.onclick = async () => {
    const p = l.find((x) => x.id === b.dataset.dup); if (!p) return;
    const taken = new Set(l.map((x) => x.name)); let name = p.name + ' (copy)', k = 2;
    while (taken.has(name)) name = `${p.name} (copy ${k++})`; // a second duplicate must not overwrite the first
    await od.saveProfile({ name, powerPlan: p.powerPlan, gpuPowerPct: p.gpuPowerPct, overlay: !!p.overlay });
    $('pMsg').textContent = 'Profile duplicated.'; drawProfiles(); drawAssign();
  });
  $('pList').querySelectorAll('button[data-del]').forEach((b) => b.onclick = async () => {
    const r = await od.deleteProfile(b.dataset.del);
    $('pMsg').textContent = r && r.ok ? 'Profile deleted.' : ((r && r.error) || 'Could not delete the profile.');
    drawProfiles(); drawAssign();
  });
}
$('pSave').onclick = async () => {
  const name = $('pName').value.trim(); if (!name) { $('pMsg').textContent = 'Enter a profile name.'; return; }
  // No id from the page: the backend builds one that works for every script (Arabic, Cyrillic, CJK...) and never collides on "-".
  await od.saveProfile({ name, powerPlan: $('pPlan').value, gpuPowerPct: +$('pPct').value, overlay: $('pOv').checked });
  $('pName').value = ''; $('pMsg').textContent = 'Profile saved.'; drawProfiles(); drawAssign();
};
drawProfiles();

// ---- Overlay styles, presets, logging, auto profiles ----
let cfg = null, lastS = null, lastGame = null, allThemes = [], moving = false;
const SAMPLE = { cpu: { load: 42, tempC: 61, perCore: [30, 55, 20, 80, 45, 60, 25, 70] }, ram: { pct: 55 }, battery: { pct: 76, charging: false }, gpus: [{ load: 78, tempC: 68, vramUsedMB: 4200, vramTotalMB: 8192, powerW: 180, coreMHz: 1900 }],
  fps: { fps: 144, frameMs: 6.9, avg: 141, min: 98, max: 160, low1: 112, low01: 90, graph: Array.from({ length: 90 }, (_, i) => 6.5 + Math.abs(Math.sin(i / 5)) * 2 + (i % 31 === 0 ? 14 : 0)) } };
od.onSample((s) => { lastS = s; if (s.fps) lastGame = s.fps.app; $('gName').textContent = lastGame || 'none'; if ($('fps').classList.contains('on')) document.querySelectorAll('.tc .ov').forEach((el) => OVR.draw(el, el._t, s.fps ? s : Object.assign({}, s, { fps: null }), el._z)); });
function drawGrid() {
  const q = $('tFind').value.trim().toLowerCase(); $('tGrid').innerHTML = '';
  const list = allThemes.filter((t) => !q || (t.name + ' ' + t.layout).toLowerCase().includes(q)); $('tCount').textContent = allThemes.length + (q ? `, ${list.length} shown` : '');
  list.forEach((t) => {
    const d = document.createElement('div'); d.className = 'tc' + (t.id === cfg.theme ? ' on' : ''); d.dataset.id = t.id;
    d.innerHTML = `<h4>${t.name}</h4><div class="pv"><div class="ov"></div></div>`;
    const o = d.querySelector('.ov'); o._t = t; o._z = Math.min(1, 290 / t.size[0]); OVR.draw(o, t, SAMPLE, o._z);
    d.onclick = async () => { cfg = await od.setOverlay({ theme: t.id }); document.querySelectorAll('.tc').forEach((x) => x.classList.toggle('on', x.dataset.id === t.id)); };
    $('tGrid').appendChild(d);
  });
}
function syncAlerts() { const a = (cfg && cfg.alerts) || { enabled: false, cpuTemp: 90, gpuTemp: 85 }; $('alOn').checked = !!a.enabled; $('alCpu').value = a.cpuTemp; $('alGpu').value = a.gpuTemp; }
function syncCfg() { if ($('ovDisplay').querySelector(`option[value="${cfg.display || 'primary'}"]`)) $('ovDisplay').value = cfg.display || 'primary'; $('ovPos').value = cfg.position; $('ovScale').value = cfg.scale; $('ovOp').value = cfg.opacity; $('ahide').checked = !!cfg.autoHide; syncAlerts(); }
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
  $('pGrid').innerHTML = m.presets.map((p) => `<div class="pc" data-id="${p.id}"><b>${p.name}</b><span>${p.desc}</span></div>`).join('');
  $('pGrid').querySelectorAll('.pc').forEach((c) => c.onclick = async () => {
    $('presetMsg').textContent = 'Applying...'; const r = await od.preset(c.dataset.id); cfg = (await od.themes()).settings; syncCfg(); drawGrid();
    const x = r.profile || {}; $('presetMsg').textContent = r.ok ? `Preset applied. Power plan: ${x.plan && x.plan.ok ? 'set' : x.plan ? helperText(x.plan) : 'n/a'}. GPU limit: ${x.gpu && x.gpu.ok ? 'set' : x.gpu ? helperText(x.gpu) : 'n/a'}.${r.logging ? ' Session log is recording.' : ''}` : r.error;
  });
});
od.onSettings((s) => { cfg = s; syncCfg(); drawGrid(); });
$('tFind').oninput = () => drawGrid();
// A hotkey another program already owns does nothing; say so instead of leaving the line above to promise it works.
if (od.hotkeysTaken) od.hotkeysTaken().then((l) => { if (Array.isArray(l) && l.length) { $('hkList').textContent = l.join(', '); $('hkMsg').hidden = false; } }).catch(() => {});
// One monitor: the choice is not shown. Two or more: the overlay can be put on the one the game runs on.
if (od.displays) od.displays().then((l) => {
  if (!Array.isArray(l) || l.length < 2) return;
  const sel = $('ovDisplay');
  sel.innerHTML = '<option value="primary">Main display</option>' + l.map((d) => `<option value="${esc(d.id)}">${esc(d.label)}</option>`).join('');
  $('ovDispBox').hidden = false; if (cfg) syncCfg();
  sel.onchange = async () => { cfg = await od.setOverlay({ display: sel.value }); syncCfg(); };
}).catch(() => {});
$('ovPos').onchange = async () => { cfg = await od.setOverlay({ position: $('ovPos').value }); };
$('ovScale').onchange = async () => { cfg = await od.setOverlay({ scale: +$('ovScale').value }); };
$('ovOp').onchange = async () => { cfg = await od.setOverlay({ opacity: +$('ovOp').value }); };
$('ahide').onchange = async () => { cfg = await od.setOverlay({ autoHide: $('ahide').checked }); };
$('mvBtn').onclick = async () => { await od.overlay(true); moving = await od.move(!moving); $('mvBtn').textContent = moving ? 'Done moving' : 'Move overlay (drag)'; };
od.onMove((on) => { moving = on; $('mvBtn').textContent = on ? 'Done moving' : 'Move overlay (drag)'; });
let logging = false;
$('logBtn').onclick = async () => { const r = logging ? await od.logStop() : await od.logStart(); logging = !!r.on; if (r.error) $('logMsg').textContent = r.error; }; // a log that cannot be written says why
function sessionSummary(m) {
  if (!m) return '';
  const p = [];
  if (m.fpsAvg != null) p.push(`FPS avg ${m.fpsAvg}${m.fpsMin != null ? ` (min ${m.fpsMin}, max ${m.fpsMax})` : ''}`);
  if (m.cpuAvg != null) p.push(`CPU avg ${m.cpuAvg}%`);
  if (m.gpuAvg != null) p.push(`GPU avg ${m.gpuAvg}%`);
  if (m.cpuTempMax != null) p.push(`CPU max ${m.cpuTempMax} °C`);
  if (m.gpuTempMax != null) p.push(`GPU max ${m.gpuTempMax} °C`);
  if (m.gpuPowerAvg != null) p.push(`GPU power avg ${m.gpuPowerAvg} W`);
  return (m.app ? m.app + ' · ' : '') + (m.seconds ? m.seconds + ' s · ' : '') + p.join(' · ');
}
od.onLog((s) => { logging = s.on; $('logBtn').textContent = s.on ? 'Stop session log' : 'Start session log'; $('logMsg').textContent = s.on ? 'Recording one row per second...' : s.file ? `Saved ${s.rows} rows: ${s.file}${s.summary ? ' — ' + sessionSummary(s.summary) : ''}` : 'No rows recorded.'; });
$('logOpen').onclick = async () => { const r = await od.logOpen(); if (r && r.ok === false) $('logMsg').textContent = r.error || 'Could not open the logs folder.'; };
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
  } catch (e) { /* the tray keeps its English labels */ }
});
