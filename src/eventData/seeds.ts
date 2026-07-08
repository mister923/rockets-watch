/**
 * Default seed content for a fresh IREC event — the fee schedule, the checkpoint
 * schedule, and the launch-day ops pipeline. Prepopulated for IREC 2026; an admin
 * can edit these per event. Fee amounts are placeholders (see DECISIONS.md).
 */
import { nowISO } from './EventStore';
import { IREC2026_CATEGORIES } from '../scoring/irec2026';
import type { Checkpoint, FieldDef } from './checkpointTypes';
import type { OpsPipeline } from './opsTypes';
import type { Fee } from './types';

export function standardFees(eventId: string): Fee[] {
  const now = nowISO();
  const mk = (key: string, label: string, amount: number, refundable: boolean): Fee => ({
    id: `${eventId}-fee-${key}`,
    eventId,
    key,
    label,
    amount,
    currency: 'USD',
    refundable,
    createdAt: now,
    updatedAt: now,
  });
  return [
    mk('application', 'Application Fee', 150, false),
    mk('project', 'Project Fee', 1000, true),
    mk('rocketeer', 'Rocketeer Fee', 75, true),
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

  return [
    mk('entry', 1, 'Entry Form', 'passfail', [
      f({ key: 'teamName', label: 'Team name', type: 'text', required: true, mapsTo: { entity: 'team', field: 'teamName' } }),
      f({ key: 'universityName', label: 'University', type: 'text', required: true, mapsTo: { entity: 'team', field: 'universityName' } }),
      f({ key: 'category', label: 'Category', type: 'select', required: true, options: CATEGORY_OPTIONS, mapsTo: { entity: 'team', field: 'category' } }),
      f({ key: 'contactEmail', label: 'Team captain email', type: 'email', required: true }),
    ], { reviewerRoles: ['registration'] }),
    mk('pr1', 2, 'Progress Report 1', 'passfail', rocketSpecFields, { points: 15, requiresOrk: true }),
    mk('pr2', 3, 'Progress Report 2', 'passfail', rocketSpecFields.map((x) => ({ ...x, prefillFrom: { source: 'priorCheckpoint', path: x.key } })), { points: 15, requiresOrk: true }),
    mk('pr3', 4, 'Progress Report 3', 'passfail', [
      f({ key: 'flightVideoUrl', label: 'Safety-review video link', type: 'url', required: true }),
      f({ key: 'flyerOfRecordPresent', label: 'Flyer of Record present', type: 'boolean', required: true }),
      f({ key: 'mentorPresent', label: 'Mentor present', type: 'boolean', required: true }),
    ], { points: 15, requiresOrk: true }),
    mk('ptr', 5, 'Project Technical Report', 'rubric', [
      f({ key: 'reportFile', label: 'Technical report (PDF)', type: 'file', required: true, namingConvention: '{teamNumber}_{university}_Technical Report' }),
    ], { rubricId }),
    // Administrative / compliance documents (§2.6.6, §3.0) — reuse the framework.
    mk('school-letter', 6, 'School Participation Letter', 'document', [
      f({ key: 'schoolLetter', label: 'School Participation Letter (PDF)', type: 'file', required: true }),
    ], { reviewerRoles: ['registration'], latePenalty: undefined }),
    mk('insurance', 7, 'Insurance Certificate', 'document', [
      f({ key: 'insurance', label: 'Certificate of insurance (PDF)', type: 'file', required: true }),
    ], { reviewerRoles: ['registration'], latePenalty: undefined }),
    mk('itar', 8, 'ITAR Attestation', 'document', [
      f({ key: 'usPersons', label: 'US-persons ITAR attestation acknowledged', type: 'boolean', required: true }),
      f({ key: 'itarNotes', label: 'Notes', type: 'textarea' }),
    ], { reviewerRoles: ['registration'], latePenalty: undefined }),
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
      { key: 'recovery', label: 'Post-Flight Recovery', kind: 'recovery', advanceRole: 'launchOps', stampKey: 'recoveryAt', timerMinutes: 45, terminal: true },
    ],
  };
}
