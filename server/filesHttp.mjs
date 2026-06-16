/**
 * Local-filesystem equivalent of the Cloudflare R2 file store, so the portal's
 * upload path (POST /api/files → GET /api/files/<key>) works identically in dev
 * (Vite relay / cue-server) and in production (the Worker's R2 handler).
 * Files live under server/data/files (override with FILES_DIR).
 */
import { createReadStream, createWriteStream, existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const DIR = process.env.FILES_DIR || resolve(here, 'data', 'files');

function cors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}
function send(res, status, obj) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(obj));
}

/** Returns true if it handled an /api/files request. */
export async function handleFilesHttp(req, res, url) {
  if (url.pathname !== '/api/files' && !url.pathname.startsWith('/api/files/')) return false;
  cors(res);
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return true;
  }

  if (req.method === 'POST' && url.pathname === '/api/files') {
    const name = (url.searchParams.get('name') || 'file').replace(/[^A-Za-z0-9._-]/g, '_').slice(-80);
    const kind = (url.searchParams.get('kind') || 'misc').replace(/[^a-z]/g, '') || 'misc';
    const key = `${kind}/${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}-${name}`;
    const full = resolve(DIR, key);
    mkdirSync(dirname(full), { recursive: true });
    await new Promise((ok, err) => {
      const ws = createWriteStream(full);
      req.pipe(ws);
      ws.on('finish', ok);
      ws.on('error', err);
    });
    send(res, 200, { ok: true, key, url: `/api/files/${key}` });
    return true;
  }

  if (req.method === 'GET' && url.pathname.startsWith('/api/files/')) {
    const key = decodeURIComponent(url.pathname.slice('/api/files/'.length));
    const full = resolve(DIR, key);
    if (!full.startsWith(DIR) || !existsSync(full)) {
      res.statusCode = 404;
      res.end('not found');
      return true;
    }
    res.statusCode = 200;
    createReadStream(full).pipe(res);
    return true;
  }

  send(res, 405, { ok: false });
  return true;
}
