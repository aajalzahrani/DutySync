import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { defaultCoverageSettings } from '../app/coverageSettings';
import { selectEducationCoverageForDate } from '../app/dashboard/educationCalendarContext';
import { resolveOrienteeTargetContext } from '../app/orienteeUtils';
import {
  selectCoverageDayFromDocuments,
  selectCoverageDayWithAdjustments,
  selectCoverageDayWithEventImpacts,
  selectCoverageShiftBlock,
  selectOrderedCoverageSections,
  selectOrienteeStatusProjection,
} from '../app/dashboard/coverage/coverageSelectors';
import type {
  DashboardEventImpact,
  OrienteeDetailRow,
} from '../app/dashboard/coverage/coverageTypes';
import {
  legacyApplyEventImpacts,
  legacyApplyAdjustmentMapToCoverageDay,
  legacyBuildCoverageDay,
  legacyBuildCoverageShiftBlock,
  legacyOrderedCoverageSections,
  legacyOrienteeStatusProjection,
} from './dashboard-coverage-legacy-oracle';

let passed = 0;
let comparisons = 0;
let mismatches = 0;

function test(name: string, run: () => void) {
  try {
    run();
    passed += 1;
    console.log(`PASS ${name}`);
  } catch (error) {
    mismatches += 1;
    throw error;
  }
}

function compare(actual: unknown, expected: unknown, label: string) {
  comparisons += 1;
  assert.deepStrictEqual(actual, expected, label);
}

function deepFreeze<T>(value: T): T {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
  Object.getOwnPropertyNames(value).forEach((key) => deepFreeze((value as any)[key]));
  return Object.freeze(value);
}

const DATE = '2026-07-14';
const NEXT_DATE = '2026-07-15';
const currentSlot = deepFreeze({ date: DATE, shift: 'DAY' as const });

function staff(id: string | undefined, name: string, area: string, shiftCode: string, extra: Record<string, unknown> = {}) {
  return { employeeId: id, employeeIdNormalized: id, employeeName: name, area, shiftCode, date: DATE, ...extra };
}

function orientee(id: string, name: string, code: string, extra: Record<string, unknown> = {}) {
  return { employeeId: id, employeeIdNormalized: id, employeeName: name, orienteeCode: code, shiftCode: code, date: DATE, sourceRosterType: 'cc', targetArea: 'cc', targetShift: 'day', ...extra };
}

type Fixture = { name: string; date?: string; forcedShift?: 'DAY' | 'NIGHT'; docs: any[] };

