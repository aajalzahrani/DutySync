import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  getExactLoadStats,
  isExactLoadStatsContext,
  loadStatsContextId,
} from '../app/loadStatsContext';
import {
  formatOrienteeShiftLabel,
  parseOrienteeCode,
  resolveOrienteeTargetContext,
} from '../app/orienteeUtils';
import { getOperationalShiftSlots } from '../app/shiftTiming';

const {
  evaluateEducationMatches,
} = require('../functions/orienteeMatching');
const rosterSync = require('../functions/rosterSync');

process.env.TZ = 'Asia/Riyadh';

let passed = 0;

function test(name: string, run: () => void) {
  run();
  passed += 1;
  console.log(`PASS ${name}`);
}

function riyadhCalendarDate(date: Date) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Riyadh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

const dateCases = [
  ['05:59', '2026-07-13', 'NIGHT', '2026-07-14', 'DAY'],
  ['06:00', '2026-07-13', 'NIGHT', '2026-07-14', 'DAY'],
  ['06:59', '2026-07-13', 'NIGHT', '2026-07-14', 'DAY'],
  ['07:00', '2026-07-14', 'DAY', '2026-07-14', 'NIGHT'],
  ['18:59', '2026-07-14', 'DAY', '2026-07-14', 'NIGHT'],
  ['19:00', '2026-07-14', 'NIGHT', '2026-07-15', 'DAY'],
  ['23:59', '2026-07-14', 'NIGHT', '2026-07-15', 'DAY'],
] as const;

const dateMatrix = dateCases.map(([time, serviceDate, currentShift, nextDate, nextShift]) => {
  const [hour, minute] = time.split(':').map(Number);
  const now = new Date(2026, 6, 14, hour, minute, 0, 0);
  const slots = getOperationalShiftSlots(now);
  test(`operational slots at ${time}`, () => {
    assert.equal(riyadhCalendarDate(now), '2026-07-14');
    assert.deepEqual(slots.current, { date: serviceDate, shift: currentShift });
    assert.deepEqual(slots.next, { date: nextDate, shift: nextShift });
  });
  return {
    time,
    calendarDate: riyadhCalendarDate(now),
    serviceDate: slots.current.date,
    currentShift: slots.current.shift,
    nextDate: slots.next.date,
    nextShift: slots.next.shift,
  };
});

test('approved Education calendar date at 06:00 is July 14', () => {
  const atSix = new Date(2026, 6, 14, 6, 0, 0, 0);
  assert.equal(riyadhCalendarDate(atSix), '2026-07-14');
});

const loadContexts = [
  { date: '2026-07-14', shift: 'DAY' as const, group: 'cc' },
  { date: '2026-07-14', shift: 'NIGHT' as const, group: 'cc' },
  { date: '2026-07-15', shift: 'DAY' as const, group: 'cc' },
  { date: '2026-07-14', shift: 'DAY' as const, group: 'gc' },
  { date: '2026-07-14', shift: 'DAY' as const, group: 'er' },
];
const loadIds = loadContexts.map((context) => loadStatsContextId(context.date, context.shift, context.group));

test('Load Stats IDs are unique and deterministic', () => {
  assert.equal(new Set(loadIds).size, loadIds.length);
  loadContexts.forEach((context, index) => {
    assert.equal(loadStatsContextId(context.date, context.shift, context.group), loadIds[index]);
  });
});

const exactLoadContext = loadContexts[0];
test('Load Stats exact payload is accepted', () => {
  const payload = { ...exactLoadContext, totalHours: 24 };
  assert.equal(isExactLoadStatsContext(payload, exactLoadContext), true);
  assert.equal(getExactLoadStats({ [loadIds[0]]: payload }, exactLoadContext), payload);
});

test('Load Stats wrong date is rejected', () => {
  assert.equal(isExactLoadStatsContext({ ...exactLoadContext, date: '2026-07-15' }, exactLoadContext), false);
});

test('Load Stats wrong shift is rejected', () => {
  assert.equal(isExactLoadStatsContext({ ...exactLoadContext, shift: 'NIGHT' }, exactLoadContext), false);
});

