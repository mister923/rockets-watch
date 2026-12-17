import { mkdirSync, readFileSync, writeFileSync, existsSync, renameSync } from 'node:fs';
import path from 'node:path';
import { createServer as httpServer } from 'node:http';
import { createServer as viteServer } from 'vite';
import react from '@vitejs/plugin-react';
import { chromium } from 'playwright-core';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { scenes } from './scenes.mjs';
import { fixture } from './fixtures.mjs';
import { profileFor, prepare, act } from './actions.mjs';
import { highlightTargets } from './highlights.mjs';

const root=process.cwd();
const output=path.resolve('.gstack/jim-video-20260905');
const pilot=process.argv.includes('--pilot');
const highlightsOnly=process.argv.includes('--highlights-only');
const clips=path.join(output,highlightsOnly?'highlights':pilot?'pilot':'clips');
for(const folder of [output,clips,path.join(output,'audio')])mkdirSync(folder,{recursive:true});
const selected=process.env.VIDEO_ISSUES?.split(',') ?? scenes.map(s=>s.id);
const escape=(s)=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const segments=scenes.flatMap(s=>['before','after'].map(mode=>({key:`${s.id}-${mode}`,id:s.id,title:s.title,mode,feedback:s.feedback,behavior:s[mode],source:s.source,sourceUrl:s.sourceUrl,
  narration:mode==='before'?`Issue ${s.n}. ${s.title}. Jim's feedback: ${s.feedback} Before: ${s.before}`:`After: ${s.after}`,
  audio:path.join(output,'audio',`${s.id}-${mode}.wav`)})));
const manifest={createdAt:new Date().toISOString(),beforeRevision:'c0cbd23',afterDeployment:'56115e9e-2044-410a-a451-2463c70fa6c1',afterDiffSha256:createHash('sha256').update(execFileSync('git',['diff','--','src','worker'],{encoding:'utf8',stdio:['ignore','pipe','ignore']})).digest('hex'),headless:true,syntheticFixtures:true,narration:'Microsoft David Desktop • generated locally',segments};
if(!highlightsOnly)writeFileSync(path.join(output,'manifest.json'),JSON.stringify(manifest,null,2));
if(process.argv.includes('--prepare')){console.log(`Prepared ${segments.length} segments`);process.exit(0);}

