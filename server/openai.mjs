/**
 * openai.mjs — OpenAI calls for the voice pipeline (Node relay).
 *
 *   transcribeAudio()  POST /v1/audio/transcriptions   (gpt-4o-mini-transcribe)
 *   parseCommand()     POST /v1/chat/completions        (gpt-4.1-mini, JSON schema)
 *
 * OpenAI interprets; our code decides and writes. These functions only return
 * data — they never touch event state. Mirrored in worker/openai.ts.
 */

const OPENAI_BASE = 'https://api.openai.com/v1';

export const DEFAULT_TRANSCRIBE_MODEL = 'gpt-4o-mini-transcribe';
export const DEFAULT_PARSE_MODEL = 'gpt-4.1-mini';

/** Strict JSON schema the parser must return. */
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

function systemPrompt() {
  return [
    'You parse short two-way-radio voice transcripts from a collegiate rocketry launch range into structured commands for a live event-state updater.',
    'Each assignment means "put this team on this pad" or "set this team status"; incorrect team/pad extraction can mutate live state, so preserve full roster IDs and do not fragment a noisy token into separate teams.',
    'Pads are labelled like A1..D6 (solid banks A–D), HA1..HB4 (hybrids), MS1..MS3 (multi-stage).',
    'Map the phonetic alphabet (alpha=A, bravo=B, charlie=C, delta=D) and spoken numbers ("one thirty five" = 135, "one twenty" = 120, "two oh eight" = 208) to labels/numbers.',
    'Team numbers are roster IDs, usually two to four digits. Speech-to-text may render one roster ID with hyphens or spaces: "team 1-35", "team 1 35", "team one thirty five", and "team one three five" can all mean team #135.',
    'When digits or number words immediately follow "team" or "team number", normalize the whole run and choose the longest matching value from valid_team_numbers. Do not drop leading groups: "team 1-35" is #135, not #35, when #135 is valid.',
    'Hyphens can also stand in for missing punctuation between assignments. For example, if valid, "team 1-35 to pad A1-27 to B2" means A1 ← #135 and B2 ← #27; do not parse A1 ← #35.',
    'A clip can contain MULTIPLE assignments (e.g. "alpha one team 135 and bravo one team 120").',
    'Status verbs map to: queued ("in queue"), on_deck ("on deck/next up"), at_pad ("at/on the pad, loaded"), launched ("launched/liftoff/away"), recovered ("recovered/landed/safe").',
    'A pad assignment implies status "at_pad".',
    'Use ONLY pad labels in valid_pads and team numbers in valid_team_numbers. If you hear something close, pick the valid match and lower the confidence.',
    'If a team or pad cannot be matched, still report your best guess but add a clear note to "uncertainties" and lower confidence.',
    'confidence is 0..1 for how sure you are of each assignment. Set status="empty" if there is no command, "unclear" if you cannot parse it.',
    'Return ONLY the JSON object matching the schema. Do not invent teams or pads that are not in the provided lists.',
  ].join(' ');
}

function supportsTemperatureOverride(model) {
  return !/^gpt-5(?:[.-]|$)/i.test(String(model || ''));
}

async function postJson(path, body, apiKey) {
  const r = await fetch(`${OPENAI_BASE}${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error(`OpenAI ${path} ${r.status}: ${(await r.text().catch(() => '')).slice(0, 300)}`);
  return r.json();
}

/** Transcribe an audio clip. @returns {Promise<{text: string, model: string}>} */
export async function transcribeAudio(bytes, mimeType, { apiKey, model = DEFAULT_TRANSCRIBE_MODEL }) {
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
  const j = await r.json();
  return { text: String(j.text || '').trim(), model };
}

/**
 * Parse a transcript into structured assignments, constrained by live data.
 * @returns {Promise<{parsed: object, model: string}>}
 */
export async function parseCommand(transcript, constraints, { apiKey, model = DEFAULT_PARSE_MODEL }) {
  const body = {
    model,
    messages: [
      { role: 'system', content: systemPrompt() },
      { role: 'user', content: JSON.stringify({ transcript, ...constraints }) },
    ],
    response_format: { type: 'json_schema', json_schema: { name: 'voice_command', strict: true, schema: PARSE_SCHEMA } },
  };
  if (supportsTemperatureOverride(model)) body.temperature = 0;
  const j = await postJson('/chat/completions', body, apiKey);
  const content = j?.choices?.[0]?.message?.content || '{}';
  return { parsed: JSON.parse(content), model };
}
