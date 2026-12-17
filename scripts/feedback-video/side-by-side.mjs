/** Compose actual before/after footage side by side with semantic highlights. */
import { readFileSync, writeFileSync, mkdirSync, existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { chromium } from 'playwright-core';
import { scenes } from './scenes.mjs';

const root=path.resolve('.gstack/jim-video-20260905');
const variant=path.join(root,'cedar-1.5x');
const work=path.join(variant,'side-by-side'),out=path.join(variant,'deliverables');
mkdirSync(work,{recursive:true});mkdirSync(out,{recursive:true});
const manifest=JSON.parse(readFileSync(path.join(variant,'manifest.json'),'utf8'));
const selected=process.env.VIDEO_ISSUES?.split(',');
const queue=scenes.filter(s=>!selected||selected.includes(s.id));
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const probe=file=>Number(execFileSync('ffprobe',['-v','error','-show_entries','format=duration','-of','default=nw=1:nk=1',file],{encoding:'utf8'}));
const run=args=>new Promise((resolve,reject)=>{const child=spawn('ffmpeg',['-hide_banner','-loglevel','error','-y',...args],{windowsHide:true});let error='';child.stderr.on('data',b=>error+=b);child.on('error',reject);child.on('exit',code=>code===0?resolve():reject(Error(error)));});
const stamp=t=>{const ms=Math.round(t*1000);return`${String(Math.floor(ms/3600000)).padStart(2,'0')}:${String(Math.floor(ms/60000)%60).padStart(2,'0')}:${String(Math.floor(ms/1000)%60).padStart(2,'0')}.${String(ms%1000).padStart(3,'0')}`;};
const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'});
try{
  await Promise.all(Array.from({length:2},async()=>{
    const page=await browser.newPage({viewport:{width:3040,height:1440},deviceScaleFactor:1});
    while(queue.length){
      const scene=queue.shift(),id=scene.id;
      const videos=['before','after'].map(mode=>path.join(variant,'encoded',`${id}-${mode}.mp4`));
      const highlightFiles=['before','after'].map(mode=>path.join(root,'highlights',`${id}-${mode}.json`));
      const target=path.join(work,`${id}.mp4`),metaFile=path.join(work,`${id}.json`);
      if(existsSync(target)&&existsSync(metaFile)&&statSync(target).mtimeMs>Math.max(...[...videos,...highlightFiles].map(f=>statSync(f).mtimeMs))&&!process.argv.includes('--force')){console.log(`CACHED SIDE BY SIDE ${id}`);continue;}
      const durations=videos.map(probe),duration=Math.round((durations[0]+durations[1])*30)/30;
      const highlights=highlightFiles.map(file=>JSON.parse(readFileSync(file,'utf8')).rectangles);
      const status=scene.disposition==='Implemented'?'Updated workflow':scene.disposition;
      const backdrop=path.join(work,`${id}-layout.png`);
      await page.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>*{box-sizing:border-box}body{margin:0;width:3040px;height:1440px;background:#071522;color:#eff4fa;font-family:Arial,Helvetica,sans-serif}.brand{position:absolute;left:40px;top:24px;font-size:20px;letter-spacing:3px;color:#a7bdcf}h1{position:absolute;left:40px;top:58px;font-size:43px;margin:0;max-width:2900px}.feedback{position:absolute;left:40px;top:125px;font-size:29px;max-width:2850px;line-height:1.25}.source{position:absolute;left:40px;top:178px;font-size:18px;color:#9bb2c7}.label{position:absolute;top:209px;font-size:25px;font-weight:bold;letter-spacing:1px}.left{left:40px;color:#ffb99f}.right{left:1560px;color:#6be1b8}.status{position:absolute;right:40px;top:211px;color:#b6cada;font-size:22px}.panel{position:absolute;top:244px;width:1444px;height:962px;border:2px solid}.a{left:38px;border-color:#ee9e7c}.b{left:1558px;border-color:#51cda7}.caption{position:absolute;top:1230px;width:1440px;font-size:25px;line-height:1.35}.caption small{display:block;font-size:16px;text-transform:uppercase;letter-spacing:2px;margin-bottom:8px}.ca{left:40px}.cb{left:1560px}.footer{position:absolute;left:40px;bottom:16px;font-size:18px;color:#9bb2c7}</style></head><body><div class="brand">ROCKETS.WATCH / JIM FEEDBACK REVIEW · ${id} / 67</div><h1>${esc(scene.title)}</h1><div class="feedback">Jim’s feedback · ${esc(scene.feedback)}</div><div class="source">Paraphrased · ${esc(scene.source)}</div><div class="label left">BEFORE · Git c0cbd23</div><div class="label right">AFTER · September 5 deployment source</div><div class="status">${esc(status)} · highlighted evidence areas</div><div class="panel a"></div><div class="panel b"></div><div class="caption ca"><small style="color:#ffb99f">Before behavior</small>${esc(scene.before)}</div><div class="caption cb"><small style="color:#6be1b8">After behavior</small>${esc(scene.after)}</div><div class="footer">Actual headless application footage · 1.5× motion · AI-generated Cedar narration · synthetic event data · no production writes · highlights are annotations, not application UI</div></body></html>`);
      await page.screenshot({path:backdrop});
      const filters=[];
      for(let i=0;i<2;i++){
        const boxes=highlights[i].map(r=>`drawbox=x=${Math.round(r.x)}:y=${Math.round(r.y)}:w=${Math.round(r.w)}:h=${Math.round(r.h)}:color=${i?'0x14bb87':'0xef8b45'}:t=5:enable='gte(t,${Math.max(0,durations[i]-1).toFixed(3)})'`);
        filters.push(`[${i}:v]crop=1440:958:460:78,setpts=PTS-STARTPTS,tpad=stop_mode=clone:stop_duration=${duration},${boxes.join(',')}[v${i}]`);
      }
      filters.push('[2:v][v0]overlay=x=40:y=246:eof_action=pass[tmp]','[tmp][v1]overlay=x=1560:y=246:eof_action=pass,fps=30,format=yuv420p[video]','[0:a][1:a]concat=n=2:v=0:a=1[audio]');
      await run(['-i',videos[0],'-i',videos[1],'-loop','1','-framerate','30','-i',backdrop,'-filter_complex_threads','2','-filter_complex',filters.join(';'),'-map','[video]','-map','[audio]','-map_metadata','-1','-map_chapters','-1','-t',String(duration),'-c:v','libx264','-preset','veryfast','-crf','19','-threads','4','-c:a','aac','-b:a','128k','-ar','48000','-movflags','+faststart',target]);
      writeFileSync(metaFile,JSON.stringify({id,duration,sourceDurations:durations,playbackSpeed:1.5,headlessLayout:true,highlights},null,2));
      console.log(`SIDE BY SIDE ${id}: ${duration.toFixed(1)}s`);
    }
    await page.close();
  }));
}finally{await browser.close();}
if(selected||process.argv.includes('--segments-only'))process.exit(0);
let time=0;const chapters=[],vtt=['WEBVTT',''],metadata=[';FFMETADATA1','title=Jim feedback - side by side - Cedar - 1.5x','comment=67 issues; actual headless footage; synthetic fixtures; AI-generated OpenAI Cedar narration; annotated evidence regions.'];
for(const s of scenes){
  const duration=probe(path.join(work,`${s.id}.mp4`)),start=time;time+=duration;
  chapters.push({id:s.id,title:s.title,start,end:time,feedback:s.feedback,before:s.before,after:s.after});
  metadata.push('[CHAPTER]','TIMEBASE=1/1000',`START=${Math.round(start*1000)}`,`END=${Math.round(time*1000)}`,`title=${s.id} - ${s.title}`);
  vtt.push(`${stamp(start)} --> ${stamp(time)}`,`${s.id} — ${s.title}`,`Jim (paraphrased): ${s.feedback}`,`Before: ${s.before}`,`After: ${s.after}`,'');
}
const playlist=path.join(work,'concat.txt'),meta=path.join(work,'metadata.txt');
writeFileSync(playlist,scenes.map(s=>`file '${path.join(work,`${s.id}.mp4`).replaceAll('\\','/')}'`).join('\n'));writeFileSync(meta,metadata.join('\n'));
await run(['-f','concat','-safe','0','-i',playlist,'-i',meta,'-map','0','-map_metadata','1','-map_chapters','1','-c','copy','-movflags','+faststart',path.join(out,'jim-feedback-side-by-side.mp4')]);
writeFileSync(path.join(out,'side-by-side-chapters.json'),JSON.stringify({duration:time,chapters,playbackSpeed:1.5,voice:'cedar'},null,2));
writeFileSync(path.join(out,'side-by-side.vtt'),vtt.join('\n'));
const html=`<!doctype html><html><head><meta charset="utf-8"><title>Jim review · side by side · Cedar · 1.5×</title><style>body{font:17px/1.5 Arial;background:#071522;color:#edf3fa;margin:24px}a{color:#73d9c0}video{width:100%;max-height:80vh;background:black}table{width:100%;border-collapse:collapse}td,th{padding:12px;text-align:left;border-bottom:1px solid #294153}button{padding:10px;background:#1c394a;color:white;border:1px solid #4c8292;cursor:pointer}.before{color:#ffb99f}.after{color:#6be1b8}</style></head><body><h1>All 67 issues · side by side · Cedar · 1.5×</h1><p>Actual before and after recordings play together. Colored boxes highlight relevant UI regions once the actions settle; they are evidence annotations, not a pixel-difference heatmap. Retained behavior and non-code dispositions are labeled.</p><p><a href="jim-feedback-side-by-side.mp4">Side-by-side MP4</a> · <a href="jim-feedback-before.mp4">Before-only</a> · <a href="jim-feedback-after.mp4">After-only</a> · <a href="index.html">Sequential comparison</a></p><video id="player" controls preload="metadata" src="jim-feedback-side-by-side.mp4"><track kind="subtitles" src="data:text/vtt;charset=utf-8,${encodeURIComponent(vtt.join('\n'))}" srclang="en" label="English"></video><p>AI-generated OpenAI Cedar narration. Synthetic event fixtures; no production writes. Original footage moves at 1.5× and holds its final state while the comparison finishes.</p><table><thead><tr><th>Issue</th><th>Jim’s feedback (paraphrased)</th><th class="before">Before</th><th class="after">After</th></tr></thead><tbody>${chapters.map(c=>`<tr><td><button onclick="seek(${c.start})">${c.id} · ${stamp(c.start).slice(0,8)}</button></td><td>${esc(c.feedback)}</td><td>${esc(c.before)}</td><td>${esc(c.after)}</td></tr>`).join('')}</tbody></table><script>function seek(t){const v=document.getElementById('player');v.currentTime=t;v.play();v.scrollIntoView({behavior:'smooth',block:'start'})}</script></body></html>`;
writeFileSync(path.join(out,'side-by-side.html'),html);
console.log(`ASSEMBLED SIDE BY SIDE: ${(time/60).toFixed(2)} min / ${chapters.length} chapters`);
