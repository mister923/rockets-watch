/**
 * voicePipeline.ts — Worker port of server/voicePipeline.mjs.
 *
 * The reusable, runtime-agnostic core: normalize → parse → validate → decide.
 * Kept in lock-step with the Node version. The Worker uses request.formData()
 * so the Node-only multipart parser is intentionally omitted here.
 */

export type VoiceDecision = 'auto_commit' | 'needs_review' | 'rejected';

export interface VoiceIntent {
  commandType: 'pad_assignment' | 'status_update' | 'unknown';
  teamNumber: number | null;
  padLabel: string | null;
  status: string | null;
  confidence: number;
  reason: string;
}

interface Snapshot {
  teams?: Array<Record<string, unknown>>;
  pads?: Array<Record<string, unknown>>;
}

export async function transcribe(input: { transcriptHint?: string }): Promise<{ text: string; confidence: number; engine: string }> {
  const hint = (input.transcriptHint || '').trim();
  if (hint) return { text: hint, confidence: 0.95, engine: 'passthrough' };
  return { text: '', confidence: 0, engine: 'none' };
}

const ONES: Record<string, number> = { zero: 0, oh: 0, o: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
const TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const PHONETIC: Record<string, string> = { alpha: 'a', alfa: 'a', bravo: 'b', charlie: 'c', delta: 'd', echo: 'e' };

function digitWord(tok: string | undefined): number | null {
  if (tok && tok in ONES && ONES[tok] >= 0 && ONES[tok] <= 9) return ONES[tok];
  return null;
}

function wordsToNumber(tokens: string[]): number | null {
  const run: string[] = [];
  for (const tok of tokens) {
    if (tok in TENS || tok in ONES || tok === 'hundred') run.push(tok);
    else break;
  }
  if (run.length === 0) return null;

  const d0 = digitWord(run[0]);
  if (d0 != null && run[1] === 'hundred') {
    let total = d0 * 100;
    if (run[2] in TENS) total += TENS[run[2]];
    else {
      const d2 = digitWord(run[2]);
      if (d2 != null) total += d2;
    }
    const d3 = digitWord(run[3]);
    if (d3 != null && run[2] in TENS) total += d3;
    return total;
  }

  if (d0 != null && d0 > 0 && run[1] in TENS) {
    const d2 = digitWord(run[2]);
    return d0 * 100 + TENS[run[1]] + (d2 != null ? d2 : 0);
  }

  if (run.length > 1 && run.every((tok) => digitWord(tok) != null)) {
    return Number(run.map((tok) => String(digitWord(tok))).join(''));
  }

  if (run[0] in TENS) {
    const d1 = digitWord(run[1]);
    return TENS[run[0]] + (d1 != null ? d1 : 0);
  }

  return run[0] in ONES ? ONES[run[0]] : null;
}

export function normalizeTranscript(raw: string): { text: string; tokens: string[] } {
  const text = String(raw || '')
    .toLowerCase()
    .replace(/[.,!?;:"]/g, ' ')
    // strip filler — but NOT bare "a" (it's the Bank-A letter)
    .replace(/\b(uh|um|er|please|copy|over)\b/g, ' ')
    .replace(/\b(two|2)[ -]stage\b/g, 'multistage')
    .replace(/\s+/g, ' ')
    .trim();
  return { text, tokens: text ? text.split(' ') : [] };
}

const STATUS_PHRASES: Array<{ re: RegExp; status: string }> = [
  { re: /\b(on deck|next up)\b/, status: 'on_deck' },
  { re: /\b(in queue|queue|lineup|line up)\b/, status: 'queued' },
  { re: /\b(at pad|on pad|on the pad|at the pad|loaded)\b/, status: 'at_pad' },
  { re: /\b(launched|launch|liftoff|lift off|away|flew|fly)\b/, status: 'launched' },
  { re: /\b(recovered|recovery|landed|safe)\b/, status: 'recovered' },
];

function bankLetter(tok: string | undefined): string | null {
  if (!tok) return null;
  if (tok in PHONETIC) return PHONETIC[tok];
  if (/^[a-d]$/.test(tok)) return tok;
  return null;
}

export function parseVoiceCommand(rawText: string): VoiceIntent {
  const { text, tokens } = normalizeTranscript(rawText);
  const out: VoiceIntent = { commandType: 'unknown', teamNumber: null, padLabel: null, status: null, confidence: 0, reason: '' };
  if (!text) {
    out.reason = 'empty transcript';
    return out;
  }

  const teamIdx = tokens.findIndex((t) => t === 'team' || t === 'number');
  if (teamIdx >= 0) {
    const after = tokens.slice(teamIdx + 1);
    const digit = after.find((t) => /^\d+$/.test(t));
    if (digit) out.teamNumber = parseInt(digit, 10);
    else {
      const w = wordsToNumber(after.slice(0, 3));
      if (w != null) out.teamNumber = w;
    }
  } else {
    const digit = tokens.find((t) => /^\d+$/.test(t));
    if (digit) out.teamNumber = parseInt(digit, 10);
  }

  const padIdx = tokens.findIndex((t) => /^(pad|bank|alpha|alfa|bravo|charlie|delta|hybrid|multistage|multi)$/.test(t));
  const isHybrid = tokens.some((t) => t === 'hybrid');
  const isMulti = tokens.some((t) => t === 'multistage' || t === 'multi');
  const compact = tokens.find((t) => /^(?:[a-dh]|ms)\d{1,2}$/.test(t));

  // Scan forward from fromIdx for the first number (digit or number-word run).
  const numAfter = (fromIdx: number): number | null => {
    const rest = tokens.slice(Math.max(0, fromIdx));
    for (let i = 0; i < rest.length; i++) {
      if (/^\d+$/.test(rest[i])) return parseInt(rest[i], 10);
      if (rest[i] in ONES || rest[i] in TENS) {
        const w = wordsToNumber(rest.slice(i, i + 3));
        if (w != null) return w;
      }
    }
    return null;
  };

  if (isMulti) {
    const mi = tokens.findIndex((t) => t === 'multistage' || t === 'multi');
    const n = numAfter(mi + 1);
    if (n != null && n >= 1) out.padLabel = `MS${n}`;
  } else if (isHybrid) {
    const hi = tokens.findIndex((t) => t === 'hybrid');
    const letter = bankLetter(tokens[hi + 1]) || bankLetter(tokens[hi + 2]);
    const n = numAfter(hi + 1);
    // Pads are H1..H8. Crews used to the old banks still say "hybrid bravo one" for H5.
    if (n != null && n >= 1) out.padLabel = `H${/^b$/i.test(letter ?? '') && n <= 4 ? n + 4 : n}`;
  } else if (compact) {
    out.padLabel = compact.toUpperCase();
  } else if (padIdx >= 0) {
    let letter: string | null = null;
    for (let i = Math.max(0, padIdx); i < tokens.length; i++) {
      const l = bankLetter(tokens[i]);
      if (l) { letter = l; break; }
    }
    const n = numAfter(padIdx);
    if (letter && n != null) out.padLabel = `${letter.toUpperCase()}${n}`;
  }

  for (const { re, status } of STATUS_PHRASES) {
    if (re.test(text)) { out.status = status; break; }
  }

  if (out.padLabel) {
    out.commandType = 'pad_assignment';
    if (!out.status) out.status = 'at_pad';
  } else if (out.status) {
    out.commandType = 'status_update';
  }

  let score = 0;
  if (out.teamNumber != null) score += 0.5;
  if (out.padLabel) score += 0.4;
  if (out.status) score += 0.35;
  if (out.commandType === 'unknown') score = Math.min(score, 0.3);
  out.confidence = Math.min(1, Math.round(score * 100) / 100);
  out.reason = out.commandType === 'unknown' ? 'no recognizable command' : 'parsed';
  return out;
}

export interface VoiceValidation {
  ok: boolean;
  errors: string[];
  resolved: { teamId: string | null; teamName: string | null; padId: string | null; padLabel: string | null; padOpen: boolean | null };
}

export function validateCommand(intent: VoiceIntent, snapshot: Snapshot | null): VoiceValidation {
  const errors: string[] = [];
  const resolved: VoiceValidation['resolved'] = { teamId: null, teamName: null, padId: null, padLabel: null, padOpen: null };
  const teams = (snapshot && snapshot.teams) || [];
  const pads = (snapshot && snapshot.pads) || [];

  if (intent.commandType === 'unknown') errors.push('command not understood');

  if (intent.teamNumber == null) {
    errors.push('no team number');
  } else {
    const matches = teams.filter((t) => String(t.teamNumber).trim() === String(intent.teamNumber).trim());
    if (matches.length === 0) errors.push(`no team #${intent.teamNumber} on roster`);
    else if (matches.length > 1) errors.push(`team #${intent.teamNumber} is ambiguous`);
    else {
      resolved.teamId = String(matches[0].id);
      resolved.teamName = (matches[0].teamName as string) ?? null;
    }
  }

  if (intent.padLabel) {
    const pad = pads.find((p) => String(p.label).toUpperCase() === intent.padLabel);
    if (!pad) errors.push(`no pad ${intent.padLabel}`);
    else {
      resolved.padId = String(pad.id);
      resolved.padLabel = (pad.label as string) ?? null;
      const free = !pad.currentTeamId || pad.currentTeamId === resolved.teamId;
      resolved.padOpen = free;
      if (!free) errors.push(`pad ${pad.label} already occupied`);
    }
  }

  return { ok: errors.length === 0, errors, resolved };
}

const AUTO_COMMIT_MIN_CONFIDENCE = 0.85;

export function decide(intent: VoiceIntent, validation: VoiceValidation, sttConfidence: number | null, inScope = true): VoiceDecision {
  if (intent.commandType === 'unknown') return 'rejected';
  if (!validation.ok) return 'needs_review';
  if (!inScope) return 'needs_review';
  const conf = Math.min(intent.confidence, sttConfidence == null ? 1 : sttConfidence);
  if (conf >= AUTO_COMMIT_MIN_CONFIDENCE && validation.resolved.teamId) {
    if (intent.commandType === 'pad_assignment' && !validation.resolved.padId) return 'needs_review';
    return 'auto_commit';
  }
  return 'needs_review';
}

// --- Roles — scope what each field operator can change ---------------------

export type VoiceRole = 'solids' | 'hybrids' | 'twostage' | 'queue' | 'lco' | 'livestream' | 'interview';

interface RoleCaps {
  label: string;
  padGroups: string[];
  queue: boolean;
  activeTeam: boolean;
  all: boolean;
}

export const VOICE_ROLE_CAPS: Record<VoiceRole, RoleCaps> = {
  solids: { label: 'Solids Pad Bank Manager', padGroups: ['solid'], queue: false, activeTeam: false, all: false },
  hybrids: { label: 'Hybrids Manager', padGroups: ['hybrid'], queue: false, activeTeam: false, all: false },
  twostage: { label: '2-Stage Manager', padGroups: ['multistage'], queue: false, activeTeam: false, all: false },
  queue: { label: 'Queue Manager', padGroups: [], queue: true, activeTeam: false, all: false },
  lco: { label: 'LCO', padGroups: [], queue: false, activeTeam: true, all: false },
  livestream: { label: 'Livestream', padGroups: ['solid', 'hybrid', 'multistage'], queue: true, activeTeam: true, all: true },
  // Interview manager doesn't touch pads/queue/teams — it names on-camera people.
  // It's handled by a separate parse branch, so these team/pad caps go unused.
  interview: { label: 'Interview Manager', padGroups: [], queue: false, activeTeam: false, all: false },
};

export function resolveRole(raw: string | undefined | null): VoiceRole | null {
  const r = String(raw || '').toLowerCase().trim();
  return (r in VOICE_ROLE_CAPS ? (r as VoiceRole) : null);
}

function padGroupOf(snapshot: Snapshot | null, padId: string | null): string | null {
  if (!padId) return null;
  const pad = (snapshot?.pads || []).find((p) => p.id === padId);
  return pad ? ((pad.group as string) ?? null) : null;
}

function teamCurrentPadGroup(snapshot: Snapshot | null, teamId: string | null): string | null {
  if (!teamId) return null;
  const pad = (snapshot?.pads || []).find((p) => p.currentTeamId === teamId);
  return pad ? ((pad.group as string) ?? null) : null;
}

export function activeTeamNumber(snapshot: Snapshot | null): string | null {
  const assignments = ((snapshot as Record<string, unknown>)?.assignments as Array<Record<string, unknown>>) || [];
  const teams = (snapshot?.teams || []) as Array<Record<string, unknown>>;
  const byTeam = (id: unknown) => teams.find((t) => t.id === id);
  let pick = assignments.find((a) => a.status === 'on_deck');
  if (!pick) {
    const atPad = assignments
      .filter((a) => a.status === 'assigned_to_pad')
      .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
    pick = atPad[0];
  }
  const t = pick && byTeam(pick.teamId);
  return t ? String(t.teamNumber) : null;
}

export function authorizeForRole(
  role: VoiceRole | null,
  intent: VoiceIntent,
  validation: VoiceValidation,
  snapshot: Snapshot | null,
): { inScope: boolean; reason: string } {
  const caps = role ? VOICE_ROLE_CAPS[role] : null;
  if (!caps) return { inScope: false, reason: 'unknown role' };
  if (caps.all) return { inScope: true, reason: 'livestream — unrestricted' };

  const status = intent.status;
  const padGroup = validation.resolved.padId ? padGroupOf(snapshot, validation.resolved.padId) : null;

  if (intent.commandType === 'pad_assignment' || status === 'at_pad') {
    if (padGroup && caps.padGroups.includes(padGroup)) return { inScope: true, reason: 'in pad-group scope' };
    return { inScope: false, reason: `${caps.label} can't set ${padGroup ?? 'those'} pads` };
  }
  if (status === 'queued' || status === 'on_deck') {
    if (caps.queue) return { inScope: true, reason: 'queue scope' };
    return { inScope: false, reason: `${caps.label} can't change the lineup` };
  }
  if (status === 'launched' || status === 'recovered') {
    if (caps.activeTeam) return { inScope: true, reason: 'active-team scope' };
    const tg = teamCurrentPadGroup(snapshot, validation.resolved.teamId);
    if (tg && caps.padGroups.includes(tg)) return { inScope: true, reason: 'team on managed pad' };
    return { inScope: false, reason: `${caps.label} can't mark teams ${status}` };
  }
  return { inScope: false, reason: 'out of role scope' };
}

// --- OpenAI pipeline (action-based) ----------------------------------------

interface RawAssignment {
  team_number?: number | null;
  teamNumber?: number | null;
  pad?: string | null;
  padLabel?: string | null;
  status?: string | null;
  confidence?: number;
}

interface VoiceActionOut {
  teamNumber: number | null;
  padLabel: string | null;
  status: string | null;
  confidence: number;
  commandType: string;
  resolved: VoiceValidation['resolved'];
  valid: boolean;
  errors: string[];
  inScope: boolean;
  scopeReason: string;
  decision: 'auto_commit' | 'needs_review' | 'rejected';
}

export interface OpenAIClient {
  apiKey: string;
  transcribeModel?: string;
  parseModel?: string;
  transcribe: (bytes: ArrayBuffer | Uint8Array, mime: string, o: { apiKey: string; model?: string }) => Promise<{ text: string; model: string }>;
  parse: (transcript: string, constraints: Record<string, unknown>, o: { apiKey: string; model?: string }) => Promise<{ parsed: Record<string, unknown>; model: string }>;
  parseInterview?: (transcript: string, o: { apiKey: string; model?: string }) => Promise<{ parsed: Record<string, unknown>; model: string }>;
}

function expectedIntentFor(role: VoiceRole | null): string {
  if (role === 'queue') return 'update_queue';
  if (role === 'lco') return 'update_status';
  if (role === 'solids' || role === 'hybrids' || role === 'twostage') return 'assign_teams_to_pads';
  return 'any';
}

export function buildConstraints(snapshot: Snapshot | null, role: VoiceRole | null): Record<string, unknown> {
  const pads = (snapshot?.pads || []) as Array<Record<string, unknown>>;
  const teams = (snapshot?.teams || []) as Array<Record<string, unknown>>;
  const assignments = ((snapshot as Record<string, unknown>)?.assignments as Array<Record<string, unknown>>) || [];
  const caps = role ? VOICE_ROLE_CAPS[role] : null;
  let padPool = pads;
  if (caps && !caps.all && caps.padGroups.length) padPool = pads.filter((p) => caps.padGroups.includes(p.group as string));
  const active = ['queued', 'on_deck', 'assigned_to_pad', 'loading', 'ready', 'hold'];
  const teamNumOf = (id: unknown) => {
    const t = teams.find((x) => x.id === id);
    return t ? Number(t.teamNumber) : NaN;
  };
  return {
    valid_pads: padPool.map((p) => p.label),
    valid_team_numbers: teams.map((t) => Number(t.teamNumber)).filter((n) => Number.isFinite(n)),
    current_salvo_teams: assignments.filter((a) => active.includes(a.status as string)).map((a) => teamNumOf(a.teamId)).filter((n) => Number.isFinite(n)),
    expected_intent: expectedIntentFor(role),
    operator_role: caps ? caps.label : null,
  };
}

function buildAction(raw: RawAssignment, role: VoiceRole | null, snapshot: Snapshot | null): VoiceActionOut {
  const a = {
    teamNumber: raw.team_number != null ? Number(raw.team_number) : raw.teamNumber != null ? Number(raw.teamNumber) : null,
    padLabel: raw.pad ? String(raw.pad).toUpperCase() : raw.padLabel ? String(raw.padLabel).toUpperCase() : null,
    status: raw.status || null,
    confidence: typeof raw.confidence === 'number' ? raw.confidence : 0.5,
  };
  const caps = role ? VOICE_ROLE_CAPS[role] : null;
  if (a.teamNumber == null && a.status && caps && caps.activeTeam) {
    const num = activeTeamNumber(snapshot);
    if (num != null) {
      a.teamNumber = /^\d+$/.test(num) ? parseInt(num, 10) : (num as unknown as number);
      a.confidence = Math.min(1, a.confidence + 0.4);
    }
  }
  const commandType = a.padLabel ? 'pad_assignment' : a.status ? 'status_update' : 'unknown';
  if (a.padLabel && !a.status) a.status = 'at_pad';
  const shim: VoiceIntent = { commandType: commandType as VoiceIntent['commandType'], teamNumber: a.teamNumber, padLabel: a.padLabel, status: a.status, confidence: a.confidence, reason: '' };
  const validation = validateCommand(shim, snapshot);
  const auth = authorizeForRole(role, shim, validation, snapshot);
  let decision: VoiceActionOut['decision'];
  if (commandType === 'unknown') decision = 'rejected';
  else if (a.teamNumber == null || !validation.ok) decision = 'needs_review';
  else if (!auth.inScope) decision = 'needs_review';
  else if (a.confidence >= AUTO_COMMIT_MIN_CONFIDENCE && validation.resolved.teamId && (commandType !== 'pad_assignment' || validation.resolved.padId)) decision = 'auto_commit';
  else decision = 'needs_review';
  return {
    teamNumber: a.teamNumber,
    padLabel: a.padLabel,
    status: a.status,
    confidence: Math.round(a.confidence * 100) / 100,
    commandType,
    resolved: validation.resolved,
    valid: validation.ok,
    errors: validation.errors,
    inScope: auth.inScope,
    scopeReason: auth.reason,
    decision,
  };
}

function dedupeActions(actions: VoiceActionOut[]): void {
  const seenPad = new Set<string>();
  const seenTeam = new Set<number>();
  for (const act of actions) {
    if (act.decision !== 'auto_commit') continue;
    if (act.padLabel && seenPad.has(act.padLabel)) {
      act.decision = 'needs_review';
      act.errors = [...act.errors, `duplicate pad ${act.padLabel} in clip`];
    } else if (act.padLabel) seenPad.add(act.padLabel);
    if (act.teamNumber != null && seenTeam.has(act.teamNumber)) {
      act.decision = 'needs_review';
      act.errors = [...act.errors, `duplicate team ${act.teamNumber} in clip`];
    } else if (act.teamNumber != null) seenTeam.add(act.teamNumber);
  }
}

export function summarizeActions(actions: VoiceActionOut[]): string {
  if (!actions.length) return '—';
  return actions
    .map((a) => {
      const team = a.teamNumber != null ? `#${a.teamNumber}` : '?';
      return a.padLabel ? `${a.padLabel} ← ${team}` : `${team} ${String(a.status || '').replace('_', ' ')}`.trim();
    })
    .join(', ');
}

const NUM_SEP_RE = /[-–—/]+/;
const TEAM_NUMBER_STOP = /^(to|at|on|for|pad|bank|alpha|alfa|bravo|charlie|delta|hybrid|multistage|multi|and)$/;

function validTeamSet(validTeamNumbers: unknown): Set<number> {
  return new Set(
    (Array.isArray(validTeamNumbers) ? validTeamNumbers : [])
      .map((n) => Number(n))
      .filter((n) => Number.isFinite(n)),
  );
}

interface TeamCandidate {
  teamNumber: number;
  source: string;
  fragmented: boolean;
}

function readDigitRun(tokens: string[], start: number, valid: Set<number>): TeamCandidate | null {
  const parts: string[] = [];
  const source: string[] = [];
  for (let i = start; i < Math.min(tokens.length, start + 4); i++) {
    const tok = tokens[i];
    if (!tok || tok === 'number') continue;
    if (TEAM_NUMBER_STOP.test(tok)) break;
    const clean = tok.replace(/^#/, '');
    if (!/^\d+(?:[-–—/]\d+)*$/.test(clean)) break;
    source.push(tok);
    parts.push(...clean.split(NUM_SEP_RE).filter(Boolean));
  }
  if (!parts.length) return null;
  for (let len = parts.length; len >= 1; len--) {
    const n = Number(parts.slice(0, len).join(''));
    if (valid.has(n)) return { teamNumber: n, source: source.join(' '), fragmented: parts.length > 1 };
  }
  const n = Number(parts.join(''));
  return Number.isFinite(n) ? { teamNumber: n, source: source.join(' '), fragmented: parts.length > 1 } : null;
}

function readSpokenRun(tokens: string[], start: number, valid: Set<number>): TeamCandidate | null {
  const source: string[] = [];
  for (let i = start; i < Math.min(tokens.length, start + 4); i++) {
    const tok = tokens[i];
    if (!tok || tok === 'number') continue;
    if (TEAM_NUMBER_STOP.test(tok)) break;
    if (!(tok in ONES) && !(tok in TENS) && tok !== 'hundred') break;
    source.push(tok);
  }
  if (!source.length) return null;
  for (let len = source.length; len >= 1; len--) {
    const n = wordsToNumber(source.slice(0, len));
    if (n != null && valid.has(n)) return { teamNumber: n, source: source.slice(0, len).join(' '), fragmented: len > 1 };
  }
  const n = wordsToNumber(source);
  return n != null ? { teamNumber: n, source: source.join(' '), fragmented: source.length > 1 } : null;
}

function extractTeamNumberCandidates(transcript: string, validTeamNumbers: unknown): TeamCandidate[] {
  const valid = validTeamSet(validTeamNumbers);
  const { tokens } = normalizeTranscript(transcript);
  const out: TeamCandidate[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (tok === 'team' || tok === 'number') {
      const start = tok === 'team' && tokens[i + 1] === 'number' ? i + 2 : i + 1;
      const hit = readDigitRun(tokens, start, valid) || readSpokenRun(tokens, start, valid);
      if (hit) out.push(hit);
      continue;
    }
    const compactPadThenTeam = /^[a-d]\d{1,2}[-–—/](\d+(?:[-–—/]\d+)*)$/.exec(tok);
    if (compactPadThenTeam) {
      const n = Number(compactPadThenTeam[1].split(NUM_SEP_RE).join(''));
      if (Number.isFinite(n) && (valid.size === 0 || valid.has(n))) {
        out.push({ teamNumber: n, source: tok, fragmented: false });
      }
    }
  }
  return out;
}

function rawTeamNumber(raw: RawAssignment): number | null {
  if (raw.team_number != null) return Number(raw.team_number);
  if (raw.teamNumber != null) return Number(raw.teamNumber);
  return null;
}

function withTeamNumber(raw: RawAssignment, teamNumber: number): RawAssignment {
  const out: RawAssignment = { ...raw, confidence: Math.max(typeof raw.confidence === 'number' ? raw.confidence : 0, 0.9) };
  if ('team_number' in out) out.team_number = teamNumber;
  else out.teamNumber = teamNumber;
  return out;
}

function repairTeamNumbersFromTranscript(
  rawActions: RawAssignment[],
  transcript: string,
  validTeamNumbers: unknown,
): { actions: RawAssignment[]; notes: string[] } {
  const candidates = extractTeamNumberCandidates(transcript, validTeamNumbers);
  if (!rawActions.length || candidates.length !== rawActions.length) return { actions: rawActions, notes: [] };
  const valid = validTeamSet(validTeamNumbers);
  const notes: string[] = [];
  const actions = rawActions.map((raw, i) => {
    const candidate = candidates[i];
    const current = rawTeamNumber(raw);
    if (candidate.teamNumber == null || current === candidate.teamNumber) return raw;
    const currentValid = current != null && valid.has(current);
    const currentStr = current == null ? '' : String(current);
    const candidateStr = String(candidate.teamNumber);
    const looksFragmented = candidate.fragmented || current == null || candidateStr.endsWith(currentStr);
    if (!looksFragmented && currentValid) return raw;
    notes.push(`normalized team "${candidate.source}" to #${candidate.teamNumber}`);
    return withTeamNumber(raw, candidate.teamNumber);
  });
  return { actions, notes };
}

// --- Interview / people lower-third branch ---------------------------------

type InterviewSlot = 'left' | 'center' | 'right';

interface RawInterviewAction {
  op?: string;
  slot?: string | null;
  name?: string | null;
  title?: string | null;
  confidence?: number;
}

interface InterviewActionOut {
  op: 'set' | 'clear';
  slot: InterviewSlot | null;
  name: string | null;
  title: string | null;
  confidence: number;
  decision: 'auto_commit' | 'needs_review' | 'rejected';
}

const INTERVIEW_AUTO_COMMIT_MIN_CONFIDENCE = 0.6;
const INTERVIEW_SLOTS: InterviewSlot[] = ['left', 'center', 'right'];

function buildInterviewAction(raw: RawInterviewAction): InterviewActionOut {
  const op: 'set' | 'clear' = raw.op === 'clear' ? 'clear' : 'set';
  const slot = raw.slot && INTERVIEW_SLOTS.includes(raw.slot as InterviewSlot) ? (raw.slot as InterviewSlot) : null;
  const name = op === 'set' ? (raw.name ? String(raw.name).trim() : null) : null;
  const title = op === 'set' && raw.title ? String(raw.title).trim() || null : null;
  const confidence = typeof raw.confidence === 'number' ? raw.confidence : 0.5;
  let decision: InterviewActionOut['decision'];
  if (op === 'set' && !name) decision = 'rejected';
  else if (confidence >= INTERVIEW_AUTO_COMMIT_MIN_CONFIDENCE) decision = 'auto_commit';
  else decision = 'needs_review';
  return { op, slot, name, title, confidence: Math.round(confidence * 100) / 100, decision };
}

function summarizeInterview(actions: InterviewActionOut[]): string {
  if (!actions.length) return '—';
  return actions
    .map((a) => {
      const where = a.slot ?? '?';
      if (a.op === 'clear') return `clear ${where}`;
      return `${where}: ${a.name ?? '?'}${a.title ? ` (${a.title})` : ''}`;
    })
    .join(', ');
}

async function processInterviewCommand(args: {
  fields: Record<string, string>;
  audio?: { data: ArrayBuffer | Uint8Array; contentType: string } | null;
  audioMime?: string | null;
  openai?: OpenAIClient | null;
}): Promise<Record<string, unknown>> {
  const { fields, openai } = args;
  const useOpenai = !!(openai && openai.apiKey && openai.parseInterview);
  const pipelineErrors: string[] = [];

  let transcript = String(fields.transcript || fields.transcript_hint || '').trim();
  let sttEngine = transcript ? 'client_hint' : 'none';
  let sttModel: string | null = null;
  if (args.audio?.data && openai && openai.apiKey) {
    try {
      const t = await openai.transcribe(args.audio.data, args.audio.contentType, { apiKey: openai.apiKey, model: openai.transcribeModel });
      transcript = t.text;
      sttEngine = 'openai';
      sttModel = t.model;
    } catch (e) {
      sttEngine = transcript ? 'client_hint' : 'openai_error';
      pipelineErrors.push(`transcribe: ${(e as Error)?.message || e}`);
    }
  }

  let parse = { engine: 'none', model: null as string | null, intent: 'interview_names', status: transcript ? 'parsed' : 'empty', uncertainties: [] as string[] };
  let rawActions: RawInterviewAction[] = [];
  if (transcript && useOpenai) {
    try {
      const p = await openai!.parseInterview!(transcript, { apiKey: openai!.apiKey, model: openai!.parseModel });
      const pj = (p.parsed || {}) as { status?: string; actions?: RawInterviewAction[] };
      parse = { engine: 'openai', model: p.model, intent: 'interview_names', status: pj.status || 'parsed', uncertainties: [] };
      rawActions = Array.isArray(pj.actions) ? pj.actions : [];
    } catch (e) {
      pipelineErrors.push(`parse: ${(e as Error)?.message || e}`);
      parse = { engine: 'error', model: null, intent: 'interview_names', status: 'unclear', uncertainties: [] };
    }
  }

  const actions = rawActions
    .map(buildInterviewAction)
    .filter((a) => a.op === 'clear' || a.name);

  let decision: string;
  if (actions.length === 0) decision = parse.status === 'empty' ? 'rejected' : 'needs_review';
  else {
    const ds = actions.map((a) => a.decision);
    if (ds.every((d) => d === 'auto_commit')) decision = 'auto_commit';
    else if (ds.some((d) => d === 'auto_commit')) decision = 'partial';
    else if (ds.some((d) => d === 'needs_review')) decision = 'needs_review';
    else decision = 'rejected';
  }

  return {
    clientCommandId: fields.client_command_id || null,
    operatorId: fields.operator_id || null,
    operatorRole: 'interview',
    eventId: fields.event_id || null,
    commandType: 'interview_names',
    clientTimestamp: fields.client_timestamp || null,
    contextVersion: fields.context_version || null,
    appVersion: fields.app_version || null,
    audioMimeType: fields.audio_mime_type || args.audioMime || null,
    clipDurationMs: fields.clip_duration_ms ? Number(fields.clip_duration_ms) : null,
    transcript,
    sttEngine,
    sttModel,
    parse,
    actions,
    summary: summarizeInterview(actions),
    pipelineErrors,
    decision,
    committed: false,
    committedAt: null,
    reviewNote: null,
  };
}

export async function processVoiceCommand(args: {
  fields: Record<string, string>;
  audio?: { data: ArrayBuffer | Uint8Array; contentType: string } | null;
  audioMime?: string | null;
  snapshot: Snapshot | null;
  openai?: OpenAIClient | null;
}): Promise<Record<string, unknown>> {
  const { fields, snapshot, openai } = args;
  const role = resolveRole(fields.operator_role);

  // Interview manager names on-camera people — a wholly different parse, no
  // roster/pad validation. Branch before the team/pad pipeline.
  if (role === 'interview') {
    return processInterviewCommand({ fields, audio: args.audio, audioMime: args.audioMime, openai });
  }
  const constraints = buildConstraints(snapshot, role);
  const useOpenai = !!(openai && openai.apiKey);
  const pipelineErrors: string[] = [];

  let transcript = String(fields.transcript || fields.transcript_hint || '').trim();
  let sttEngine = transcript ? 'client_hint' : 'none';
  let sttModel: string | null = null;
  if (args.audio?.data && useOpenai) {
    try {
      const t = await openai!.transcribe(args.audio.data, args.audio.contentType, { apiKey: openai!.apiKey, model: openai!.transcribeModel });
      transcript = t.text;
      sttEngine = 'openai';
      sttModel = t.model;
    } catch (e) {
      sttEngine = transcript ? 'client_hint' : 'openai_error';
      pipelineErrors.push(`transcribe: ${(e as Error)?.message || e}`);
    }
  }

  let parse = { engine: 'none', model: null as string | null, intent: 'unknown', status: transcript ? 'parsed' : 'empty', uncertainties: [] as string[] };
  let rawActions: RawAssignment[] = [];
  if (transcript && useOpenai) {
    try {
      const p = await openai!.parse(transcript, constraints, { apiKey: openai!.apiKey, model: openai!.parseModel });
      const pj = (p.parsed || {}) as { intent?: string; status?: string; uncertainties?: string[]; assignments?: RawAssignment[] };
      parse = { engine: 'openai', model: p.model, intent: pj.intent || 'unknown', status: pj.status || 'parsed', uncertainties: Array.isArray(pj.uncertainties) ? pj.uncertainties : [] };
      rawActions = Array.isArray(pj.assignments) ? pj.assignments : [];
      const repaired = repairTeamNumbersFromTranscript(rawActions, transcript, constraints.valid_team_numbers);
      rawActions = repaired.actions;
      if (repaired.notes.length) parse.uncertainties = [...parse.uncertainties, ...repaired.notes];
    } catch (e) {
      pipelineErrors.push(`parse: ${(e as Error)?.message || e}`);
      const intent = parseVoiceCommand(transcript);
      rawActions = [{ teamNumber: intent.teamNumber, padLabel: intent.padLabel, status: intent.status, confidence: intent.confidence }];
      const repaired = repairTeamNumbersFromTranscript(rawActions, transcript, constraints.valid_team_numbers);
      rawActions = repaired.actions;
      parse = { engine: 'deterministic_fallback', model: null, intent: intent.commandType, status: transcript ? 'parsed' : 'empty', uncertainties: [] };
      if (repaired.notes.length) parse.uncertainties = repaired.notes;
    }
  } else if (transcript) {
    const intent = parseVoiceCommand(transcript);
    rawActions = [{ teamNumber: intent.teamNumber, padLabel: intent.padLabel, status: intent.status, confidence: intent.confidence }];
    const repaired = repairTeamNumbersFromTranscript(rawActions, transcript, constraints.valid_team_numbers);
    rawActions = repaired.actions;
    parse = { engine: 'deterministic', model: null, intent: intent.commandType, status: 'parsed', uncertainties: [] };
    if (repaired.notes.length) parse.uncertainties = repaired.notes;
  }

  const actions = rawActions.map((r) => buildAction(r, role, snapshot)).filter((a) => a.teamNumber != null || a.padLabel != null);
  dedupeActions(actions);

  let decision: string;
  if (actions.length === 0) decision = parse.status === 'empty' ? 'rejected' : 'needs_review';
  else {
    const ds = actions.map((a) => a.decision);
    if (ds.every((d) => d === 'auto_commit')) decision = 'auto_commit';
    else if (ds.some((d) => d === 'auto_commit')) decision = 'partial';
    else if (ds.some((d) => d === 'needs_review')) decision = 'needs_review';
    else decision = 'rejected';
  }

  return {
    clientCommandId: fields.client_command_id || null,
    operatorId: fields.operator_id || null,
    operatorRole: role,
    eventId: fields.event_id || null,
    commandType: fields.command_type || parse.intent,
    clientTimestamp: fields.client_timestamp || null,
    contextVersion: fields.context_version || null,
    appVersion: fields.app_version || null,
    audioMimeType: fields.audio_mime_type || args.audioMime || null,
    clipDurationMs: fields.clip_duration_ms ? Number(fields.clip_duration_ms) : null,
    transcript,
    sttEngine,
    sttModel,
    parse,
    actions,
    summary: summarizeActions(actions),
    pipelineErrors,
    decision,
    committed: false,
    committedAt: null,
    reviewNote: null,
  };
}
