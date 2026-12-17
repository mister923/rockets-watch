/**
 * voicePipeline.mjs — the REUSABLE core of the field-voice command flow.
 *
 * Pure, runtime-agnostic functions (no fs / no http / no db) so the exact same
 * logic runs in the Node dev relay, the standalone cue-server, and (mirrored)
 * the Cloudflare Worker. The flow is intentionally a pipeline of small steps so
 * any stage (especially STT and the LLM fallback parse) can be swapped:
 *
 *   audio ─▶ transcribe ─▶ normalize ─▶ parse ─▶ validate ─▶ decide
 *                (stub)                (deterministic, LLM-pluggable)
 *
 * `decide` is deliberately CONSERVATIVE: it only returns `auto_commit` when the
 * intent is unambiguous and fully resolves against the live event state. Every
 * uncertain case becomes `needs_review` so a human confirms it in the input
 * tool. Nothing here mutates state — the caller persists the record and the
 * client applies committed intents through the normal service layer.
 */

// ---------------------------------------------------------------------------
// Multipart parsing (Node has no built-in). Reusable, dependency-free.
// ---------------------------------------------------------------------------

/**
 * Parse a `multipart/form-data` body into { fields, files }.
 * @param {Buffer} buffer raw request body
 * @param {string} contentType the Content-Type header (carries the boundary)
 */
export function parseMultipart(buffer, contentType) {
  const fields = {};
  const files = {};
  const m = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(contentType || '');
  const boundary = m && (m[1] || m[2]);
  if (!boundary) return { fields, files };

  const delim = Buffer.from(`--${boundary}`);
  const parts = [];
  let start = buffer.indexOf(delim);
  if (start < 0) return { fields, files };
  start += delim.length;
  while (start < buffer.length) {
    // closing boundary "--boundary--"
    if (buffer[start] === 0x2d && buffer[start + 1] === 0x2d) break;
    // skip the CRLF after the boundary
    if (buffer[start] === 0x0d && buffer[start + 1] === 0x0a) start += 2;
    const next = buffer.indexOf(delim, start);
    if (next < 0) break;
    // the part bytes are [start, next-2) to drop the trailing CRLF before delim
    parts.push(buffer.subarray(start, next - 2));
    start = next + delim.length;
  }

  for (const part of parts) {
    const headerEnd = part.indexOf(Buffer.from('\r\n\r\n'));
    if (headerEnd < 0) continue;
    const header = part.subarray(0, headerEnd).toString('utf8');
    const body = part.subarray(headerEnd + 4);
    const nameM = /name="([^"]*)"/i.exec(header);
    if (!nameM) continue;
    const name = nameM[1];
    const fileM = /filename="([^"]*)"/i.exec(header);
    if (fileM) {
      const ctM = /content-type:\s*([^\r\n]+)/i.exec(header);
      files[name] = { filename: fileM[1], contentType: ctM ? ctM[1].trim() : 'application/octet-stream', data: body };
    } else {
      fields[name] = body.toString('utf8');
    }
  }
  return { fields, files };
}

// ---------------------------------------------------------------------------
// STT — pluggable. The default stub does no real transcription (no key wired);
// it honours a transcript supplied alongside the clip so the rest of the
// pipeline (and the input-tool review queue) is fully exercisable today.
// ---------------------------------------------------------------------------

/**
 * @param {{audio?: {data: Buffer, contentType: string}, transcriptHint?: string}} input
 * @returns {Promise<{text: string, confidence: number, engine: string}>}
 */
export async function transcribe(input) {
  // A real engine plugs in here (Whisper / Deepgram / Workers AI). Until one is
  // configured we pass through an operator/test-supplied transcript verbatim.
  const hint = (input.transcriptHint || '').trim();
  if (hint) return { text: hint, confidence: 0.95, engine: 'passthrough' };
  return { text: '', confidence: 0, engine: 'none' };
}

// ---------------------------------------------------------------------------
// Normalize — lowercase, expand number words, strip filler.
// ---------------------------------------------------------------------------

