/// <reference types="@cloudflare/workers-types" />
import type { Env } from './types';
import { processVoiceCommand } from './voicePipeline';
import { loadState, DEFAULT_EVENT_ID } from './db';
import { requirePermission } from './auth';
import { putStoredFile } from './files';
import { transcribeAudio, parseCommand, parseInterview, DEFAULT_TRANSCRIBE_MODEL, DEFAULT_PARSE_MODEL } from './openai';

function openaiConfig(env: Env) {
  if (!env.OPENAI_KEY) return null;
  return {
    apiKey: env.OPENAI_KEY,
    transcribe: transcribeAudio,
    parse: parseCommand,
    parseInterview,
    transcribeModel: env.OPENAI_TRANSCRIBE_MODEL || DEFAULT_TRANSCRIBE_MODEL,
    parseModel: env.OPENAI_PARSE_MODEL || DEFAULT_PARSE_MODEL,
  };
}

/**
 * /api/voice-commands — Worker port of server/voiceHttp.mjs.
 *   POST  multipart clip → store clip + process + record in D1
 *   GET   list recent commands (review queue)
 *   PATCH /:id  update review fields (committed / note / decision)
 *
 * State is never mutated here; the input tool applies committed intents.
 */

const cors = { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json' };

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: cors });
}

interface VoiceRow {
  id: string;
  receivedAt: string;
  audioKey: string | null;
  decision: string;
  committed: boolean;
  [k: string]: unknown;
}

export async function handleVoice(req: Request, env: Env, url: URL): Promise<Response> {
  if (req.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST, PATCH, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, Authorization' },
    });
  }

  const access = await requirePermission(env, req, DEFAULT_EVENT_ID, ['pad.write', 'queue.write', 'flight.write', 'graphics.control']);
  if ('response' in access) return access.response;

  // ---- POST: ingest a clip ------------------------------------------------
  if (req.method === 'POST' && url.pathname === '/api/voice-commands') {
    const form = await req.formData();
    const fields: Record<string, string> = {};
    for (const [k, v] of form.entries()) if (typeof v === 'string') fields[k] = v;

    const cid = fields.client_command_id;
    if (cid) {
      const existing = await env.DB.prepare('SELECT doc FROM voice_commands WHERE client_command_id=?').bind(cid).first<{ doc: string }>();
      if (existing) {
        const row = JSON.parse(existing.doc) as VoiceRow;
        return json({ ok: true, id: row.id, decision: row.decision, duplicate: true });
      }
    }

    const audio = form.get('audio_blob');
    const audioFile = audio && typeof audio !== 'string' ? (audio as File) : null;
    const audioBytes = audioFile ? new Uint8Array(await audioFile.arrayBuffer()) : null;
    let audioKey: string | null = null;
    if (audioFile && audioBytes) {
      const ext = audioFile.type.includes('mp4') || audioFile.type.includes('aac') ? 'm4a' : 'webm';
      audioKey = `voice/${Date.now().toString(36)}-${(cid || 'clip').replace(/[^A-Za-z0-9_-]/g, '').slice(-32)}.${ext}`;
      await putStoredFile(env, audioKey, audioBytes, {
        name: audioFile.name || audioKey.split('/').pop() || 'voice-clip',
        kind: 'voice',
        contentType: audioFile.type || 'application/octet-stream',
      });
    }

    const snapshot = (await loadState(env)) as { teams?: Array<Record<string, unknown>>; pads?: Array<Record<string, unknown>> } | null;
    const record = await processVoiceCommand({
      fields,
      audio: audioBytes ? { data: audioBytes, contentType: audioFile?.type || 'audio/webm' } : null,
      audioMime: audioFile?.type ?? null,
      snapshot,
      openai: openaiConfig(env),
    });

    const id = `vc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    const receivedAt = new Date().toISOString();
    const row: VoiceRow = { id, receivedAt, audioKey, decision: String(record.decision), committed: false, ...record };
    await env.DB.prepare(
      `INSERT INTO voice_commands (id, client_command_id, operator_id, decision, committed, received_at, audio_key, doc)
       VALUES (?, ?, ?, ?, 0, ?, ?, ?)`,
    )
      .bind(id, cid || null, fields.operator_id || null, String(record.decision), receivedAt, audioKey, JSON.stringify(row))
      .run();

    return json(
      {
        ok: true,
        id,
        decision: record.decision,
        transcript: record.transcript,
        summary: record.summary,
        actions: (record.actions as Array<Record<string, unknown>> | undefined)?.map((a) => ({
          teamNumber: a.teamNumber,
          padLabel: a.padLabel,
          status: a.status,
          decision: a.decision,
        })),
      },
      202,
    );
  }

  // ---- GET: review queue --------------------------------------------------
  if (req.method === 'GET' && url.pathname === '/api/voice-commands') {
    const decision = url.searchParams.get('decision');
    const committedParam = url.searchParams.get('committed');
    const limit = Math.min(500, Number(url.searchParams.get('limit') || 200));
    const where: string[] = [];
    const args: unknown[] = [];
    if (decision) { where.push('decision=?'); args.push(decision); }
    if (committedParam != null) { where.push('committed=?'); args.push(committedParam === '1' || committedParam === 'true' ? 1 : 0); }
    let sql = 'SELECT doc FROM voice_commands';
    if (where.length) sql += ' WHERE ' + where.join(' AND ');
    sql += ' ORDER BY received_at DESC LIMIT ?';
    args.push(limit);
    const res = await env.DB.prepare(sql).bind(...args).all<{ doc: string }>();
    const commands = (res.results ?? []).map((r) => JSON.parse(r.doc));
    return json({ ok: true, commands });
  }

  // ---- PATCH: mark applied / dismissed ------------------------------------
  if (req.method === 'PATCH' && url.pathname.startsWith('/api/voice-commands/')) {
    const id = decodeURIComponent(url.pathname.slice('/api/voice-commands/'.length));
    const patch = (await req.json().catch(() => ({}))) as Partial<VoiceRow>;
    const cur = await env.DB.prepare('SELECT doc FROM voice_commands WHERE id=?').bind(id).first<{ doc: string }>();
    if (!cur) return json({ ok: false, error: 'not found' }, 404);
    const next: VoiceRow = { ...(JSON.parse(cur.doc) as VoiceRow), ...patch };
    await env.DB.prepare('UPDATE voice_commands SET decision=?, committed=?, doc=? WHERE id=?')
      .bind(String(next.decision), next.committed ? 1 : 0, JSON.stringify(next), id)
      .run();
    return json({ ok: true, command: next });
  }

  return json({ ok: false, error: 'method' }, 405);
}
