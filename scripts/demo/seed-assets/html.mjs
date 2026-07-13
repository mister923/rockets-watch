/**
 * Inline-HTML templates rendered by playwright (Chrome) into the demo's
 * placeholder media (1200×800 PNG cards) and PDF documents (technical reports,
 * school letters, insurance certificates). Fully deterministic — no randomness,
 * no external assets; everything derives from the team record passed in.
 */

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const initials = (name) =>
  String(name || '?')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join('');

const BASE_CSS = `
  * { margin: 0; padding: 0; box-sizing: border-box; }
  html, body { width: 1200px; height: 800px; font-family: 'Segoe UI', 'DejaVu Sans', Arial, sans-serif; }
`;

/** 1200×800 team-photo placeholder — dark gradient card, big initials, brand colors. */
export function teamPhotoHtml(team) {
  const p = team.primaryColor || '#2979ff';
  const a = team.accentColor || '#00e5ff';
  return `<!doctype html><html><head><style>${BASE_CSS}
  .card { width: 1200px; height: 800px; position: relative; overflow: hidden;
    background: linear-gradient(135deg, #0b0f1d 0%, #131a30 55%, ${p}33 100%); color: #fff;
    display: flex; flex-direction: column; justify-content: center; align-items: center; }
  .glow { position: absolute; width: 900px; height: 900px; border-radius: 50%;
    background: radial-gradient(circle, ${p}55 0%, transparent 65%); top: -350px; right: -250px; }
  .glow2 { position: absolute; width: 700px; height: 700px; border-radius: 50%;
    background: radial-gradient(circle, ${a}2e 0%, transparent 60%); bottom: -300px; left: -200px; }
  .initials { font-size: 240px; font-weight: 800; letter-spacing: 6px; line-height: 1;
    background: linear-gradient(180deg, #fff 30%, ${p} 130%); -webkit-background-clip: text; color: transparent; }
  .name { font-size: 52px; font-weight: 700; margin-top: 22px; letter-spacing: 2px; text-transform: uppercase; }
  .sub { font-size: 26px; margin-top: 10px; color: #ffffffbb; letter-spacing: 4px; }
  .num { position: absolute; top: 38px; left: 48px; font-size: 30px; font-weight: 700; color: ${a};
    border: 2px solid ${a}88; border-radius: 12px; padding: 8px 18px; letter-spacing: 2px; }
  .tag { position: absolute; bottom: 34px; right: 48px; font-size: 20px; color: #ffffff66; letter-spacing: 3px; }
  .bar { position: absolute; bottom: 0; left: 0; right: 0; height: 12px;
    background: linear-gradient(90deg, ${p}, ${a}); }
  </style></head><body><div class="card">
    <div class="glow"></div><div class="glow2"></div>
    <div class="num">TEAM ${esc(team.teamNumber)}</div>
    <div class="initials">${esc(initials(team.teamName))}</div>
    <div class="name">${esc(team.teamName)}</div>
    <div class="sub">${esc(team.universityName || '')}</div>
    <div class="tag">IREC 2026 · TEAM PHOTO</div>
    <div class="bar"></div>
  </div></body></html>`;
}

