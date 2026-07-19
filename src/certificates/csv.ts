import type { Attendee } from './types';

/**
 * Robust-enough CSV parsing for attendee lists: handles quoted fields, escaped
 * quotes (""), commas inside quotes, and CRLF/LF line endings. Auto-detects a
 * header row and the name/email columns; falls back to positional (col 0 = name,
 * col 1 = email) when there's no recognizable header.
 */

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isValidEmail(value: string): boolean {
  return EMAIL_RE.test(value.trim());
}

/** Split raw CSV text into a matrix of trimmed cells. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  const src = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');

  for (let i = 0; i < src.length; i += 1) {
    const c = src[i];
    if (inQuotes) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += c;
      }
    } else if (c === '"') {
      inQuotes = true;
    } else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += c;
    }
  }
  // Flush the trailing field/row (unless the file ended on a newline with nothing after).
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.map((r) => r.map((cell) => cell.trim())).filter((r) => r.some((cell) => cell !== ''));
}

const NAME_ALIASES = ['name', 'full name', 'fullname', 'attendee', 'attendee name', 'recipient', 'participant'];
const EMAIL_ALIASES = ['email', 'e-mail', 'mail', 'email address', 'e-mail address'];
const FIRST_ALIASES = ['first', 'first name', 'firstname', 'given name'];
const LAST_ALIASES = ['last', 'last name', 'lastname', 'surname', 'family name'];

function indexOfAlias(header: string[], aliases: string[]): number {
  return header.findIndex((h) => aliases.includes(h.toLowerCase()));
}

export interface ParsedAttendees {
  attendees: Attendee[];
  warnings: string[];
}

function makeAttendee(name: string, email: string): Attendee {
  return {
    id: `att-${Math.random().toString(36).slice(2, 10)}`,
    name: name.trim(),
    email: email.trim(),
    status: 'pending',
  };
}

/** Parse an attendee CSV into deduped, validated rows plus human-readable warnings. */
export function parseAttendees(text: string): ParsedAttendees {
  const matrix = parseCsv(text);
  const warnings: string[] = [];
  if (matrix.length === 0) return { attendees: [], warnings: ['No rows found in the file.'] };

  const first = matrix[0];
  const hasHeader =
    indexOfAlias(first, NAME_ALIASES) >= 0 ||
    indexOfAlias(first, EMAIL_ALIASES) >= 0 ||
    indexOfAlias(first, FIRST_ALIASES) >= 0;

  let nameIdx = 0;
  let emailIdx = 1;
  let firstIdx = -1;
  let lastIdx = -1;
  let dataRows = matrix;

  if (hasHeader) {
    nameIdx = indexOfAlias(first, NAME_ALIASES);
    emailIdx = indexOfAlias(first, EMAIL_ALIASES);
    firstIdx = indexOfAlias(first, FIRST_ALIASES);
    lastIdx = indexOfAlias(first, LAST_ALIASES);
    dataRows = matrix.slice(1);
  } else {
    // No header: if the first column looks like emails, treat it as email-only.
    const col0Email = matrix.every((r) => !r[0] || isValidEmail(r[0]));
    if (col0Email && !matrix.some((r) => r.length > 1 && isValidEmail(r[1]))) {
      emailIdx = 0;
      nameIdx = -1;
    }
  }

  const seen = new Set<string>();
  const attendees: Attendee[] = [];
  let invalidEmails = 0;
  let missingEmails = 0;

  for (const r of dataRows) {
    let name = nameIdx >= 0 ? r[nameIdx] ?? '' : '';
    if ((!name || firstIdx >= 0) && (firstIdx >= 0 || lastIdx >= 0)) {
      name = [firstIdx >= 0 ? r[firstIdx] : '', lastIdx >= 0 ? r[lastIdx] : ''].filter(Boolean).join(' ').trim();
    }
    const email = emailIdx >= 0 ? (r[emailIdx] ?? '') : '';
    if (!name && !email) continue;

    if (!name && email) name = email.split('@')[0];

    const key = email.toLowerCase();
    if (email && seen.has(key)) continue;
    if (email) seen.add(key);

    if (!email) missingEmails += 1;
    else if (!isValidEmail(email)) invalidEmails += 1;

    attendees.push(makeAttendee(name, email));
  }

  if (invalidEmails) warnings.push(`${invalidEmails} row(s) have an invalid email — they can't be emailed until fixed.`);
  if (missingEmails) warnings.push(`${missingEmails} row(s) have no email — they can be included in the ZIP but not emailed.`);
  if (attendees.length === 0) warnings.push('No usable rows found. Expected columns for a name and an email.');

  return { attendees, warnings };
}
