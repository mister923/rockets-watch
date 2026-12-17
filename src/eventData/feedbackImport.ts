import type { EventState, Flight, Rocket, Team, RadioUnit } from './types';
import { categoryFromText } from './opsCategory';

export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = []; let row: string[] = []; let cell = ''; let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') { if (quoted && text[i + 1] === '"') { cell += '"'; i++; } else quoted = !quoted; }
    else if (!quoted && (c === ',' || c === '\n')) {
      row.push(cell.replace(/\r$/, '')); cell = '';
      if (c === '\n') { rows.push(row); row = []; }
    } else cell += c;
  }
  if (quoted) throw new Error('Unclosed quoted CSV field');
  if (cell || row.length) { row.push(cell.replace(/\r$/, '')); rows.push(row); }
  const headers = rows.shift()?.map((h) => h.replace(/^\uFEFF/, '').trim()) ?? [];
  if (new Set(headers).size !== headers.length) throw new Error('Duplicate CSV headers');
  return rows.filter((r) => r.some(Boolean)).map((r) => {
    if (r.length !== headers.length) throw new Error('CSV row has the wrong number of columns');
    return Object.fromEntries(headers.map((h, i) => [h, r[i]]));
  });
}

export interface FeedbackImportPlan {
  teams: { id: string; patch: Partial<Team> }[];
  rockets: { id: string; patch: Partial<Rocket> }[];
  flights: { id: string; patch: Partial<Flight> }[];
  errors: string[];
  version: number;
}

