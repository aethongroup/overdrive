// Per-language desktop i18n gate. Iterates every language in window.I18N_DATA,
// switches the app to it, and reports: document dir vs expected, picker value,
// whether nav/cards actually translated, and any visible text line that still
// equals an English source string (excluding a whitelist of brand/unit terms).
// Usage: I18N_START=0 I18N_END=40 electron test/i18n-all.js  (chunked; prints one
// JSON line per language prefixed ALL-PROBE, then ALL-DONE).
const { app, BrowserWindow } = require('electron'); const path = require('path');
app.commandLine.appendSwitch('no-sandbox'); app.on('window-all-closed', () => {});
const RTLS = ["ar", "he", "fa", "ur", "ps", "ku", "sd", "yi"];
// brand/product/unit terms that legitimately stay Latin in many languages
const WHITELIST = new Set(["REDLINE", "NVIDIA", "PresentMon", "AppImage", "SmartScreen",
  "FPS", "CPU", "GPU", "RAM", "SSD", "HDD", "PC", "OK", ".exe", ".apk", ".dmg",
  "Windows", "macOS", "Linux", "Android", "NSIS", "MHz", "GHz", "MB/s", "KB/s",
  "API", "DirectX", "Vulkan", "MSI", "KB", "MB", "GB", "TB", "W", "V", "mA",
  "Monitor", "Control", "Benchmark", "Overlay", "Chip", "VRAM", "Wi-Fi", "Ethernet", "n/a", "min", "max MHz"]);
app.whenReady().then(async () => {
  const w = new BrowserWindow({ width: 1180, height: 760, show: true, webPreferences: { preload: path.join(__dirname, 'mock-preload.js'), sandbox: false } });
  await w.loadFile(path.join(__dirname, '../src/ui/index.html'));
  const langs = await w.webContents.executeJavaScript("window.odLangs().slice(1)"); // skip en
  const start = parseInt(process.env.I18N_START || "0", 10);
  const end = Math.min(parseInt(process.env.I18N_END || "999", 10), langs.length);
  const keys = await w.webContents.executeJavaScript("Object.keys(window.I18N_DATA[window.odLangs()[1]]||{})");
  console.log(`ALL-RANGE ${start}..${end} of ${langs.length}, keyset ${keys.length}`);
  for (let i = start; i < end; i++) {
    const code = langs[i];
    await w.webContents.executeJavaScript(`localStorage.setItem('redline-tl',${JSON.stringify(code)});location.reload()`);
    await new Promise(r => setTimeout(r, 1100));
    const probe = await w.webContents.executeJavaScript(`(() => {
      const code=${JSON.stringify(code)}, keys=${JSON.stringify(keys)}, WL=new Set(${JSON.stringify([...WHITELIST])});
      const keyset=new Set(keys);
      const norm=s=>s.replace(/\\s+/g,' ').trim();
      const lines=(document.body.innerText||'').split('\\n').map(norm).filter(x=>x.length>1);
      const enLines=lines.filter(x=>keyset.has(x)&&!WL.has(x)&&!/^[\\d.,/%°\\sA-Za-z]*$/.test(x.replace(/[a-z]/g,'x')));
      const nav=[...document.querySelectorAll('nav button')].map(b=>norm(b.textContent));
      const h3=[...document.querySelectorAll('h3')].map(x=>norm(x.textContent)).slice(0,4);
      const D=(window.I18N_DATA||{})[code]||{};
      const dsize=Object.keys(D).length;
      const missing=keys.filter(k=>!(k in D));
      return {code, dir:document.documentElement.dir||'', sel:(document.getElementById('lselapp')||{}).value,
        nav, h3, dsize, missN:missing.length, miss:missing.slice(0,3),
        enN:enLines.length, enSample:enLines.slice(0,4)};
    })()`);
    const rtlOK = RTLS.includes(code) ? probe.dir === 'rtl' : probe.dir !== 'rtl';
    // nav strings still equal to an English key are a real failure only when the
    // language's own dictionary has a different translation the UI should have applied
    const D = await w.webContents.executeJavaScript(`(window.I18N_DATA||{})[${JSON.stringify(code)}]||{}`);
    const navEn = probe.nav.filter(x => new Set(keys).has(x) && D[x] && D[x] !== x).length;
    const pass = rtlOK && probe.sel === code && probe.missN === 0 && probe.dsize >= keys.length && navEn === 0;
    console.log('ALL-PROBE ' + JSON.stringify({ ...probe, rtlOK, navEn, pass }));
  }
  console.log('ALL-DONE');
  app.exit(0);
});
