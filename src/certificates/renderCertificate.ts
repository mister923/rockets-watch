import { PDFDocument, StandardFonts, rgb, degrees, type PDFFont, type RGB } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { encodeQr } from './qrcodegen';
import { expandTokens } from './defaults';
import type { CertificateTemplate } from './types';

/**
 * Isomorphic certificate PDF composer (pdf-lib). Draws a landscape US-Letter
 * certificate with a guilloché frame, a serial-bearing diagonal microtext
 * watermark, a vector verification seal, embedded hand-drawn signatures, and a
 * QR code linking to the public verify page. The live preview and the emailed
 * PDF both call this, so the preview IS the output.
 *
 * Custom OFL fonts (Playfair Display + Great Vibes) are fetched from /fonts and
 * embedded; if a fetch fails the renderer falls back to pdf-lib's built-in Times,
 * so generation never hard-fails.
 */

export interface RenderAuth {
  serial: string;
  signature: string;
  verifyUrl: string;
  issuedAt: string;
}

export interface RenderInput {
  template: CertificateTemplate;
  recipientName: string;
  auth: RenderAuth;
  /** During "arrange" mode the studio omits logos from the PDF and shows draggable
   *  overlays instead, so there's no double image. */
  options?: { omitLogos?: boolean };
}

const PAGE_W = 792; // 11in landscape
const PAGE_H = 612; // 8.5in

// WinAnsi-safe extras that pdf-lib's standard fonts can encode.
const KEEP_EXTRA = '–—‘’“”†‡•…‰‹›€™';
function sanitize(s: string): string {
  return [...(s ?? '')]
    .filter((ch) => {
      const c = ch.codePointAt(0) ?? 0;
      return (c >= 0x20 && c <= 0x7e) || (c >= 0xa0 && c <= 0xff) || ch === '\n' || ch === '\t' || KEEP_EXTRA.includes(ch);
    })
    .join('');
}

function hexToRgb(hex: string): RGB {
  const m = /^#?([0-9a-f]{6})$/i.exec((hex ?? '').trim());
  const n = m ? parseInt(m[1], 16) : 0x333333;
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}
function mix(a: RGB, b: RGB, t: number): RGB {
  return rgb(a.red + (b.red - a.red) * t, a.green + (b.green - a.green) * t, a.blue + (b.blue - a.blue) * t);
}
const WHITE = rgb(1, 1, 1);
const INK = rgb(0.12, 0.13, 0.16);
const MUTED = rgb(0.42, 0.45, 0.5);

function dataUrlToBytes(dataUrl: string): { bytes: Uint8Array; mime: string } | null {
  const m = /^data:([^;,]+)?(;base64)?,(.*)$/s.exec(dataUrl);
  if (!m) return null;
  const mime = m[1] || 'application/octet-stream';
  const data = m[3];
  if (m[2]) {
    const bin = atob(data);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
    return { bytes, mime };
  }
  return { bytes: new TextEncoder().encode(decodeURIComponent(data)), mime };
}

// Module-level cache so a batch of certificates fetches each font only once.
const fontBytesCache: Record<string, ArrayBuffer | null> = {};
async function fetchFont(url: string): Promise<ArrayBuffer | null> {
  if (url in fontBytesCache) return fontBytesCache[url];
  try {
    const r = await fetch(url);
    fontBytesCache[url] = r.ok ? await r.arrayBuffer() : null;
  } catch {
    fontBytesCache[url] = null;
  }
  return fontBytesCache[url];
}

interface Fonts {
  display: PDFFont; // Playfair (headings)
  script: PDFFont; // Great Vibes (recipient name)
  serif: PDFFont; // body
  serifItalic: PDFFont;
  sans: PDFFont; // labels
  sansBold: PDFFont;
}