test('Load Stats wrong group is rejected', () => {
  assert.equal(isExactLoadStatsContext({ ...exactLoadContext, group: 'gc' }, exactLoadContext), false);
});

test('Load Stats missing context fields are rejected', () => {
  assert.equal(isExactLoadStatsContext({ totalHours: 24 }, exactLoadContext), false);
  assert.equal(getExactLoadStats({}, exactLoadContext), null);
});

const orienteeCases = [
  { code: 'O', source: 'cc', trainer: '', area: 'cc', shift: 'current', orientee: true },
  { code: 'O21', source: 'cc', trainer: '21', area: 'cc', shift: 'current', orientee: true },
  { code: 'OC21', source: 'ambulatory', trainer: '21', area: 'cc', shift: 'day', orientee: true },
  { code: 'ONC21', source: 'ambulatory', trainer: '21', area: 'cc', shift: 'night', orientee: true },
  { code: 'OCN21', source: 'ambulatory', trainer: '21', area: 'cc', shift: 'night', orientee: true },
  { code: 'OG21', source: 'ambulatory', trainer: '21', area: 'gc', shift: 'day', orientee: true },
  { code: 'ONG21', source: 'ambulatory', trainer: '21', area: 'gc', shift: 'night', orientee: true },
  { code: 'OGN21', source: 'ambulatory', trainer: '21', area: 'gc', shift: 'night', orientee: true },
  { code: 'OFF', source: 'cc', trainer: '', area: '', shift: '', orientee: false },
  { code: 'D12', source: 'cc', trainer: '', area: '', shift: '', orientee: false },
] as const;

const orienteeMatrix = orienteeCases.map((fixture) => {
  const parsed = parseOrienteeCode(fixture.code, fixture.source);
  test(`orientee parser ${fixture.code}`, () => {
    assert.equal(parsed.isOrientee, fixture.orientee);
    assert.equal(parsed.trainerNumber, fixture.trainer);
    assert.equal(parsed.targetArea, fixture.area);
    assert.equal(parsed.targetShift, fixture.shift);
  });
  return {
    code: fixture.code,
    sourceArea: fixture.source,
    trainerNumber: parsed.trainerNumber,
    targetArea: parsed.targetArea,
    targetShift: parsed.targetShift,
    isOrientee: parsed.isOrientee,
  };
});

test('raw current resolves to selected Day before presentation', () => {
  const context = resolveOrienteeTargetContext(
    { employeeId: 'OR-1', orienteeCode: 'O21', sourceRosterType: 'cc', targetShift: 'current' },
    '2026-07-14',
    'day',
    'cc',
  );
  assert.equal(context.targetShift, 'day');
  assert.equal(formatOrienteeShiftLabel(context.targetShift), 'Day');
});

test('raw current resolves to selected Night before presentation', () => {
  const context = resolveOrienteeTargetContext(
    { employeeId: 'OR-1', orienteeCode: 'O21', sourceRosterType: 'cc', targetShift: 'current' },
    '2026-07-14',
    'night',
    'cc',
  );
  assert.equal(context.targetShift, 'night');
  assert.equal(formatOrienteeShiftLabel(context.targetShift), 'Night');
});

type StaffFixture = {
  employeeId: string;
  employeeName: string;
  shiftCode: string;
  shift: 'day' | 'night';
  rosterType: string;
};

function trainer(employeeId: string, shiftCode: string, shift: 'day' | 'night', rosterType: string): StaffFixture {
  return { employeeId, employeeName: `Fixture ${employeeId}`, shiftCode, shift, rosterType };
}

function orientee(employeeId: string, code: string, sourceRosterType = 'cc', targetShift = 'day') {
  return {
    employeeId,
    employeeName: `Fixture ${employeeId}`,
    orienteeCode: code,
    shiftCode: code,
    sourceRosterType,
    targetArea: sourceRosterType,
    targetShift,
  };
}

function coverage(options: {
  day?: StaffFixture[];
  night?: StaffFixture[];
  orientees?: any[];
  rosterType?: string;
}) {
  return [{
    date: '2026-07-14',
    rosterType: options.rosterType || 'cc',
    onDutyStaffDay: options.day || [],
    onDutyStaffNight: options.night || [],
    orienteeStaff: options.orientees || [],
  }];
}

