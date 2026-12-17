/// <reference types="@cloudflare/workers-types" />
/**
 * openai.ts — Worker port of server/openai.mjs.
 * gpt-4o-mini-transcribe for STT, gpt-4.1-mini structured JSON for parsing.
 */

const OPENAI_BASE = 'https://api.openai.com/v1';

export const DEFAULT_TRANSCRIBE_MODEL = 'gpt-4o-mini-transcribe';
export const DEFAULT_PARSE_MODEL = 'gpt-4.1-mini';

export const PARSE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['status', 'intent', 'assignments', 'uncertainties'],
  properties: {
    status: { type: 'string', enum: ['parsed', 'empty', 'unclear'] },
    intent: { type: 'string', enum: ['assign_teams_to_pads', 'update_status', 'update_queue', 'unknown'] },
    assignments: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['team_number', 'pad', 'status', 'confidence'],
        properties: {
          team_number: { type: ['integer', 'null'] },
          pad: { type: ['string', 'null'] },
          status: { type: ['string', 'null'], enum: ['queued', 'on_deck', 'at_pad', 'launched', 'recovered', null] },
          confidence: { type: 'number' },
        },
      },
    },
    uncertainties: { type: 'array', items: { type: 'string' } },
  },
};

// --- Interview / people lower-third parsing --------------------------------

export const INTERVIEW_PARSE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['status', 'actions'],
  properties: {
    status: { type: 'string', enum: ['parsed', 'empty', 'unclear'] },
    actions: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['op', 'slot', 'name', 'title', 'confidence'],
        properties: {
          op: { type: 'string', enum: ['set', 'clear'] },
          slot: { type: ['string', 'null'], enum: ['left', 'center', 'right', null] },
          name: { type: ['string', 'null'] },
          title: { type: ['string', 'null'] },
          confidence: { type: 'number' },
        },
      },
    },
  },
};

function interviewSystemPrompt(): string {
  return [
    'You parse short voice clips from a broadcast "interview manager" into structured updates for an on-air lower-third that names the people currently on camera.',
    'There are up to three slots, placed on screen: "left", "center", "right".',
    'For each person mentioned, emit an action. op="set" gives that slot a name (and optional title); op="clear" empties a slot.',
    'CRITICAL: speakers spell names letter-by-letter to fix tricky spellings. Treat the spelled letters as the AUTHORITATIVE spelling. e.g. "Choi, S H O Y" → name "Shoy"; "Matt Ryan, M A T T R Y A N" → "Matt Ryan". When a spelling is given, use it verbatim (capitalize naturally); ignore the speech-to-text guess if it conflicts.',
    'Map position words to slots: "left/on the left" → left, "center/middle" → center, "right/on the right" → right.',
    'If exactly one person is named with no position, use slot=null (the console will place them). If multiple people are named with no positions, assign them left, center, right in spoken order.',
    'A title is an OPTIONAL second line — a role or affiliation spoken after the name, e.g. "ESRA president", "team lead, Western Tech". Only include it if clearly spoken; otherwise title=null.',
    '"clear/remove/drop <position>" → op="clear" for that slot, name=null. "clear all/clear everyone" → one clear action per named slot, or a single clear with slot=null meaning all.',
    'confidence is 0..1. status="empty" if there is no command, "unclear" if you cannot parse it.',
    'Return ONLY the JSON object matching the schema.',
  ].join(' ');
}