/** 1200×800 rocket-photo placeholder — vertical rocket silhouette in brand colors. */
export function rocketPhotoHtml(team, rocketName) {
  const p = team.primaryColor || '#2979ff';
  const a = team.accentColor || '#00e5ff';
  return `<!doctype html><html><head><style>${BASE_CSS}
  .card { width: 1200px; height: 800px; position: relative; overflow: hidden; color: #fff;
    background: linear-gradient(180deg, #070b16 0%, #101731 60%, ${p}2a 100%);
    display: flex; justify-content: center; align-items: flex-end; }
  .pad { position: absolute; bottom: 90px; width: 520px; height: 6px; left: 340px;
    background: linear-gradient(90deg, transparent, ${a}66, transparent); }
  .rocket { position: relative; width: 76px; height: 620px; margin-bottom: 96px; }
  .nose { width: 0; height: 0; border-left: 38px solid transparent; border-right: 38px solid transparent;
    border-bottom: 130px solid ${a}; }
  .body { width: 76px; height: 400px; background: linear-gradient(90deg, #d8dee9 0%, #f5f7fb 45%, #9aa4b5 100%); }
  .band { width: 76px; height: 46px; background: ${p}; }
  .fin { position: absolute; bottom: 0; width: 0; height: 0; border-bottom: 120px solid ${p}; }
  .fin.l { left: -58px; border-left: 58px solid transparent; }
  .fin.r { right: -58px; border-right: 58px solid transparent; }
  .flame { position: absolute; left: 18px; bottom: -70px; width: 40px; height: 64px; border-radius: 50% 50% 50% 50% / 30% 30% 70% 70%;
    background: radial-gradient(ellipse at top, #fff 0%, ${a} 45%, transparent 78%); opacity: 0.85; }
  .title { position: absolute; top: 52px; left: 60px; }
  .title .r { font-size: 54px; font-weight: 800; letter-spacing: 2px; }
  .title .t { font-size: 24px; letter-spacing: 4px; color: #ffffffaa; margin-top: 10px; text-transform: uppercase; }
  .num { position: absolute; top: 52px; right: 60px; font-size: 28px; font-weight: 700; color: ${a};
    border: 2px solid ${a}88; border-radius: 12px; padding: 8px 18px; }
  .stars { position: absolute; inset: 0;
    background-image: radial-gradient(1.5px 1.5px at 160px 130px, #fff9, transparent),
      radial-gradient(1px 1px at 420px 90px, #fff7, transparent),
      radial-gradient(1.5px 1.5px at 890px 160px, #fff8, transparent),
      radial-gradient(1px 1px at 1050px 320px, #fff6, transparent),
      radial-gradient(1.5px 1.5px at 240px 380px, #fff5, transparent),
      radial-gradient(1px 1px at 700px 60px, #fff8, transparent); }
  .tag { position: absolute; bottom: 30px; right: 48px; font-size: 20px; color: #ffffff66; letter-spacing: 3px; }
  </style></head><body><div class="card">
    <div class="stars"></div>
    <div class="title"><div class="r">${esc(rocketName || 'ROCKET')}</div><div class="t">${esc(team.teamName)} · ${esc(team.universityName || '')}</div></div>
    <div class="num">#${esc(team.teamNumber)}</div>
    <div class="pad"></div>
    <div class="rocket">
      <div class="nose"></div><div class="body"></div><div class="band"></div>
      <div class="fin l"></div><div class="fin r"></div><div class="flame"></div>
    </div>
    <div class="tag">IREC 2026 · ROCKET PHOTO</div>
  </div></body></html>`;
}

// ---------------------------------------------------------------------------
// PDF documents
// ---------------------------------------------------------------------------

const PDF_CSS = (p, a) => `
  * { box-sizing: border-box; }
  body { font-family: Georgia, 'Times New Roman', serif; color: #1c2330; margin: 0; font-size: 12.5px; line-height: 1.55; }
  .page { page-break-after: always; padding: 64px 72px; min-height: 980px; position: relative; }
  .page:last-child { page-break-after: auto; }
  h1 { font-size: 30px; margin: 0 0 6px; color: ${p}; }
  h2 { font-size: 19px; margin: 26px 0 8px; color: ${p}; border-bottom: 2px solid ${a}; padding-bottom: 4px; }
  h3 { font-size: 14px; margin: 18px 0 6px; }
  p { margin: 0 0 10px; text-align: justify; }
  .cover { display: flex; flex-direction: column; justify-content: center; align-items: center; text-align: center;
    min-height: 980px; background: linear-gradient(180deg, #ffffff 0%, ${a}14 100%); }
  .cover .rule { width: 340px; height: 4px; background: linear-gradient(90deg, ${p}, ${a}); margin: 26px 0; }
  .cover h1 { font-size: 40px; }
  .cover .sub { font-size: 18px; color: #4a5468; margin-top: 4px; }
  .cover .meta { margin-top: 60px; font-size: 14px; color: #4a5468; line-height: 2; }
  .footer { position: absolute; bottom: 28px; left: 72px; right: 72px; display: flex; justify-content: space-between;
    font-size: 10px; color: #8891a2; border-top: 1px solid #d8dde6; padding-top: 6px; font-family: Arial, sans-serif; }
  table { border-collapse: collapse; width: 100%; margin: 12px 0; font-family: Arial, sans-serif; font-size: 11px; }
  th { background: ${p}; color: #fff; text-align: left; padding: 6px 9px; }
  td { border: 1px solid #cdd4df; padding: 5px 9px; }
  tr:nth-child(even) td { background: ${a}0d; }
  .toc td { border: none; border-bottom: 1px dotted #b8c0cd; font-family: Georgia, serif; font-size: 13px; }
  ul { margin: 0 0 10px 20px; }
`;

