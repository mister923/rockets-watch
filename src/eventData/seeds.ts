/**
 * Default seed content for a fresh IREC event — the fee schedule, the checkpoint
 * schedule, and the launch-day ops pipeline. Prepopulated for IREC 2026; an admin
 * can edit these per event. Fee amounts + deadlines match the published 2026 IREC
 * schedule (Entry $400, Rocket $700→$1,000 late, Rocketeer $100→$150/member).
 */
import { nowISO } from './EventStore';
import { IREC2026_CATEGORIES } from '../scoring/irec2026';
import type { Checkpoint, FieldDef } from './checkpointTypes';
import type { OpsPipeline } from './opsTypes';
import type { Fee } from './types';

export function standardFees(eventId: string): Fee[] {
  const now = nowISO();
  const mk = (key: string, label: string, amount: number, refundable: boolean, extra: Partial<Fee> = {}): Fee => ({
    id: `${eventId}-fee-${key}`,
    eventId,
    key,
    label,
    amount,
    currency: 'USD',
    refundable,
    createdAt: now,
    updatedAt: now,
    ...extra,
  });
  // Real IREC 2026 fee schedule (esrarocket.org). Entry is non-refundable and due
  // in December; Rocket + Rocketeer are due Apr 10 5pm CT and escalate if late.
  const rocketDeadline = '2026-04-10T17:00:00-05:00';
  return [
    mk('application', 'Entry / Application Fee', 400, false, {
      dueDate: '2025-12-06T23:59:00-06:00',
      note: 'Facility, equipment and setup costs. Non-refundable; pay soon after acceptance.',
    }),
    mk('project', 'Rocket Project Fee', 700, true, {
      dueDate: rocketDeadline,
      lateAmount: 1000,
      refundDeadline: rocketDeadline,
      note: 'Per-rocket-team costs. Rises to $1,000 after Apr 10 5pm CT; refundable until then.',
    }),
    mk('rocketeer', 'Rocketeer Fee', 100, true, {
      perMember: true,
      dueDate: rocketDeadline,
      lateAmount: 150,
      refundDeadline: rocketDeadline,
      note: 'Per team member (T-shirts, badges, on-site logistics). Rises to $150/member after Apr 10.',
    }),
  ];
}

const CATEGORY_OPTIONS = IREC2026_CATEGORIES.map((c) => c.id);

const f = (def: FieldDef): FieldDef => def;