const fixtures: Fixture[] = [
  { name: 'CC Day ordinary staff', docs: [{ date: DATE, rosterType: 'cc', ccDay: 2, onDutyStaffDay: [staff('EMP-002', 'TEST B', 'cc', 'D2'), staff('EMP-001', 'TEST A', 'cc', 'D1')] }] },
  { name: 'CC Night ordinary staff', forcedShift: 'NIGHT', docs: [{ date: DATE, rosterType: 'cc', ccNight: 2, onDutyStaffNight: [staff('EMP-004', 'TEST D', 'cc', 'N2'), staff('EMP-003', 'TEST C', 'cc', 'N1')] }] },
  { name: 'GC Day ordinary staff', docs: [{ date: DATE, rosterType: 'gc', gcDay: 1, onDutyStaffDay: [staff('EMP-005', 'TEST E', 'gc', 'D5')] }] },
  { name: 'GC Night ordinary staff', forcedShift: 'NIGHT', docs: [{ date: DATE, rosterType: 'gc', gcNight: 1, onDutyStaffNight: [staff('EMP-006', 'TEST F', 'gc', 'N6')] }] },
  { name: 'ER Day ordinary staff', docs: [{ date: DATE, rosterType: 'cc', erDay: 1, onDutyStaffDay: [staff('EMP-007', 'TEST G', 'er', 'D40')] }] },
  { name: 'ER Night ordinary staff', forcedShift: 'NIGHT', docs: [{ date: DATE, rosterType: 'cc', erNight: 1, onDutyStaffNight: [staff('EMP-008', 'TEST H', 'er', 'N40')] }] },
  { name: 'Current slot mapping', date: DATE, docs: [{ ccDay: 1, ccNight: 4 }] },
  { name: 'Next slot mapping', date: NEXT_DATE, docs: [{ ccDay: 3, ccNight: 5 }] },
  { name: 'Empty coverage day', docs: [] },
  { name: 'Missing coverage day equivalent', date: NEXT_DATE, docs: [] },
  { name: 'Missing staff arrays', docs: [{ ccDay: 2, gcNight: 1 }] },
  { name: 'Null optional fields', docs: [{ ccDay: null, onDutyStaffDay: null, coverageStaff: null, orienteeStaff: null }] },
  { name: 'Supervisor row', docs: [{ coverageStaff: [staff('SUP-001', 'TEST SUPERVISOR', 'cc', 'DS', { category: 'supervisorDay', shift: 'supervisor' })] }] },
  { name: 'Multiple supervisors', docs: [{ coverageStaff: [staff('SUP-002', 'TEST SUPERVISOR B', 'gc', 'NS', { category: 'supervisorNight', shift: 'supervisor' }), staff('SUP-001', 'TEST SUPERVISOR A', 'cc', 'DS', { category: 'supervisorDay', shift: 'supervisor' })] }] },
  { name: 'Orientee matched source row', docs: [{ orienteeStaff: [orientee('ORI-001', 'TEST ORIENTEE MATCHED', 'O1')] }] },
  { name: 'Orientee unmatched source row', docs: [{ orienteeStaff: [orientee('ORI-002', 'TEST ORIENTEE UNMATCHED', 'O99', { trainerNumber: '99' })] }] },
  { name: 'Orientee unassigned source row', docs: [{ orienteeStaff: [orientee('ORI-003', 'TEST ORIENTEE UNASSIGNED', 'O')] }] },
  { name: 'Same trainer source for multiple orientees', docs: [{ orienteeStaff: [orientee('ORI-004', 'TEST ORIENTEE ONE', 'O1'), orientee('ORI-005', 'TEST ORIENTEE TWO', 'O1')] }] },
  { name: 'Duplicate employee row', docs: [{ onDutyStaffDay: [staff('EMP-010', 'TEST DUPLICATE', 'cc', 'D1'), staff('EMP-010', 'TEST DUPLICATE', 'cc', 'D1')] }] },
  { name: 'Leading-zero employee ID', docs: [{ onDutyStaffDay: [staff('000123', 'TEST LEADING ZERO', 'cc', 'D2')] }] },
  { name: 'Missing employee ID name fallback', docs: [{ onDutyStaffDay: [staff(undefined, 'TEST NAME FALLBACK', 'cc', 'D3'), staff(undefined, 'TEST NAME FALLBACK', 'cc', 'D3')] }] },
  { name: 'Booking exclusion base', docs: [{ ccDay: 1, onDutyStaffDay: [staff('EMP-020', 'TEST BOOKING', 'cc', 'D4')] }] },
  { name: 'Shift-event exclusion base', docs: [{ gcNight: 1, onDutyStaffNight: [staff('EMP-021', 'TEST EVENT', 'gc', 'N4')] }] },
  { name: 'Inactive-event base', docs: [{ erDay: 1, onDutyStaffDay: [staff('EMP-022', 'TEST INACTIVE EVENT', 'er', 'D41')] }] },
  { name: 'Code-change base', docs: [{ ccDay: 1, onDutyStaffDay: [staff('EMP-023', 'TEST CODE CHANGE', 'cc', 'D5')] }] },
  { name: 'Mixed CC GC ER rows', docs: [{ ccDay: 1, gcDay: 1, erDay: 1, onDutyStaffDay: [staff('EMP-030', 'TEST CC', 'cc', 'D6'), staff('EMP-031', 'TEST GC', 'gc', 'D7'), staff('EMP-032', 'TEST ER', 'er', 'D42')] }] },
  { name: 'Same employee in duty and coverage arrays', docs: [{ onDutyStaffDay: [staff('EMP-033', 'TEST MULTI SOURCE', 'cc', 'D8')], coverageStaff: [staff('EMP-033', 'TEST MULTI SOURCE', 'education', '9D1', { category: 'educator9d', shift: 'education' })] }] },
  { name: 'Unknown non-coverage row', docs: [{ onDutyStaffDay: [staff('EMP-034', 'TEST UNKNOWN', '', 'UNKNOWN'), staff('EMP-035', '', 'cc', 'D9')] }] },
  { name: 'All counts zero', docs: [{ ccDay: 0, ccNight: '0', gcDay: null, gcNight: undefined, erDay: '', erNight: 'bad' }] },
  { name: 'Large source-order fixture', docs: [{ onDutyStaffDay: Array.from({ length: 80 }, (_, index) => staff(`EMP-${String(index + 100).padStart(3, '0')}`, `TEST STAFF ${String(80 - index).padStart(3, '0')}`, index % 3 === 0 ? 'cc' : index % 3 === 1 ? 'gc' : 'er', `D${(index % 45) + 1}`)) }] },
];