const shell=(s,mode,url)=>`<!doctype html><html><head><meta charset="utf-8"><style>
*{box-sizing:border-box}body{margin:0;background:#071522;color:#eff4fa;font-family:Arial,Helvetica,sans-serif;width:1920px;height:1080px;overflow:hidden}.side{position:absolute;left:0;top:0;width:460px;height:1080px;padding:34px 28px;display:flex;flex-direction:column}.brand{font-size:15px;letter-spacing:3px;color:#a7bdcf}.num{margin-top:27px;font-size:22px;color:#a7bdcf}.phase{display:inline-block;font-size:20px;font-weight:bold;letter-spacing:2px;color:${mode==='before'?'#ffb99f':'#6be1b8'};margin-top:18px}h1{font-size:32px;line-height:1.12;margin:18px 0 22px}.label{font-size:13px;letter-spacing:1.7px;text-transform:uppercase;color:#93abc1;margin:20px 0 8px}.feedback{font-size:22px;line-height:1.35}.behavior{font-size:22px;line-height:1.4;color:#e8eef4}.source{font-size:13px;color:#8ba4ba;margin-top:10px}.step{margin-top:22px;padding:14px;border-left:3px solid ${mode==='before'?'#ee9e7c':'#51cda7'};background:#122739;font-size:19px;line-height:1.3}.bottom{margin-top:auto;font-size:13px;line-height:1.6;color:#97aec2}.framehead{position:absolute;left:460px;top:20px;width:1440px;height:58px;display:flex;align-items:center;justify-content:space-between;font-size:17px;color:#c9d8e5}iframe{position:absolute;left:460px;top:78px;width:1440px;height:958px;border:1px solid #365066;background:white}.foot{position:absolute;left:460px;bottom:14px;font-size:13px;letter-spacing:.4px;color:#9bb2c7}.progress{position:absolute;bottom:0;left:0;height:5px;background:${mode==='before'?'#df977c':'#51cda7'};width:${s.n/67*100}%}</style></head><body>
<aside class="side"><div class="brand">ROCKETS.WATCH / REVIEW</div><div class="num">${s.id} / 67</div><div class="phase">${mode.toUpperCase()}</div><h1>${escape(s.title)}</h1><div class="label">Jim’s feedback · paraphrased</div><div class="feedback">${escape(s.feedback)}</div><div class="source">${escape(s.source)}</div><div class="label">${mode} behavior</div><div class="behavior">${escape(s[mode])}</div><div class="step" id="step">${escape(s.disposition)} · ${['Prepared','Recorded','Documented','Considered'].includes(s.disposition)?'See the stated scope; no invented UI fix.':'Actual application rendered in a headless browser.'}</div><div class="bottom">Before: Git c0cbd23<br>After: September 5 deployment source<br>Synthetic teams · isolated API responses<br>No production event writes · no emails<br>Locally generated narration</div></aside><div class="framehead"><b>${mode==='before'?'PRE-CHANGE APPLICATION':'UPDATED APPLICATION'}</b><span>HEADLESS CAPTURE · 1440 × 958 APP VIEWPORT</span></div><iframe src="${escape(url)}"></iframe><div class="foot">Application code is unmodified for recording. Cursor / focus outlines are capture annotations only.</div><div class="progress"></div></body></html>`;
const evidence=(s,mode)=>`<!doctype html><html><head><meta charset="utf-8"><style>body{background:#f7f5f0;color:#142b3d;font:24px/1.6 Arial;padding:90px;max-width:1000px}small{color:#596f80;text-transform:uppercase;letter-spacing:2px}h1{font-size:44px}aside{padding:25px;border-left:5px solid #c49944;background:white}</style></head><body><small>Evidence / disposition note • not application UI</small><h1>${escape(s.title)}</h1><aside>${escape(s[mode])}</aside><p>${escape(s.feedback)}</p><p>No fabricated before screen or software change is shown for this item.</p></body></html>`;
const captures=new Map();
const web=httpServer((req,res)=>{const url=new URL(req.url,'http://127.0.0.1:5210');const key=url.searchParams.get('key');const c=captures.get(key);res.setHeader('Content-Type','text/html; charset=utf-8');if(!c){res.statusCode=404;res.end('Unknown recording');return;}res.end(url.pathname==='/evidence'?evidence(c.scene,c.mode):shell(c.scene,c.mode,c.url));});
await new Promise(resolve=>web.listen(5210,'127.0.0.1',resolve));
const servers=[];
for(const [mode,port,dir] of [['before',5208,path.join(output,'before-src')],['after',5209,root]]){
  const server=await viteServer({configFile:false,root:dir,plugins:[react()],server:{host:'127.0.0.1',port,strictPort:true,fs:{allow:[root]}},logLevel:'error'});await server.listen();servers.push(server);
}
const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',args:['--disable-background-timer-throttling','--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows','--force-color-profile=srgb']});
const init=({token})=>{
  localStorage.setItem('rw-theme','light');if(token)localStorage.setItem('rw-auth-token',token);
  if(window!==window.top){
    const install=()=>{const dot=document.createElement('div');Object.assign(dot.style,{position:'fixed',left:'-40px',top:'-40px',width:'18px',height:'18px',border:'3px solid #078abe',background:'#ffffffaa',borderRadius:'50%',zIndex:'2147483647',pointerEvents:'none'});document.documentElement.append(dot);addEventListener('mousemove',e=>{dot.style.left=`${e.clientX-9}px`;dot.style.top=`${e.clientY-9}px`;},true);addEventListener('mousedown',()=>{dot.style.background='#ffd160';setTimeout(()=>dot.style.background='#ffffffaa',250);},true);};if(document.readyState==='loading')addEventListener('DOMContentLoaded',install,{once:true});else install();
  }
};
async function api(context,shared,role,mode){
  await context.route('**/*',async route=>{
    const req=route.request();const url=new URL(req.url());
    if(['fonts.googleapis.com','fonts.gstatic.com'].includes(url.hostname)&&req.method()==='GET')return route.continue();
    if(!['127.0.0.1','localhost'].includes(url.hostname)){shared.blocked.add(url.origin);await route.abort();return;}
    if(!url.pathname.startsWith('/api/'))return route.continue();
    let body=[];let status=200;
    const memberships=role==='none'?[]:[{id:'m-recording',userId:'recording',role,eventId:role==='superAdmin'?null:'irec-2026',status:'active'}];
    if(url.pathname==='/api/auth/me')body={ok:true,user:{id:'recording',displayName:'Recording Reviewer',email:'reviewer@example.test',active:true},memberships};
    if(url.pathname==='/api/db/events')body=[{id:'irec-2026',name:'Isolated recording event',status:'live'}];
    if(url.pathname==='/api/db/users')body=[{id:'recording',displayName:'Recording Reviewer',email:'reviewer@example.test',active:true}];
    if(url.pathname==='/api/db/memberships')body=memberships;
    if(url.pathname==='/api/db/state'){
      if(req.method()==='PUT'){shared.state=req.postDataJSON();shared.writes++;body={ok:true};}
      else body=shared.state;
    }
    shared.requests.push({method:req.method(),path:url.pathname,status});
    await route.fulfill({status,contentType:'application/json',body:JSON.stringify(body)});
  });
}
function helpers(page,frame){
  const ui={
    pause:ms=>page.waitForTimeout(highlightsOnly?Math.min(ms,100):pilot?Math.min(ms,200):ms),
    step:t=>page.locator('#step').evaluate((el,text)=>el.textContent=text,t),
    async reveal(l){await l.scrollIntoViewIfNeeded({timeout:8000});await l.evaluate(el=>{el.style.outline='2px solid #188cac';el.style.outlineOffset='3px';});},
    async click(l){await ui.reveal(l);const r=await l.boundingBox();if(r)await page.mouse.move(r.x+r.width/2,r.y+r.height/2,{steps:12});await ui.pause(160);await l.click({timeout:8000});await ui.pause(350);},
    async select(l,value){await ui.reveal(l);await l.selectOption(value,{timeout:8000});await ui.pause(550);},
    async fill(l,value){await ui.reveal(l);await l.fill('');await l.pressSequentially(value,{delay:pilot?1:22});await l.press('Tab');await ui.pause(500);},
    async column(stage){const l=frame.locator(`.sv-col`).filter({has:frame.locator(`.sv-colhead.sv-stage-${stage}`)}).first();if(await l.count())await l.scrollIntoViewIfNeeded();},
    async openDetail(){const l=frame.locator('[data-team-id="t603"] .clickable').first();await ui.click(l);await frame.locator('.sv-modal').waitFor();},
  };return ui;
}
const failed=[];
async function record(scene,mode){
  const key=`${scene.id}-${mode}`;const dest=path.join(clips,`${key}.webm`);const metaFile=path.join(clips,`${key}.json`);
  if(highlightsOnly&&existsSync(metaFile)&&!process.argv.includes('--force')){console.log(`CACHED HIGHLIGHTS ${key}`);return;}
  if(!pilot&&!process.argv.includes('--force')&&existsSync(dest)&&existsSync(metaFile)){console.log(`CACHED ${key}`);return;}
  const base=`http://127.0.0.1:${mode==='before'?5208:5209}`;
  const note=[60,63].includes(scene.n)&&mode==='before'||scene.n===63;
  const route=scene.n===1||scene.n===61&&mode==='before'?'/login':scene.n===65?'/overlay?ws=0':[60,61].includes(scene.n)&&mode==='after'?'/reports/jim-feedback/index.html':scene.n===67&&mode==='after'?'/freq?ws=0':'/salvo?ws=0';
  const url=note?`http://127.0.0.1:5210/evidence?key=${key}`:base+route;
  captures.set(key,{scene,mode,url});
  const role=scene.n===1?(mode==='before'?'superAdmin':'rso'):scene.n===64?(mode==='before'?'none':'viewer'):scene.n===54?'viewer':scene.n===50?'livestream':'rso';
  const shared={state:fixture(profileFor(scene.n)),writes:0,requests:[],blocked:new Set()};
  const context=await browser.newContext({viewport:{width:1920,height:1080},deviceScaleFactor:1,...(highlightsOnly?{}:{recordVideo:{dir:clips,size:{width:1920,height:1080}}})});
  await context.addInitScript(init,{token:scene.n===65?null:'isolated-recording'});await api(context,shared,role,mode);
  const started=Date.now();const page=await context.newPage();page.setDefaultTimeout(10000);
  const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
  try{
    await page.goto(`http://127.0.0.1:5210/viewer?key=${key}`,{waitUntil:'domcontentloaded'});
    const frame=await page.locator('iframe').elementHandle().then(e=>e.contentFrame());
    await frame.waitForLoadState('domcontentloaded',{timeout:60000});
    const ui=helpers(page,frame);
    if(!note&&![1,60,61,63,64,65,67].includes(scene.n)){
      await frame.locator('.salvo-board').waitFor();
      await frame.getByText('Feedback recording • synthetic rehearsal',{exact:true}).waitFor({timeout:30000});
    }
    if(scene.n===1||scene.n===61&&mode==='before')await frame.getByRole('heading',{name:'Signed in'}).waitFor();
    if([60,61].includes(scene.n)&&mode==='after')await frame.getByRole('heading',{name:'Launch workflow feedback response'}).waitFor();
    if(scene.n===64)await frame.getByText(mode==='before'?'Not authorized':/Viewing only/,{exact:false}).first().waitFor();
    if(scene.n===65)await frame.getByRole('heading',{name:mode==='before'?'Sign in':'Display access',exact:true}).waitFor();
    await prepare(frame,scene,mode,ui);await frame.evaluate(()=>document.fonts.ready);await page.waitForTimeout(350);
    const trimHeadSec=(Date.now()-started)/1000;const t0=Date.now();
    const segment=segments.find(s=>s.key===key);
    const audioSec=existsSync(segment.audio)?Number(execFileSync('ffprobe',['-v','error','-show_entries','format=duration','-of','default=nw=1:nk=1',segment.audio],{encoding:'utf8'})):0;
    await page.screenshot({path:path.join(clips,`${key}-start.png`)});
    await ui.pause(1500);
    const mediaUpdate=async()=>{
      const mc=await browser.newContext();await mc.addInitScript(init,{token:'isolated-media'});await api(mc,shared,'livestream',mode);const mp=await mc.newPage();await mp.goto(base+'/salvo?ws=0');const mu=helpers(mp,mp);await mp.locator('.salvo-board').waitFor();await mu.openDetail();await mp.getByLabel('Live video connection · media desk').selectOption('connected');await mp.waitForTimeout(900);await frame.waitForFunction(()=>[...document.querySelectorAll('select')].some(el=>el.closest('label')?.textContent?.includes('Live video connection')&&el.value==='connected'));await mc.close();
    };
    await act(frame,scene,mode,ui,{get state(){return shared.state;},mediaUpdate});
    if(highlightsOnly){
      await page.waitForTimeout(700);
      const rectangles=await highlightTargets(frame,scene,mode);
      await page.screenshot({path:path.join(clips,`${key}-end.png`)});
      if(errors.length)throw Error(errors.join('; '));
      writeFileSync(metaFile,JSON.stringify({key,rectangles,measuredFrom:'unchanged application DOM after recorded interaction',headless:true,errors},null,2));
      await context.close();console.log(`HIGHLIGHTED ${key}: ${rectangles.length} regions`);return;
    }
    const duration=Math.max(pilot?3:12,audioSec+1.2,(Date.now()-t0)/1000+2.5);
    await page.waitForTimeout(Math.max(100,duration*1000-(Date.now()-t0)));
    const a=shared.state.assignments.find(a=>a.teamId==='t603');const f=shared.state.flights.find(f=>f.teamId==='t603');
    if(mode==='after'){
      if([5,6,7].includes(scene.n))assert.equal(shared.state.pads.filter(p=>p.currentTeamId).length,scene.n===5?2:1);
      if(scene.n===18){assert.equal(a.status,'on_deck');assert.equal(a.radioHistory.length,2);}
      if(scene.n===19){assert.equal(f.sectionRadios.rocket.channel,5);assert.equal(f.sectionRadios.booster.channel,7);}
      if(scene.n===20)assert.equal(f.sectionRadios.rocket.channel,6);
      if(scene.n===21)assert.equal(f.sectionRadios.rocket.serial,'REC-603');
      if([33,34,36].includes(scene.n)){assert.equal(f.sectionsDispatched.rocket,undefined);assert.ok(f.sectionsDispatched.booster);}
      if(scene.n===37)assert.ok(shared.state.rockets[0].radios[0].surrenderedAt);
      if(scene.n===41){assert.ok(f.sectionsDispatched.rocket);assert.equal(f.sectionsDispatched.booster,undefined);}
      if(scene.n===42)assert.equal(await frame.locator('.sv-summary .sv-stage-recovered b').textContent(),'1');
      if(scene.n===50||scene.n===54)assert.equal(a.liveVideoStatus,'connected');
      if(scene.n===55)assert.ok(f.resultNotes.includes('Nominal'));
      if(scene.n===56)assert.equal(f.actualAltitudeFt,29200);
      if(scene.n===57)assert.equal(f.gpsCoordinates,'30.1200, -103.4500');
      if(scene.n===58)assert.equal(f.actualAltitudeFt,29200);
      if(scene.n===66)assert.equal(shared.writes,0);
    }
    await page.screenshot({path:path.join(clips,`${key}-end.png`)});
    if(errors.length)throw Error(errors.join('; '));
    const video=page.video();await context.close();
    if(existsSync(dest))renameSync(dest,path.join(clips,`${key}-superseded-${Date.now()}.webm`));
    renameSync(await video.path(),dest);
    writeFileSync(metaFile,JSON.stringify({key,trimHeadSec,duration,audioSec,writes:shared.writes,requestCount:shared.requests.length,blockedExternalOrigins:[...shared.blocked],errors,headless:true},null,2));
    console.log(`RECORDED ${key} ${duration.toFixed(1)}s / ${shared.writes} isolated writes`);
  }catch(e){await page.screenshot({path:path.join(clips,`${key}-FAILED.png`)}).catch(()=>{});await context.close().catch(()=>{});failed.push({key,error:e.message});console.log(`FAILED ${key}: ${e.message.split('\n')[0]}`);}
}
try{
  const queue=scenes.filter(s=>selected.includes(s.id));
  await Promise.all(Array.from({length:pilot?1:Number(process.env.VIDEO_WORKERS??2)},async()=>{
    while(queue.length){const scene=queue.shift();await Promise.all(['before','after'].map(mode=>record(scene,mode)));}
  }));
}finally{await browser.close();for(const server of servers)await server.close();await new Promise(resolve=>web.close(resolve));}
writeFileSync(path.join(clips,'failures.json'),JSON.stringify(failed,null,2));
if(failed.length){console.error(`${failed.length} failed segments`);process.exitCode=1;}else console.log('ALL SELECTED SEGMENTS RECORDED');