const LOREM = {
  overview: [
    'This report documents the design, analysis, manufacture, and test campaign of the launch vehicle developed for the 2026 Intercollegiate Rocket Engineering Competition. The vehicle is a single-stage sounding rocket sized against the category apogee target, with a modular avionics bay and a two-event parachute recovery system.',
    'The team followed a requirements-driven systems engineering process: mission-level requirements were flowed down to subsystem specifications, each of which is verified by analysis, inspection, or test as recorded in the verification matrix in Section 5.',
    'Key design drivers were recovery reliability, rail-exit velocity margin, and serviceability at the launch site. Trade studies against these drivers are summarized in each subsystem section.',
  ],
  propulsion: [
    'The propulsion system uses a commercially certified solid motor selected to place the simulated apogee within three percent of the category target under nominal atmospheric conditions. Motor retention is a threaded aft closure transferring thrust into a bulkhead bonded and bolted to the fin can.',
    'Static margin remains between 1.6 and 2.2 calibers across the burn, verified with OpenRocket and cross-checked with a RASAero II model. Rail exit velocity is predicted above 30 m/s for the 5.2 m launch rail with a 95th-percentile headwind.',
    'Thrust-curve sensitivity was assessed by perturbing total impulse ±3% and propellant mass ±2%; apogee dispersion remained inside the scoring band in all cases.',
  ],
  aerostructures: [
    'The airframe is filament-wound fiberglass with plywood centering rings and aluminum tip-to-tip reinforced fins. Fin flutter analysis using the Martin method shows a flutter margin greater than 1.5 at maximum dynamic pressure.',
    'Coupler joints carry shear through radial bolts and were proof-loaded to 1.5 times the maximum expected flight load. The payload bay accepts a 4 kg CubeSat-format payload per competition requirements.',
    'All bonded joints use aerospace epoxy with documented cure schedules; witness coupons from each bond session were pull-tested and logged.',
  ],
  recovery: [
    'Recovery is a standard dual-deploy architecture: a drogue at apogee followed by the main parachute at 450 m AGL. Two independent COTS altimeters on separate batteries and separate ejection charges provide full redundancy.',
    'Ground ejection tests were performed at flight packing density; charge sizing was verified with three consecutive successful separations. Descent rates are 27 m/s under drogue and 5.8 m/s under main, keeping kinetic energy at touchdown below the DTEG limits.',
    'Shock loads at main deployment were estimated with a spring-mass model and verified against load-cell data from the second full-stack ground test.',
  ],
  avionics: [
    'The avionics stack combines redundant commercial flight computers with an SRAD telemetry board downlinking GPS position and vehicle state at 915 MHz. The SRAD board underwent thermal soak, vibration, and full-stack hardware-in-the-loop testing.',
    'Arming is external via magnetic switches; all energetics are inhibited until the vehicle is vertical on the rail, per the range standard operating procedures.',
    'Battery capacity provides a 4-hour pad-hold margin at expected desert temperatures, verified by discharge test.',
  ],
  testing: [
    'The integrated test campaign comprised subsystem qualification followed by two full-stack integration rehearsals, including a complete pad-flow dress rehearsal with the flight checklists used in this report.',
    'Anomalies were tracked in a closed-loop log; all Category-1 findings were closed before the flight readiness review. Two representative findings and their corrective actions are summarized in Table 2.',
    'Mass properties were measured after final integration; measured CG fell within 8 mm of the simulated value.',
  ],
  conclusion: [
    'The vehicle meets all competition requirements with verified margins, and the team is confident in a nominal flight and recovery. The documentation trail from requirements to test evidence is maintained in the appendices.',
    'The team thanks the university machine shops, faculty advisors, and sponsors whose support made this project possible.',
  ],
};

const specTable = (rows) => `
  <table><tr><th>Parameter</th><th>Value</th><th>Verification</th></tr>
  ${rows.map(([k, v, m]) => `<tr><td>${esc(k)}</td><td>${esc(v)}</td><td>${esc(m)}</td></tr>`).join('')}</table>`;

const footer = (team, title) => `<div class="footer"><span>${esc(team)} — ${esc(title)}</span><span>IREC 2026 · Experimental Sounding Rocket Association</span></div>`;