assert.equal(fixtures.length, 30);

const settings = deepFreeze(defaultCoverageSettings());
const loadStatsByContext = deepFreeze({});

// The legacy oracle remains authoritative for schedule, Event, exclusion and
// ordering behavior. Only the deliberately retired Profile-demand fields change.
function withoutLegacyProfileDemand(block: ReturnType<typeof legacyBuildCoverageShiftBlock>) {
  return {...block,items:block.items.map(item=>({...item,ideal:0,minimumCoverage:0,
    needByHours:null,finalNeed:null,gap:null,idealLabel:'Actual need'}))};
}

fixtures.forEach((fixture) => {
  test(`legacy/new parity: ${fixture.name}`, () => {
    const input = deepFreeze({ date: fixture.date || DATE, docs: fixture.docs, forcedShift: fixture.forcedShift, currentSlot });
    const legacyDay = legacyBuildCoverageDay(input);
    const selectedDay = selectCoverageDayFromDocuments(input);
    compare(selectedDay, legacyDay, `${fixture.name} coverage day`);
    (['day', 'night'] as const).forEach((shift) => {
      compare(
        selectCoverageShiftBlock({ day: selectedDay, shift, coverageSettings: settings, loadStatsByContext, keyPrefix: fixture.name }),
        withoutLegacyProfileDemand(legacyBuildCoverageShiftBlock({ day: legacyDay, shift, coverageSettings: settings, loadStatsByContext, keyPrefix: fixture.name })),
        `${fixture.name} ${shift} block`,
      );
    });
    compare(selectCoverageDayFromDocuments(input), selectedDay, `${fixture.name} deterministic repeat`);
    assert.equal(Object.isFrozen(input), true);
    assert.equal(Object.isFrozen(input.docs), true);
  });
});

function event(id: string, patch: Partial<DashboardEventImpact>): DashboardEventImpact {
  return {
    id,
    employeeName: 'TEST EVENT PERSON',
    eventType: 'sick_leave',
    eventTypeLabel: 'Sick Leave',
    status: 'approved_schedule_pending_update',
    startDate: DATE,
    endDate: DATE,
    affectedDates: [DATE],
    shift: 'day',
    area: 'cc',
    ...patch,
  };
}

