/* Self-hosted HLS player. The film already runs at 1.5x; playbackRate stays 1. */
(() => {
  const video=document.getElementById('player');
  const status=document.getElementById('status');
  const rows=document.getElementById('chapters');
  let chapters=[];
  const fail=message=>{status.textContent=message;status.classList.add('error');};
  const time=s=>`${Math.floor(s/60)}:${String(Math.floor(s%60)).padStart(2,'0')}`;
  function seek(chapter,play=true){
    video.currentTime=chapter.start;
    history.replaceState(null,'',`#${chapter.id}`);
    if(play)video.play().catch(()=>{status.textContent='Press Play to continue.';});
    video.scrollIntoView({behavior:'smooth',block:'start'});
  }
  function seekFromHash(){
    const chapter=chapters.find(c=>`#${c.id}`===location.hash);
    if(!chapter)return;
    if(video.readyState>=1)seek(chapter,false);
    else video.addEventListener('loadedmetadata',()=>seek(chapter,false),{once:true});
  }
  window.addEventListener('hashchange',seekFromHash);
  fetch('chapters.json').then(r=>{if(!r.ok)throw Error('chapters');return r.json();}).then(data=>{
    chapters=data.chapters;
    for(const chapter of chapters){
      const tr=document.createElement('tr');tr.dataset.issue=chapter.id;
      const first=document.createElement('td'),button=document.createElement('button');
      button.type='button';button.textContent=`${chapter.id} · ${time(chapter.start)}`;
      button.setAttribute('aria-label',`${chapter.id}: ${chapter.title}`);
      button.addEventListener('click',()=>seek(chapter));first.append(button);tr.append(first);
      for(const value of [chapter.feedback,chapter.before,chapter.after]){const td=document.createElement('td');td.textContent=value;tr.append(td);}
      rows.append(tr);
    }
    seekFromHash();
  }).catch(()=>fail('Chapter navigation could not load. Refresh to try again.'));
  video.addEventListener('loadedmetadata',()=>{status.textContent='Ready. Press Play, or jump to any issue below.';});
  video.addEventListener('playing',()=>status.textContent='Playing the 1.5× edition.');
  video.addEventListener('error',()=>fail('Video playback failed. Refresh, or try a current browser.'));
  video.addEventListener('timeupdate',()=>{
    const chapter=chapters.find(c=>video.currentTime>=c.start&&video.currentTime<c.end);
    for(const row of rows.children)row.classList.toggle('active',row.dataset.issue===chapter?.id);
  });
  if(video.canPlayType('application/vnd.apple.mpegurl')){
    video.src='media/index.m3u8';
  }else if(window.Hls?.isSupported()){
    const hls=new Hls({enableWorker:true,maxBufferLength:30,maxMaxBufferLength:60,backBufferLength:30});
    let recoveries=0;
    hls.on(Hls.Events.ERROR,(_event,data)=>{
      if(!data.fatal)return;
      if(recoveries++<2&&data.type===Hls.ErrorTypes.NETWORK_ERROR)hls.startLoad();
      else if(recoveries<3&&data.type===Hls.ErrorTypes.MEDIA_ERROR)hls.recoverMediaError();
      else{hls.destroy();fail('The video stream could not load. Refresh to retry.');}
    });
    hls.loadSource('media/index.m3u8');hls.attachMedia(video);
    window.addEventListener('pagehide',()=>hls.destroy(),{once:true});
  }else fail('This browser does not support the video stream. Please use a current browser.');
})();
