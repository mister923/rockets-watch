export function profileFor(n) {
  if ([5,6,7,17,18].includes(n)) return 'deck';
  if ([11,12,13,14,48,49,50,51,52,53,54].includes(n)) return 'pad';
  if ([15,16,22,23,24,25,26].includes(n)) return 'review';
  if ([27,28].includes(n)) return 'queue';
  if ([33,34,35,36,37,42].includes(n)) return 'out';
  if ([38,43].includes(n)) return 'recovered';
  if ([32,39].includes(n)) return 'sorting';
  if ([19,20,21,30,31,40,41,44,45,46,47,55,56,57,58,59,62,66,67].includes(n)) return 'waiting';
  return 'registered';
}
const stageFor = (n) => [5,6,7,12,17,18].includes(n)?'on_deck':[11,13,49].includes(n)?'on_pad':[15,16,22,23,24,25,26].includes(n)?'ffsr_in':[27,28].includes(n)?'ffsr_complete':[38,43].includes(n)?'recovered':n>=19&&n<=43?'launched':'registered';
export const modalItems = [14,21,44,46,47,48,49,50,51,52,53,54,55,56,57,59,62];
export async function prepare(frame, scene, mode, ui) {
  const n=scene.n;
  if ([1,60,61,63,64,65,67].includes(n)) return;
  await frame.locator('.salvo-board').waitFor();
  if (modalItems.includes(n)) {
    await ui.openDetail();
    if (mode==='after') {
      const section = [21,55,56,57].includes(n)?'Flight results':[48,49,50,51,54].includes(n)?'Launch information':n===53?'Ops notes':'General information';
      if (section!=='Ops notes') await ui.reveal(frame.getByRole('heading',{name:new RegExp(section)}).first());
    }
  } else await ui.column(stageFor(n));
}