const eventCases = [
  { name: 'booking exclusion', fixture: fixtures[21], events: [event('BOOKING-1', { employeeId: 'EMP-020', employeeIdNormalized: 'EMP020' })] },
  { name: 'active shift event exclusion', fixture: fixtures[22], events: [event('EVENT-1', { employeeId: 'EMP-021', employeeIdNormalized: 'EMP021', shift: 'night', area: 'gc' })] },
  { name: 'inactive event ignored', fixture: fixtures[23], events: [event('EVENT-2', { employeeId: 'EMP-022', employeeIdNormalized: 'EMP022', status: 'inactive', area: 'er' })] },
  { name: 'support event impact', fixture: fixtures[8], events: [event('EVENT-4', { employeeId: 'EMP-024', employeeIdNormalized: 'EMP024', employeeName: 'TEST SUPPORT', eventType: 'overtime', eventTypeLabel: 'Overtime', code: 'N5', shift: 'night', area: 'cc' })] },
];

eventCases.forEach((eventCase) => {
  test(`event parity: ${eventCase.name}`, () => {
    const dayInput = deepFreeze({ date: eventCase.fixture.date || DATE, docs: eventCase.fixture.docs, forcedShift: eventCase.fixture.forcedShift, currentSlot });
    const day = selectCoverageDayFromDocuments(dayInput);
    const events = deepFreeze(eventCase.events);
    compare(selectCoverageDayWithEventImpacts(day, events), legacyApplyEventImpacts(day, events), eventCase.name);
    compare(selectCoverageDayWithEventImpacts(day, events), selectCoverageDayWithEventImpacts(day, events), `${eventCase.name} deterministic`);
  });
});

test('code change to D40 moves the employee to ER duty without retaining a stale coverage category', () => {
  const fixture = fixtures[24];
  const day = selectCoverageDayFromDocuments(deepFreeze({
    date: fixture.date || DATE,
    docs: fixture.docs,
    forcedShift: fixture.forcedShift,
    currentSlot,
  }));
  const events = deepFreeze([
    event('EVENT-3', {
      employeeId: 'EMP-023',
      employeeIdNormalized: 'EMP023',
      eventType: 'code_change',
      eventTypeLabel: 'Code Change',
      newShiftCode: 'D40',
      area: 'er',
    }),
  ]);
  const actual = selectCoverageDayWithEventImpacts(day, events);
  const member = actual.onDutyStaffDay[0];

  assert.equal(actual.ccDay, 0);
  assert.equal(actual.erDay, 1);
  assert.equal(actual.dayShift, 1);
  assert.equal(actual.coverageStaff.length, 0);
  assert.equal(member?.area, 'er');
  assert.equal(member?.areaLabel, 'ER');
  assert.equal(member?.shiftCode, 'D40');
  assert.equal(member?.category, undefined);
  assert.equal(member?.categoryLabel, undefined);
  compare(actual, selectCoverageDayWithEventImpacts(day, events), 'code change impact deterministic');
});

test('manual adjustment exclude/add/transfer parity', () => {
  const day = selectCoverageDayFromDocuments(deepFreeze({
    date: DATE,
    currentSlot,
    docs: [{
      ccDay: 2,
      gcNight: 1,
      onDutyStaffDay: [staff('000101', 'TEST EXCLUDED', 'cc', 'D1'), staff('102', 'TEST TRANSFER', 'cc', 'D2')],
      onDutyStaffNight: [staff('103', 'TEST NIGHT', 'gc', 'N3')],
      coverageStaff: [staff('104', 'TEST EDUCATOR', 'education', '9D4', { category: 'educator9d', shift: 'education' })],
    }],
  }));
  const adjustments = deepFreeze({
    DAY: {
      excluded: { cc: { '101|D1': { employeeId: '000101', employeeName: 'TEST EXCLUDED', shiftCode: 'D1' } } },
      transfers: { transfer: { key: '102|D2', employeeId: '102', employeeName: 'TEST TRANSFER', shiftCode: 'D2', fromGroup: 'cc', toGroup: 'er' } },
      added: { ambulatory: { '105|MANUAL': { employeeId: '000105', employeeName: 'TEST ADDED CLINIC' } } },
    },
    EDUCATION: {
      excluded: {},
      transfers: {},
      added: { education: { '106|9D6': { employeeId: '106', employeeName: 'TEST ADDED EDUCATOR', shiftCode: '9D6' } } },
    },
  });
  compare(
    selectCoverageDayWithAdjustments(day, adjustments),
    legacyApplyAdjustmentMapToCoverageDay(day, adjustments),
    'manual adjustment map',
  );
  compare(
    selectCoverageDayWithAdjustments(day, adjustments),
    selectCoverageDayWithAdjustments(day, adjustments),
    'manual adjustment deterministic repeat',
  );
});

