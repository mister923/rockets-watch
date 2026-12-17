/**
 * Ingest the IREC progress-report .xlsx into the event database.
 *
 *  - Parse the `Raw` sheet → Team + Rocket fields (curated "livestream graphics"
 *    columns preferred; internal reviewer/admin columns are ignored).
 *  - Download each team's OpenRocket file + team photo from their public link
 *    (Google Drive + Dropbox auto; SharePoint/Box/OneDrive are auth-walled →
 *    skipped + reported).
 *  - Extract the .ork (geometry + flight sim + decal wraps), upload the raw
 *    archive and every decal image to the file store, rewrite decal URLs.
 *  - Downscale photos to ≤1080p (sharp), upload, attach as the team_photo.
 *  - Merge onto the existing roster by team number and upsert via /api/db REST.
 *
 *   node scripts/ingest-progress-report.mjs "<xlsx path>" [http://localhost:8787]
 *
 * Idempotent. Caches downloads under scripts/.ingest-cache/ and writes report.json.
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import ExcelJS from 'exceljs';
import sharp from 'sharp';
import esbuild from 'esbuild';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');

const XLSX = process.argv[2];
const TARGET = (process.argv[3] || process.env.INGEST_URL || 'http://localhost:8787').replace(/\/$/, '');
// Rows are read, merged and written back, so reading them needs a staff session.
const authHeaders = process.env.SEED_AUTH_TOKEN ? { Authorization: `Bearer ${process.env.SEED_AUTH_TOKEN}` } : {};
const MAX_FILE_BYTES = 16 * 1024 * 1024; // mirrors worker/files.ts
const NOW = new Date().toISOString();

if (!XLSX) {
  console.error('usage: node scripts/ingest-progress-report.mjs <xlsx path> [targetUrl]');
  process.exit(1);
}

const CACHE = resolve(here, '.ingest-cache');
mkdirSync(CACHE, { recursive: true });

// --- bundle the TS .ork pipeline (extractOrk + toRocketFields) via esbuild ----
const built = await esbuild.build({
  entryPoints: [resolve(root, 'src/ork/index.ts')],
  bundle: true,
  format: 'esm',
  platform: 'node',
  write: false,
  logLevel: 'silent',
});
const bundlePath = resolve(CACHE, 'ork-bundle.mjs');
writeFileSync(bundlePath, built.outputFiles[0].text);
const { extractOrk, toRocketFields } = await import('file://' + bundlePath);

// --- small helpers -----------------------------------------------------------
const UA = { 'User-Agent': 'Mozilla/5.0 (ingest-bot)' };

function colNum(letter) {
  let n = 0;
  for (const ch of letter.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n;
}

function cellStr(cell) {
  const v = cell?.value;
  if (v == null) return '';
  if (v instanceof Date) return v.toISOString();
  if (typeof v === 'object') {
    if (v.hyperlink) return String(v.hyperlink);
    if (v.text != null) return String(v.text);
    if (Array.isArray(v.richText)) return v.richText.map((t) => t.text).join('');
    if (v.result != null) return String(v.result);
    return '';
  }
  return String(v);
}

const isNa = (s) => {
  const t = (s || '').trim().toLowerCase();
  return t === '' || t === 'n/a' || t === 'na' || t === 'n/a.' || t === 'none' || t === '-' || t === 'tbd';
};
const clean = (s) => (isNa(s) ? undefined : String(s).trim());
const numOf = (s) => {
  if (s == null) return undefined;
  const n = Number(String(s).replace(/,/g, '').replace(/[^0-9.\-]/g, ''));
  return Number.isFinite(n) && String(s).trim() !== '' ? n : undefined;
};

// Deterministic brand colours from a team name (mirrors src/eventData/sampleData.ts).
function hsl(h, s, l) {
  s /= 100;
  l /= 100;
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  const to = (x) => Math.round(255 * x).toString(16).padStart(2, '0');
  return `#${to(f(0))}${to(f(8))}${to(f(4))}`;
}
function colorsFromName(name) {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  const hue = h % 360;
  return { primaryColor: hsl(hue, 72, 50), secondaryColor: hsl(hue, 30, 88), accentColor: hsl((hue + 165) % 360, 85, 56) };
}

// --- download / link resolution ----------------------------------------------
function resolveLink(url) {
  const u = (url || '').trim();
  let host = '';
  try {
    host = new URL(u).host.toLowerCase();
  } catch {
    return { kind: 'bad' };
  }
  if (host.includes('drive.google.com')) {
    const m = u.match(/\/d\/([^/]+)/) || u.match(/[?&]id=([^&]+)/);
    return m ? { kind: 'gdrive', id: m[1] } : { kind: 'bad' };
  }
  if (host.includes('dropbox.com')) {
    let dl = u.replace('dl=0', 'dl=1');
    if (!/[?&]dl=1/.test(dl)) dl += (dl.includes('?') ? '&' : '?') + 'dl=1';
    return { kind: 'http', url: dl };
  }
  return { kind: 'skip', host }; // sharepoint / box / onedrive / 1drv.ms → auth-walled
}

async function fetchBin(url, { timeoutMs = 30000, retries = 2 } = {}) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, { redirect: 'follow', headers: UA, signal: ctrl.signal });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return { buf: Buffer.from(await res.arrayBuffer()), contentType: res.headers.get('content-type') || '' };
    } catch (e) {
      lastErr = e.name === 'AbortError' ? new Error(`timeout after ${timeoutMs}ms`) : e;
      if (attempt < retries) await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr;
}

async function downloadGDrive(id) {
  let got = await fetchBin(`https://drive.google.com/uc?export=download&id=${id}`);
  if (got.contentType.includes('text/html')) {
    // large-file virus-scan interstitial → retry via the usercontent endpoint
    const html = got.buf.toString('utf8');
    const confirm = (html.match(/confirm=([0-9A-Za-z_-]+)/) || [])[1] || 't';
    const uuid = (html.match(/name="uuid" value="([^"]+)"/) || [])[1];
    let u = `https://drive.usercontent.google.com/download?id=${id}&export=download&confirm=${confirm}`;
    if (uuid) u += `&uuid=${uuid}`;
    got = await fetchBin(u);
    if (got.contentType.includes('text/html')) throw new Error('gdrive interstitial (file may need manual download)');
  }
  return got;
}

async function download(num, kind, link) {
  const cf = resolve(CACHE, `team-${num}-${kind}.bin`);
  if (existsSync(cf)) return { buf: readFileSync(cf), cached: true };
  const dl = resolveLink(link);
  if (dl.kind === 'skip') return { skipped: `auth-walled (${dl.host})` };
  if (dl.kind === 'bad') return { skipped: 'unrecognized link' };
  try {
    const got = dl.kind === 'gdrive' ? await downloadGDrive(dl.id) : await fetchBin(dl.url);
    writeFileSync(cf, got.buf);
    return { buf: got.buf };
  } catch (e) {
    return { skipped: 'download failed: ' + e.message };
  }
}

async function uploadFile(buf, name, kind, contentType) {
  const safe = name.replace(/[^A-Za-z0-9._-]/g, '_');
  const res = await fetch(`${TARGET}/api/files?name=${encodeURIComponent(safe)}&kind=${kind}`, {
    method: 'POST',
    headers: { 'Content-Type': contentType, ...authHeaders },
    body: buf,
  });
  if (!res.ok) throw new Error(`upload ${kind} HTTP ${res.status}`);
  const j = await res.json();
  if (!j.ok || !j.url) throw new Error('upload rejected');
  return j; // { ok, key, url }
}

// --- photo processing --------------------------------------------------------
// Teams sometimes submit a PDF, a HEIC/HEIF (iPhone), or a TIFF as their
// "photo" — formats sharp can't decode. Rescue page 1 via ImageMagick
// (Ghostscript/libheif-backed); convert sniffs the real format from the bytes.
// Truly non-image submissions (e.g. a ZIP) make convert fail → caller reports.
function rescueWithMagick(buf) {
  const stamp = `${process.pid}-${Math.random().toString(36).slice(2)}`;
  const inP = resolve(tmpdir(), `ingest-${stamp}.input`);
  const outP = resolve(tmpdir(), `ingest-${stamp}.png`);
  writeFileSync(inP, buf);
  try {
    execFileSync('convert', ['-density', '150', `${inP}[0]`, '-background', 'white', '-flatten', outP], { stdio: 'pipe' });
    return readFileSync(outP);
  } catch (e) {
    const detail = (e.stderr?.toString() || e.message || '').split('\n')[0];
    throw new Error('not a decodable image: ' + detail);
  } finally {
    rmSync(inP, { force: true });
    rmSync(outP, { force: true });
  }
}

async function processPhoto(buf) {
  let meta;
  try {
    meta = await sharp(buf, { failOn: 'none' }).metadata();
  } catch {
    buf = rescueWithMagick(buf); // HEIC / PDF / TIFF / odd formats → PNG
    meta = await sharp(buf, { failOn: 'none' }).metadata();
  }
  const img = sharp(buf, { failOn: 'none' });
  const longest = Math.max(meta.width || 0, meta.height || 0);
  const known = ['jpeg', 'png', 'webp', 'gif'].includes(meta.format);
  if (longest <= 1920 && buf.length <= 2 * 1024 * 1024 && known) {
    const ext = meta.format === 'jpeg' ? 'jpg' : meta.format;
    return { buf, contentType: `image/${meta.format}`, ext, width: meta.width, height: meta.height, resized: false };
  }
  const pipe = img.resize({ width: 1920, height: 1920, fit: 'inside', withoutEnlargement: true });
  if (meta.hasAlpha) {
    const out = await pipe.png({ compressionLevel: 9 }).toBuffer();
    return { buf: out, contentType: 'image/png', ext: 'png', width: meta.width, height: meta.height, resized: true };
  }
  const out = await pipe.jpeg({ quality: 88, mozjpeg: true }).toBuffer();
  return { buf: out, contentType: 'image/jpeg', ext: 'jpg', width: meta.width, height: meta.height, resized: true };
}

// --- DB REST -----------------------------------------------------------------
async function getState() {
  const res = await fetch(`${TARGET}/api/db/state`, { headers: authHeaders });
  if (!res.ok) throw new Error('GET /api/db/state HTTP ' + res.status);
  const j = await res.json();
  if (j.redacted) throw new Error('Set SEED_AUTH_TOKEN to a staff session token: without it private team details are withheld');
  return j.empty ? { teams: [], rockets: [], media: [] } : j;
}
async function upsert(entity, obj) {
  const res = await fetch(`${TARGET}/api/db/${entity}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders },
    body: JSON.stringify(obj),
  });
  if (!res.ok) throw new Error(`POST /api/db/${entity} HTTP ${res.status}`);
}

// --- ingest one team's .ork --------------------------------------------------
async function ingestOrk(num, link) {
  const got = await download(num, 'ork', link);
  if (got.skipped) return { skipped: got.skipped };
  let extract;
  try {
    extract = extractOrk(new Uint8Array(got.buf), `team-${num}.ork`);
  } catch (e) {
    return { skipped: 'not a valid .ork: ' + e.message };
  }
  if (got.buf.length > MAX_FILE_BYTES) return { skipped: `ork too large (${(got.buf.length / 1e6).toFixed(1)}MB)` };
  const up = await uploadFile(got.buf, `team-${num}.ork`, 'ork', 'application/octet-stream');
  let decalCount = 0;
  if (extract.decals) {
    for (const [name, dataUrl] of Object.entries(extract.decals)) {
      const m = dataUrl.match(/^data:([^;]+);base64,(.*)$/);
      if (!m) continue;
      const dbuf = Buffer.from(m[2], 'base64');
      const dup = await uploadFile(dbuf, `team-${num}-${name}`, 'image', m[1]);
      extract.decals[name] = dup.url;
      decalCount++;
    }
  }
  return { extract, fileKey: up.key, fileUrl: up.url, fileName: `team-${num}.ork`, decalCount };
}

// --- ingest one team's photo -------------------------------------------------
async function ingestPhoto(num, link, teamId) {
  const got = await download(num, 'photo', link);
  if (got.skipped) return { skipped: got.skipped };
  let proc;
  try {
    proc = await processPhoto(got.buf);
  } catch (e) {
    return { skipped: 'image decode failed: ' + e.message };
  }
  if (proc.buf.length > MAX_FILE_BYTES) return { skipped: 'photo too large after downscale' };
  const up = await uploadFile(proc.buf, `team-${num}-photo.${proc.ext}`, 'image', proc.contentType);
  const media = {
    id: `med-${num}-photo`,
    ownerType: 'team',
    ownerId: teamId,
    type: 'team_photo',
    url: up.url,
    fileName: `team-${num}-photo.${proc.ext}`,
    mimeType: proc.contentType,
    byteSize: proc.buf.length,
    approvedForBroadcast: true,
    uploadedAt: NOW,
    uploadedBy: 'ingest',
  };
  return { media, resized: proc.resized, dims: `${proc.width}x${proc.height}` };
}

// --- main --------------------------------------------------------------------
const wb = new ExcelJS.Workbook();
await wb.xlsx.readFile(XLSX);
const ws = wb.getWorksheet('Raw');
if (!ws) throw new Error('no "Raw" sheet in workbook');
const val = (r, L) => cellStr(ws.getRow(r).getCell(colNum(L)));

const state = await getState();
const teamByNum = new Map((state.teams || []).map((t) => [String(t.teamNumber), t]));
const rocketByTeamId = new Map((state.rockets || []).map((r) => [r.teamId, r]));

let dataRows = [];
for (let r = 2; r <= ws.rowCount; r++) if (val(r, 'B').trim()) dataRows.push(r);
const LIMIT = Number(process.env.INGEST_LIMIT || 0);
if (LIMIT > 0) dataRows.length = Math.min(LIMIT, dataRows.length);
// INGEST_ONLY=2,5,9 → re-process just these team numbers (targeted salvage re-run).
const ONLY = (process.env.INGEST_ONLY || '').split(',').map((s) => s.trim()).filter(Boolean);
if (ONLY.length) {
  const set = new Set(ONLY);
  dataRows = dataRows.filter((r) => set.has(val(r, 'B').trim()));
}
console.log(`Ingesting ${dataRows.length} teams → ${TARGET}\n`);

const report = [];
let ix = 0;
for (const r of dataRows) {
  ix++;
  const num = val(r, 'B').trim();
  const existing = teamByNum.get(num);
  const existingRocket = existing ? rocketByTeamId.get(existing.id) : rocketByTeamId.get(`team-${num}`);
  const teamId = existing?.id ?? `team-${num}`;
  const entry = { num, teamName: '', ork: '', photo: '', decals: 0 };

  try {
    // identity (curated livestream columns preferred, else roster, else raw form)
    const uniFromD = (val(r, 'D').split(' - ')[1] || '').trim();
    const teamName = clean(val(r, 'CS')) ?? existing?.teamName ?? uniFromD ?? `Team ${num}`;
    const university = clean(val(r, 'CU')) ?? existing?.universityName ?? uniFromD;
    const colors = existing
      ? { primaryColor: existing.primaryColor, secondaryColor: existing.secondaryColor, accentColor: existing.accentColor }
      : colorsFromName(teamName);
    entry.teamName = teamName;

    // download + parse the .ork and photo (sequential — gentle on Drive)
    const orkLink = val(r, 'Q');
    const photoLink = val(r, 'M');
    const orkRes = orkLink ? await ingestOrk(num, orkLink) : { skipped: 'no link' };
    const photoRes = photoLink ? await ingestPhoto(num, photoLink, teamId) : { skipped: 'no link' };

    const contactName = clean(val(r, 'DR'));
    const contactEmail = clean(val(r, 'DS'));
    const contact = contactName || contactEmail ? { name: contactName, email: contactEmail } : existing?.contact;

    const team = {
      ...(existing ?? {}),
      id: teamId,
      teamNumber: num,
      teamName,
      universityName: university,
      city: clean(val(r, 'E')) ?? existing?.city,
      state: clean(val(r, 'F')) ?? existing?.state,
      country: clean(val(r, 'G')) ?? existing?.country,
      division: clean(val(r, 'H')) ?? existing?.division,
      // Column BL is the motor type, not a category. The category follows `division`
      // (src/eventData/opsCategory.ts) unless someone has set one by hand.
      category: existing?.category,
      ...colors,
      bio: clean(val(r, 'K')) ?? existing?.bio,
      pronunciation: clean(val(r, 'CT')) ?? existing?.pronunciation,
      flyerOfRecord: clean(val(r, 'P')) ?? existing?.flyerOfRecord,
      sharedDriveUrl: clean(val(r, 'L')) ?? existing?.sharedDriveUrl,
      contact,
      teamPhotoId: photoRes.media?.id ?? existing?.teamPhotoId,
      active: existing?.active ?? true,
      approvedForBroadcast: existing?.approvedForBroadcast ?? true,
      createdAt: existing?.createdAt ?? NOW,
      updatedAt: NOW,
    };

    const orkFields = orkRes.extract ? toRocketFields(orkRes.extract) : {};
    const altFt = orkFields.expectedAltitudeFt ?? numOf(val(r, 'R'));
    const rocketName =
      clean(val(r, 'CW')) ?? clean(val(r, 'J')) ?? orkFields.rocketName ?? existingRocket?.rocketName ?? '';
    const rocket = {
      ...(existingRocket ?? {}),
      ...orkFields,
      id: existingRocket?.id ?? `rkt-${num}`,
      teamId,
      rocketName,
      expectedAltitude: altFt ? `${altFt.toLocaleString()} FT` : existingRocket?.expectedAltitude ?? 'TBD',
      expectedAltitudeFt: altFt ?? existingRocket?.expectedAltitudeFt,
      // explicit numeric specs from the progress report
      airframeDiameterMm: numOf(val(r, 'S')),
      finSemispanMm: numOf(val(r, 'T')),
      payloadWeightKg: numOf(val(r, 'U')),
      liftoffWeightKg: numOf(val(r, 'V')),
      propulsionType: clean(val(r, 'BL')),
      cotsOrSrad: clean(val(r, 'BM')),
      propulsionManufacturer: clean(val(r, 'BN')),
      motorDesignation: clean(val(r, 'BO')),
      totalImpulseNs: numOf(val(r, 'BP')),
      railLengthM: numOf(val(r, 'BU')),
      exitVelocityMs: numOf(val(r, 'BW')),
      staticStabilityPct: numOf(val(r, 'BX')),
      drogueDescentMs: numOf(val(r, 'CE')),
      mainDeployAltitudeFt: numOf(val(r, 'CJ')),
      mainDescentMs: numOf(val(r, 'CK')),
      payloadNarrative: clean(val(r, 'AB')),
      recoveryNarrative: clean(val(r, 'CB')),
      flightProfileUrl: clean(val(r, 'BY')),
      approvedForBroadcast: existingRocket?.approvedForBroadcast ?? true,
      createdAt: existingRocket?.createdAt ?? NOW,
      updatedAt: NOW,
    };
    if (orkRes.extract) {
      rocket.ork = orkRes.extract;
      rocket.orkFileKey = orkRes.fileKey;
      rocket.orkFileUrl = orkRes.fileUrl;
      rocket.orkFileName = orkRes.fileName;
    }

    if (photoRes.media) await upsert('media', photoRes.media);
    await upsert('teams', team);
    await upsert('rockets', rocket);

    entry.ork = orkRes.extract ? `ok${orkRes.decalCount ? ` (${orkRes.decalCount} decals)` : ''}` : `skip: ${orkRes.skipped}`;
    entry.decals = orkRes.decalCount || 0;
    entry.photo = photoRes.media ? `ok${photoRes.resized ? ' (downscaled)' : ''}` : `skip: ${photoRes.skipped}`;
  } catch (e) {
    entry.error = e.message;
  }

  report.push(entry);
  console.log(
    `[${String(ix).padStart(3)}/${dataRows.length}] #${num.padEnd(4)} ${entry.teamName.slice(0, 30).padEnd(30)} ork:${(entry.ork || entry.error || '?').slice(0, 28).padEnd(28)} photo:${entry.photo || entry.error || '?'}`,
  );
}

// --- summary -----------------------------------------------------------------
const reportPath = resolve(CACHE, 'report.json');
writeFileSync(reportPath, JSON.stringify(report, null, 2));
const orkOk = report.filter((e) => e.ork.startsWith('ok')).length;
const photoOk = report.filter((e) => e.photo.startsWith('ok')).length;
const errs = report.filter((e) => e.error);
console.log(`\n── done ─────────────────────────────────────────`);
console.log(`teams:  ${report.length}`);
console.log(`ork:    ${orkOk} ok · ${report.length - orkOk} skipped`);
console.log(`photo:  ${photoOk} ok · ${report.length - photoOk} skipped`);
console.log(`decals: ${report.reduce((s, e) => s + (e.decals || 0), 0)} uploaded`);
if (errs.length) console.log(`errors: ${errs.length} → see report.json`);
console.log(`report: ${reportPath}`);