/** Normalized PR3 CSV/JSON or Jim's postflight CSV. Nothing mutates until reviewed. */
export function planFeedbackImport(s: EventState, rows: Record<string, unknown>[]): FeedbackImportPlan {
  const p: FeedbackImportPlan = { teams: [], rockets: [], flights: [], errors: [], version: s.version };
  const seen = new Set<string>();
  for (const [i, row] of rows.entries()) {
    const number = String(row.teamNumber ?? row.team_id ?? '').trim();
    const teams = s.teams.filter((t) => String(t.teamNumber) === number);
    if (teams.length !== 1) { p.errors.push(`Row ${i + 1}: team ${number || '(missing)'} is not unique in this event`); continue; }
    const team = teams[0];
    const key = `${team.id}/${row.flt_date ?? 'pr3'}`;
    if (seen.has(key)) { p.errors.push(`Row ${i + 1}: duplicate team/date`); continue; } seen.add(key);
    const numeric = (key: string): number | undefined => {
      if (row[key] == null || row[key] === '') return undefined;
      const value = Number(row[key]);
      if (!Number.isFinite(value) || value < 0) { p.errors.push(`Row ${i + 1}: invalid ${key}`); return undefined; }
      return value;
    };
    if ('actual_alt' in row || 'flt_date' in row) {
      const date = String(row.flt_date ?? '').trim();
      const parts = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(date);
      const normalized = parts ? `${parts[3]}-${parts[1].padStart(2, '0')}-${parts[2].padStart(2, '0')}` : date;
      const flights = s.flights.filter((f) => f.teamId === team.id && f.status !== 'scrubbed' && (!normalized || (f.launchTime ?? f.createdAt).slice(0, 10) === normalized));
      if (flights.length !== 1) { p.errors.push(`Row ${i + 1}: select/reconcile the flight for team ${number} on ${date}; ${flights.length} matches`); continue; }
      const patch: Partial<Flight> = {};
      const actual = numeric('actual_alt'); const predicted = numeric('pred_alt');
      // Jim's tgt_alt is the CATEGORY target; pred_alt is the flight-card prediction.
      if (actual != null) { patch.actualAltitudeFt = actual; patch.actualAltitude = `${actual} ft`; }
      if (predicted != null) patch.flightCardAltitudeFt = predicted;
      if (row.recovery_cond) patch.damageSummary = String(row.recovery_cond);
      if (row.remarks) patch.resultNotes = String(row.remarks);
      p.flights.push({ id: flights[0].id, patch });
      continue;
    }
    const teamPatch: Partial<Team> = {};
    for (const field of ['teamName', 'universityName', 'city', 'state', 'country', 'pronunciation', 'flyerOfRecord'] as const) {
      if (typeof row[field] === 'string' && row[field]) teamPatch[field] = row[field];
    }
    if (row.category) {
      // Accepts our ids ("30k-cots") and PR3's wording ("30K COTS", "30K COTS (h)").
      const category = categoryFromText(String(row.category));
      if (!category) p.errors.push(`Row ${i + 1}: unknown category ${row.category}`);
      else teamPatch.category = category;
      const motor = /\(([sh])\)/i.exec(String(row.category))?.[1].toLowerCase();
      if (motor) teamPatch.motorSubtype = motor as 's' | 'h';
    }
    const rockets = s.rockets.filter((r) => r.teamId === team.id);
    if (rockets.length !== 1) { p.errors.push(`Row ${i + 1}: expected one rocket for team ${number}`); continue; }
    const rocketPatch: Partial<Rocket> = {};
    if (row.radios !== undefined) {
      let declarations: unknown = row.radios;
      if (typeof declarations === 'string') { try { declarations = JSON.parse(declarations); } catch { declarations = null; } }
      if (!Array.isArray(declarations)) p.errors.push(`Row ${i + 1}: radios must be a JSON array`);
      else {
        const radios = structuredClone(rockets[0].radios ?? []);
        const ids = new Set<string>();
        for (const unit of declarations) {
          if (!unit || typeof unit.id !== 'string' || ids.has(unit.id) || !['rocket', 'booster', 'payload'].includes(unit.section) || !['cots_gps', 'srad_900', 'video', 'telemetry'].includes(unit.kind)) {
            p.errors.push(`Row ${i + 1}: invalid or duplicate transmitter declaration`); continue;
          }
          ids.add(unit.id);
          const existing = radios.find((r) => r.id === unit.id);
          const next: RadioUnit = { ...existing, id: unit.id, section: unit.section, kind: unit.kind };
          for (const field of ['model', 'txNumber', 'options', 'lvto', 'power', 'mode'] as const) if (typeof unit[field] === 'string') next[field] = unit[field];
          for (const field of ['bandGhz', 'bandwidthMhz'] as const) if (unit[field] != null) {
            if (typeof unit[field] !== 'number' || !Number.isFinite(unit[field]) || unit[field] <= 0) p.errors.push(`Row ${i + 1}: invalid ${field}`);
            else next[field] = unit[field];
          }
          if (unit.gpsType != null) {
            if (!['FW', 'Swift', 'AIM', 'Fluctus', 'Other'].includes(unit.gpsType)) p.errors.push(`Row ${i + 1}: invalid tracker family`);
            else next.gpsType = unit.gpsType;
          }
          if (existing) Object.assign(existing, next); else radios.push(next);
        }
        rocketPatch.radios = radios;
      }
    }
    for (const field of ['rocketName', 'propulsionType', 'motorDesignation', 'staging', 'payloadDeployment', 'activeControls', 'launchAnnouncement'] as const) {
      if (typeof row[field] === 'string' && row[field]) rocketPatch[field] = row[field];
    }
    for (const field of ['deployedPayload', 'sradChargeAltimeter', 'liveVideo'] as const) {
      if (row[field] == null || row[field] === '') continue;
      const value = String(row[field]).toLowerCase();
      if (!['true', 'false', 'yes', 'no', 'y', 'n', '1', '0'].includes(value)) p.errors.push(`Row ${i + 1}: invalid ${field}`);
      else rocketPatch[field] = ['true', 'yes', 'y', '1'].includes(value);
    }
    p.teams.push({ id: team.id, patch: teamPatch }); p.rockets.push({ id: rockets[0].id, patch: rocketPatch });
  }
  return p;
}

export function applyFeedbackImport(s: EventState, p: FeedbackImportPlan): void {
  if (p.errors.length) throw new Error('Resolve import errors before applying');
  for (const key of ['teams', 'rockets', 'flights'] as const) for (const update of p[key]) {
    const row = s[key].find((r) => r.id === update.id);
    if (!row) throw new Error('Import target no longer exists');
    Object.assign(row, update.patch, { updatedAt: new Date().toISOString() });
  }
}
