/**
 * Parameterized checkpoint / progress-report framework types.
 *
 * A Checkpoint's form is DATA (a list of FieldDef), so an admin can customize
 * what each checkpoint collects per event without code changes. Submissions
 * capture per-field values + files and are reviewed (pass/fail) or scored
 * (rubric) depending on the checkpoint's submissionType.
 */
import type { ISODate, PortalOrkUpload } from './types';

export type FieldType =
  | 'text'
  | 'textarea'
  | 'number'
  | 'select'
  | 'multiselect'
  | 'boolean'
  | 'date'
  | 'url'
  | 'email'
  | 'file'
  | 'image'
  | 'ork';

export interface FieldDef {
  key: string;
  label: string;
  type: FieldType;
  required?: boolean;
  options?: string[];
  unit?: string;
  help?: string;
  placeholder?: string;
  min?: number;
  max?: number;
  /** Pull an initial value from a prior checkpoint / the .ork extract / the team/rocket record. */
  prefillFrom?: { source: 'priorCheckpoint' | 'ork' | 'team' | 'rocket'; path: string };
  /** Map this value onto a Team/Rocket field when the submission is approved. */
  mapsTo?: { entity: 'team' | 'rocket'; field: string };
  /** Regex the value must match (inline validation). */
  pattern?: string;
  /** Expected file-naming convention (tokens {teamNumber} {checkpoint} {ext}); a miss = −5. */
  namingConvention?: string;
}

export type CheckpointType = 'passfail' | 'rubric' | 'document';

export interface Checkpoint {
  id: string;
  eventId: string;
  order: number;
  /** Stable key for prefill chaining: 'entry' | 'pr1' | 'pr2' | 'pr3' | 'ptr' | custom. */
  key: string;
  name: string;
  description?: string;
  deadline?: ISODate;
  submissionType: CheckpointType;
  fields: FieldDef[];
  /** Pass/fail points (IREC progress updates = 15). */
  points?: number;
  /** Rubric id for submissionType === 'rubric'. */
  rubricId?: string;
  /** Roles allowed to review/score submissions to this checkpoint. */
  reviewerRoles: string[];
  /** Late handling — IREC progress updates are 'dq'. */
  latePenalty?: 'dq' | number;
  /** Deduction for a naming-convention miss (IREC = 5). */
  namingPenalty?: number;
  requiresOrk?: boolean;
  active: boolean;
  createdAt: ISODate;
  updatedAt: ISODate;
}

export type CheckpointSubmissionStatus =
  | 'draft'
  | 'submitted'
  | 'under_review'
  | 'passed'
  | 'failed'
  | 'changes_requested'
  | 'scored';

export interface CheckpointFieldValue {
  key: string;
  value?: string | number | boolean | string[];
  fileKey?: string;
  fileUrl?: string;
  fileName?: string;
  mediaId?: string;
}

export interface CheckpointPenalty {
  code: 'late' | 'naming' | 'incomplete';
  points: number | 'dq';
  note?: string;
}

export interface CheckpointSubmission {
  id: string;
  eventId: string;
  checkpointId: string;
  /** Denormalized for prefill chaining + graphics. */
  checkpointKey: string;
  teamId: string;
  status: CheckpointSubmissionStatus;
  values: CheckpointFieldValue[];
  ork?: PortalOrkUpload;
  submittedAt?: ISODate;
  deadline?: ISODate;
  onTime?: boolean;
  namingOk?: boolean;
  penalties?: CheckpointPenalty[];
  reviewedBy?: string;
  reviewedAt?: ISODate;
  reviewNote?: string;
  scoreSheetId?: string;
  scoreValue?: number;
  createdAt: ISODate;
  updatedAt: ISODate;
}
