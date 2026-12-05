// One-language screenshot probe. SHOT_LANG=ja electron test/i18n-shot.js
const { app, BrowserWindow } = require('electron'); const path = require('path'); const fs = require('fs');
app.commandLine.appendSwitch('no-sandbox'); app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  const code = process.env.SHOT_LANG || 'ar';
  const w = new BrowserWindow({ width: 1180, height: 760, show: true, webPreferences: { preload: path.join(__dirname, 'mock-preload.js'), sandbox: false } });
  await w.loadFile(path.join(__dirname, '../src/ui/index.html'));
  await w.webContents.executeJavaScript(`localStorage.setItem('redline-tl',${JSON.stringify(code)});location.reload()`);
  await new Promise(r => setTimeout(r, 1800));
  fs.mkdirSync('out', { recursive: true });
  fs.writeFileSync(`out/desktop-${code}.png`, (await w.webContents.capturePage()).toPNG());
  console.log('SHOT saved out/desktop-' + code + '.png');
  app.exit(0);
});
