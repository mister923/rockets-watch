/** Exercise the unlisted stream without authentication, locally or after deployment. */
import assert from 'node:assert/strict';
import { readFileSync,writeFileSync } from 'node:fs';
import { chromium } from 'playwright-core';
const hosting=JSON.parse(readFileSync('.gstack/video-hosting/hosting.json','utf8'));
const origin=process.argv[2]??'http://127.0.0.1:5224';
const url=new URL(hosting.path,origin).href;
const pageResponse=await fetch(url);
assert.equal(pageResponse.status,200);
assert.match(pageResponse.headers.get('x-robots-tag')??'',/noindex/);
assert.equal(pageResponse.headers.get('referrer-policy'),'no-referrer');
assert.match(pageResponse.headers.get('content-security-policy')??'',/frame-ancestors 'none'/);
const html=await pageResponse.text();assert.match(html,/Unlisted, not password-protected/);
const playlistResponse=await fetch(new URL('media/index.m3u8',url));assert.equal(playlistResponse.status,200);
assert.match(playlistResponse.headers.get('content-type')??'',/mpegurl/i);
const playlist=await playlistResponse.text();assert.match(playlist,/#EXT-X-ENDLIST/);
const mediaFiles=playlist.split('\n').filter(l=>l.endsWith('.m4s'));
assert.ok(mediaFiles.length>100);
const toCheck=[...mediaFiles],bad=[];
await Promise.all(Array.from({length:6},async()=>{while(toCheck.length){
  const file=toCheck.shift(),segmentUrl=new URL('media/'+file,url);
  let r=await fetch(segmentUrl,{method:'HEAD'});
  // Local Workers Static Assets omits Content-Length on HEAD. Inspect GET
  // headers in that case, cancelling the body instead of downloading all media.
  if(r.status===200&&!r.headers.has('content-length')){
    r=await fetch(segmentUrl,{headers:{Range:'bytes=0-15'}});
    await r.body?.cancel();
  }
  if(![200,206].includes(r.status)||Number(r.headers.get('content-length'))<=0||!r.headers.get('x-robots-tag')?.includes('noindex'))bad.push({file,status:r.status,headers:Object.fromEntries(r.headers)});
}}));
assert.deepEqual(bad,[]);
const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'});
const errors=[],consoleErrors=[],external=[],requests=[];
try{
  const page=await browser.newPage({viewport:{width:1920,height:1080}});
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')consoleErrors.push(m.text());});
  page.on('request',r=>{const u=new URL(r.url());if(['http:','https:'].includes(u.protocol)&&u.origin!==new URL(origin).origin)external.push(u.origin);if(u.pathname.endsWith('.m4s'))requests.push(u.pathname);});
  await page.goto(url,{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>document.querySelectorAll('#chapters tr').length===67);
  await page.waitForFunction(()=>document.querySelector('video').readyState>=2,{},{timeout:45000});
  const duration=await page.locator('video').evaluate(v=>v.duration);
  assert.ok(Math.abs(duration-1222.113521)<2);
  await page.locator('#chapters button').first().click();
  await page.waitForFunction(()=>document.querySelector('video').currentTime>0.5);
  await page.locator('#chapters button').last().click();
  await page.waitForFunction(()=>{const v=document.querySelector('video');return !v.seeking&&v.readyState>=2&&v.currentTime>1205.25;},{},{timeout:45000});
  await page.locator('video').evaluate(v=>{v.pause();v.textTracks[0].mode='hidden';});
  await page.waitForFunction(()=>document.querySelector('video').textTracks[0].cues?.length===67);
  await page.locator('video').screenshot({path:'.gstack/video-hosting/'+(origin.startsWith('https:')?'production':'local')+'-playback.png'});
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
  assert.ok(requests.length>=2);
  assert.equal(await page.locator('#status.error').count(),0);
  // A deep link must survive refresh without requiring login.
  await page.goto(url+'#J02',{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>{const v=document.querySelector('video');return !v.seeking&&v.readyState>=2&&v.currentTime>18&&v.currentTime<20;},{},{timeout:45000});
  await page.reload({waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>{const v=document.querySelector('video');return !v.seeking&&v.readyState>=2&&v.currentTime>18&&v.currentTime<20;},{},{timeout:45000});
  await page.setViewportSize({width:390,height:844});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);assert.deepEqual(consoleErrors,[]);
  const result={checkedAt:new Date().toISOString(),url,anonymousPlayback:true,chapterButtons:67,captionCues:67,firstAndLastSeek:true,chapterDeepLink:true,mobileLayout:true,durationSeconds:duration,segmentsChecked:mediaFiles.length,noindex:true,noReferrer:true,externalOrigins:external,browserErrors:errors,consoleErrors};
  writeFileSync('.gstack/video-hosting/'+(origin.startsWith('https:')?'production':'local')+'-verification.json',JSON.stringify(result,null,2));
  console.log(JSON.stringify(result,null,2));
}finally{await browser.close();}