/**
 * Multi-page branded technical report. `full=true` → 6 pages (hero team);
 * otherwise a 4-page variant. `spec` rows feed the vehicle summary table.
 */
export function techReportHtml(team, rocketName, spec, { full = false } = {}) {
  const p = team.primaryColor || '#24478f';
  const a = team.accentColor || '#4f7fd9';
  const title = `${rocketName} — Project Technical Report`;
  const para = (arr) => arr.map((t) => `<p>${t}</p>`).join('');
  const anomalyTable = `<h3>Table 2 — Representative anomaly log entries</h3>
    <table><tr><th>ID</th><th>Finding</th><th>Corrective action</th><th>Status</th></tr>
    <tr><td>AN-07</td><td>Drogue charge lead chafed on bulkhead pass-through</td><td>Added grommet + strain relief; re-tested ×3</td><td>Closed</td></tr>
    <tr><td>AN-11</td><td>Telemetry dropout above 2 km in rehearsal 1</td><td>Re-matched antenna; range test to 6 km</td><td>Closed</td></tr>
    <tr><td>AN-14</td><td>Rail button shear on transport fixture</td><td>Replaced with machined delrin buttons</td><td>Closed</td></tr></table>`;

  // Section list drives the TOC; body pages pack them to keep page counts tight
  // (full variant = cover + TOC + 4 body pages = 6 pages).
  const tocEntries = full
    ? [['1', 'System Overview', 3], ['2', 'Propulsion', 4], ['3', 'Aerostructures', 4], ['4', 'Recovery System', 5], ['5', 'Avionics & Telemetry', 5], ['6', 'Test Campaign & Verification', 6], ['7', 'Conclusion', 6]]
    : [['1', 'System Overview', 3], ['2', 'Propulsion', 4], ['3', 'Aerostructures', 4], ['4', 'Recovery System', 5], ['5', 'Test Campaign & Conclusion', 5]];

  const toc = `<h2>Contents</h2><table class="toc">${tocEntries
    .map(([n, t, pg]) => `<tr><td>${n}. ${esc(t)}</td><td style="text-align:right">${pg}</td></tr>`)
    .join('')}</table>
    <h2>Nomenclature</h2>
    <table class="toc">
      <tr><td>AGL — above ground level</td><td>CG — center of gravity</td></tr>
      <tr><td>CP — center of pressure</td><td>DTEG — Design, Test &amp; Evaluation Guide</td></tr>
      <tr><td>FRR — flight readiness review</td><td>SRAD — student researched and developed</td></tr>
    </table>`;

  const ft = footer(team.teamName, title);
  const bodyPages = full
    ? [
        `<div class="page"><h2>1. System Overview</h2>${para(LOREM.overview)}<h3>Table 1 — Vehicle summary</h3>${specTable(spec)}${ft}</div>`,
        `<div class="page"><h2>2. Propulsion</h2>${para(LOREM.propulsion)}<h2>3. Aerostructures</h2>${para(LOREM.aerostructures)}${ft}</div>`,
        `<div class="page"><h2>4. Recovery System</h2>${para(LOREM.recovery)}<h2>5. Avionics &amp; Telemetry</h2>${para(LOREM.avionics)}${ft}</div>`,
        `<div class="page"><h2>6. Test Campaign &amp; Verification</h2>${para(LOREM.testing)}${anomalyTable}<h2>7. Conclusion</h2>${para(LOREM.conclusion)}${ft}</div>`,
      ]
    : [
        `<div class="page"><h2>1. System Overview</h2>${para(LOREM.overview)}${specTable(spec)}${ft}</div>`,
        `<div class="page"><h2>2. Propulsion</h2>${para(LOREM.propulsion.slice(0, 2))}<h2>3. Aerostructures</h2>${para(LOREM.aerostructures.slice(0, 2))}${ft}</div>`,
        `<div class="page"><h2>4. Recovery System</h2>${para(LOREM.recovery.slice(0, 2))}<h2>5. Test Campaign &amp; Conclusion</h2>${para(LOREM.testing.slice(0, 2))}${para(LOREM.conclusion.slice(0, 1))}${ft}</div>`,
      ];

  return `<!doctype html><html><head><style>${PDF_CSS(p, a)}</style></head><body>
    <div class="page cover">
      <div style="font-family: Arial, sans-serif; letter-spacing: 5px; color:#66708a; font-size: 13px;">TEAM ${esc(team.teamNumber)} · IREC 2026</div>
      <div class="rule"></div>
      <h1>${esc(rocketName)}</h1>
      <div class="sub">Project Technical Report</div>
      <div class="rule"></div>
      <div class="meta">
        ${esc(team.teamName)}<br/>${esc(team.universityName || '')}<br/>
        ${esc(team.division || '')} · Submitted 2026-05-06<br/>
        Prepared for the Experimental Sounding Rocket Association
      </div>
    </div>
    <div class="page">${toc}${footer(team.teamName, title)}</div>
    ${bodyPages.join('\n')}
  </body></html>`;
}

