/** Produce chaptered H.264/AAC masters from actual headless recordings. */
import { readFileSync, writeFileSync, mkdirSync, existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
const root=path.resolve('.gstack/jim-video-20260905');
const neural=process.env.VIDEO_VARIANT==='cedar-1.5x';
const variantRoot=neural?path.join(root,'cedar-1.5x'):root;
const manifest=JSON.parse(readFileSync(path.join(variantRoot,'manifest.json'),'utf8'));
const clips=path.join(root,'clips'), encoded=path.join(variantRoot,'encoded'), out=path.join(variantRoot,'deliverables');
mkdirSync(encoded,{recursive:true});mkdirSync(out,{recursive:true});
const run=(args)=>new Promise((resolve,reject)=>{const child=spawn('ffmpeg',['-hide_banner','-loglevel','error','-y',...args],{windowsHide:true});let error='';child.stderr.on('data',b=>error+=b);child.on('error',reject);child.on('exit',code=>code===0?resolve():reject(Error(error)));});
const duration=(file)=>Number(execFileSync('ffprobe',['-v','error','-show_entries','format=duration','-of','default=nw=1:nk=1',file],{encoding:'utf8'}));
const selected=process.env.VIDEO_ISSUES?.split(',');
const segments=manifest.segments.filter(s=>(!selected||selected.includes(s.id))&&(!process.argv.includes('--available')||existsSync(path.join(clips,`${s.key}.json`))));
const meta=new Map();
for(const s of segments){const f=path.join(clips,`${s.key}.json`);if(!existsSync(f))throw Error(`Missing successful recording: ${s.key}`);meta.set(s.key,JSON.parse(readFileSync(f,'utf8')));}
const queue=[...segments];
await Promise.all(Array.from({length:2},async()=>{while(queue.length){const s=queue.shift();const m=meta.get(s.key);const video=neural?path.join(root,'encoded',`${s.key}.mp4`):path.join(clips,`${s.key}.webm`);const target=path.join(encoded,`${s.key}.mp4`);if(existsSync(target)&&statSync(target).mtimeMs>Math.max(statSync(video).mtimeMs,statSync(s.audio).mtimeMs))continue;
  if(neural){
    if(s.pending||!s.targetDuration||!s.audioTempo)throw Error(`Missing neural narration: ${s.key}`);
    // Cover only the recording's provenance footer, never the application viewport.
    const footer=['Before - Git c0cbd23','After - September 5 deployment source','Synthetic teams - isolated API responses','No production event writes - no emails','AI narration - Cedar / 1.5x playback'];
    const vf=['setpts=(PTS-STARTPTS)/1.5','fps=30','format=yuv420p','drawbox=x=20:y=932:w=422:h=118:color=0x071522:t=fill',...footer.map((text,i)=>`drawtext=fontfile='C\\:/Windows/Fonts/arial.ttf':text='${text}':x=28:y=${944+i*21}:fontsize=13:fontcolor=0x97aec2`),'tpad=stop_mode=clone:stop_duration=1'];
    await run(['-i',video,'-i',s.audio,'-map','0:v:0','-map','1:a:0','-map_metadata','-1','-map_chapters','-1','-vf',vf.join(','),'-af',`atempo=${s.audioTempo.toFixed(6)},apad,loudnorm=I=-18:TP=-2:LRA=7`,'-t',String(s.targetDuration),'-c:v','libx264','-preset','veryfast','-crf','20','-threads','4','-c:a','aac','-b:a','128k','-ar','48000','-movflags','+faststart',target]);
    console.log(`ENCODED ${s.key} / Cedar / 1.5x`);continue;
  }
  await run(['-ss',String(m.trimHeadSec),'-i',video,'-i',s.audio,'-vf','fps=30,format=yuv420p,tpad=stop_mode=clone:stop_duration=3','-af','apad,loudnorm=I=-18:TP=-2:LRA=7','-t',String(Math.ceil(m.duration*30)/30),'-c:v','libx264','-preset','veryfast','-crf','20','-threads','4','-c:a','aac','-b:a','128k','-ar','48000','-movflags','+faststart',target]);console.log(`ENCODED ${s.key}`);
}}));
if(process.argv.includes('--segments-only'))process.exit(0);
const escapeMeta=s=>s.replace(/[=;#\\]/g,m=>'\\'+m).replaceAll('\n',' ');
const time=sec=>{const ms=Math.round(sec*1000);return`${String(Math.floor(ms/3600000)).padStart(2,'0')}:${String(Math.floor(ms/60000)%60).padStart(2,'0')}:${String(Math.floor(ms/1000)%60).padStart(2,'0')}.${String(ms%1000).padStart(3,'0')}`;};
const indexes={};
for(const mode of ['comparison','before','after']){
  const list=segments.filter(s=>mode==='comparison'||s.mode===mode);let t=0;const chapters=[];const subs=['WEBVTT',''];
  const metadata=[';FFMETADATA1',`title=Jim feedback — ${mode} — all 67 items${neural?' — Cedar — 1.5x':''}`,`comment=Headless browser recordings; synthetic teams and isolated API responses; feedback paraphrased; ${neural?'AI-generated OpenAI Cedar narration; video sped up 1.5x.':'locally generated narration.'}`];
  for(const s of list){const start=t;const sec=duration(path.join(encoded,`${s.key}.mp4`));t+=sec;chapters.push({id:s.id,mode:s.mode,title:s.title,start,end:t});metadata.push('[CHAPTER]','TIMEBASE=1/1000',`START=${Math.round(start*1000)}`,`END=${Math.round(t*1000)}`,`title=${escapeMeta(`${s.id} ${s.mode.toUpperCase()} — ${s.title}`)}`);subs.push(`${time(start)} --> ${time(t)}`,`${s.id} ${s.mode.toUpperCase()} — ${s.title}`,`Jim's feedback (paraphrased): ${s.feedback}`,`${s.mode}: ${s.behavior}`,'');}
  const playlist=path.join(encoded,`${mode}-concat.txt`),metadataFile=path.join(encoded,`${mode}-metadata.txt`);
  writeFileSync(playlist,list.map(s=>`file '${path.join(encoded,`${s.key}.mp4`).replaceAll('\\','/')}'`).join('\n'));
  writeFileSync(metadataFile,metadata.join('\n'));writeFileSync(path.join(out,`${mode}.vtt`),subs.join('\n'));
  await run(['-f','concat','-safe','0','-i',playlist,'-i',metadataFile,'-map','0','-map_metadata','1','-map_chapters','1','-c','copy','-movflags','+faststart',path.join(out,`jim-feedback-${mode}.mp4`)]);
  indexes[mode]={duration:t,chapters};console.log(`ASSEMBLED ${mode}: ${(t/60).toFixed(1)} min / ${chapters.length} chapters`);
}
writeFileSync(path.join(out,'chapters.json'),JSON.stringify(indexes,null,2));
const esc=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const html=`<!doctype html><html><head><meta charset="utf-8"><title>Jim feedback · 67-issue video review</title><style>body{font:16px/1.5 Arial;background:#091725;color:#edf3fa;max-width:1440px;margin:auto;padding:28px}a{color:#73d9c0}video{width:100%;max-height:76vh;background:black}table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid #2b4256;text-align:left;padding:10px}button{background:#1c394a;color:white;border:1px solid #4c8292;padding:8px;cursor:pointer}.cuts{display:flex;gap:25px;margin:20px 0}</style></head><body><h1>Jim’s feedback: all 67 issues</h1><p>Issue → paraphrased feedback → actual before behavior → actual after behavior. Before: c0cbd23. After: September 5 deployment source. All footage recorded headlessly using synthetic teams and isolated API responses; narration generated locally.</p><div class="cuts"><a href="jim-feedback-comparison.mp4">Combined comparison MP4</a><a href="jim-feedback-before.mp4">Before-only MP4</a><a href="jim-feedback-after.mp4">After-only MP4</a><a href="chapters.json">Chapter manifest</a></div><video id="player" controls preload="metadata" src="jim-feedback-comparison.mp4"><track kind="subtitles" src="comparison.vtt" srclang="en" label="English"></video><p>Some requests were already supported in the baseline; retained behavior is explicitly labeled. Coordination and personal correspondence are not represented as fabricated UI fixes. This is a local recording package, not a production data migration or a sent message.</p><table><thead><tr><th>Issue</th><th>Feedback topic</th><th>Before</th><th>After</th></tr></thead><tbody>${manifest.segments.filter(s=>s.mode==='before').map(s=>{const a=indexes.comparison.chapters.find(c=>c.id===s.id&&c.mode==='before');const b=indexes.comparison.chapters.find(c=>c.id===s.id&&c.mode==='after');if(!a||!b)return'';return`<tr><td>${s.id}</td><td>${esc(s.title)}</td><td><button onclick="seek(${a.start})">${time(a.start).slice(0,8)}</button></td><td><button onclick="seek(${b.start})">${time(b.start).slice(0,8)}</button></td></tr>`;}).join('')}</tbody></table><script>function seek(t){const v=document.getElementById('player');v.currentTime=t;v.play();v.scrollIntoView({behavior:'smooth',block:'start'})}</script></body></html>`;
// Inline captions so the review package also works directly from file://.
const finalHtml=neural?html.replace('narration generated locally','AI-generated OpenAI Cedar narration; video rendered at 1.5× speed').replace('<h1>Jim’s feedback: all 67 issues</h1>','<h1>Jim’s feedback: all 67 issues · Cedar · 1.5×</h1>'):html;
writeFileSync(path.join(out,'index.html'),finalHtml.replace('src="comparison.vtt"',`src="data:text/vtt;charset=utf-8,${encodeURIComponent(readFileSync(path.join(out,'comparison.vtt'),'utf8'))}"`));
writeFileSync(path.join(out,'README.txt'),`Open index.html to review the chaptered comparison and jump to any of the 67 issues.\nMP4 files also contain embedded chapters.\nSource feedback is paraphrased, with source dates in the footage. No raw private conversation or access code is included.\nBefore uses Git c0cbd23; after uses the deployed September 5 source. API responses and teams are isolated synthetic fixtures.\nThe recordings demonstrate UI behavior; authentication/network semantics are not misrepresented as live production sign-ins.\nNarration: ${neural?'AI-generated OpenAI Cedar (gpt-4o-mini-tts-2025-12-15). Video speed: 1.5x. Original files preserved.':'Microsoft David Desktop, generated locally.'}\n`);
