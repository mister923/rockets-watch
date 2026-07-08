/**
 * Excel audit export. Consumes a ScoringResult (never re-derives) so the workbook
 * is always in lockstep with the engine — every input, subtotal, formula and
 * penalty is laid out for a human auditor. ExcelJS is dynamically imported to
 * keep it out of the main bundle.
 */
import type { ScoringResult } from './types';

interface TeamLike {
  teamName: string;
  teamNumber: string;
  universityName: string;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
export async function buildTeamAuditWorkbook(team: TeamLike, result: ScoringResult): Promise<any> {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'ROCKETS.watch';

  const summary = wb.addWorksheet('Summary');
  summary.addRows([
    ['Team', `#${team.teamNumber} ${team.teamName}`],
    ['University', team.universityName],
    ['Category', result.category],
    ['', ''],
    ['Component', 'Points', 'Max'],
    ['A — Progress', result.components.progress.points, result.components.progress.max],
    ['B — Technical Report', result.components.technicalReport.points, result.components.technicalReport.max],
    ['C — Design & Implementation', result.components.designImplementation.points, result.components.designImplementation.max],
    ['D — Flight', result.components.flight.points, result.components.flight.max],
    ['Earned (A+B+C+D)', result.earnedBeforeAdjust, ''],
    ['Adjustments', result.adjustments, ''],
    ['FINAL SCORE', result.finalScore, 1000],
    ['Disqualified', result.disqualified ? `YES — ${result.dqReasons.join('; ')}` : 'no', ''],
    ['Category-place eligible', result.eligibility.categoryPlacementEligible ? 'yes' : `no — ${result.eligibility.reasons.join('; ')}`, ''],
    ['Barrowman % error', result.awards.barrowman.percentError ?? 'n/a', ''],
  ]);
  summary.getColumn(1).width = 34;
  summary.getColumn(2).width = 40;

  const addComponent = (name: string, lines: { criterionId: string; points: number; max: number }[]) => {
    const ws = wb.addWorksheet(name);
    ws.addRow(['Criterion', 'Points', 'Max']);
    lines.forEach((l) => ws.addRow([l.criterionId, l.points, l.max]));
    ws.getColumn(1).width = 32;
  };
  addComponent('A - Progress', result.components.progress.lines);
  addComponent('B - Technical Report', result.components.technicalReport.lines);
  const di = result.components.designImplementation;
  const diWs = wb.addWorksheet('C - Design & Impl');
  diWs.addRow(['Criterion', 'Points', 'Max']);
  di.lines.forEach((l) => diWs.addRow([l.criterionId, l.points, l.max]));
  diWs.addRow(['Design Quality subtotal', di.designQuality, 120]);
  diWs.addRow(['Build Quality (raw)', di.buildQualityRaw, 120]);
  diWs.addRow([di.buildQualityCapped ? 'Build Quality (capped @60, non-DTEG)' : 'Build Quality', di.buildQuality, 120]);
  diWs.getColumn(1).width = 36;

  const flightWs = wb.addWorksheet('D - Flight');
  flightWs.addRow(['Item', 'Value']);
  flightWs.addRow(['Target apogee (ft)', di ? result.components.flight.apogee.targetFt : '']);
  flightWs.addRow(['Actual apogee (ft)', result.components.flight.apogee.actualFt ?? 'n/a']);
  flightWs.addRow(['Apogee formula', result.components.flight.apogee.formula]);
  flightWs.addRow(['Apogee points', result.components.flight.apogee.points]);
  flightWs.addRow(['Recovery', result.components.flight.recovery.success ? 'success (150)' : 'fail (0)']);
  flightWs.getColumn(1).width = 20;
  flightWs.getColumn(2).width = 60;

  const ledgerWs = wb.addWorksheet('Penalties & Bonuses');
  ledgerWs.addRow(['Kind', 'Label', 'Points', 'Code']);
  [...result.penalties, ...result.bonuses].forEach((l) => ledgerWs.addRow([l.kind, l.label, l.points, l.code ?? '']));
  ledgerWs.getColumn(2).width = 40;

  const traceWs = wb.addWorksheet('Trace');
  traceWs.addRow(['Step', 'Formula', 'Value']);
  result.trace.forEach((t) => traceWs.addRow([t.label, t.formula, t.value]));
  traceWs.getColumn(1).width = 32;
  traceWs.getColumn(2).width = 64;

  return wb;
}

export async function downloadWorkbook(wb: any, filename: string): Promise<void> {
  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