export async function parseInterview(
  transcript: string,
  { apiKey, model = DEFAULT_PARSE_MODEL }: { apiKey: string; model?: string },
): Promise<{ parsed: Record<string, unknown>; model: string }> {
  const body: Record<string, unknown> = {
    model,
    messages: [
      { role: 'system', content: interviewSystemPrompt() },
      { role: 'user', content: JSON.stringify({ transcript }) },
    ],
    response_format: { type: 'json_schema', json_schema: { name: 'interview_names', strict: true, schema: INTERVIEW_PARSE_SCHEMA } },
  };
  if (supportsTemperatureOverride(model)) body.temperature = 0;
  const r = await fetch(`${OPENAI_BASE}/chat/completions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error(`OpenAI interview parse ${r.status}: ${(await r.text().catch(() => '')).slice(0, 300)}`);
  const j = (await r.json()) as { choices?: Array<{ message?: { content?: string } }> };
  const content = j?.choices?.[0]?.message?.content || '{}';
  return { parsed: JSON.parse(content), model };
}

function systemPrompt(): string {
  return [
    'You parse short two-way-radio voice transcripts from a collegiate rocketry launch range into structured commands for a live event-state updater.',
    'Each assignment means "put this team on this pad" or "set this team status"; incorrect team/pad extraction can mutate live state, so preserve full roster IDs and do not fragment a noisy token into separate teams.',
    'valid_pads is the complete list of pads. A letter and number (A1) is a solid pad in that bank, a label starting with H is a hybrid pad ("hybrid three" = H3, "hybrid A one" = HA1), and MS is a two-stage or multi-stage pad ("two stage two" = MS2).',
    'Map the phonetic alphabet (alpha=A, bravo=B, charlie=C, delta=D) and spoken numbers ("one thirty five" = 135, "one twenty" = 120, "two oh eight" = 208) to labels/numbers.',
    'Team numbers are roster IDs, usually two to four digits. Speech-to-text may render one roster ID with hyphens or spaces: "team 1-35", "team 1 35", "team one thirty five", and "team one three five" can all mean team #135.',
    'When digits or number words immediately follow "team" or "team number", normalize the whole run and choose the longest matching value from valid_team_numbers. Do not drop leading groups: "team 1-35" is #135, not #35, when #135 is valid.',
    'Hyphens can also stand in for missing punctuation between assignments. For example, if valid, "team 1-35 to pad A1-27 to B2" means A1 ← #135 and B2 ← #27; do not parse A1 ← #35.',
    'A clip can contain MULTIPLE assignments (e.g. "alpha one team 135 and bravo one team 120").',
    'Status verbs map to: queued ("in queue"), on_deck ("on deck/next up"), at_pad ("at/on the pad, loaded"), launched ("launched/liftoff/away"), recovered ("recovered/landed/safe").',
    'A pad assignment implies status "at_pad".',
    'Use ONLY pad labels in valid_pads and team numbers in valid_team_numbers. If close, pick the valid match and lower confidence.',
    'If a team or pad cannot be matched, report your best guess but add a clear note to "uncertainties" and lower confidence.',
    'confidence is 0..1. status="empty" if there is no command, "unclear" if you cannot parse it.',
    'Return ONLY the JSON object matching the schema. Never invent teams or pads not in the provided lists.',
  ].join(' ');
}

function supportsTemperatureOverride(model: string): boolean {
  return !/^gpt-5(?:[.-]|$)/i.test(String(model || ''));
}

export async function transcribeAudio(
  bytes: ArrayBuffer | Uint8Array,
  mimeType: string,
  { apiKey, model = DEFAULT_TRANSCRIBE_MODEL }: { apiKey: string; model?: string },
): Promise<{ text: string; model: string }> {
  const type = mimeType || 'audio/webm';
  const ext = type.includes('mp4') || type.includes('aac') ? 'm4a' : type.includes('wav') ? 'wav' : 'webm';
  const fd = new FormData();
  fd.set('file', new Blob([bytes], { type }), `clip.${ext}`);
  fd.set('model', model);
  fd.set('response_format', 'json');
  const r = await fetch(`${OPENAI_BASE}/audio/transcriptions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}` },
    body: fd,
  });
  if (!r.ok) throw new Error(`OpenAI transcribe ${r.status}: ${(await r.text().catch(() => '')).slice(0, 300)}`);
  const j = (await r.json()) as { text?: string };
  return { text: String(j.text || '').trim(), model };
}

export async function parseCommand(
  transcript: string,
  constraints: Record<string, unknown>,
  { apiKey, model = DEFAULT_PARSE_MODEL }: { apiKey: string; model?: string },
): Promise<{ parsed: Record<string, unknown>; model: string }> {
  const body: Record<string, unknown> = {
    model,
    messages: [
      { role: 'system', content: systemPrompt() },
      { role: 'user', content: JSON.stringify({ transcript, ...constraints }) },
    ],
    response_format: { type: 'json_schema', json_schema: { name: 'voice_command', strict: true, schema: PARSE_SCHEMA } },
  };
  if (supportsTemperatureOverride(model)) body.temperature = 0;
  const r = await fetch(`${OPENAI_BASE}/chat/completions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error(`OpenAI parse ${r.status}: ${(await r.text().catch(() => '')).slice(0, 300)}`);
  const j = (await r.json()) as { choices?: Array<{ message?: { content?: string } }> };
  const content = j?.choices?.[0]?.message?.content || '{}';
  return { parsed: JSON.parse(content), model };
}
