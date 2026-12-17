/** Semantic evidence regions, measured in the unchanged application's iframe. */
export async function highlightTargets(frame,scene,mode){
  const n=scene.n,after=mode==='after';
  const targets=[];
  const add=(l)=>targets.push(l);
  const stage=name=>frame.locator('.sv-col').filter({has:frame.locator(`.sv-colhead.sv-stage-${name}`)}).first();
  const field=name=>frame.getByLabel(name,{exact:false}).first();
  const text=name=>frame.getByText(name,{exact:false}).first();
  if(n===64&&!after)add(text('Not authorized').locator('..'));
  else if(n===65&&!after)add(frame.getByRole('heading',{name:'Sign in',exact:true}).locator('..'));
  else if([1,61,64,65].includes(n))add(n===61&&after?frame.locator('nav'):frame.locator('main').first());
  else if([60,63].includes(n))add(n===60&&after?frame.getByRole('heading',{name:'Cross-role rehearsal'}):frame.locator('aside'));
  else if(n===67)add(frame.locator('h1').first());
  else if([14,21,44,46,47,48,49,50,51,52,53,54,55,56,57,59,62,37].includes(n)){
    if(!after)add(frame.locator('.sv-modal-body'));
    else if(n===21)add(field('rocket recovery radio serial number'));
    else if([44,46,59].includes(n))add(frame.locator('.sv-modal-body'));
    else if(n===47){add(field('Active controls'));add(field('Payload deployment'));}
    else if([14,48].includes(n))add(field('Flight-card declared altitude'));
    else if(n===49){add(text('GPS LOCK confirmed'));add(frame.getByRole('button',{name:'CLEAR GPS LOCK'}));}
    else if([50,54].includes(n))add(field('Live video connection'));
    else if(n===51)add(text('Say it:'));
    else if(n===52)add(field('Brief launch announcement'));
    else if(n===53)add(frame.locator('.sv-note-input').locator('..'));
    else if(n===55)add(field('Flight result / observations'));
    else if(n===56){add(field('Actual altitude'));add(field('Damage summary'));}
    else if(n===57)add(field('Rocket GPS coordinates'));
    else if(n===62)add(text('Flyer of record').locator('..'));
    else if(n===37)add(frame.getByRole('heading',{name:/^Transmitters/}).locator('..'));
  }
  else if([45,58].includes(n))add(after?frame.locator('details').filter({hasText:'Import PR3 / post-flight data'}).first():frame.locator('.salvo-toolbar').first());
  else if(n===29)add(after?frame.getByRole('button',{name:'UNDO',exact:true}).locator('..'):stage('registered'));
  else if(n===66)add(after?frame.getByRole('button',{name:'RESET PRACTICE',exact:true}).locator('..'):frame.locator('.salvo-board').locator('..'));
  else if(n===10)add(frame.locator('details').filter({hasText:'Full Field at a Glance'}).first());
  else if(n===42)add(frame.locator('.sv-summary'));
  else if([8,9].includes(n))add(frame.locator('.salvo-board'));
  else if([2,3,4].includes(n))add(stage(n===2?(after?'ffsr_in':'ffsr_ready'):'registered'));
  else if([5,6,7,11,12,13,17,18].includes(n))add(stage(n===18?'on_deck':'on_pad'));
  else if([19,20].includes(n))add(stage('launched'));
  else if(n===24)add(stage(after?'ffsr_in':'ffsr_ready'));
  else if(n>=15&&n<=26)add(stage('ffsr_in'));
  else if([27,28].includes(n))add(stage('ffsr_complete'));
  else if([33,34,36].includes(n))add(stage('launched'));
  else if(n===35)add(stage('launched'));
  else if([38,43].includes(n))add(stage('recovered'));
  else if(n>=19&&n<=43)add(stage('launched'));
  const rectangles=[];
  for(const target of targets){
    if(!await target.count())continue;
    const rect=await target.first().evaluate(el=>{const r=el.getBoundingClientRect();let left=Math.max(0,r.left),top=Math.max(0,r.top),right=Math.min(innerWidth,r.right),bottom=Math.min(innerHeight,r.bottom);for(let p=el.parentElement;p;p=p.parentElement){const c=getComputedStyle(p);if(/auto|scroll|hidden|clip/.test(c.overflow+c.overflowX+c.overflowY)){const a=p.getBoundingClientRect();left=Math.max(left,a.left);top=Math.max(top,a.top);right=Math.min(right,a.right);bottom=Math.min(bottom,a.bottom);}}return{x:left,y:top,w:right-left,h:bottom-top};});
    if(rect.w>12&&rect.h>12)rectangles.push(rect);
  }
  // Explicit fallback: relevant panel context, not a fabricated control.
  if(!rectangles.length)rectangles.push({x:22,y:20,w:1394,h:Math.min(n===67?100:900,938)});
  return rectangles;
}