const statusRows = deepFreeze([
  { key: 'U2', orienteeName: 'TEST ORIENTEE UNMATCHED B', status: 'unmatched' },
  { key: 'U1', orienteeName: 'TEST ORIENTEE UNASSIGNED', status: 'unassigned' },
  { key: 'M2', orienteeName: 'TEST ORIENTEE MANUAL', status: 'manual' },
  { key: 'M1', orienteeName: 'TEST ORIENTEE MATCHED', status: 'matched' },
] as unknown as OrienteeDetailRow[]);

test('orientee matched/unmatched/unassigned projection parity', () => {
  const selected = selectOrienteeStatusProjection(statusRows);
  compare(selected, legacyOrienteeStatusProjection(statusRows), 'orientee status projection');
  assert.deepEqual(selected.matchedRows.map((row) => row.key), ['M2', 'M1']);
  assert.deepEqual(selected.unmatchedRows.map((row) => row.key), ['U2']);
  assert.deepEqual(selected.unassignedRows.map((row) => row.key), ['U1']);
});

test('current/next section mapping and duplicate-section parity', () => {
  const currentDay = selectCoverageDayFromDocuments(deepFreeze({ date: DATE, docs: fixtures[0].docs, forcedShift: 'DAY' as const, currentSlot }));
  const nextDay = selectCoverageDayFromDocuments(deepFreeze({ date: NEXT_DATE, docs: fixtures[3].docs, forcedShift: 'NIGHT' as const, currentSlot }));
  const currentBlock = selectCoverageShiftBlock({ day: currentDay, shift: 'day', coverageSettings: settings, loadStatsByContext, keyPrefix: 'current' });
  const nextBlock = selectCoverageShiftBlock({ day: nextDay, shift: 'night', coverageSettings: settings, loadStatsByContext, keyPrefix: 'next' });
  const duplicate = { ...currentBlock, key: 'duplicate' };
  compare(selectOrderedCoverageSections([currentBlock, nextBlock, duplicate]), legacyOrderedCoverageSections([currentBlock, nextBlock, duplicate]), 'ordered sections');
  assert.deepEqual(selectOrderedCoverageSections([currentBlock, nextBlock]).map((block) => [block.date, block.shift]), [[DATE, 'day'], [NEXT_DATE, 'night']]);
});

test('duplicate and leading-zero behavior remains exact', () => {
  const duplicateDay = selectCoverageDayFromDocuments(deepFreeze({ date: DATE, docs: fixtures[18].docs, currentSlot }));
  assert.equal(duplicateDay.onDutyStaffDay.length, 1);
  const zeroDay = selectCoverageDayFromDocuments(deepFreeze({ date: DATE, docs: fixtures[19].docs, currentSlot }));
  assert.equal(zeroDay.onDutyStaffDay[0].employeeIdNormalized, '000123');
});

test('supervisors remain separate from CC GC ER card rows', () => {
  const day = selectCoverageDayFromDocuments(deepFreeze({ date: DATE, docs: fixtures[13].docs, currentSlot }));
  assert.equal(day.coverageStaff.length, 2);
  const block = selectCoverageShiftBlock({ day, shift: 'day', coverageSettings: settings, loadStatsByContext, keyPrefix: 'supervisor' });
  assert.deepEqual(block.items.map((item) => item.staff.length), [0, 0, 0]);
});

