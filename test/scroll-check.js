// Electron scroll check: for each tab, a small window must be able to scroll to the end of the content.
const {app,BrowserWindow}=require('electron');const path=require('path');const fs=require('fs');
app.commandLine.appendSwitch('no-sandbox');app.on('window-all-closed',()=>{});
app.whenReady().then(async()=>{
  const out=[];const errs=[];let fail=false;fs.mkdirSync('out',{recursive:true});
  for(const [W,H] of [[900,600],[1180,760]]){
    const w=new BrowserWindow({width:W,height:H,show:true,webPreferences:{preload:path.join(__dirname,'mock-preload.js'),sandbox:false}});
    w.webContents.on('console-message',(e,l,m)=>{if(l>=3)errs.push(m)});w.webContents.on('render-process-gone',()=>errs.push('renderer crashed'));
    await w.loadFile(path.join(__dirname,'../src/ui/index.html'));await new Promise(r=>setTimeout(r,2500));
    out.push({win:W+'x'+H,probe:await w.webContents.executeJavaScript(`({cpu:document.getElementById('cpuL').textContent,gpu:document.getElementById('gpuL').textContent,games:document.getElementById('libList').children.length,gamesText:document.getElementById('libList').textContent.slice(0,80),assign:document.getElementById('gList').textContent.slice(0,40),od:Object.keys(window.od||{}).length,themes:document.querySelectorAll('#tGrid > *').length,presets:document.querySelectorAll('#pGrid .pc').length,profiles:document.querySelectorAll('#pList .row').length,caps:document.getElementById('capList').textContent.slice(0,60)})`)});
    const tabs=await w.webContents.executeJavaScript(`[...document.querySelectorAll('nav button[data-t]')].map(b=>b.dataset.t)`);
    for(const t of tabs){
      await w.webContents.executeJavaScript(`document.querySelector('nav button[data-t="${t}"]').click()`);await new Promise(r=>setTimeout(r,500));fs.writeFileSync(`out/desktop-${W}x${H}-${t}-top.png`,(await w.webContents.capturePage()).toPNG());
      const r=await w.webContents.executeJavaScript(`new Promise(res=>{const b=document.querySelector('nav button[data-t="${t}"]');b.click();setTimeout(()=>{const e=document.scrollingElement;const before=e.scrollTop;e.scrollTop=1e7;setTimeout(()=>res({t:'${t}',scrollHeight:e.scrollHeight,clientHeight:e.clientHeight,scrollTop:Math.round(e.scrollTop),canScroll:e.scrollHeight>e.clientHeight,atEnd:Math.abs(e.scrollHeight-e.clientHeight-e.scrollTop)<=2}),150)},400)})`);
      r.win=W+'x'+H;out.push(r);
      if(r.canScroll&&!r.atEnd)fail=true;               // content taller than window but cannot reach the end
      const img=await w.webContents.capturePage();fs.writeFileSync(`out/desktop-${W}x${H}-${t}-bottom.png`,img.toPNG());
    }
    const clicked=await w.webContents.executeJavaScript(`(async()=>{let n=0;for(const t of document.querySelectorAll('nav button[data-t]')){t.click();for(const b of document.querySelectorAll('.tab.on button')){if(b.id==='bRun')continue;b.click();n++;await new Promise(r=>setTimeout(r,30))}}return n})()`);out.push({win:W+'x'+H,t:'clickall',buttonsClicked:clicked});await new Promise(r=>setTimeout(r,800));
    const tb=await w.webContents.executeJavaScript(`(()=>{const q=(i)=>document.getElementById(i);const r=document.querySelector('.tb').getBoundingClientRect();const c=q('wClose').getBoundingClientRect();return {barH:Math.round(r.height),drag:getComputedStyle(document.querySelector('.tb')).webkitAppRegion,ctlNoDrag:getComputedStyle(q('wClose')).webkitAppRegion,closeRight:Math.round(innerWidth-c.right),hasMin:!!q('wMin'),hasMax:!!q('wMax'),perms:document.getElementById('permList').children.length,icon:document.querySelector('.ico').naturalWidth}})()`);
    out.push({titlebar:tb});if(!(tb.drag==='drag'&&tb.ctlNoDrag==='no-drag'&&tb.hasMin&&tb.hasMax&&tb.closeRight<=2&&tb.perms>0&&tb.icon>0)){fail=true;errs.push('titlebar/permissions check failed')}
    fs.writeFileSync('out/titlebar-'+W+'x'+H+'.png',(await w.webContents.capturePage({x:0,y:0,width:W,height:60})).toPNG());
    w.destroy();
  }
  if(errs.length){fail=true;out.push({errors:errs.slice(0,10)})}fs.writeFileSync('out/scroll.json',JSON.stringify(out,null,1));console.log('SCROLL '+JSON.stringify(out));
  app.exit(fail?2:0);
});
