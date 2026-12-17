/** Read-only media/coverage checks plus a headless local-player smoke test. */
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chromium } from 'playwright-core';

const root=path.resolve('.gstack/jim-video-20260905');
const neural=process.env.VIDEO_VARIANT==='cedar-1.5x';
const variantRoot=neural?path.join(root,'cedar-1.5x'):root;
const out=path.join(variantRoot,'deliverables');
const manifest=JSON.parse(readFileSync(path.join(variantRoot,'manifest.json'),'utf8'));
const indexes=JSON.parse(readFileSync(path.join(out,'chapters.json'),'utf8'));
assert.equal(manifest.segments.length,134);
assert.equal(new Set(manifest.segments.map(s=>s.key)).size,134);
for(let n=1;n<=67;n++)for(const mode of ['before','after']){
  const key=`J${String(n).padStart(2,'0')}-${mode}`;
  const s=manifest.segments.find(s=>s.key===key);
  assert.ok(s?.feedback && s?.behavior && s?.sourceUrl,`Missing evidence mapping: ${key}`);
  const m=JSON.parse(readFileSync(path.join(root,'clips',`${key}.json`),'utf8'));
  assert.equal(m.key,key);assert.equal(m.headless,true);assert.deepEqual(m.errors,[]);
  assert.ok(m.audioSec>0 && m.duration>=m.audioSec,`Truncated narration: ${key}`);
  if(neural){assert.ok(s.audioSec>0&&!s.pending);assert.ok(s.targetDuration>=s.audioSec/s.audioTempo+0.19,`Neural narration cut off: ${key}`);assert.ok(Math.abs(s.originalDuration/s.targetDuration-1.5)<0.01);}
  for(const file of [path.join(root,'clips',`${key}.webm`),path.join(variantRoot,'encoded',`${key}.mp4`),s.audio])assert.ok(statSync(file).size>1000);
}
const diffHash=createHash('sha256').update(execFileSync('git',['diff','--','src','worker'],{encoding:'utf8',stdio:['ignore','pipe','ignore']})).digest('hex');
assert.equal(diffHash,manifest.afterDiffSha256,'Tracked application changes differ from the recording manifest');
const results={checkedAt:new Date().toISOString(),issues:67,segments:134,headless:true,syntheticFixtures:true,trackedSourceDiffUnchanged:true,media:{}};
if(neural){results.narration=manifest.narration;results.playbackSpeed=1.5;}
for(const mode of ['comparison','before','after']){
  const file=path.join(out,`jim-feedback-${mode}.mp4`);
  const info=JSON.parse(execFileSync('ffprobe',['-v','error','-show_streams','-show_format','-show_chapters','-of','json',file],{encoding:'utf8',maxBuffer:5e6}));
  const video=info.streams.find(s=>s.codec_type==='video'),audio=info.streams.find(s=>s.codec_type==='audio');
  assert.equal(video.codec_name,'h264');assert.equal(video.width,1920);assert.equal(video.height,1080);assert.equal(video.r_frame_rate,'30/1');assert.equal(audio.codec_name,'aac');
  assert.equal(info.chapters.length,mode==='comparison'?134:67);
  assert.ok(Math.abs(Number(info.format.duration)-indexes[mode].duration)<2);
  results.media[mode]={durationSeconds:Number(info.format.duration),bytes:statSync(file).size,chapters:info.chapters.length,video:'H.264 1920x1080 30fps',audio:'AAC 48kHz'};
}
const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'});
try{
  const page=await browser.newPage({viewport:{width:1600,height:1100}});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(pathToFileURL(path.join(out,'index.html')).href);
  assert.equal(await page.locator('tbody tr').count(),67);
  assert.equal(await page.locator('tbody button').count(),134);
  await page.waitForFunction(()=>document.querySelector('video').readyState>=1);
  // Exercise the last chapter link, not just a direct programmatic seek.
  await page.locator('tbody tr').last().getByRole('button').last().click();
  const last=indexes.comparison.chapters.at(-1);
  await page.waitForFunction(t=>{const v=document.querySelector('video');return !v.seeking&&v.readyState>=2&&v.currentTime>=t+0.5&&v.currentTime<t+5;},last.start);
  await page.locator('video').evaluate(v=>{v.pause();v.textTracks[0].mode='hidden';});
  await page.waitForFunction(()=>document.querySelector('video').textTracks[0].cues?.length===134);
  await page.locator('video').screenshot({path:path.join(out,'qa-last-chapter.png')});
  assert.deepEqual(errors,[]);results.localPlayer={rows:67,chapterButtons:134,lastChapterSeek:true,captionCues:134,errors};
}finally{await browser.close();}
if(neural){
  const side=JSON.parse(readFileSync(path.join(out,'side-by-side-chapters.json'),'utf8'));
  const file=path.join(out,'jim-feedback-side-by-side.mp4');
  const info=JSON.parse(execFileSync('ffprobe',['-v','error','-show_streams','-show_format','-show_chapters','-of','json',file],{encoding:'utf8',maxBuffer:5e6}));
  const v=info.streams.find(s=>s.codec_type==='video'),a=info.streams.find(s=>s.codec_type==='audio');
  const packets=JSON.parse(execFileSync('ffprobe',['-v','error','-select_streams','v:0','-show_packets','-show_entries','packet=dts','-of','json',file],{encoding:'utf8',maxBuffer:20e6})).packets;
  assert.ok(packets.every((p,i)=>!i||Number(p.dts)>Number(packets[i-1].dts)),'Non-increasing source video decode timestamps');
  assert.equal(v.width,3040);assert.equal(v.height,1440);assert.equal(v.r_frame_rate,'30/1');assert.equal(v.codec_name,'h264');assert.equal(a.codec_name,'aac');assert.equal(info.chapters.length,67);assert.equal(side.chapters.length,67);
  assert.ok(Math.abs(Number(info.format.duration)-side.duration)<1);
  assert.ok(Math.abs(Number(info.format.duration)-indexes.comparison.duration)<1);
  for(const s of manifest.segments){const h=JSON.parse(readFileSync(path.join(root,'highlights',`${s.key}.json`),'utf8'));assert.ok(h.rectangles.length>0);assert.deepEqual(h.errors,[]);for(const r of h.rectangles)assert.ok(r.x>=0&&r.y>=0&&r.w>0&&r.h>0&&r.x+r.w<=1440&&r.y+r.h<=958);}
  const browser2=await chromium.launch({headless:true,executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'});
  try{
    const page=await browser2.newPage({viewport:{width:1920,height:1080}});const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.goto(pathToFileURL(path.join(out,'side-by-side.html')).href);
    assert.equal(await page.locator('tbody tr').count(),67);assert.equal(await page.locator('tbody button').count(),67);
    await page.waitForFunction(()=>document.querySelector('video').readyState>=1);
    await page.locator('tbody tr').last().getByRole('button').click();
    await page.waitForFunction(t=>{const v=document.querySelector('video');return !v.seeking&&v.currentTime>=t+0.5&&v.currentTime<t+5;},side.chapters.at(-1).start);
    await page.locator('video').evaluate(v=>{v.pause();v.textTracks[0].mode='hidden';});
    await page.waitForFunction(()=>document.querySelector('video').textTracks[0].cues?.length===67);
    await page.locator('video').screenshot({path:path.join(out,'qa-side-by-side-last.png')});
    // Inspect a chapter with a real routed-state change after the colored boxes appear.
    await page.locator('video').evaluate((v,t)=>{v.currentTime=t;},side.chapters[1].end-1);
    await page.waitForFunction(()=>!document.querySelector('video').seeking);
    await page.waitForTimeout(250);
    await page.locator('video').screenshot({path:path.join(out,'qa-side-by-side-highlights.png')});
    assert.deepEqual(errors,[]);
    results.sideBySide={durationSeconds:Number(info.format.duration),bytes:statSync(file).size,chapters:67,highlightedSegments:134,video:'H.264 3040x1440 30fps',videoPackets:packets.length,monotonicDecodeTimestamps:true,localPlayer:{rows:67,lastChapterSeek:true,captionCues:67,errors}};
  }finally{await browser2.close();}
}
writeFileSync(path.join(out,'verification.json'),JSON.stringify(results,null,2));
console.log(JSON.stringify(results,null,2));