test('legacy Ambulatory 9O coverageStaff is promoted into 9D Coverage orientees without backfill or duplication', () => {
  const day = selectCoverageDayFromDocuments(deepFreeze({
    date: DATE,
    currentSlot,
    docs: [{
      date: DATE,
      rosterType: 'ambulatory',
      coverageDocumentId: `${DATE}_ambulatory`,
      coverageStaff: [
        staff('TR-9OL', 'Legacy 9OL Trainee', 'ambulatory', '9OL', { rosterType: 'ambulatory', category: 'ambulatory' }),
        staff('TR-9OR', 'Legacy 9OR Trainee', 'ambulatory', '9OR', { rosterType: 'ambulatory', category: 'ambulatory' }),
        staff('TR-9OS', 'Legacy 9OS Trainee', 'ambulatory', '9OS', { rosterType: 'ambulatory', category: 'ambulatory' }),
        staff('TR-9OH', 'Legacy 9OH Trainee', 'ambulatory', '9OH', { rosterType: 'ambulatory', category: 'ambulatory' }),
        staff('TRAINER-9P', 'Ambulatory 9P Trainer', 'ambulatory', '9P', { rosterType: 'ambulatory', category: 'ambulatory' }),
        staff('TRAINER-9DA', 'Ambulatory 9DA Trainer', 'ambulatory', '9DA', { rosterType: 'ambulatory', category: 'ambulatory' }),
      ],
      orienteeStaff: [
        orientee('TR-9OL', 'Canonical 9OL Trainee', '9OL', { sourceRosterType: 'ambulatory', rosterType: 'ambulatory' }),
      ],
    }],
  }));

  assert.deepEqual(day.coverageStaff.map((row) => row.shiftCode).sort(), ['9DA', '9P']);
  assert.deepEqual(day.orienteeStaff.map((row) => row.orienteeCode).sort(), ['9OH', '9OL', '9OR', '9OS']);
  assert.equal(day.orienteeStaff.filter((row) => row.orienteeCode === '9OL').length, 1);
  assert.ok(day.orienteeStaff.every((row) => row.sourceRosterType === 'ambulatory'));

  const selected = selectEducationCoverageForDate([day], DATE);
  assert.equal(selected.orientees.length, 4);

  const contexts = Object.fromEntries(selected.orientees.map((entry) => [
    entry.orienteeCode,
    resolveOrienteeTargetContext(entry, DATE, 'day', 'ambulatory'),
  ]));
  assert.equal(contexts['9OL']?.targetResolutionType, 'special_schedule_code');
  assert.equal(contexts['9OL']?.specialTargetCode, '9P');
  assert.equal(contexts['9OR']?.targetResolutionType, 'special_schedule_code');
  assert.equal(contexts['9OR']?.specialTargetCode, '9DA');
  assert.equal(contexts['9OS']?.targetResolutionType, 'self_attendance');
  assert.equal(contexts['9OH']?.targetResolutionType, 'self_attendance');
});

test('source boundary is pure and excludes runtime services', () => {
  const root = process.cwd();
  ['coverageTypes.ts', 'coverageSelectors.ts'].forEach((file) => {
    const source = fs.readFileSync(path.join(root, 'app', 'dashboard', 'coverage', file), 'utf8');
    assert.doesNotMatch(source, /from ['"]react(?:-native)?['"]|firebase|firestore|OperationsDashboardScreen|loadStatsFirestoreService|clinicMidnight|functions\//i);
    assert.doesNotMatch(source, /new Date\s*\(|Date\.now\s*\(/);
  });
});

console.log(`\nDashboard coverage selectors smoke: ${passed}/${passed} passed`);
console.log(`Fixtures: ${fixtures.length}`);
console.log(`Old/new deep comparisons: ${comparisons}`);
console.log(`Parity mismatches: ${mismatches}`);