export function standardCheckpoints(eventId: string): Checkpoint[] {
  const now = nowISO();
  const rubricId = `${eventId}-irec2026-technicalReport`;
  const mk = (
    key: string,
    order: number,
    name: string,
    submissionType: Checkpoint['submissionType'],
    fields: FieldDef[],
    extra: Partial<Checkpoint> = {},
  ): Checkpoint => ({
    id: `${eventId}-cp-${key}`,
    eventId,
    order,
    key,
    name,
    submissionType,
    fields,
    reviewerRoles: submissionType === 'rubric' ? ['judge'] : ['safetyReviewer', 'registration'],
    latePenalty: 'dq',
    namingPenalty: 5,
    active: true,
    createdAt: now,
    updatedAt: now,
    ...extra,
  });

  const rocketSpecFields: FieldDef[] = [
    f({ key: 'airframeDiameterMm', label: 'Airframe diameter', type: 'number', unit: 'mm', mapsTo: { entity: 'rocket', field: 'airframeDiameterMm' }, prefillFrom: { source: 'ork', path: 'airframeDiameterMm' } }),
    f({ key: 'liftoffWeightKg', label: 'Liftoff weight', type: 'number', unit: 'kg', mapsTo: { entity: 'rocket', field: 'liftoffWeightKg' }, prefillFrom: { source: 'ork', path: 'liftoffWeightKg' } }),
    f({ key: 'propulsionType', label: 'Propulsion type', type: 'select', options: ['solid', 'hybrid', 'liquid'], mapsTo: { entity: 'rocket', field: 'propulsionType' } }),
    f({ key: 'cotsOrSrad', label: 'COTS or SRAD', type: 'select', options: ['COTS', 'SRAD'], mapsTo: { entity: 'rocket', field: 'cotsOrSrad' } }),
    f({ key: 'motorDesignation', label: 'Motor designation', type: 'text', mapsTo: { entity: 'rocket', field: 'motorDesignation' } }),
    f({ key: 'totalImpulseNs', label: 'Total impulse', type: 'number', unit: 'N·s', mapsTo: { entity: 'rocket', field: 'totalImpulseNs' }, prefillFrom: { source: 'ork', path: 'totalImpulseNs' } }),
    f({ key: 'staticStabilityPct', label: 'Static stability', type: 'number', unit: 'cal', mapsTo: { entity: 'rocket', field: 'staticStabilityPct' } }),
  ];

  // Deadlines follow the IREC Integrated Master Schedule cadence (editable per event).
  return [
    mk('entry', 1, 'Entry Form', 'passfail', [
      f({ key: 'teamName', label: 'Team name', type: 'text', required: true, mapsTo: { entity: 'team', field: 'teamName' } }),
      f({ key: 'universityName', label: 'University', type: 'text', required: true, mapsTo: { entity: 'team', field: 'universityName' } }),
      f({ key: 'category', label: 'Category', type: 'select', required: true, options: CATEGORY_OPTIONS, mapsTo: { entity: 'team', field: 'category' } }),
      f({ key: 'contactEmail', label: 'Team captain email', type: 'email', required: true }),
    ], { reviewerRoles: ['registration'], deadline: '2025-11-15T23:59:00-06:00' }),
    mk('pr1', 2, 'Progress Report 1', 'passfail', rocketSpecFields, { points: 15, requiresOrk: true, deadline: '2026-01-15T23:59:00-06:00', description: 'First interim design + rocket-spec submission.' }),
    mk('pr2', 3, 'Progress Report 2', 'passfail', rocketSpecFields.map((x) => ({ ...x, prefillFrom: { source: 'priorCheckpoint', path: x.key } })), { points: 15, requiresOrk: true, deadline: '2026-03-01T23:59:00-06:00', description: 'Second interim update — recovery + avionics maturity.' }),
    mk('pr3', 4, 'Progress Report 3 · Video Flight Readiness Review', 'passfail', [
      f({ key: 'flightVideoUrl', label: 'Flight-readiness review video link', type: 'url', required: true }),
      f({ key: 'flyerOfRecordPresent', label: 'Flyer of Record present', type: 'boolean', required: true }),
      f({ key: 'mentorPresent', label: 'Mentor present', type: 'boolean', required: true }),
    ], { points: 15, requiresOrk: true, deadline: '2026-04-16T23:59:00-05:00', description: 'Video flight-readiness review: walkthrough video + Flyer of Record + Mentor confirmation.' }),
    mk('ptr', 5, 'Project Technical Report', 'rubric', [
      f({ key: 'reportFile', label: 'Technical report (PDF)', type: 'file', required: true, namingConvention: '{teamNumber}_{university}_Technical Report' }),
    ], { rubricId, deadline: '2026-05-08T23:59:00-05:00', description: 'AIAA-style PDF overviewing the project for the judging panel.' }),
    // Administrative / compliance documents (§2.6.6, §3.0) — reuse the framework.
    mk('school-letter', 6, 'School Participation Letter', 'document', [
      f({ key: 'schoolLetter', label: 'School Participation Letter (PDF)', type: 'file', required: true }),
    ], { reviewerRoles: ['registration'], latePenalty: undefined, deadline: '2026-05-01T23:59:00-05:00' }),
    mk('insurance', 7, 'Insurance Certificate', 'document', [
      f({ key: 'insurance', label: 'Certificate of insurance (PDF)', type: 'file', required: true }),
    ], { reviewerRoles: ['registration'], latePenalty: undefined, deadline: '2026-05-01T23:59:00-05:00' }),
    mk('itar', 8, 'ITAR Attestation', 'document', [
      f({ key: 'usPersons', label: 'US-persons ITAR attestation acknowledged', type: 'boolean', required: true }),
      f({ key: 'itarNotes', label: 'Notes', type: 'textarea' }),
    ], { reviewerRoles: ['registration'], latePenalty: undefined, deadline: '2026-05-01T23:59:00-05:00' }),
  ];
}

export function standardOpsPipeline(eventId: string): OpsPipeline {
  const now = nowISO();
  return {
    id: `${eventId}-ops-default`,
    eventId,
    name: 'IREC Launch Operations',
    createdAt: now,
    updatedAt: now,
    steps: [
      { key: 'check_in', label: 'Initial Check-in', kind: 'gate', advanceRole: 'registration', stampKey: 'checkInAt' },
      { key: 'flight_safety', label: 'Flight Safety Review', kind: 'gate', advanceRole: 'safetyReviewer', stampKey: 'flightSafetyAt' },
      { key: 'final_safety', label: 'Final Flight Safety Review', kind: 'gate', advanceRole: 'safetyReviewer', stampKey: 'finalSafetyAt' },
      { key: 'queue', label: 'Queue', kind: 'queue', advanceRole: 'queueManager', stampKey: 'queuedAt' },
      { key: 'pad', label: 'Pad Assignment', kind: 'pad', advanceRole: 'padManager', stampKey: 'padAt' },
      { key: 'launch', label: 'Launch', kind: 'launch', advanceRole: 'launchOps', stampKey: 'launchAt' },
      { key: 'recovery', label: 'Post-Flight Recovery', kind: 'recovery', advanceRole: 'launchOps', stampKey: 'recoveryAt', timerMinutes: 180, terminal: true },
    ],
  };
}
