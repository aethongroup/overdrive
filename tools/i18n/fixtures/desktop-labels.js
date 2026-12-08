// labels the app sets itself: these are what the page reader cannot see
const $ = (id) => document.getElementById(id);
$('gpuL').textContent = 'No GPU detected';
$('gpuN').textContent = s.cpu.perCore.length === 1 ? 'thread' : 'threads';
$('pl').textContent = `${s.used} / ${s.total} GB`;
$('k').textContent = 'var(--ok)';
$('capList').innerHTML = [['NVIDIA GPU control', c.nvidia], ['Power plans', c.plans]].map(r => r[0]).join('');
