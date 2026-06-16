/**
 * voiceStore.mjs — persistence for field-voice commands.
 *
 * Lives in the same SQLite file as the event DB but in its own `voice_commands`
 * table, so the snapshot replace-all in db.mjs (which only touches entity
 * tables) never wipes the audit trail of operator commands. Dedupe is by the
 * client-supplied idempotency key so a retried upload never double-applies.
 */
import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const DB_PATH = process.env.EVENT_DB_PATH || resolve(here, 'data', 'event.db');

let db = null;

function open() {
  if (db) return db;
  mkdirSync(dirname(DB_PATH), { recursive: true });
  db = new Database(DB_PATH);
  db.pragma('journal_mode = WAL');
  db.exec(`CREATE TABLE IF NOT EXISTS voice_commands (
    id TEXT PRIMARY KEY,
    client_command_id TEXT UNIQUE,
    operator_id TEXT,
    decision TEXT,
    committed INTEGER DEFAULT 0,
    received_at TEXT NOT NULL,
    audio_key TEXT,
    doc TEXT NOT NULL
  )`);
  return db;
}

/** Return an existing row for this idempotency key, or null. */
export function findByClientId(clientCommandId) {
  if (!clientCommandId) return null;
  const r = open().prepare('SELECT doc FROM voice_commands WHERE client_command_id=?').get(clientCommandId);
  return r ? JSON.parse(r.doc) : null;
}

/** Insert a processed command record. Returns the stored row (with id). */
export function insert(record, audioKey) {
  open();
  const id = `vc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  const receivedAt = new Date().toISOString();
  const row = { id, receivedAt, audioKey: audioKey ?? null, ...record };
  open()
    .prepare(
      `INSERT INTO voice_commands (id, client_command_id, operator_id, decision, committed, received_at, audio_key, doc)
       VALUES (@id, @cid, @op, @decision, @committed, @receivedAt, @audioKey, @doc)`,
    )
    .run({
      id,
      cid: record.clientCommandId ?? null,
      op: record.operatorId ?? null,
      decision: record.decision ?? null,
      committed: record.committed ? 1 : 0,
      receivedAt,
      audioKey: audioKey ?? null,
      doc: JSON.stringify(row),
    });
  return row;
}

/** List recent commands (newest first), optionally filtered by decision/committed. */
export function list({ decision, committed, limit = 200 } = {}) {
  open();
  let sql = 'SELECT doc FROM voice_commands';
  const where = [];
  const args = [];
  if (decision) { where.push('decision=?'); args.push(decision); }
  if (committed != null) { where.push('committed=?'); args.push(committed ? 1 : 0); }
  if (where.length) sql += ' WHERE ' + where.join(' AND ');
  sql += ' ORDER BY received_at DESC LIMIT ?';
  args.push(limit);
  return open().prepare(sql).all(...args).map((r) => JSON.parse(r.doc));
}

export function get(id) {
  const r = open().prepare('SELECT doc FROM voice_commands WHERE id=?').get(id);
  return r ? JSON.parse(r.doc) : null;
}

/** Patch a row's review fields (committed / reviewNote / decision). */
export function update(id, patch) {
  const cur = get(id);
  if (!cur) return null;
  const next = { ...cur, ...patch };
  open()
    .prepare('UPDATE voice_commands SET decision=?, committed=?, doc=? WHERE id=?')
    .run(next.decision ?? null, next.committed ? 1 : 0, JSON.stringify(next), id);
  return next;
}
