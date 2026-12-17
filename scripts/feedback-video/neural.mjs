/** Regenerate only the prepared narration using the configured OpenAI account. */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { getEnv } from '../../server/loadEnv.mjs';

const root=path.resolve('.gstack/jim-video-20260905');
const out=path.join(root,'cedar-1.5x');
const model='gpt-4o-mini-tts-2025-12-15',voice='cedar';
const instructions='Sound like a friendly, knowledgeable colleague walking someone through a product review. Warm, natural conversational delivery, varied intonation, confident and relaxed, not a robotic announcer. Use a brisk, fluent pace and short natural pauses. Read the supplied words faithfully; do not add an introduction or commentary. Pronounce FFSR as F F S R, RSO as R S O, PR3 as P R three, NR as N R, GPS as G P S, and UI as U I.';
const manifest=JSON.parse(readFileSync(path.join(root,'manifest.json'),'utf8'));
mkdirSync(path.join(out,'audio'),{recursive:true});
const selected=process.env.VIDEO_ISSUES?.split(',');
const key=getEnv('OPENAI_KEY')||getEnv('OPENAI_API_KEY');
if(!key)throw Error('No configured OpenAI speech credential');
const duration=file=>Number(execFileSync('ffprobe',['-v','error','-show_entries','format=duration','-of','default=nw=1:nk=1',file],{encoding:'utf8'}));
const queue=manifest.segments.filter(s=>!selected||selected.includes(s.id));
await Promise.all(Array.from({length:3},async()=>{
  while(queue.length){
    const s=queue.shift();
    const audio=path.join(out,'audio',`${s.key}.wav`),metaFile=audio+'.json';
    const hash=createHash('sha256').update(JSON.stringify({model,voice,instructions,input:s.narration})).digest('hex');
    if(existsSync(audio)&&existsSync(metaFile)&&JSON.parse(readFileSync(metaFile,'utf8')).hash===hash){console.log(`CACHED ${s.key}`);continue;}
    let response;
    for(let attempt=0;attempt<3;attempt++){
      response=await fetch('https://api.openai.com/v1/audio/speech',{method:'POST',signal:AbortSignal.timeout(120000),headers:{Authorization:`Bearer ${key}`,'Content-Type':'application/json'},body:JSON.stringify({model,voice,input:s.narration,instructions,response_format:'wav',speed:1})});
      if(response.ok)break;
      if(![429,500,502,503,504].includes(response.status))throw Error(`Speech generation HTTP ${response.status} for ${s.key}`);
      await response.arrayBuffer();await new Promise(r=>setTimeout(r,2000*(attempt+1)));
    }
    if(!response?.ok)throw Error(`Speech generation failed for ${s.key}`);
    writeFileSync(audio,Buffer.from(await response.arrayBuffer()));
    const seconds=duration(audio);
    if(!(seconds>0.5))throw Error(`Empty speech for ${s.key}`);
    writeFileSync(metaFile,JSON.stringify({hash,model,voice,duration:seconds,generatedAt:new Date().toISOString()},null,2));
    console.log(`NARRATED ${s.key} ${seconds.toFixed(1)}s`);
  }
}));
const segments=manifest.segments.map(s=>{
  const audio=path.join(out,'audio',`${s.key}.wav`),metaFile=audio+'.json';
  if(!existsSync(metaFile))return {...s,audio,pending:true};
  const audioSec=JSON.parse(readFileSync(metaFile,'utf8')).duration;
  const originalDuration=duration(path.join(root,'encoded',`${s.key}.mp4`));
  const targetDuration=Math.round(originalDuration/1.5*30)/30;
  const audioTempo=Math.max(1.5,audioSec/(targetDuration-0.2));
  return {...s,audio,audioSec,originalDuration,targetDuration,audioTempo};
});
writeFileSync(path.join(out,'manifest.json'),JSON.stringify({...manifest,updatedAt:new Date().toISOString(),variant:'cedar-1.5x',playbackSpeed:1.5,narration:{model,voice,instructions,provider:'OpenAI API',aiGenerated:true},segments},null,2));
console.log(`Neural manifest ready: ${segments.filter(s=>!s.pending).length}/134 segments`);
