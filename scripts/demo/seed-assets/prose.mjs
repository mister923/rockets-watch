/**
 * Deterministic text pools for the full demo seed (scripts/seed-demo-full.mjs):
 * member names/roles, judge feedback sentences, private notes. Pure data +
 * pure pick helpers — every random draw comes from the caller's seeded PRNG.
 */

export const FIRST_NAMES = [
  'Maya', 'Leo', 'Priya', 'Owen', 'Sofia', 'Ethan', 'Amara', 'Lucas', 'Ines', 'Noah',
  'Zoe', 'Mateo', 'Hana', 'Caleb', 'Nadia', 'Ryan', 'Elena', 'Jonas', 'Aisha', 'Derek',
  'Camille', 'Victor', 'Lena', 'Marcus', 'Talia', 'Felix', 'Rosa', 'Ian', 'Keiko', 'Sam',
  'Freya', 'Diego', 'Nora', 'Tariq', 'Isla', 'Brendan', 'Yara', 'Cole', 'Anya', 'Malik',
];

export const LAST_NAMES = [
  'Ellison', 'Park', 'Ramirez', 'Chen', 'Okafor', 'Novak', 'Fischer', 'Delgado', 'Haas', 'Iwata',
  'Brooks', 'Silva', 'Kowalski', 'Ahmed', 'Lindqvist', 'Moreau', 'Osei', 'Petrov', 'Quintana', 'Reyes',
  'Sato', 'Thompson', 'Ueda', 'Varga', 'Whitfield', 'Xu', 'Young', 'Zhang', 'Berg', 'Costa',
  'Dvorak', 'Eriksen', 'Farrell', 'Grant', 'Hopkins', 'Ito', 'Jensen', 'Klein', 'Lopez', 'Meyer',
];

export const MEMBER_ROLES = [
  'Captain', 'Avionics Lead', 'Recovery Lead', 'Propulsion Lead', 'Safety Officer',
  'Media Lead', 'Structures Lead', 'Payload Lead', 'Simulations Lead', 'Integration Lead',
];

/** Hero-team roster (AeroBears, team 31) — fixed so the demo script can rely on names. */
export const HERO_MEMBERS = [
  { name: 'Maya Ellison', role: 'Captain', email: 'aerobears.captain@demo.rockets.watch', inviteStatus: 'accepted' },
  { name: 'Leo Park', role: 'Avionics Lead', email: 'leo.park@demo.rockets.watch', inviteStatus: 'accepted' },
  { name: 'Ines Delgado', role: 'Recovery Lead', email: 'ines.delgado@demo.rockets.watch', inviteStatus: 'accepted' },
  { name: 'Owen Haas', role: 'Propulsion Lead', email: 'owen.haas@demo.rockets.watch', inviteStatus: 'accepted' },
  { name: 'Priya Ramirez', role: 'Safety Officer', email: 'priya.ramirez@demo.rockets.watch', inviteStatus: 'accepted' },
  { name: 'Sam Iwata', role: 'Media Lead', email: 'sam.iwata@demo.rockets.watch', inviteStatus: 'invited' },
];

// ---------------------------------------------------------------------------
// Judge feedback — 2–3 sentences assembled from aspect pools, varied by tier
// (0 = outstanding … 3 = unsatisfactory). {team} / {rocket} are substituted.
// ---------------------------------------------------------------------------

const OPENERS = [
  [
    'An exceptionally well-organized report — the systems engineering narrative from requirements to verification is easy to follow.',
    'One of the strongest reports on the panel this cycle: clear structure, disciplined referencing, and honest treatment of test failures.',
    'Outstanding work — the design rationale for {rocket} reads like a professional flight readiness package.',
  ],
  [
    'A solid, readable report with a clear design story for {rocket}.',
    'Good technical depth overall; the report communicates the major design decisions well.',
    'Well done — the report covers the full vehicle lifecycle and the trade studies are convincing.',
  ],
  [
    'The report covers the essentials but several sections stay at a descriptive level rather than an analytical one.',
    'A serviceable report, though the organization makes the verification story hard to trace.',
    'The fundamentals are here, but the report would benefit from tighter editing and a clearer requirements flow-down.',
  ],
  [
    'The report is incomplete in several required areas and the analysis is difficult to verify from what is presented.',
    'Significant gaps remain — key subsystem analyses are asserted rather than demonstrated.',
    'The submission reads as a first draft; required sections are missing or unsupported.',
  ],
];

