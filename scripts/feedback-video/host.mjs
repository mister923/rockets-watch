/** Prepare an unlisted, same-origin HLS package without altering application code. */
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';

const root=process.cwd(),local=path.join(root,'.gstack/video-hosting');
const deliverables=path.join(root,'.gstack/jim-video-20260905/cedar-1.5x/deliverables');
const video=path.join(deliverables,'jim-feedback-side-by-side.mp4');
const stateFile=path.join(local,'hosting.json');
mkdirSync(local,{recursive:true});
const state=existsSync(stateFile)?JSON.parse(readFileSync(stateFile,'utf8')):{token:randomBytes(24).toString('hex')};
if(!/^[a-f0-9]{48}$/.test(state.token))throw Error('Invalid saved watch token');
const target=path.join(root,'public/watch',state.token);
const media=path.join(target,'media');mkdirSync(media,{recursive:true});
const vendor=path.join(local,'vendor/package');
if(!existsSync(path.join(vendor,'dist/hls.min.js')))throw Error('Extract the pinned hls.js package into .gstack/video-hosting/vendor first');
const hlsVersion=JSON.parse(readFileSync(path.join(vendor,'package.json'),'utf8')).version;
const hash=createHash('sha256').update(readFileSync(video)).digest('hex');
if(state.sourceSha256!==hash||!existsSync(path.join(media,'index.m3u8'))){
  // Stream-copy into independently decodable fMP4 segments; no quality loss.
  execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-y','-i',video,'-map','0:v:0','-map','0:a:0','-map_metadata','-1','-map_chapters','-1','-c','copy','-f','hls','-hls_time','8','-hls_playlist_type','vod','-hls_segment_type','fmp4','-hls_fmp4_init_filename','init.mp4','-hls_flags','independent_segments','-hls_segment_filename','segment-%04d.m4s','index.m3u8'],{cwd:media,stdio:'inherit'});
}
for(const name of ['index.html','player.js','watch.css'])copyFileSync(path.join(root,'scripts/feedback-video/watch',name),path.join(target,name));
copyFileSync(path.join(vendor,'dist/hls.min.js'),path.join(target,'hls.min.js'));
copyFileSync(path.join(vendor,'LICENSE'),path.join(target,'hls-LICENSE.txt'));
copyFileSync(path.join(deliverables,'side-by-side-chapters.json'),path.join(target,'chapters.json'));
copyFileSync(path.join(deliverables,'side-by-side.vtt'),path.join(target,'captions.vtt'));
const files=[];
function visit(dir){for(const entry of readdirSync(dir,{withFileTypes:true})){const f=path.join(dir,entry.name);if(entry.isDirectory())visit(f);else{const bytes=statSync(f).size;if(bytes>25*1024*1024)throw Error(`Asset exceeds 25 MiB: ${f}`);files.push({name:path.relative(target,f).replaceAll('\\','/'),bytes});}}}
visit(target);
Object.assign(state,{createdAt:state.createdAt??new Date().toISOString(),updatedAt:new Date().toISOString(),path:`/watch/${state.token}/`,url:`https://app.rockets.watch/watch/${state.token}/`,sourceSha256:hash,hlsVersion,files,bytes:files.reduce((n,f)=>n+f.bytes,0)});
writeFileSync(stateFile,JSON.stringify(state,null,2));
console.log(JSON.stringify({url:state.url,files:files.length,bytes:state.bytes,largestAssetBytes:Math.max(...files.map(f=>f.bytes)),hlsVersion},null,2));