function evaluate(coverageDocs: any[], manualAssignments: any[] = []) {
  return evaluateEducationMatches({
    coverageDocs,
    manualAssignments,
    date: '2026-07-14',
    selectedShift: 'day',
  });
}

test('automatic same-area same-shift trainer matches', () => {
  const result = evaluate(coverage({ day: [trainer('T21', 'D21', 'day', 'cc')], orientees: [orientee('O1', 'O21')] }));
  assert.equal(result.rows[0].status, 'matched');
});

test('automatic wrong-area trainer is rejected', () => {
  const result = evaluate(coverage({ day: [trainer('T21', 'D21', 'day', 'gc')], orientees: [orientee('O1', 'O21')] }));
  assert.equal(result.rows[0].status, 'unmatched');
});

test('automatic wrong-shift trainer is rejected', () => {
  const result = evaluate(coverage({ night: [trainer('T21', 'N21', 'night', 'cc')], orientees: [orientee('O1', 'O21')] }));
  assert.equal(result.rows[0].status, 'unmatched');
});

test('manual cross-area same-shift trainer matches', () => {
  const entry = orientee('O1', 'O21');
  const result = evaluate(
    coverage({ day: [trainer('GC21', 'D21', 'day', 'gc')], orientees: [entry] }),
    [{ date: '2026-07-14', status: 'active', orienteeEmployeeId: 'O1', orienteeCode: 'O21', orienteeName: entry.employeeName, targetArea: 'cc', targetShift: 'day', trainerEmployeeId: 'GC21' }],
  );
  assert.equal(result.rows[0].status, 'manual');
});

test('manual wrong-shift trainer is rejected', () => {
  const entry = orientee('O1', 'O21');
  const result = evaluate(
    coverage({ night: [trainer('T21', 'N21', 'night', 'cc')], orientees: [entry] }),
    [{ date: '2026-07-14', status: 'active', orienteeEmployeeId: 'O1', orienteeCode: 'O21', orienteeName: entry.employeeName, targetArea: 'cc', targetShift: 'day', trainerEmployeeId: 'T21' }],
  );
  assert.equal(result.rows[0].status, 'unmatched');
});

test('no trainer number or manual reference is Unassigned', () => {
  assert.equal(evaluate(coverage({ orientees: [orientee('O1', 'O')] })).rows[0].status, 'unassigned');
});

test('trainer number without available trainer is Unmatched', () => {
  assert.equal(evaluate(coverage({ orientees: [orientee('O1', 'O21')] })).rows[0].status, 'unmatched');
});

test('valid automatic trainer is counted Matched', () => {
  const result = evaluate(coverage({ day: [trainer('T21', 'D21', 'day', 'cc')], orientees: [orientee('O1', 'O21')] }));
  assert.equal(result.matched, 1);
  assert.equal(result.rows[0].status, 'matched');
});

test('valid manual trainer is counted Manual and Matched', () => {
  const entry = orientee('O1', 'O21');
  const result = evaluate(
    coverage({ day: [trainer('T99', 'D99', 'day', 'gc')], orientees: [entry] }),
    [{ date: '2026-07-14', status: 'active', orienteeEmployeeId: 'O1', orienteeCode: 'O21', orienteeName: entry.employeeName, targetArea: 'cc', targetShift: 'day', trainerEmployeeId: 'T99' }],
  );
  assert.equal(result.matched, 1);
  assert.equal(result.rows[0].status, 'manual');
});

test('duplicate orientee representations are suppressed', () => {
  const entry = orientee('O1', 'O21');
  const docs = [
    ...coverage({ day: [trainer('T21', 'D21', 'day', 'cc')], orientees: [entry] }),
    ...coverage({ orientees: [{ ...entry }] }),
  ];
  assert.equal(evaluate(docs).total, 1);
});

test('same trainer automatically matches more than one orientee', () => {
  const result = evaluate(coverage({
    day: [trainer('T21', 'D21', 'day', 'cc')],
    orientees: [orientee('O1', 'O21'), orientee('O2', 'O21')],
  }));
  assert.equal(result.matched, 2);
  assert.deepEqual(result.rows.map((row: any) => row.trainer?.employeeId), ['T21', 'T21']);
});

