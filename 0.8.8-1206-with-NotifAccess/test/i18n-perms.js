const {app,BrowserWindow}=require('electron');const path=require('path');const fs=require('fs');
app.commandLine.appendSwitch('no-sandbox');app.on('window-all-closed',()=>{});
app.whenReady().then(async()=>{
  const w=new BrowserWindow({width:1180,height:760,show:true,webPreferences:{preload:path.join(__dirname,'mock-preload.js'),sandbox:false}});
  await w.loadFile(path.join(__dirname,'../src/ui/index.html'));
  await w.webContents.executeJavaScript("localStorage.setItem('redline-tl','ar');location.reload()");
  await new Promise(r=>setTimeout(r,2000));
  await w.webContents.executeJavaScript(`document.querySelector('nav button[data-t="perms"]').click()`);
  await new Promise(r=>setTimeout(r,800));
  const probe=await w.webContents.executeJavaScript(`document.getElementById('permList').textContent`);
  console.log('AR-PERMS '+probe.slice(0,150));
  fs.mkdirSync('out',{recursive:true});
  fs.writeFileSync('out/desktop-ar-perms.png',(await w.webContents.capturePage()).toPNG());
  app.exit(0);
});