async function loadFonts(doc: PDFDocument): Promise<Fonts> {
  doc.registerFontkit(fontkit);
  const serif = await doc.embedFont(StandardFonts.TimesRoman);
  const serifItalic = await doc.embedFont(StandardFonts.TimesRomanItalic);
  const sans = await doc.embedFont(StandardFonts.Helvetica);
  const sansBold = await doc.embedFont(StandardFonts.HelveticaBold);

  const playfairBytes = await fetchFont('/fonts/PlayfairDisplay.ttf');
  const vibesBytes = await fetchFont('/fonts/GreatVibes-Regular.ttf');
  const display = playfairBytes ? await doc.embedFont(new Uint8Array(playfairBytes), { subset: true }) : serif;
  const script = vibesBytes ? await doc.embedFont(new Uint8Array(vibesBytes), { subset: true }) : serifItalic;
  return { display, script, serif, serifItalic, sans, sansBold };
}

// ---- text helpers ---------------------------------------------------------

function centerText(page: ReturnType<PDFDocument['addPage']>, text: string, font: PDFFont, size: number, y: number, color: RGB, opacity = 1): void {
  const t = sanitize(text);
  const w = font.widthOfTextAtSize(t, size);
  page.drawText(t, { x: (PAGE_W - w) / 2, y, size, font, color, opacity });
}

function centerTracked(page: ReturnType<PDFDocument['addPage']>, text: string, font: PDFFont, size: number, y: number, color: RGB, tracking: number): void {
  const chars = [...sanitize(text)];
  const widths = chars.map((c) => font.widthOfTextAtSize(c, size));
  const total = widths.reduce((s, w) => s + w, 0) + tracking * Math.max(0, chars.length - 1);
  let x = (PAGE_W - total) / 2;
  chars.forEach((c, i) => {
    page.drawText(c, { x, y, size, font, color });
    x += widths[i] + tracking;
  });
}

