/**
 * Field-voice operator roles. The role scopes what an operator's voice clips
 * can change — enforced server-side in the pipeline (voicePipeline). This is the
 * client catalog used by the field app's role picker and the review queue.
 */

export type VoiceRole = 'solids' | 'hybrids' | 'twostage' | 'queue' | 'lco' | 'livestream' | 'interview';

export interface VoiceRoleInfo {
  id: VoiceRole;
  label: string;
  /** One-line description of what the role controls. */
  blurb: string;
  /** Example things this operator can say. */
  examples: string[];
}

export const VOICE_ROLE_LIST: VoiceRoleInfo[] = [
  {
    id: 'solids',
    label: 'Solids Pad Bank Manager',
    blurb: 'Manages the solid-motor pads (Banks A–D). Updates default to those pads.',
    examples: ['team 142 to bank A pad 3', 'team 142 launched'],
  },
  {
    id: 'hybrids',
    label: 'Hybrids Manager',
    blurb: 'Manages the hybrid pads (HA1–HB4).',
    examples: ['team 88 hybrid A 1', 'team 88 launched'],
  },
  {
    id: 'twostage',
    label: '2-Stage Manager',
    blurb: 'Manages the multi-stage pads (MS1–MS3).',
    examples: ['team 12 multistage 2', 'team 12 recovered'],
  },
  {
    id: 'queue',
    label: 'Queue Manager',
    blurb: 'Owns the launch lineup — moves teams into the queue and on deck.',
    examples: ['team 7 in queue', 'team 7 on deck'],
  },
  {
    id: 'lco',
    label: 'LCO',
    blurb: 'Launch Control — drives the active team about to launch. You can omit the team number.',
    examples: ['launched', 'recovered', 'team 142 launched'],
  },
  {
    id: 'livestream',
    label: 'Livestream',
    blurb: 'Unrestricted — can update any pad, the queue, and the active team.',
    examples: ['team 142 to bank A pad 3', 'team 7 on deck', 'launched'],
  },
  {
    id: 'interview',
    label: 'Interview Manager',
    blurb: 'Names the people on camera. Say a name and spell it out; place them left, center, or right.',
    examples: [
      'left Matt Ryan, M A T T R Y A N',
      'center Bob Jones, ESRA president',
      'clear right',
    ],
  },
];

export const VOICE_ROLE_LABEL: Record<VoiceRole, string> = Object.fromEntries(
  VOICE_ROLE_LIST.map((r) => [r.id, r.label]),
) as Record<VoiceRole, string>;

export function isVoiceRole(s: string | null | undefined): s is VoiceRole {
  return !!s && VOICE_ROLE_LIST.some((r) => r.id === s);
}
