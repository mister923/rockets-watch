/**
 * voiceHttp.mjs — HTTP surface for the field push-to-talk voice flow.
 *
 *   POST  /api/voice-commands         multipart clip → store + process + record
 *   GET   /api/voice-commands         list recent commands (review queue)
 *   GET   /api/voice-commands?decision=needs_review&committed=0
 *   PATCH /api/voice-commands/:id     update review fields (committed / note)
 *
 * The upload contract matches src/routes/FieldVoicePage.tsx exactly. Processing
 * runs the reusable pipeline against the current event-state snapshot; state is
 * never mutated here — the input tool applies committed intents through the
 * normal service layer (keeping the client as the single source of truth).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseMultipart, processVoiceCommand } from './voicePipeline.mjs';
import { findByClientId, insert, list, update } from './voiceStore.mjs';
import { loadState } from './db.mjs';
import { transcribeAudio, parseCommand, parseInterview, DEFAULT_TRANSCRIBE_MODEL, DEFAULT_PARSE_MODEL } from './openai.mjs';
import { getEnv } from './loadEnv.mjs';

/** OpenAI config from env, or null to fall back to the deterministic parser. */
function openaiConfig() {
  const apiKey = getEnv('OPENAI_KEY') || getEnv('OPENAI_API_KEY');
  if (!apiKey) return null;
  return {
    apiKey,
    transcribe: transcribeAudio,
    parse: parseCommand,
    parseInterview,
    transcribeModel: getEnv('OPENAI_TRANSCRIBE_MODEL') || DEFAULT_TRANSCRIBE_MODEL,
    parseModel: getEnv('OPENAI_PARSE_MODEL') || DEFAULT_PARSE_MODEL,
  };
}

const here = dirname(fileURLToPath(import.meta.url));
const FILES_DIR = process.env.FILES_DIR || resolve(here, 'data', 'files');

function cors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
}
function send(res, status, obj) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(obj));
}
function readRaw(req) {
  return new Promise((ok) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => ok(Buffer.concat(chunks)));
    req.on('error', () => ok(Buffer.alloc(0)));
  });
}
function readJson(req) {
  return new Promise((ok) => {
    let d = '';
    req.on('data', (c) => (d += c));
    req.on('end', () => {
      try {
        ok(JSON.parse(d || '{}'));
      } catch {
        ok({});
      }
    });
    req.on('error', () => ok({}));
  });
}

function storeAudio(buf, cid, mime) {
  if (!buf || buf.length === 0) return null;
  const ext = mime && (mime.includes('mp4') || mime.includes('aac')) ? 'm4a' : 'webm';
  const key = `voice/${Date.now().toString(36)}-${(cid || 'clip').replace(/[^A-Za-z0-9_-]/g, '').slice(-32)}.${ext}`;
  const full = resolve(FILES_DIR, key);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, buf);
  return key;
}

/** Returns true if it handled an /api/voice-commands request. */
export async function handleVoiceHttp(req, res, url, broadcast) {
  if (url.pathname !== '/api/voice-commands' && !url.pathname.startsWith('/api/voice-commands/')) return false;
  cors(res);
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return true;
  }

  try {
    // ---- POST: ingest a clip --------------------------------------------
    if (req.method === 'POST' && url.pathname === '/api/voice-commands') {
      const ct = req.headers['content-type'] || '';
      const raw = await readRaw(req);
      const { fields, files } = parseMultipart(raw, ct);
      // idempotency — a retried upload returns the original verdict
      const existing = findByClientId(fields.client_command_id);
      if (existing) {
        send(res, 200, { ok: true, id: existing.id, decision: existing.decision, duplicate: true });
        return true;
      }
      const audioFile = files.audio_blob || null;
      const audio = audioFile ? { data: audioFile.data, contentType: audioFile.contentType } : null;
      const snapshot = (() => {
        try {
          return loadState();
        } catch {
          return null;
        }
      })();
      const record = await processVoiceCommand({ fields, audio, snapshot, openai: openaiConfig() });
      const audioKey = storeAudio(audio?.data, fields.client_command_id, record.audioMimeType);
      const row = insert(record, audioKey);
      if (typeof broadcast === 'function') {
        const env = {
          id: `vc-${row.id}`,
          msg: { type: 'VOICE_COMMAND_RECEIVED', payload: { id: row.id, decision: row.decision } },
        };
        try {
          broadcast(JSON.stringify(env));
        } catch {
          /* best effort */
        }
      }
      // 202: accepted + processed; echo the interpretation back to the device
      send(res, 202, {
        ok: true,
        id: row.id,
        decision: row.decision,
        transcript: row.transcript,
        summary: row.summary,
        actions: (row.actions || []).map((a) => ({ teamNumber: a.teamNumber, padLabel: a.padLabel, status: a.status, decision: a.decision })),
      });
      return true;
    }

    // ---- GET: list / review queue ---------------------------------------
    if (req.method === 'GET' && url.pathname === '/api/voice-commands') {
      const decision = url.searchParams.get('decision') || undefined;
      const committedParam = url.searchParams.get('committed');
      const committed = committedParam == null ? undefined : committedParam === '1' || committedParam === 'true';
      const limit = Number(url.searchParams.get('limit') || 200);
      send(res, 200, { ok: true, commands: list({ decision, committed, limit }) });
      return true;
    }

    // ---- PATCH: mark a row applied / dismissed --------------------------
    if (req.method === 'PATCH' && url.pathname.startsWith('/api/voice-commands/')) {
      const id = decodeURIComponent(url.pathname.slice('/api/voice-commands/'.length));
      const patch = await readJson(req);
      const row = update(id, patch);
      send(res, row ? 200 : 404, row ? { ok: true, command: row } : { ok: false, error: 'not found' });
      return true;
    }

    send(res, 405, { ok: false, error: 'method' });
    return true;
  } catch (err) {
    send(res, 500, { ok: false, error: String((err && err.message) || err) });
    return true;
  }
}
