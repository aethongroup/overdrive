const {app,BrowserWindow}=require('electron');const path=require('path');const fs=require('fs');
app.commandLine.appendSwitch('no-sandbox');app.on('window-all-closed',()=>{});
app.whenReady().then(async()=>{
  const w=new BrowserWindow({width:1180,height:760,show:true,webPreferences:{preload:path.join(__dirname,'mock-preload.js'),sandbox:false}});
  await w.loadFile(path.join(__dirname,'../src/ui/index.html'));
  await w.webContents.executeJavaScript("localStorage.setItem('redline-tl','ar');location.reload()");
  await new Promise(r=>setTimeout(r,2500));
  const probe=await w.webContents.executeJavaScript(`({dir:document.documentElement.dir,nav:[...document.querySelectorAll('nav button')].map(b=>b.textContent).join(','),cards:[...document.querySelectorAll('h3')].map(x=>x.textContent).slice(0,4).join('|'),sel:document.getElementById('lselapp').value})`);
  console.log('AR-PROBE '+JSON.stringify(probe));
  fs.mkdirSync('out',{recursive:true});
  fs.writeFileSync('out/desktop-ar.png',(await w.webContents.capturePage()).toPNG());
  app.exit(0);
});
