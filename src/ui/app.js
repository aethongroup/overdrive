const $ = (id) => document.getElementById(id);
const fmt = (v, u, d = 0) => (v === null || v === undefined ? 'n/a' : `${v.toFixed(d)} ${u}`);
document.querySelectorAll('nav button').forEach((b) => b.onclick = () => {
  document.querySelectorAll('nav button,.tab').forEach((x) => x.classList.remove('on'));
  b.classList.add('on'); $(b.dataset.t).classList.add('on');
});
const hist = { cpu: [], gpu: [], ram: [] };
function spark(id, arr) {
  const c = $(id), w = c.width = c.clientWidth * 2, h = c.height = 120, x = c.getContext('2d');
  x.clearRect(0, 0, w, h); x.strokeStyle = '#4de1ff'; x.lineWidth = 3; x.beginPath();
  arr.forEach((v, i) => { const px = (i / 59) * w, py = h - (v / 100) * (h - 6) - 3; i ? x.lineTo(px, py) : x.moveTo(px, py); }); x.stroke();
}
function push(k, v) { hist[k].push(v ?? 0); if (hist[k].length > 60) hist[k].shift(); }
od.onSample((s) => {
  $('cpuL').textContent = s.cpu.load.toFixed(0) + '%'; $('cpuB').style.width = s.cpu.load + '%';
  $('cpuN').textContent = s.cpu.perCore.length + ' threads'; $('cpuT').textContent = fmt(s.cpu.tempC, '°C'); $('cpuK').textContent = fmt(s.cpu.clockGHz, 'GHz', 2);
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
});
od.info().then((i) => { $('mach').textContent = `${i.machine} · ${i.cpu.brand} · ${i.ram.totalGB} GB RAM · ${i.os}`; });
od.caps().then((c) => {
  $('capList').innerHTML = [['NVIDIA GPU control', c.nvidia], ['GPU power limit', !!c.powerLimit], ['Clock lock', c.lockClocks], ['Power plans', c.powerPlans], ['Per-game FPS (PresentMon)', c.perGameFps], ['GPU fan control', c.fanControl]]
    .map(([n, v]) => `<div class="row"><span>${n}</span><span style="color:${v ? 'var(--ok)' : 'var(--warn)'}">${v ? 'Supported' : 'Not available'}</span></div>`).join('') + '<p class="sub">' + c.notes.join(' ') + '</p>';
  if (c.powerLimit) { $('plInfo').textContent = `${c.powerLimit.gpu}: ${c.powerLimit.minW}-${c.powerLimit.maxW} W (default ${c.powerLimit.defaultW} W)`; $('plW').value = c.powerLimit.defaultW; }
  else $('plInfo').textContent = 'No NVIDIA GPU with power control found on this PC.';
});
const say = (el, r, ok) => { $(el).textContent = r.ok ? ok : 'Failed: ' + (r.error || 'unknown'); };
$('plSet').onclick = async () => say('plMsg', await od.gpuPower(+$('plW').value), 'Power limit applied.');
$('plReset').onclick = async () => say('plMsg', await od.gpuReset(), 'GPU reset to defaults.');
$('lkSet').onclick = async () => say('lkMsg', await od.gpuLock(+$('lkMin').value, +$('lkMax').value), 'Clocks locked.');
$('ovOn').onclick = async () => { const r = await od.overlay(true); $('ovMsg').textContent = r.perGameFps ? 'Overlay on, with per-game FPS.' : 'Overlay on. FPS needs PresentMon, which this build does not have, so FPS shows n/a.'; };
$('ovOff').onclick = async () => { await od.overlay(false); $('ovMsg').textContent = 'Overlay off.'; };
od.onBenchStep((s) => { $('bMsg').textContent = 'Testing ' + s + '...'; });
$('bRun').onclick = async () => {
  $('bRun').disabled = true; $('bOut').innerHTML = '';
  const r = await od.bench(); $('bRun').disabled = false; $('bMsg').textContent = 'Done.';
  $('bOut').innerHTML = `<div class="big">${r.score} <span class="sub">points</span></div>
  <div class="row"><span>CPU single thread</span><span>${r.cpu.singleMBs} MB/s hashing</span></div><div class="row"><span>CPU multi thread (${r.cpu.threads})</span><span>${r.cpu.multiMBs} MB/s hashing</span></div>
  <div class="row"><span>RAM copy</span><span>${r.ram.copyGBs} GB/s</span></div><div class="row"><span>Disk write / read</span><span>${r.disk.writeMBs} / ${r.disk.readMBs} MB/s</span></div><div class="sub">${r.disk.note}</div>`;
};
async function drawProfiles() {
  const l = await od.profiles();
  $('pList').innerHTML = l.map((p) => `<div class="row"><span><b>${p.name}</b> · ${p.powerPlan} · GPU ${p.gpuPowerPct}%${p.overlay ? ' · overlay' : ''}</span><button class="ghost" data-id="${p.id}">Apply</button></div>`).join('');
  $('pList').querySelectorAll('button').forEach((b) => b.onclick = async () => {
    const r = await od.applyProfile(b.dataset.id); const x = r.results || {};
    $('pMsg').textContent = r.ok ? `Plan: ${x.plan.ok ? 'applied' : x.plan.error}. GPU: ${x.gpu.ok ? 'applied' : x.gpu.error}.` : r.error;
  });
}
$('pSave').onclick = async () => {
  const name = $('pName').value.trim(); if (!name) return;
  await od.saveProfile({ id: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), name, powerPlan: $('pPlan').value, gpuPowerPct: +$('pPct').value, overlay: $('pOv').checked });
  $('pName').value = ''; drawProfiles();
};
drawProfiles();

// ---- Overlay themes ----
let cfg = null, lastS = null;
od.onSample((s) => { lastS = s; document.querySelectorAll('.tc .ov').forEach((el) => OVR.draw(el, el._t, s, 1)); });
od.themes().then((m) => {
  cfg = m.settings; $('tCount').textContent = m.themes.length;
  $('ovPos').innerHTML = m.positions.map((p) => `<option value="${p}">${p.replace('-', ' ')}</option>`).join('');
  $('ovPos').value = cfg.position; $('ovScale').value = cfg.scale; $('ovOp').value = cfg.opacity;
  $('tGrid').innerHTML = '';
  m.themes.forEach((t) => {
    const d = document.createElement('div'); d.className = 'tc' + (t.id === cfg.theme ? ' on' : ''); d.dataset.id = t.id;
    d.innerHTML = `<h4>${t.name}</h4><div class="pv"><div class="ov"></div></div>`;
    const o = d.querySelector('.ov'); o._t = t; OVR.draw(o, t, lastS || { cpu: { load: 42, tempC: 61 }, ram: { pct: 55 }, gpus: [{ load: 78, tempC: 68, vramUsedMB: 4200, vramTotalMB: 8192, powerW: 180, coreMHz: 1900 }], fps: { fps: 144, frameMs: 6.9 } }, 1);
    d.onclick = async () => { cfg = await od.setOverlay({ theme: t.id }); document.querySelectorAll('.tc').forEach((x) => x.classList.toggle('on', x.dataset.id === t.id)); };
    $('tGrid').appendChild(d);
  });
});
$('ovPos').onchange = () => od.setOverlay({ position: $('ovPos').value });
$('ovScale').onchange = () => od.setOverlay({ scale: +$('ovScale').value });
$('ovOp').onchange = () => od.setOverlay({ opacity: +$('ovOp').value });
