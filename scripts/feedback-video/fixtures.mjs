/** Entirely synthetic data, identical inputs for both revisions. */
export function fixture(profile = 'registered') {
  const now = Date.now(); const at = (mins = 0) => new Date(now - mins * 60000).toISOString();
  const s = { eventId: 'irec-2026', version: 100, meta: { name: 'Feedback recording • synthetic rehearsal' }, range: { status: 'range_open', updatedAt: at() }, teams: [], rockets: [], pads: [], assignments: [], flights: [], media: [], submissions: [], audit: [], lowerThirds: { people: [], onAir: false, updatedAt: at() },
    opsPipelines: [{ id: 'ops-demo', eventId: 'irec-2026', name: 'Recording workflow', steps: [{ key: 'initial', label: 'Initial safety', kind: 'gate' }, { key: 'final_safety', label: 'Final flight safety', kind: 'gate', stampKey: 'finalSafetyAt' }, { key: 'queue', label: 'Queue', kind: 'queue' }, { key: 'pad', label: 'Pad', kind: 'pad' }, { key: 'launch', label: 'Launch', kind: 'launch' }, { key: 'recovery', label: 'Recovery', kind: 'recovery' }] }] };
  for (const [n, name, university, category] of [
    [603, 'Aurora Rocketry', 'Aurora Institute of Technology and Applied Sciences', '10k-cots'],
    [108, 'Delta Rocketry', 'Delta State University', '30k-srad-hybrid'],
    [208, 'Lakeside Rocketry', 'Lakeside Technical University', '30k-twostage'],
    [80, 'North Valley Rocketry', 'North Valley University', '10k-cots'],
  ]) {
    s.teams.push({ id: `t${n}`, teamNumber: String(n), teamName: name, universityName: university, category, city: 'Demo City', state: 'New Mexico', country: 'United States', division: 'DEMO', primaryColor: '#123c65', secondaryColor: '#d6a540', accentColor: '#ffffff', active: true, approvedForBroadcast: true, pronunciation: 'uh-ROAR-uh', flyerOfRecord: 'Alex Morgan (synthetic)', notes: [{ id: `note-${n}`, text: 'Recheck wind before arming. Confirm shear pins.', authorName: 'Demo RSO', authorRole: 'rso', at: at(9) }], createdAt: at(60), updatedAt: at(20) });
    s.rockets.push({ id: `r${n}`, teamId: `t${n}`, rocketName: `Aurora ${n}`, motorClass: 'M', motorDesignation: 'M1234', propulsionType: n === 108 ? 'Hybrid' : 'Solid', staging: n === 208 ? '2 stage' : '1 stage', expectedAltitudeFt: 29800, expectedAltitude: '29,800 ft (simulation)', recoverySystem: 'Dual deployment', deployedPayload: true, payloadDeployment: 'Apogee • separately recovered', activeControls: 'Airbrakes', sradChargeAltimeter: true, liveVideo: true, launchAnnouncement: 'A student-built rocket with a deployable science payload.', approvedForBroadcast: true, createdAt: at(60), updatedAt: at(20), radios: [{ id: `tx-r-${n}`, txNumber: '1', section: 'rocket', kind: 'cots_gps', gpsType: 'FW', assignedSlotId: 'fw-1', assignedMhz: 902.3, assignedAt: at(25) }, { id: `tx-b-${n}`, txNumber: '2', section: 'booster', kind: 'cots_gps', gpsType: 'FW', assignedSlotId: 'fw-2', assignedMhz: 903.3, assignedAt: at(25) }] });
  }
  for (const [label, group, bank] of [['A1','solid','A'],['A2','solid','A'],['B1','solid','B'],['MS1','multistage','MS'],['MS2','multistage','MS'],['HA1','hybrid','HA'],['HB1','hybrid','HB']]) s.pads.push({ id: `p${label}`, label, group, bank, padNumber: Number(label.match(/\d+/)[0]), status: 'open' });
  const assign = (n, stage, overrides = {}) => {
    const a = { id: `a${n}`, teamId: `t${n}`, rocketId: `r${n}`, status: stage, initialSafetyStatus: 'nominal', opsStepKey: stage === 'queued' ? 'queue' : 'final_safety', radioIssuedAt: at(35), radioSerial: undefined, createdAt: at(45), updatedAt: at(18), opsStamps: { finalSafetyAt: at(18) }, ...overrides };
    s.assignments.push(a); return a;
  };
  const keep = (numbers) => { s.teams = s.teams.filter((t) => numbers.includes(Number(t.teamNumber))); s.rockets = s.rockets.filter((r) => s.teams.some((t) => t.id === r.teamId)); };
  if (profile === 'review') { keep([603,80,208]); assign(603,'waiting',{ ffsrTable:'3', ffsrFailedAt:at(30), opsStamps:{finalSafetyAt:at(18),ffsrStartAt:at(8)} }); assign(80,'waiting'); assign(208,'waiting',{ffsrFailedAt:at(12),ffsrFailNote:'Replace damaged recovery harness',prepAreaAt:at(18)}); }
  if (profile === 'queue') { keep([603,80]); assign(603,'queued',{queuePosition:1}); assign(80,'queued',{queuePosition:2}); s.rockets[1].radios=[]; }
  if (profile === 'deck') { keep([603,80]); assign(603,'on_deck',{padId:'pA1'}); assign(80,'on_deck',{padId:'pA2'}); s.salvoPlan={number:2,builtAt:at(2)}; }
  if (profile === 'pad') { keep([603]); assign(603,'ready',{padId:'pA1',opsStepKey:'pad',lockConfirmedAt:at(2),flightCardAltitudeFt:29500}); Object.assign(s.pads[0],{status:'ready',currentTeamId:'t603',currentRocketId:'r603',currentAssignmentId:'a603'}); }
  if (['waiting','out','recovered','complete','sorting'].includes(profile)) {
    keep(profile === 'sorting' ? [603,80,208] : [603]);
    for (const t of s.teams) {
      const n=Number(t.teamNumber); assign(n,'launched',{opsStepKey:'recovery'});
      const all = profile === 'recovered' || profile === 'complete';
      const f={id:`f${n}`,teamId:t.id,rocketId:`r${n}`,status:profile === 'complete' ? 'complete' : all ? 'recovered' : 'launched',recoveryStatus:all?'recovered':'pending',launchTime:at(18),createdAt:at(18),updatedAt:at(1),sectionsDispatched: profile==='out'?{rocket:at(7),booster:at(5)}:{},recoveryDispatchedAt:profile==='out'?at(7):undefined,sectionsRecovered:all?{rocket:at(3),booster:at(3),payload:at(3)}:{},sectionsPostFlight:profile==='complete'?{rocket:at(1)}:undefined,sectionRadios:profile==='sorting'?{rocket:{channel:n===603?7:n===80?5:undefined,issuedAt:at(20)}}:{},flightCardAltitudeFt:29500};
      s.flights.push(f);
    }
  }
  return s;
}