const MIDDLES = [
  [
    'The recovery deployment analysis, including the drogue shock-load derivation and packing tests, is exemplary.',
    'Monte Carlo dispersion of the apogee prediction with wind sensitivity was a highlight — very few teams quantify uncertainty this well.',
    'The SRAD avionics qualification campaign (thermal, vibration, and full-stack HIL) sets the standard for the category.',
    'Propulsion integration is thoroughly verified, with static-fire data traced directly against the OpenRocket motor model.',
  ],
  [
    'Fin flutter margins are computed correctly, though a sensitivity sweep across temperature would strengthen the claim.',
    'The recovery system section is strong; consider adding measured ejection-charge test data alongside the calculations.',
    'Structural margins on the airframe couplers are adequately shown; the load path diagram helped.',
    'The avionics redundancy scheme is sensible — dual deployment computers with independent power was well justified.',
  ],
  [
    'The stability analysis stops at a single static margin number; show CP travel across the burn and wind cases.',
    'Recovery calculations reference vendor tables without showing the team’s own descent-rate math.',
    'The verification and validation matrix lists tests but rarely states pass/fail criteria or results.',
    'Sensitivity analysis is missing — apogee is quoted to four digits without any uncertainty bounds.',
  ],
  [
    'There is no verification evidence for the recovery energetics, which is a safety-critical omission.',
    'The propulsion section does not reconcile the declared total impulse with the flight simulation.',
    'Figures are unreadable at print scale and several are unreferenced in the text.',
    'Assumptions are not stated for any of the load cases, so the structural margins cannot be checked.',
  ],
];

const CLOSERS = [
  [
    'A pleasure to review — {team} should be proud of this package.',
    'Keep this documentation discipline through launch week; it will pay off at the flight line.',
    'This report would serve well as an exemplar for future teams.',
  ],
  [
    'With one more editing pass on the charts this would score in the top band.',
    'Looking forward to seeing {rocket} on the rail.',
    'A few tightened sections would lift this into the outstanding range next year.',
  ],
  [
    'Address the noted gaps before the podium session — the underlying engineering appears sound.',
    'The team clearly understands the vehicle; the report just needs to show that work.',
    'Recommend a structured internal review pass before the next submission cycle.',
  ],
  [
    'Please engage your faculty advisor on report standards before flight week.',
    'As submitted, the report does not demonstrate readiness — use the on-site reviews to close the gaps.',
    'Substantial rework is needed; start from the required template and build the evidence chain section by section.',
  ],
];

const PRIVATE_NOTES = [
  'Consistent with my other reviews in this category; no concerns.',
  'Scores may read slightly generous — the underlying test data supported it.',
  'Flag for the panel: verify the declared impulse against the safety review paperwork.',
  'Second reviewer should sanity-check the recovery energetics section.',
  'Strong candidate for a technical-excellence mention if D&I holds up.',
  'Some sections look templated from a prior year; content still checks out.',
  'Team was responsive to the pre-review clarification request.',
  'Would not object to a manager override on Style if the panel disagrees.',
];

const pickWith = (rng, arr) => arr[Math.floor(rng() * arr.length)];

/** 2–3 sentence team-facing feedback for a tier (0 best … 3 worst). */
export function feedbackFor(rng, tier, team, rocket) {
  const t = Math.max(0, Math.min(3, tier));
  const parts = [pickWith(rng, OPENERS[t]), pickWith(rng, MIDDLES[t])];
  if (rng() < 0.7) parts.push(pickWith(rng, CLOSERS[t]));
  return parts
    .join(' ')
    .replaceAll('{team}', team)
    .replaceAll('{rocket}', rocket || 'the vehicle');
}

export function privateNoteFor(rng) {
  return pickWith(rng, PRIVATE_NOTES);
}

/** Deterministic member roster for a team (first entry is the captain). */
export function membersFor(rng, count) {
  const used = new Set();
  const members = [];
  for (let i = 0; i < count; i++) {
    let name = '';
    for (let tries = 0; tries < 20; tries++) {
      name = `${pickWith(rng, FIRST_NAMES)} ${pickWith(rng, LAST_NAMES)}`;
      if (!used.has(name)) break;
    }
    used.add(name);
    members.push({
      name,
      role: i === 0 ? 'Captain' : MEMBER_ROLES[1 + Math.floor(rng() * (MEMBER_ROLES.length - 1))],
      inviteStatus: rng() < 0.85 ? 'accepted' : 'invited',
    });
  }
  return members;
}
