const {app,BrowserWindow}=require('electron');const fs=require('fs'),os=require('os'),path=require('path');
// Developer tool: renders every overlay style into PNG sheets. Output folder: GAL_OUT (default ./gallery-out).
const OUT=process.env.GAL_OUT||path.join(__dirname,'gallery-out');fs.mkdirSync(OUT,{recursive:true});const TMP=(p)=>path.join(os.tmpdir(),`redline-gal-pg${p}.html`);
app.commandLine.appendSwitch('no-sandbox');
const themes=require('./src/themes');
const SAMPLE={t:0,cpu:{load:42,tempC:61,perCore:[30,55,20,80,45,60,25,70,40,35,66,50]},ram:{pct:55},battery:{pct:76,charging:false},gpus:[{load:78,tempC:68,vramUsedMB:4200,vramTotalMB:8192,powerW:180,coreMHz:1900}],
 fps:{fps:144,frameMs:6.9,avg:141,min:98,max:160,low1:112,low01:90,graph:Array.from({length:90},(_,i)=>6.5+Math.abs(Math.sin(i/5))*2+(i%31===0?14:0))}};
app.whenReady().then(async()=>{
 const w=new BrowserWindow({width:576,height:1040,show:false,useContentSize:true,webPreferences:{offscreen:false}});
 await w.loadFile('gal.html'); const js=(c)=>w.webContents.executeJavaScript(c); const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
 const pages=[];let cur=[];
 const total=themes.THEMES.length;
 // greedy pack
 await js(`window.S=${JSON.stringify(SAMPLE)}`);
 let page=1; const files=[];
 async function flush(){ await js(`document.getElementById('pg').textContent='Demo data · page ${page}/PAGES'`); }
 const tiles=[]; 
 for(let i=0;i<total;i++){
  const t=themes.THEMES[i];
  const ok=await js(`(()=>{const d=document.createElement('div');d.className='t';d.innerHTML='<h4>${i+1}. ${t.name}</h4><div class="ov"></div>';const o=d.querySelector('.ov');OVR.draw(o,${JSON.stringify(t)},S,1);document.getElementById('w').appendChild(d);return document.body.scrollHeight<=1040})()`);
  if(!ok){ // remove last, save page, restart with it
   await js(`(()=>{const w=document.getElementById('w');const l=w.lastChild;w.removeChild(l);window.L=l.outerHTML;})()`);
   tiles.push(page); const html=await js(`document.getElementById('w').innerHTML`); fs.writeFileSync(TMP(page),html);
   page++; await js(`document.getElementById('w').innerHTML='';document.getElementById('w').insertAdjacentHTML('beforeend',window.L)`);
   // re-draw last tile content
   await js(`(()=>{const o=document.querySelector('#w .t .ov');OVR.draw(o,${JSON.stringify(t)},S,1)})()`);
  }
 }
 tiles.push(page); fs.writeFileSync(TMP(page),await js(`document.getElementById('w').innerHTML`));
 const N=page; console.log('pages',N);
 for(let p=1;p<=N;p++){
  const html=fs.readFileSync(TMP(p),'utf8');
  await js(`document.getElementById('w').innerHTML=${JSON.stringify(html)};document.getElementById('pg').textContent='Demo data (synthetic) · page ${p}/${N}'`);
  await sleep(300);
  const h=await js(`document.body.scrollHeight`); w.setContentSize(576,Math.min(h,1040)); await sleep(200);
  const img=await w.webContents.capturePage(); fs.writeFileSync(path.join(OUT,`styles-${String(p).padStart(2,'0')}.png`),img.toPNG());
 }
 app.exit(0);
});
