// Electron scroll check: for each tab, a small window must be able to scroll to the end of the content.
const {app,BrowserWindow}=require('electron');const path=require('path');const fs=require('fs');
app.commandLine.appendSwitch('no-sandbox');app.on('window-all-closed',()=>{});
app.whenReady().then(async()=>{
  const out=[];let fail=false;fs.mkdirSync('out',{recursive:true});
  for(const [W,H] of [[900,600],[1180,760]]){
    const w=new BrowserWindow({width:W,height:H,show:true,webPreferences:{preload:path.join(__dirname,'../src/preload.js')}});
    await w.loadFile(path.join(__dirname,'../src/ui/index.html'));await new Promise(r=>setTimeout(r,2500));
    const tabs=await w.webContents.executeJavaScript(`[...document.querySelectorAll('nav button[data-t]')].map(b=>b.dataset.t)`);
    for(const t of tabs){
      await w.webContents.executeJavaScript(`document.querySelector('nav button[data-t="${t}"]').click()`);await new Promise(r=>setTimeout(r,500));fs.writeFileSync(`out/desktop-${W}x${H}-${t}-top.png`,(await w.webContents.capturePage()).toPNG());
      const r=await w.webContents.executeJavaScript(`new Promise(res=>{const b=document.querySelector('nav button[data-t="${t}"]');b.click();setTimeout(()=>{const e=document.scrollingElement;const before=e.scrollTop;e.scrollTop=1e7;setTimeout(()=>res({t:'${t}',scrollHeight:e.scrollHeight,clientHeight:e.clientHeight,scrollTop:Math.round(e.scrollTop),canScroll:e.scrollHeight>e.clientHeight,atEnd:Math.abs(e.scrollHeight-e.clientHeight-e.scrollTop)<=2}),150)},400)})`);
      r.win=W+'x'+H;out.push(r);
      if(r.canScroll&&!r.atEnd)fail=true;               // content taller than window but cannot reach the end
      const img=await w.webContents.capturePage();fs.writeFileSync(`out/desktop-${W}x${H}-${t}-bottom.png`,img.toPNG());
    }
    w.destroy();
  }
  fs.writeFileSync('out/scroll.json',JSON.stringify(out,null,1));console.log('SCROLL '+JSON.stringify(out));
  app.exit(fail?2:0);
});