const ONES = { zero: 0, oh: 0, o: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
const TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const PHONETIC = { alpha: 'a', alfa: 'a', bravo: 'b', charlie: 'c', delta: 'd', echo: 'e' };

function digitWord(tok) {
  if (tok in ONES && ONES[tok] >= 0 && ONES[tok] <= 9) return ONES[tok];
  return null;
}

/** Convert a run of number words ("forty two") into the integer 42. */
function wordsToNumber(tokens) {
  const run = [];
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

/**
 * @returns {{text: string, tokens: string[]}}
 */
export function normalizeTranscript(raw) {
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

// ---------------------------------------------------------------------------
// Parse — deterministic grammar. Returns a structured intent + confidence.
// (An LLM fallback can be slotted in when this returns low confidence.)
// ---------------------------------------------------------------------------

const STATUS_PHRASES = [
  { re: /\b(on deck|next up)\b/, status: 'on_deck' },
  { re: /\b(in queue|queue|lineup|line up)\b/, status: 'queued' },
  { re: /\b(at pad|on pad|on the pad|at the pad|loaded)\b/, status: 'at_pad' },
  { re: /\b(launched|launch|liftoff|lift off|away|flew|fly)\b/, status: 'launched' },
  { re: /\b(recovered|recovery|landed|safe)\b/, status: 'recovered' },
];

/** Resolve a phonetic/letter bank token to a single letter, or null. */
function bankLetter(tok) {
  if (!tok) return null;
  if (tok in PHONETIC) return PHONETIC[tok];
  if (/^[a-d]$/.test(tok)) return tok;
  return null;
}

/**
 * Parse normalized text into an intent.
 * @returns {{
 *   commandType: 'pad_assignment'|'status_update'|'unknown',
 *   teamNumber: number|null,
 *   padLabel: string|null,
 *   status: string|null,
 *   confidence: number,
 *   reason: string,
 * }}
 */
export function parseVoiceCommand(rawText) {
  const { text, tokens } = normalizeTranscript(rawText);
  const out = { commandType: 'unknown', teamNumber: null, padLabel: null, status: null, confidence: 0, reason: '' };
  if (!text) {
    out.reason = 'empty transcript';
    return out;
  }

  // --- team number ---------------------------------------------------------
  const teamIdx = tokens.findIndex((t) => t === 'team' || t === 'number');
  if (teamIdx >= 0) {
    const after = tokens.slice(teamIdx + 1);
    // a literal number first, else number-words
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

  // --- pad ------------------------------------------------------------------
  // hybrids: "hybrid one" → H1 ; "two stage two" → MS2 ;
  // solids: "bank a pad three" / "alpha three" / "a3" → A3
  const padIdx = tokens.findIndex((t) => /^(pad|bank|alpha|alfa|bravo|charlie|delta|hybrid|multistage|multi)$/.test(t));
  const isHybrid = tokens.some((t) => t === 'hybrid');
  const isMulti = tokens.some((t) => t === 'multistage' || t === 'multi');
  const compact = tokens.find((t) => /^(?:[a-dh]|ms)\d{1,2}$/.test(t));

  // Scan forward from fromIdx for the first number (digit or number-word run).
  const numAfter = (fromIdx) => {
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
    // find a bank letter near the pad keyword + a pad number
    let letter = null;
    for (let i = Math.max(0, padIdx); i < tokens.length; i++) {
      const l = bankLetter(tokens[i]);
      if (l) { letter = l; break; }
    }
    const n = numAfter(padIdx);
    if (letter && n != null) out.padLabel = `${letter.toUpperCase()}${n}`;
  }

  // --- status ---------------------------------------------------------------
  for (const { re, status } of STATUS_PHRASES) {
    if (re.test(text)) { out.status = status; break; }
  }

  // --- classify + score -----------------------------------------------------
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

// ---------------------------------------------------------------------------
// Validate — resolve the intent against a live EventState snapshot.
// ---------------------------------------------------------------------------

/**
 * @param {object} intent  result of parseVoiceCommand
 * @param {object} snapshot EventState ({teams, pads, rockets, assignments,...})
 */
export function validateCommand(intent, snapshot) {
  const errors = [];
  const resolved = { teamId: null, teamName: null, padId: null, padLabel: null, padOpen: null };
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
      resolved.teamId = matches[0].id;
      resolved.teamName = matches[0].teamName;
    }
  }

  if (intent.padLabel) {
    const pad = pads.find((p) => String(p.label).toUpperCase() === intent.padLabel);
    if (!pad) errors.push(`no pad ${intent.padLabel}`);
    else {
      resolved.padId = pad.id;
      resolved.padLabel = pad.label;
      const free = !pad.currentTeamId || pad.currentTeamId === resolved.teamId;
      resolved.padOpen = free;
      if (!free) errors.push(`pad ${pad.label} already occupied`);
    }
  }

  return { ok: errors.length === 0, errors, resolved };
}

// ---------------------------------------------------------------------------
// Decide — conservative gate for auto-commit.
// ---------------------------------------------------------------------------

const AUTO_COMMIT_MIN_CONFIDENCE = 0.85;

/** @returns {'auto_commit'|'needs_review'|'rejected'} */
export function decide(intent, validation, sttConfidence, inScope = true) {
  if (intent.commandType === 'unknown') return 'rejected';
  if (!validation.ok) return 'needs_review';
  // Out of the operator's role scope → never auto-commit; a human confirms it.
  if (!inScope) return 'needs_review';
  const conf = Math.min(intent.confidence, sttConfidence == null ? 1 : sttConfidence);
  // Only fully-resolved, high-confidence, in-scope commands auto-commit.
  if (conf >= AUTO_COMMIT_MIN_CONFIDENCE && validation.resolved.teamId) {
    if (intent.commandType === 'pad_assignment' && !validation.resolved.padId) return 'needs_review';
    return 'auto_commit';
  }
  return 'needs_review';
}

// ---------------------------------------------------------------------------
// Roles — each field operator has a role that scopes what they can change.
// A pad-bank manager's clips default to their own pad group; the queue manager
// owns the lineup; the LCO + livestream drive the active (about-to-launch) team;
// livestream is unrestricted. Out-of-scope clips fall through to human review.
// ---------------------------------------------------------------------------

/**
 * @typedef {'solids'|'hybrids'|'twostage'|'queue'|'lco'|'livestream'} VoiceRole
 */

export const VOICE_ROLE_CAPS = {
  solids: { label: 'Solids Pad Bank Manager', padGroups: ['solid'], queue: false, activeTeam: false, all: false },
  hybrids: { label: 'Hybrids Manager', padGroups: ['hybrid'], queue: false, activeTeam: false, all: false },
  twostage: { label: '2-Stage Manager', padGroups: ['multistage'], queue: false, activeTeam: false, all: false },
  queue: { label: 'Queue Manager', padGroups: [], queue: true, activeTeam: false, all: false },
  lco: { label: 'LCO', padGroups: [], queue: false, activeTeam: true, all: false },
  livestream: { label: 'Livestream', padGroups: ['solid', 'hybrid', 'multistage'], queue: true, activeTeam: true, all: true },
  // Interview manager names on-camera people — handled by a separate parse
  // branch, so these team/pad caps go unused.
  interview: { label: 'Interview Manager', padGroups: [], queue: false, activeTeam: false, all: false },
};

export function resolveRole(raw) {
  const r = String(raw || '').toLowerCase().trim();
  return VOICE_ROLE_CAPS[r] ? r : null;
}

/** Pad group of a pad id, or null. */
function padGroupOf(snapshot, padId) {
  const pad = ((snapshot && snapshot.pads) || []).find((p) => p.id === padId);
  return pad ? pad.group ?? null : null;
}

/** Pad group of whatever pad a team is currently on, or null. */
function teamCurrentPadGroup(snapshot, teamId) {
  if (!teamId) return null;
  const pad = ((snapshot && snapshot.pads) || []).find((p) => p.currentTeamId === teamId);
  return pad ? pad.group ?? null : null;
}

/** The team "about to launch": on-deck first, else most-recent at-pad. */
export function activeTeamNumber(snapshot) {
  const assignments = (snapshot && snapshot.assignments) || [];
  const teams = (snapshot && snapshot.teams) || [];
  const byTeam = (id) => teams.find((t) => t.id === id);
  const onDeck = assignments.find((a) => a.status === 'on_deck');
  let pick = onDeck;
  if (!pick) {
    const atPad = assignments
      .filter((a) => a.status === 'assigned_to_pad')
      .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
    pick = atPad[0];
  }
  const t = pick && byTeam(pick.teamId);
  return t ? String(t.teamNumber) : null;
}

/**
 * Is this command within the operator's role scope?
 * @returns {{inScope: boolean, reason: string}}
 */
export function authorizeForRole(role, intent, validation, snapshot) {
  const caps = VOICE_ROLE_CAPS[role];
  if (!caps) return { inScope: false, reason: 'unknown role' };
  if (caps.all) return { inScope: true, reason: 'livestream — unrestricted' };

  const status = intent.status;
  const padGroup = validation.resolved.padId ? padGroupOf(snapshot, validation.resolved.padId) : null;

  // pad assignment / "at pad" → must own that pad group
  if (intent.commandType === 'pad_assignment' || status === 'at_pad') {
    if (padGroup && caps.padGroups.includes(padGroup)) return { inScope: true, reason: 'in pad-group scope' };
    return { inScope: false, reason: `${caps.label} can't set ${padGroup ?? 'those'} pads` };
  }
  // queue moves
  if (status === 'queued' || status === 'on_deck') {
    if (caps.queue) return { inScope: true, reason: 'queue scope' };
    return { inScope: false, reason: `${caps.label} can't change the lineup` };
  }
  // active-team statuses (launched / recovered)
  if (status === 'launched' || status === 'recovered') {
    if (caps.activeTeam) return { inScope: true, reason: 'active-team scope' };
    // a pad manager may flag a team that's sitting on one of their pads
    const tg = teamCurrentPadGroup(snapshot, validation.resolved.teamId);
    if (tg && caps.padGroups.includes(tg)) return { inScope: true, reason: 'team on managed pad' };
    return { inScope: false, reason: `${caps.label} can't mark teams ${status}` };
  }
  return { inScope: false, reason: 'out of role scope' };
}

// ---------------------------------------------------------------------------
// End-to-end — run the whole pipeline for one captured command.
// ---------------------------------------------------------------------------

/** Live constraints handed to the LLM parser to keep it on the rails. */
export function buildConstraints(snapshot, role) {
  const pads = (snapshot && snapshot.pads) || [];
  const teams = (snapshot && snapshot.teams) || [];
  const assignments = (snapshot && snapshot.assignments) || [];
  const caps = role ? VOICE_ROLE_CAPS[role] : null;
  let padPool = pads;
  if (caps && !caps.all && caps.padGroups.length) padPool = pads.filter((p) => caps.padGroups.includes(p.group));
  const activeStatuses = ['queued', 'on_deck', 'assigned_to_pad', 'loading', 'ready', 'hold'];
  const teamNumOf = (id) => {
    const t = teams.find((x) => x.id === id);
    return t ? Number(t.teamNumber) : NaN;
  };
  return {
    valid_pads: padPool.map((p) => p.label),
    valid_team_numbers: teams.map((t) => Number(t.teamNumber)).filter((n) => Number.isFinite(n)),
    current_salvo_teams: assignments
      .filter((a) => activeStatuses.includes(a.status))
      .map((a) => teamNumOf(a.teamId))
      .filter((n) => Number.isFinite(n)),
    expected_intent: expectedIntentFor(role),
    operator_role: caps ? caps.label : null,
  };
}

function expectedIntentFor(role) {
  if (role === 'queue') return 'update_queue';
  if (role === 'lco') return 'update_status';
  if (role === 'solids' || role === 'hybrids' || role === 'twostage') return 'assign_teams_to_pads';
  return 'any';
}

/** Validate + authorize + decide a single parsed assignment against live state. */
function buildAction(raw, role, snapshot) {
  const a = {
    teamNumber: raw.teamNumber != null ? Number(raw.teamNumber) : null,
    padLabel: raw.padLabel ? String(raw.padLabel).toUpperCase() : null,
    status: raw.status || null,
    confidence: typeof raw.confidence === 'number' ? raw.confidence : 0.5,
  };
  const caps = role ? VOICE_ROLE_CAPS[role] : null;
  // LCO / livestream: a status with no team targets the active (about-to-launch) team
  if (a.teamNumber == null && a.status && caps && caps.activeTeam) {
    const num = activeTeamNumber(snapshot);
    if (num != null) {
      a.teamNumber = /^\d+$/.test(num) ? parseInt(num, 10) : num;
      a.confidence = Math.min(1, a.confidence + 0.4);
    }
  }
  const commandType = a.padLabel ? 'pad_assignment' : a.status ? 'status_update' : 'unknown';
  if (a.padLabel && !a.status) a.status = 'at_pad';

  const intentShim = { commandType, teamNumber: a.teamNumber, padLabel: a.padLabel, status: a.status };
  const validation = validateCommand(intentShim, snapshot);
  const auth = authorizeForRole(role, intentShim, validation, snapshot);

  let decision;
  if (commandType === 'unknown') decision = 'rejected';
  else if (a.teamNumber == null || !validation.ok) decision = 'needs_review';
  else if (!auth.inScope) decision = 'needs_review';
  else if (
    a.confidence >= AUTO_COMMIT_MIN_CONFIDENCE &&
    validation.resolved.teamId &&
    (commandType !== 'pad_assignment' || validation.resolved.padId)
  )
    decision = 'auto_commit';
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

/** A clip can't auto-commit the same pad/team twice — downgrade dupes. */
function dedupeActions(actions) {
  const seenPad = new Set();
  const seenTeam = new Set();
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

/** Human echo of the parsed actions (shown on the field device + the log). */
export function summarizeActions(actions) {
  if (!actions.length) return '—';
  return actions
    .map((a) => {
      const team = a.teamNumber != null ? `#${a.teamNumber}` : '?';
      if (a.padLabel) return `${a.padLabel} ← ${team}`;
      return `${team} ${String(a.status || '').replace('_', ' ')}`.trim();
    })
    .join(', ');
}

const NUM_SEP_RE = /[-–—/]+/;
const TEAM_NUMBER_STOP = /^(to|at|on|for|pad|bank|alpha|alfa|bravo|charlie|delta|hybrid|multistage|multi|and)$/;

function validTeamSet(validTeamNumbers) {
  return new Set((validTeamNumbers || []).map((n) => Number(n)).filter((n) => Number.isFinite(n)));
}

function readDigitRun(tokens, start, valid) {
  const parts = [];
  const source = [];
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

function readSpokenRun(tokens, start, valid) {
  const source = [];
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

function extractTeamNumberCandidates(transcript, validTeamNumbers) {
  const valid = validTeamSet(validTeamNumbers);
  const { tokens } = normalizeTranscript(transcript);
  const out = [];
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

function rawTeamNumber(raw) {
  if (raw.team_number != null) return Number(raw.team_number);
  if (raw.teamNumber != null) return Number(raw.teamNumber);
  return null;
}

function withTeamNumber(raw, teamNumber) {
  const out = { ...raw, confidence: Math.max(typeof raw.confidence === 'number' ? raw.confidence : 0, 0.9) };
  if ('team_number' in out) out.team_number = teamNumber;
  else out.teamNumber = teamNumber;
  return out;
}

/**
 * Guard against a common ASR/LLM failure: treating "team 1-35" as #35 when
 * the roster contains #135. The LLM still does the semantic parse; this only
 * corrects suffix/fragments that are explicitly present in the transcript.
 */
function repairTeamNumbersFromTranscript(rawActions, transcript, validTeamNumbers) {
  const candidates = extractTeamNumberCandidates(transcript, validTeamNumbers);
  if (!rawActions.length || candidates.length !== rawActions.length) return { actions: rawActions, notes: [] };
  const valid = validTeamSet(validTeamNumbers);
  const notes = [];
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

/**
 * Full pipeline: transcribe (OpenAI) → parse (OpenAI structured) → deterministic
 * validate → decide. OpenAI is injected so the module stays pure/testable and
 * can be mirrored to the Worker. Falls back to the deterministic parser when no
 * key is configured or an OpenAI call fails.
 *
 * @param {object} args
 * @param {object} args.fields    parsed multipart text fields (the contract)
 * @param {{data: Uint8Array|Buffer, contentType: string}|null} args.audio
 * @param {object|null} args.snapshot live EventState for validation
 * @param {{apiKey: string, transcribe: Function, parse: Function, transcribeModel?: string, parseModel?: string}|null} args.openai
 */
const INTERVIEW_AUTO_COMMIT_MIN_CONFIDENCE = 0.6;
const INTERVIEW_SLOTS = ['left', 'center', 'right'];

function buildInterviewAction(raw) {
  const op = raw.op === 'clear' ? 'clear' : 'set';
  const slot = raw.slot && INTERVIEW_SLOTS.includes(raw.slot) ? raw.slot : null;
  const name = op === 'set' ? (raw.name ? String(raw.name).trim() : null) : null;
  const title = op === 'set' && raw.title ? String(raw.title).trim() || null : null;
  const confidence = typeof raw.confidence === 'number' ? raw.confidence : 0.5;
  let decision;
  if (op === 'set' && !name) decision = 'rejected';
  else if (confidence >= INTERVIEW_AUTO_COMMIT_MIN_CONFIDENCE) decision = 'auto_commit';
  else decision = 'needs_review';
  return { op, slot, name, title, confidence: Math.round(confidence * 100) / 100, decision };
}

function summarizeInterview(actions) {
  if (!actions.length) return '—';
  return actions
    .map((a) => {
      const where = a.slot ?? '?';
      if (a.op === 'clear') return `clear ${where}`;
      return `${where}: ${a.name ?? '?'}${a.title ? ` (${a.title})` : ''}`;
    })
    .join(', ');
}

async function processInterviewCommand({ fields = {}, audio = null, openai = null }) {
  const useOpenai = !!(openai && openai.apiKey && typeof openai.parseInterview === 'function');
  const pipelineErrors = [];

  let transcript = String(fields.transcript || fields.transcript_hint || '').trim();
  let sttEngine = transcript ? 'client_hint' : 'none';
  let sttModel = null;
  if (audio && audio.data && openai && openai.apiKey && typeof openai.transcribe === 'function') {
    try {
      const t = await openai.transcribe(audio.data, audio.contentType, { apiKey: openai.apiKey, model: openai.transcribeModel });
      transcript = t.text;
      sttEngine = 'openai';
      sttModel = t.model;
    } catch (e) {
      sttEngine = transcript ? 'client_hint' : 'openai_error';
      pipelineErrors.push(`transcribe: ${(e && e.message) || e}`);
    }
  }

  let parse = { engine: 'none', model: null, intent: 'interview_names', status: transcript ? 'parsed' : 'empty', uncertainties: [] };
  let rawActions = [];
  if (transcript && useOpenai) {
    try {
      const p = await openai.parseInterview(transcript, { apiKey: openai.apiKey, model: openai.parseModel });
      const pj = p.parsed || {};
      parse = { engine: 'openai', model: p.model, intent: 'interview_names', status: pj.status || 'parsed', uncertainties: [] };
      rawActions = Array.isArray(pj.actions) ? pj.actions : [];
    } catch (e) {
      pipelineErrors.push(`parse: ${(e && e.message) || e}`);
      parse = { engine: 'error', model: null, intent: 'interview_names', status: 'unclear', uncertainties: [] };
    }
  }

  const actions = rawActions.map(buildInterviewAction).filter((a) => a.op === 'clear' || a.name);

  let decision;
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
    audioMimeType: fields.audio_mime_type || (audio && audio.contentType) || null,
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

export async function processVoiceCommand({ fields = {}, audio = null, snapshot = null, openai = null }) {
  const role = resolveRole(fields.operator_role);

  // Interview manager names on-camera people — a wholly different parse, no
  // roster/pad validation. Branch before the team/pad pipeline.
  if (role === 'interview') {
    return processInterviewCommand({ fields, audio, openai });
  }

  const constraints = buildConstraints(snapshot, role);
  const useOpenai = !!(openai && openai.apiKey);
  const pipelineErrors = [];

  // 1) transcript — OpenAI STT, falling back to any client-supplied hint
  let transcript = String(fields.transcript || fields.transcript_hint || '').trim();
  let sttEngine = transcript ? 'client_hint' : 'none';
  let sttModel = null;
  if (audio && audio.data && useOpenai && typeof openai.transcribe === 'function') {
    try {
      const t = await openai.transcribe(audio.data, audio.contentType, { apiKey: openai.apiKey, model: openai.transcribeModel });
      transcript = t.text;
      sttEngine = 'openai';
      sttModel = t.model;
    } catch (e) {
      sttEngine = transcript ? 'client_hint' : 'openai_error';
      pipelineErrors.push(`transcribe: ${(e && e.message) || e}`);
    }
  }

  // 2) parse — OpenAI structured output, falling back to the deterministic grammar
  let parse = { engine: 'none', model: null, intent: 'unknown', status: transcript ? 'parsed' : 'empty', uncertainties: [] };
  let rawActions = [];
  if (transcript && useOpenai && typeof openai.parse === 'function') {
    try {
      const p = await openai.parse(transcript, constraints, { apiKey: openai.apiKey, model: openai.parseModel });
      const pj = p.parsed || {};
      parse = {
        engine: 'openai',
        model: p.model,
        intent: pj.intent || 'unknown',
        status: pj.status || 'parsed',
        uncertainties: Array.isArray(pj.uncertainties) ? pj.uncertainties : [],
      };
      rawActions = Array.isArray(pj.assignments)
        ? pj.assignments.map((x) => ({ teamNumber: x.team_number, padLabel: x.pad, status: x.status, confidence: x.confidence }))
        : [];
      const repaired = repairTeamNumbersFromTranscript(rawActions, transcript, constraints.valid_team_numbers);
      rawActions = repaired.actions;
      if (repaired.notes.length) parse.uncertainties = [...parse.uncertainties, ...repaired.notes];
    } catch (e) {
      pipelineErrors.push(`parse: ${(e && e.message) || e}`);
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

  // 3) validate + authorize + decide per action
  const actions = rawActions
    .map((r) => buildAction(r, role, snapshot))
    .filter((a) => a.teamNumber != null || a.padLabel != null);
  dedupeActions(actions);

  let decision;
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
    // capture time = the sequence key (set on the device at record time)
    clientTimestamp: fields.client_timestamp || null,
    contextVersion: fields.context_version || null,
    appVersion: fields.app_version || null,
    audioMimeType: fields.audio_mime_type || (audio && audio.contentType) || null,
    clipDurationMs: fields.clip_duration_ms ? Number(fields.clip_duration_ms) : null,
    transcript,
    sttEngine,
    sttModel,
    parse,
    actions,
    summary: summarizeActions(actions),
    pipelineErrors,
    decision, // auto_commit | partial | needs_review | rejected
    committed: false,
    committedAt: null,
    reviewNote: null,
  };
}