function wrapText(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const words = sanitize(text).split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const trial = cur ? `${cur} ${w}` : w;
    if (font.widthOfTextAtSize(trial, size) > maxWidth && cur) {
      lines.push(cur);
      cur = w;
    } else {
      cur = trial;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

// ---- decorative elements --------------------------------------------------

function drawFrame(page: ReturnType<PDFDocument['addPage']>, accent: RGB): void {
  const light = mix(accent, WHITE, 0.55);
  // Cream page
  page.drawRectangle({ x: 0, y: 0, width: PAGE_W, height: PAGE_H, color: rgb(0.996, 0.988, 0.972) });
  // Outer heavy rule
  page.drawRectangle({ x: 24, y: 24, width: PAGE_W - 48, height: PAGE_H - 48, borderColor: accent, borderWidth: 2.4 });
  // Thin inner rule
  page.drawRectangle({ x: 33, y: 33, width: PAGE_W - 66, height: PAGE_H - 66, borderColor: light, borderWidth: 0.8 });
  // Corner diamonds
  for (const [cx, cy] of [
    [24, 24],
    [PAGE_W - 24, 24],
    [24, PAGE_H - 24],
    [PAGE_W - 24, PAGE_H - 24],
  ]) {
    page.drawRectangle({ x: cx - 4, y: cy - 4, width: 8, height: 8, color: accent, rotate: degrees(45) });
  }
}

/** Diagonal tiled microtext — the serial makes it certificate-specific. */
function drawWatermark(page: ReturnType<PDFDocument['addPage']>, template: CertificateTemplate, serial: string, font: PDFFont): void {
  const phrase = sanitize(`${template.org.toUpperCase()}  ·  IREC 2026  ·  ${serial}  ·  AUTHENTIC  ·  `);
  const size = 7;
  const line = phrase.repeat(10);
  const gray = rgb(0.62, 0.6, 0.55);
  for (let y = -40; y < PAGE_H + 80; y += 22) {
    page.drawText(line, { x: -160, y, size, font, color: gray, opacity: 0.05, rotate: degrees(28) });
  }
}

function drawSeal(page: ReturnType<PDFDocument['addPage']>, cx: number, cy: number, r: number, accent: RGB, fonts: Fonts): void {
  const light = mix(accent, WHITE, 0.4);
  page.drawCircle({ x: cx, y: cy, size: r, borderColor: accent, borderWidth: 1.6, color: rgb(1, 1, 1), opacity: 1 });
  page.drawCircle({ x: cx, y: cy, size: r - 6, borderColor: light, borderWidth: 0.7 });
  // Radial ticks between the rings
  const ticks = 48;
  for (let i = 0; i < ticks; i += 1) {
    const a = (i / ticks) * Math.PI * 2;
    const r1 = r - 5.4;
    const r2 = r - 1.2;
    page.drawLine({
      start: { x: cx + Math.cos(a) * r1, y: cy + Math.sin(a) * r1 },
      end: { x: cx + Math.cos(a) * r2, y: cy + Math.sin(a) * r2 },
      thickness: 0.6,
      color: light,
    });
  }
  // Arced text around the rim
  drawCircularText(page, 'AUTHENTICATED CERTIFICATE', cx, cy, r - 11, fonts.sansBold, 6, accent, 90, 168, true);
  drawCircularText(page, 'IREC 2026', cx, cy, r - 11, fonts.sansBold, 6, accent, 270, 74, false);
  // Central star
  drawStar(page, cx, cy + 4, 8.5, accent);
  centerTextAt(page, 'VERIFIED', fonts.sansBold, 6, cx, cy - 12, accent);
}

function centerTextAt(page: ReturnType<PDFDocument['addPage']>, text: string, font: PDFFont, size: number, cx: number, y: number, color: RGB): void {
  const w = font.widthOfTextAtSize(text, size);
  page.drawText(text, { x: cx - w / 2, y, size, font, color });
}

/**
 * Draw text evenly along a circular arc. `centerDeg` is the arc's midpoint
 * (math convention: 0°=east, 90°=north/top, 270°=south/bottom); `spreadDeg` is
 * the total angular width; `topArc` reads outward across the top, else inward
 * across the bottom. Each glyph is placed by its VISUAL center and rotated
 * tangent to the circle, so the run is truly concentric.
 */
function drawCircularText(
  page: ReturnType<PDFDocument['addPage']>,
  text: string,
  cx: number,
  cy: number,
  radius: number,
  font: PDFFont,
  size: number,
  color: RGB,
  centerDeg: number,
  spreadDeg: number,
  topArc: boolean,
): void {
  const chars = [...text];
  const n = chars.length;
  const dir = topArc ? -1 : 1; // left→right advances CW on top, CCW on bottom
  chars.forEach((ch, i) => {
    const frac = n > 1 ? i / (n - 1) - 0.5 : 0;
    const deg = centerDeg + dir * frac * spreadDeg;
    const a = (deg * Math.PI) / 180;
    // Point on the circle where this glyph's center should sit.
    const px = cx + radius * Math.cos(a);
    const py = cy + radius * Math.sin(a);
    const rotDeg = topArc ? deg - 90 : deg + 90;
    const rr = (rotDeg * Math.PI) / 180;
    // Glyph local axes in page space: u = advance (baseline), v = up.
    const ux = Math.cos(rr);
    const uy = Math.sin(rr);
    const vx = -Math.sin(rr);
    const vy = Math.cos(rr);
    const w = font.widthOfTextAtSize(ch, size);
    // pdf-lib's origin is the glyph's bottom-left; shift back from the visual
    // center by half its width (along u) and ~half its cap height (along v).
    const ox = px - ux * (w / 2) - vx * (size * 0.34);
    const oy = py - uy * (w / 2) - vy * (size * 0.34);
    page.drawText(ch, { x: ox, y: oy, size, font, color, rotate: degrees(rotDeg) });
  });
}

function drawStar(page: ReturnType<PDFDocument['addPage']>, cx: number, cy: number, r: number, color: RGB): void {
  // Approximate a filled 5-point star with two overlapping triangles.
  const pts = (rot: number) =>
    [0, 1, 2].map((k) => {
      const a = ((rot + k * 120) * Math.PI) / 180;
      return { x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) };
    });
  for (const tri of [pts(90), pts(-90)]) {
    page.drawLine({ start: tri[0], end: tri[1], thickness: r * 0.9, color });
    page.drawLine({ start: tri[1], end: tri[2], thickness: r * 0.9, color });
    page.drawLine({ start: tri[2], end: tri[0], thickness: r * 0.9, color });
  }
}

function drawQr(page: ReturnType<PDFDocument['addPage']>, matrix: boolean[][], x: number, y: number, size: number, dark: RGB): void {
  const count = matrix.length;
  const quiet = 2;
  const total = count + quiet * 2;
  const m = size / total;
  page.drawRectangle({ x, y, width: size, height: size, color: WHITE, borderColor: mix(dark, WHITE, 0.7), borderWidth: 0.6 });
  for (let r = 0; r < count; r += 1) {
    for (let c = 0; c < count; c += 1) {
      if (!matrix[r][c]) continue;
      const px = x + (c + quiet) * m;
      const py = y + size - (r + quiet + 1) * m;
      page.drawRectangle({ x: px, y: py, width: m * 1.04, height: m * 1.04, color: dark });
    }
  }
}

// ---- main -----------------------------------------------------------------

export async function renderCertificatePdf(input: RenderInput): Promise<Uint8Array> {
  const { template, recipientName, auth } = input;
  const accent = hexToRgb(template.accentColor);
  const doc = await PDFDocument.create();
  doc.setTitle(`${template.heading} — ${recipientName}`);
  doc.setSubject(template.eventName);
  doc.setProducer('ROCKETS.watch certificate generator');
  doc.setKeywords([auth.serial, 'certificate', template.eventId]);

  const fonts = await loadFonts(doc);
  const page = doc.addPage([PAGE_W, PAGE_H]);

  drawFrame(page, accent);
  drawWatermark(page, template, auth.serial, fonts.sans);

  // Logos are placed freely (see drawLogos, below) and don't reserve layout space.
  let top = PAGE_H - 62;

  // Organization
  centerTracked(page, template.org.toUpperCase(), fonts.sansBold, 11, top - 6, mix(INK, WHITE, 0.15), 2.4);
  top -= 26;

  // Heading
  centerText(page, template.heading, fonts.display, 38, top - 34, INK);
  top -= 34;

  // Divider
  page.drawLine({ start: { x: PAGE_W / 2 - 60, y: top - 12 }, end: { x: PAGE_W / 2 + 60, y: top - 12 }, thickness: 1.4, color: accent });
  page.drawCircle({ x: PAGE_W / 2, y: top - 11.5, size: 2.2, color: accent });
  top -= 34;

  // Presented-to
  centerText(page, template.presentedTo, fonts.serifItalic, 13, top, MUTED);
  top -= 40;

  // Recipient name (script)
  const name = recipientName.trim() || 'Recipient Name';
  centerText(page, name, fonts.script, 52, top - 8, mix(INK, accent, 0.15));
  {
    const nameW = Math.min(fonts.script.widthOfTextAtSize(name, 52) + 60, PAGE_W - 160);
    page.drawLine({ start: { x: (PAGE_W - nameW) / 2, y: top - 20 }, end: { x: (PAGE_W + nameW) / 2, y: top - 20 }, thickness: 0.8, color: mix(accent, WHITE, 0.3) });
  }
  top -= 52;

  // Body
  const body = expandTokens(template.bodyText, {
    name,
    event: template.eventName,
    org: template.org,
    date: template.dateText,
    location: template.location,
  });
  const bodyLines = wrapText(body, fonts.serif, 12.5, PAGE_W * 0.68);
  let by = top - 6;
  for (const line of bodyLines) {
    centerText(page, line, fonts.serif, 12.5, by, mix(INK, WHITE, 0.05));
    by -= 18;
  }

  // Date · location
  centerTracked(page, `${template.dateText}    ·    ${template.location}`.toUpperCase(), fonts.sans, 9.5, by - 6, MUTED, 1.4);

  // Signature zones — centered band, clear of the seal (left) and QR (right).
  const zones = template.signatures.filter((z) => z.title || z.name || z.signatureImage);
  if (zones.length) {
    const bandLeft = 200;
    const bandRight = PAGE_W - 200;
    const bandW = bandRight - bandLeft;
    const ruleW = Math.min(150, bandW / zones.length - 16);
    const ruleY = 120;
    for (let i = 0; i < zones.length; i += 1) {
      const zone = zones[i];
      const cx = bandLeft + (bandW * (i + 0.5)) / zones.length;
      // Signature ink or typed script above the rule
      if (zone.signatureImage) {
        const parsed = dataUrlToBytes(zone.signatureImage);
        if (parsed) {
          try {
            const img = await doc.embedPng(parsed.bytes);
            const h = Math.min(42, (img.height / img.width) * ruleW);
            const w = (img.width / img.height) * h;
            page.drawImage(img, { x: cx - w / 2, y: ruleY + 4, width: w, height: Math.max(1, h) });
          } catch {
            /* ignore */
          }
        }
      } else if (zone.typed || zone.name) {
        centerTextAt(page, zone.typed || zone.name, fonts.script, 26, cx, ruleY + 8, mix(INK, accent, 0.1));
      }
      page.drawLine({ start: { x: cx - ruleW / 2, y: ruleY }, end: { x: cx + ruleW / 2, y: ruleY }, thickness: 0.9, color: mix(INK, WHITE, 0.5) });
      if (zone.name) centerTextAt(page, zone.name, fonts.sansBold, 10, cx, ruleY - 14, INK);
      if (zone.title) centerTracked2(page, zone.title.toUpperCase(), fonts.sans, 7.5, cx, ruleY - 25, MUTED, 1);
    }
  }

  // Verification seal (bottom-left)
  drawSeal(page, 92, 88, 44, accent, fonts);

  // QR + authenticity block (bottom-right). The details stack ABOVE the QR,
  // right-aligned to its edge, so they stay clear of the signatory band.
  const qrSize = 84;
  const qrX = PAGE_W - 40 - qrSize;
  const qrY = 44;
  const qrRight = qrX + qrSize;
  drawQr(page, encodeQr(auth.verifyUrl, 'M'), qrX, qrY, qrSize, INK);
  // Bottom line closest to the QR, stacking upward.
  const infoLines: Array<[string, string]> = [
    ['ISSUED', auth.issuedAt.slice(0, 10)],
    ['SIGNATURE', `${auth.signature.slice(0, 16)}…`],
    ['SERIAL', auth.serial],
  ];
  infoLines.forEach(([label, value], i) => {
    const y = qrY + qrSize + 8 + i * 13;
    const lw = fonts.sans.widthOfTextAtSize(label, 6.5);
    const vw = fonts.sansBold.widthOfTextAtSize(value, 8);
    const startX = qrRight - (lw + 6 + vw);
    page.drawText(label, { x: startX, y: y + 0.5, size: 6.5, font: fonts.sans, color: MUTED });
    page.drawText(value, { x: startX + lw + 6, y, size: 8, font: fonts.sansBold, color: INK });
  });
  page.drawText('Scan to verify authenticity', {
    x: qrRight - fonts.sans.widthOfTextAtSize('Scan to verify authenticity', 6.5),
    y: qrY - 10,
    size: 6.5,
    font: fonts.sans,
    color: MUTED,
  });

  // Footer
  if (template.footerText) centerTracked(page, template.footerText.toUpperCase(), fonts.sans, 8, 40, mix(MUTED, WHITE, 0.1), 1.6);

  // Placed logos / images — drawn last so they sit on top. Omitted while arranging
  // (the studio shows draggable overlays instead).
  if (!input.options?.omitLogos) {
    for (const logo of template.logos ?? []) {
      const parsed = dataUrlToBytes(logo.dataUrl);
      if (!parsed) continue;
      try {
        const img = /png/i.test(parsed.mime) ? await doc.embedPng(parsed.bytes) : await doc.embedJpg(parsed.bytes);
        const h = Math.max(1, logo.h * PAGE_H);
        const w = (img.width / img.height) * h;
        page.drawImage(img, { x: logo.cx * PAGE_W - w / 2, y: PAGE_H - logo.cy * PAGE_H - h / 2, width: w, height: h });
      } catch {
        /* skip a bad image */
      }
    }
  }

  return doc.save();
}

// tracked text centered on an arbitrary cx (used for zone titles)
function centerTracked2(page: ReturnType<PDFDocument['addPage']>, text: string, font: PDFFont, size: number, cx: number, y: number, color: RGB, tracking: number): void {
  const chars = [...sanitize(text)];
  const widths = chars.map((c) => font.widthOfTextAtSize(c, size));
  const total = widths.reduce((s, w) => s + w, 0) + tracking * Math.max(0, chars.length - 1);
  let x = cx - total / 2;
  chars.forEach((c, i) => {
    page.drawText(c, { x, y, size, font, color });
    x += widths[i] + tracking;
  });
}