/** Short generic (non-branded) technical report shared by several teams. */
export function genericReportHtml(variant) {
  const palettes = [
    ['#2d4a7a', '#6b8fc4'],
    ['#4a3a70', '#8d7bb8'],
    ['#2f5d50', '#6fa294'],
  ];
  const [p, a] = palettes[variant % palettes.length];
  const para = (arr) => arr.map((t) => `<p>${t}</p>`).join('');
  return `<!doctype html><html><head><style>${PDF_CSS(p, a)}</style></head><body>
    <div class="page cover">
      <div style="font-family: Arial, sans-serif; letter-spacing: 5px; color:#66708a; font-size: 13px;">IREC 2026 SUBMISSION</div>
      <div class="rule"></div>
      <h1>Project Technical Report</h1>
      <div class="sub">Intercollegiate Rocket Engineering Competition</div>
      <div class="rule"></div>
      <div class="meta">Submitted 2026-05-0${4 + (variant % 3)}<br/>Prepared for the Experimental Sounding Rocket Association</div>
    </div>
    <div class="page">
      <h2>1. System Overview</h2>${para(LOREM.overview)}
      <h2>2. Propulsion</h2>${para(LOREM.propulsion.slice(0, 2))}
      ${footer('IREC 2026 entrant', 'Project Technical Report')}
    </div>
    <div class="page">
      <h2>3. Recovery System</h2>${para(LOREM.recovery)}
      <h2>4. Conclusion</h2>${para(LOREM.conclusion)}
      ${footer('IREC 2026 entrant', 'Project Technical Report')}
    </div>
  </body></html>`;
}

/** One-page administrative letter (school participation / insurance certificate). */
export function adminLetterHtml(kind) {
  const isSchool = kind === 'school';
  const p = isSchool ? '#5a3d1e' : '#1e3d5a';
  const a = isSchool ? '#b98a4a' : '#4a86b9';
  const title = isSchool ? 'School Participation Letter' : 'Certificate of Insurance';
  const body = isSchool
    ? `<p>To the Experimental Sounding Rocket Association,</p>
       <p>This letter confirms that the student rocketry team named in the attached registration is a recognized
       student organization of this institution in good standing, and is authorized to represent the institution at the
       2026 Intercollegiate Rocket Engineering Competition. The institution acknowledges the competition's rules and
       requirements document and the associated design, test, and evaluation guide.</p>
       <p>The team operates under the supervision of a faculty advisor, and institutional travel and conduct policies
       apply to all participating students for the duration of the event.</p>
       <p style="margin-top:48px">Sincerely,</p>
       <p><strong>Office of the Dean of Engineering</strong><br/>Signed electronically · 2026-04-28</p>`
    : `<p>This certifies that a commercial general liability policy is in force for the named student rocketry team for
       participation in the 2026 Intercollegiate Rocket Engineering Competition, including launch operations at the
       designated launch range.</p>
       <table><tr><th>Coverage</th><th>Limit</th></tr>
       <tr><td>General liability — each occurrence</td><td>$1,000,000</td></tr>
       <tr><td>General aggregate</td><td>$2,000,000</td></tr>
       <tr><td>Policy period</td><td>2025-09-01 — 2026-08-31</td></tr></table>
       <p>The Experimental Sounding Rocket Association is named as an additional insured with respect to the activities
       of the named team at the event.</p>
       <p style="margin-top:48px"><strong>University Risk Management Office</strong><br/>Issued 2026-04-22</p>`;
  return `<!doctype html><html><head><style>${PDF_CSS(p, a)}</style></head><body>
    <div class="page">
      <h1>${title}</h1>
      <div style="width:220px;height:3px;background:linear-gradient(90deg,${p},${a});margin:10px 0 26px"></div>
      ${body}
      ${footer('IREC 2026', title)}
    </div>
  </body></html>`;
}