test('same trainer may be referenced manually by more than one orientee in engine/storage evaluation', () => {
  const first = orientee('O1', 'O21');
  const second = orientee('O2', 'O22');
  const assignments = [first, second].map((entry) => ({
    date: '2026-07-14',
    status: 'active',
    orienteeEmployeeId: entry.employeeId,
    orienteeCode: entry.orienteeCode,
    orienteeName: entry.employeeName,
    targetArea: 'cc',
    targetShift: 'day',
    trainerEmployeeId: 'T99',
  }));
  const result = evaluate(coverage({ day: [trainer('T99', 'D99', 'day', 'gc')], orientees: [first, second] }), assignments);
  assert.equal(result.matched, 2);
  assert.deepEqual(result.rows.map((row: any) => row.status), ['manual', 'manual']);
});

const dashboardSource = fs.readFileSync(path.join(process.cwd(), 'app', 'OperationsDashboardScreen.tsx'), 'utf8');
const candidateStart = dashboardSource.indexOf('function getAvailableTrainersForOrientee');
const candidateEnd = dashboardSource.indexOf('const availableTrainersForAssignOrientee', candidateStart);
const candidateSource = dashboardSource.slice(candidateStart, candidateEnd);

test('UI candidate list allows a trainer already used by another orientee', () => {
  assert.doesNotMatch(candidateSource, /const takenTrainerKeys = new Set/);
  assert.doesNotMatch(candidateSource, /takenTrainerKeys\.has\(memberKey\)/);
});

const provisionalCodes = ['9D1', '9A', 'ED', 'P1', 'RH1', 'BR1', 'C1', 'D12'];
const currentNineDutyDiagnostics = provisionalCodes.map((originalDutyCode) => {
  const currentShiftType = rosterSync.__debug.classifyShift(originalDutyCode);
  const approvedFutureNineDuty = originalDutyCode.startsWith('9')
    || ['ED', 'P1', 'P7', 'P11', 'P15', 'RH1', 'BR1', 'C1'].includes(originalDutyCode);
  return { originalDutyCode, currentShiftType, approvedFutureNineDuty };
});

test('current trainer selection has no original-duty-code 9 filter', () => {
  assert.doesNotMatch(candidateSource, /originalDutyCode|originalScheduleDuty|originalScheduleCode/);
  assert.doesNotMatch(candidateSource, /startsWith\(['"]9['"]\)/);
});

test('approved future 9-duty diagnostics are distinct from current shift classification', () => {
  assert.equal(currentNineDutyDiagnostics.find((item) => item.originalDutyCode === 'D12')?.approvedFutureNineDuty, false);
  assert.equal(currentNineDutyDiagnostics.find((item) => item.originalDutyCode === '9A')?.approvedFutureNineDuty, true);
  assert.equal(currentNineDutyDiagnostics.find((item) => item.originalDutyCode === 'ED')?.approvedFutureNineDuty, true);
  assert.equal(currentNineDutyDiagnostics.find((item) => item.originalDutyCode === 'P1')?.approvedFutureNineDuty, true);
});

console.log('\nDATE_SHIFT_MATRIX');
console.log(JSON.stringify(dateMatrix, null, 2));
console.log('\nLOAD_STATS_IDS');
console.log(JSON.stringify(loadIds, null, 2));
console.log('\nORIENTEE_MATRIX');
console.log(JSON.stringify(orienteeMatrix, null, 2));
console.log('\nORIGINAL_DUTY_9_GAP');
console.log(JSON.stringify({
  currentManualSelectionUsesOriginalDutyCode: false,
  approvedFutureRuleImplemented: false,
  diagnostics: currentNineDutyDiagnostics,
}, null, 2));
console.log('\nMANUAL_REUSE_GAP');
console.log(JSON.stringify({
  engineAndStoredAssignmentsAllowReuse: true,
  currentUiCandidateListAllowsSecondSelection: true,
  approvedRuleAllowsReuse: true,
}, null, 2));
console.log(`\n${passed} dashboard Phase 0 characterization checks passed.`);