export async function act(frame, scene, mode, ui, env) {
  const n=scene.n; const after=mode==='after';
  const b=(name)=>frame.getByRole('button',{name,exact:true});
  const select=(label,value)=>ui.select(frame.getByLabel(label,{exact:true}),value);
  const card=(section)=>frame.locator('.sv-card').filter({has:frame.getByText(new RegExp(`· ${section}$`))}).first();
  if (n===2) {
    await select('Competition category — Aurora Rocketry','30k-twostage');
    await select('Initial flight safety check — Aurora Rocketry','nominal');
    await ui.click(frame.locator('[data-team-id="t603"]').getByRole('button',{name:'REPORT',exact:true}));
    await ui.column(after?'ffsr_in':'ffsr_ready');
    await ui.step(after?'Category correction sends this team into two-stage prep.':'The corrected category still follows stale solid metadata into FFSR waiting.');
  } else if (n===4 && after) await select('Filter category','30k-twostage');
  else if ([5,6,7].includes(n)) {
    if (after) {
      await ui.click(n===5?b('REQUEST PAD ACCEPTANCE'):b('REQUEST THIS TEAM → PAD').first());
      await ui.step('1 / 2 · Pad acceptance requested'); await ui.pause(800);
      await ui.click(frame.getByRole('button',{name:/^ACCEPT → PADS/}));
      await ui.column('on_pad'); await ui.step(n===5?'2 / 2 · Both teams transferred':'2 / 2 · Only the requested team transferred');
    } else {
      const accept=frame.getByRole('button',{name:/ACCEPT SALVO/});
      if (await accept.count()) await ui.click(accept);
      await ui.step('Older acceptance / verification / send controls remain separate.');
    }
  } else if (n===8) {
    await frame.locator('.salvo-board').evaluate(el=>el.scrollBy({left:850,behavior:'smooth'})); await ui.pause(1100);
    await frame.locator('.salvo-board').evaluate(el=>el.scrollBy({left:-850,behavior:'smooth'}));
  } else if (n===10) { const d=frame.locator('details').filter({hasText:'Full Field at a Glance'}).locator('summary'); await ui.click(d); await ui.pause(900); await ui.click(d); }
  else if (n===18 && after) { await ui.click(b('R · radio out').first()); await ui.step('Radio returned • team remains on deck'); await ui.pause(700); await ui.click(b('NR · no radio').first()); await ui.step('Radio reissued • same team position'); }
  else if ([19,20,30].includes(n) && after) {
    await select('Rocket recovery radio','5');
    if(n===19) await select('Booster recovery radio','7');
    if(n===20) {await select('Rocket recovery radio',''); await ui.pause(650); await select('Rocket recovery radio','6');}
    await ui.step('Explicit per-section channel • NR is a real no-radio state');
  } else if(n===21 && after) {await ui.fill(frame.getByLabel('rocket recovery radio serial number (optional)',{exact:true}),'REC-603'); await ui.step('Optional serial saved on the rocket recovery section');}
  else if(n===24) {
    const c=frame.locator('[data-team-id="t80"]').first(); await ui.reveal(c);
    await ui.step('Wait time, school name, start control and radio status');
  } else if(n===25) { await ui.reveal(frame.getByText('Replace damaged recovery harness',{exact:false}).first()); }
  else if(n===29) { await select('Competition category — Aurora Rocketry','30k-twostage'); if(after){await ui.click(b('UNDO'));await ui.pause(650);await ui.click(b('REDO'));} await ui.step(after?'Category change → Undo → Redo':'No board history controls in this revision'); }
  else if([33,34,36].includes(n)) {
    await ui.click(!after&&n===33?b('GIVE UP FOR NOW'):b('BACK EMPTY').first());
    await ui.column(!after&&n===33?'recovered':'launched');
    await ui.step(after?'Rocket returns to Waiting; booster remains out.':n===33?'Not recovered is displayed under Recovered.':'Rocket remains out despite Back Empty.');
  } else if(n===37) {
    await ui.click(b('RECOVERED').first()); await ui.pause(750); await ui.openDetail();
    await ui.reveal(frame.getByRole('heading',{name:/^Transmitters/}));
    await ui.step(after?'Rocket transmitter: surrendered. Booster transmitter: still assigned.':'Rocket transmitter remains assigned until manual surrender.');
  } else if(n===39 && after) {await ui.select(frame.getByLabel('Rocket recovery radio',{exact:true}).first(),''); await ui.step('NR sections follow the remaining active-channel cards');}
  else if(n===41) { await ui.click(frame.getByRole('button',{name:after?'DISPATCH':'DISPATCH ROCKET',exact:true}).first()); await ui.step(after?'Only rocket dispatched; booster and payload still waiting.':'The older nested recovery model shares a flight-level dispatch fallback.'); }
  else if(n===42) {await ui.click(b('RECOVERED').first()); await ui.step(after?'Main rocket now counts as Recovered; auxiliary work remains.':'Main-rocket recovery alone does not complete flight-level recovery.');}
  else if(n===43 && after) {await ui.click(b('POST-FLIGHT ✓').last()); await ui.step('Only the selected auxiliary section disappears');}
  else if([45,58].includes(n) && after) {
    const d=frame.locator('details').filter({hasText:'Import PR3 / post-flight data'}).first(); await ui.click(d.locator('summary'));
    const date=env.state.flights[0]?.createdAt.slice(0,10);
    const csv=n===45?'teamNumber,activeControls,deployedPayload\n603,Airbrakes and roll control,yes\n':`team_id,tgt_alt,pred_alt,actual_alt,recovery_cond,flt_date,remarks\n603,30000,29600,29200,Minor fin scuff,${date},Nominal deployment\n`;
    await frame.getByLabel('Import PR3 or post-flight file').setInputFiles({name:n===45?'synthetic-pr3.csv':'synthetic-postflight.csv',mimeType:'text/csv',buffer:Buffer.from(csv)});
    await ui.click(frame.getByText('Review exact field changes',{exact:true})); await ui.pause(1800);
    await ui.click(b('APPLY REVIEWED IMPORT')); await ui.step('Reviewed synthetic patch applied only to the isolated recording fixture');
  } else if(n===47 && after) {await ui.reveal(frame.getByLabel('Active controls',{exact:true}));}
  else if(n===48 && after) await ui.fill(frame.getByLabel('Flight-card declared altitude (ft)',{exact:true}),'29500');
  else if(n===50 && after) await ui.select(frame.getByLabel('Live video connection · media desk'),'connected');
  else if(n===52 && after) await ui.fill(frame.getByLabel('Brief launch announcement',{exact:true}),'Student-built rocket with deployable science payload and airbrakes.');
  else if(n===53) { await ui.fill(frame.locator('.sv-note-input'),'Demo handoff: wind rechecked; confirm before arming.'); await ui.click(frame.getByRole('button',{name:/Add RSO note/})); }
  else if(n===54 && after) {await env.mediaUpdate();await ui.step('Media desk changed video status; viewer panel refreshed from durable mock API');}
  else if(n===55 && after) await ui.fill(frame.getByLabel('Flight result / observations',{exact:true}),'Nominal flight. Both deployments observed.');
  else if(n===56 && after) {await ui.fill(frame.getByLabel('Actual altitude (ft) · post-flight',{exact:true}),'29200');await ui.fill(frame.getByLabel('Damage summary · post-flight',{exact:true}),'Minor fin scuff; airframe intact.');}
  else if(n===57 && after) await ui.fill(frame.getByLabel('Rocket GPS coordinates',{exact:true}),'30.1200, -103.4500');
  else if(n===59) {await frame.locator('.sv-modal-body').evaluate(el=>el.scrollBy({top:550,behavior:'smooth'})); await ui.pause(900); await frame.locator('.sv-modal-body').evaluate(el=>el.scrollBy({top:-300,behavior:'smooth'}));}
  else if(n===60 && after) {await ui.reveal(frame.getByRole('heading',{name:'Cross-role rehearsal',exact:true}));}
  else if(n===61 && after) {await ui.reveal(frame.locator('nav'));await ui.step('Direct links: Launch Ops, frequency desk, sign-in and safe practice');}
  else if(n===62 && after) await ui.reveal(frame.getByText('Flyer of record',{exact:true}));
  else if(n===65 && after) await ui.click(frame.getByRole('link',{name:'sign in with their email'}));
  else if(n===66 && after) {await ui.click(b('OPEN PRACTICE COPY'));await frame.locator('.salvo-board').waitFor();await ui.click(b('RESET PRACTICE'));await ui.column('registered');await ui.step('Browser-local practice reset • no write to the shared recording event');}
}
