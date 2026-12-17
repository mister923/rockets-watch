/// <reference types="@cloudflare/workers-types" />
import type { Env } from './types';
import { authenticate, countAttempt } from './auth';

/**
 * D1-backed file store for uploaded raw .ork designs and team/rocket images.
 * It preserves the same API contract as the local file store without requiring
 * R2 entitlement on the Cloudflare account.
 *   POST /api/files?name=foo.ork&kind=ork   body=bytes -> { ok, key, url }
 *   GET  /api/files/<key>                                -> the file
 */
// 16 MB — headroom for high-quality (1080p+) team photos and the occasional
// large .ork. The ingest pipeline downscales oversized photos before upload.
export const MAX_FILE_BYTES = 16 * 1024 * 1024;
const CHUNK_BYTES = 512 * 1024;

type FileMeta = {
  key: string;
  original_name: string | null;
  kind: string | null;
  content_type: string | null;
  byte_size: number;
  chunk_count: number;
};

type FileChunk = {
  chunk_index: number;
  data_base64: string;
};

export function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

export function fromBase64(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** Reassemble a stored file's bytes from its chunks. Null if missing/incomplete. */
export async function getStoredFile(
  env: Env,
  key: string,
): Promise<{ bytes: Uint8Array; contentType: string; name: string } | null> {
  const meta = await env.DB.prepare(
    'SELECT key, original_name, kind, content_type, byte_size, chunk_count FROM file_objects WHERE key=?',
  )
    .bind(key)
    .first<FileMeta>();
  if (!meta) return null;

  const rows = await env.DB.prepare('SELECT chunk_index, data_base64 FROM file_chunks WHERE key=? ORDER BY chunk_index')
    .bind(key)
    .all<FileChunk>();
  const chunks = rows.results ?? [];
  if (chunks.length !== meta.chunk_count) return null;

  const bytes = new Uint8Array(meta.byte_size);
  let offset = 0;
  for (const chunk of chunks) {
    const decoded = fromBase64(chunk.data_base64);
    bytes.set(decoded, offset);
    offset += decoded.length;
  }
  return { bytes, contentType: meta.content_type || 'application/octet-stream', name: meta.original_name || key };
}

export async function putStoredFile(
  env: Env,
  key: string,
  data: Uint8Array,
  meta: { name: string; kind: string; contentType: string },
): Promise<void> {
  if (data.byteLength > MAX_FILE_BYTES) throw new Error('file too large');

  const chunks: string[] = [];
  for (let i = 0; i < data.length; i += CHUNK_BYTES) {
    chunks.push(toBase64(data.subarray(i, Math.min(i + CHUNK_BYTES, data.length))));
  }

  await env.DB.batch([
    env.DB.prepare(
      'INSERT OR REPLACE INTO file_objects (key, original_name, kind, content_type, byte_size, chunk_count, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    ).bind(key, meta.name, meta.kind, meta.contentType, data.byteLength, chunks.length, new Date().toISOString()),
    env.DB.prepare('DELETE FROM file_chunks WHERE key=?').bind(key),
    ...chunks.map((chunk, index) =>
      env.DB.prepare('INSERT INTO file_chunks (key, chunk_index, data_base64) VALUES (?, ?, ?)').bind(key, index, chunk),
    ),
  ]);
}

/** Types a browser may show in place. Anything else, such as a web page, could run script as this site, so it only downloads. */
const SHOWN_TYPES = /^(image\/(png|jpe?g|gif|webp|avif|bmp)|application\/pdf|(audio|video)\/[\w.+-]+)(;|$)/i;

/** Photos stored without a type are recognised by their first bytes. */
function imageType(b: Uint8Array): string | null {
  const head = String.fromCharCode(...b.subarray(0, 12));
  if (head.startsWith('\x89PNG')) return 'image/png';
  if (head.startsWith('\xff\xd8\xff')) return 'image/jpeg';
  if (head.startsWith('GIF8')) return 'image/gif';
  return head.startsWith('RIFF') && head.slice(8) === 'WEBP' ? 'image/webp' : null;
}

export async function handleFiles(req: Request, env: Env, url: URL): Promise<Response> {
  const cors = { 'Access-Control-Allow-Origin': '*' };

  if (req.method === 'POST' && url.pathname === '/api/files') {
    // Teams attach photos while registering, before they have an account, so uploads stay open but limited.
    if (!(await authenticate(env, req)) && await countAttempt(env, `upload:${req.headers.get('cf-connecting-ip') ?? ''}`, 60, 60 * 60 * 1000)) {
      return new Response(JSON.stringify({ ok: false, error: 'Too many uploads. Please try again later, or sign in.' }), { status: 429, headers: { ...cors, 'Content-Type': 'application/json' } });
    }
    const name = (url.searchParams.get('name') || 'file').replace(/[^A-Za-z0-9._-]/g, '_').slice(-80);
    const kind = (url.searchParams.get('kind') || 'misc').replace(/[^a-z]/g, '') || 'misc';
    const key = `${kind}/${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}-${name}`;
    const contentType = req.headers.get('Content-Type') || 'application/octet-stream';
    try {
      await putStoredFile(env, key, new Uint8Array(await req.arrayBuffer()), { name, kind, contentType });
    } catch (err) {
      const status = err instanceof Error && err.message === 'file too large' ? 413 : 500;
      return new Response(JSON.stringify({ ok: false, error: 'file too large' }), {
        status,
        headers: { ...cors, 'Content-Type': 'application/json' },
      });
    }

    return new Response(JSON.stringify({ ok: true, key, url: `/api/files/${key}` }), {
      headers: { ...cors, 'Content-Type': 'application/json' },
    });
  }

  if (req.method === 'GET' && url.pathname.startsWith('/api/files/')) {
    const key = decodeURIComponent(url.pathname.slice('/api/files/'.length));
    const stored = await getStoredFile(env, key);
    if (!stored) return new Response('not found', { status: 404, headers: cors });

    const headers = new Headers(cors);
    const svg = /^image\/svg\+xml/i.test(stored.contentType);
    const type = SHOWN_TYPES.test(stored.contentType) || svg ? stored.contentType : imageType(stored.bytes);
    headers.set('Content-Type', type ?? 'application/octet-stream');
    if (!type) headers.set('Content-Disposition', 'attachment');
    // An SVG logo still works as a picture, but opened on its own it can run nothing.
    if (svg) headers.set('Content-Security-Policy', "sandbox; default-src 'none'; style-src 'unsafe-inline'");
    headers.set('X-Content-Type-Options', 'nosniff');
    headers.set('Content-Length', String(stored.bytes.byteLength));
    headers.set('Cache-Control', 'public, max-age=31536000, immutable');
    return new Response(stored.bytes, { headers });
  }

  if (req.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: { ...cors, 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, Authorization' },
    });
  }
  return new Response(JSON.stringify({ ok: false }), { status: 405, headers: { ...cors, 'Content-Type': 'application/json' } });
}
