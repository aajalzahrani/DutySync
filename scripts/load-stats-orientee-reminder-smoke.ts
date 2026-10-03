import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { getExactLoadStats, loadStatsContextId } from '../app/loadStatsContext';
import {
  formatOrienteeShiftLabel,
  resolveOrienteeTargetContext,
} from '../app/orienteeUtils';

const {
  educationReminderDedupeKey,
  evaluateEducationMatches,
  isEducation9DCode,
} = require('../functions/orienteeMatching');

let passed = 0;

function test(name: string, run: () => void) {
  run();
  passed += 1;
  console.log(`PASS ${name}`);
}

test('Load Stats contexts separate current Night from next Day', () => {
  assert.notEqual(
    loadStatsContextId('2026-07-14', 'NIGHT', 'cc'),
    loadStatsContextId('2026-07-15', 'DAY', 'cc'),
  );
});

test('Load Stats contexts separate CC Day from CC Night', () => {
  assert.notEqual(
    loadStatsContextId('2026-07-14', 'DAY', 'cc'),
    loadStatsContextId('2026-07-14', 'NIGHT', 'cc'),
  );
});

test('Load Stats rejects wrong-date data and missing exact documents', () => {
  const expected = { date: '2026-07-15', shift: 'DAY' as const, group: 'cc' };
  const id = loadStatsContextId(expected.date, expected.shift, expected.group);
  const values = {
    [id]: { date: '2026-07-14', shift: 'DAY', group: 'cc', totalHours: 50 },
  };
  assert.equal(getExactLoadStats(values, expected), null);
  assert.equal(getExactLoadStats({}, expected), null);
});

test('Load Stats returns only an exact date-shift-group document', () => {
  const expected = { date: '2026-07-15', shift: 'DAY' as const, group: 'gc' };
  const value = { ...expected, totalHours: 64 };
  assert.equal(getExactLoadStats({ [loadStatsContextId(expected.date, expected.shift, expected.group)]: value }, expected), value);
});

test('plain O-code resolves current to selected Day and never labels Current shift', () => {
  const context = resolveOrienteeTargetContext(
    { employeeId: 'E001', orienteeCode: 'O', sourceRosterType: 'cc', targetShift: 'current' },
    '2026-07-14',
    'day',
    'cc',
  );
  assert.equal(context.targetShift, 'day');
  assert.equal(formatOrienteeShiftLabel(context.targetShift), 'Day');
});

test('plain O-code resolves current to selected Night', () => {
  const context = resolveOrienteeTargetContext(
    { employeeId: 'E001', orienteeCode: 'O', sourceRosterType: 'cc', targetShift: 'current' },
    '2026-07-14',
    'night',
    'cc',
  );
  assert.equal(context.targetShift, 'night');
  assert.equal(formatOrienteeShiftLabel(context.targetShift), 'Night');
});

const coverageDocs = [{
  date: '2026-07-14',
  rosterType: 'cc',
  onDutyStaffDay: [
    { employeeId: 'T021', employeeName: 'Trainer 21', shiftCode: 'D21', shift: 'day', rosterType: 'cc' },
    { employeeId: 'T023', employeeName: 'Trainer 23', shiftCode: 'D23', shift: 'day', rosterType: 'cc' },
  ],
  onDutyStaffNight: [
    { employeeId: 'T024', employeeName: 'Trainer 24', shiftCode: 'N24', shift: 'night', rosterType: 'cc' },
  ],
  orienteeStaff: [
    { employeeId: 'E021', employeeName: 'Orientee 21', orienteeCode: 'O21', targetShift: 'current', sourceRosterType: 'cc' },
    { employeeId: 'E022', employeeName: 'Orientee 22', orienteeCode: 'O22', targetShift: 'current', sourceRosterType: 'cc' },
    { employeeId: 'E023', employeeName: 'Orientee 23', orienteeCode: 'O23', targetShift: 'current', sourceRosterType: 'cc' },
    { employeeId: 'E024', employeeName: 'Orientee 24', orienteeCode: 'O24', targetShift: 'current', sourceRosterType: 'cc' },
    { employeeId: 'E000', employeeName: 'Orientee Empty', orienteeCode: 'O', targetShift: 'current', sourceRosterType: 'cc' },
  ],
}];

const manualAssignments = [
  {
    date: '2026-07-14',
    status: 'active',
    orienteeEmployeeId: 'E023',
    orienteeCode: 'O23',
    orienteeName: 'Orientee 23',
    targetArea: 'cc',
    targetShift: 'day',
    trainerEmployeeId: 'T023',
  },
  {
    date: '2026-07-14',
    status: 'active',
    orienteeEmployeeId: 'E024',
    orienteeCode: 'O24',
    orienteeName: 'Orientee 24',
    targetArea: 'cc',
    targetShift: 'night',
    trainerEmployeeId: 'T024',
  },
];

test('dashboard-equivalent matching includes automatic and valid manual matches', () => {
  const result = evaluateEducationMatches({ coverageDocs, manualAssignments, date: '2026-07-14', selectedShift: 'day' });
  assert.equal(result.total, 5);
  assert.equal(result.matched, 2);
  assert.equal(result.unmatched, 2);
  assert.equal(result.unassigned, 1);
  assert.equal(result.rows.find((row: any) => row.entry.employeeId === 'E021')?.status, 'matched');
  assert.equal(result.rows.find((row: any) => row.entry.employeeId === 'E023')?.status, 'manual');
});

test('duplicate orientee representations across coverage documents count once', () => {
  const duplicateCoverage = [coverageDocs[0], {
    date: '2026-07-14',
    rosterType: 'cc',
    orienteeStaff: [{ ...coverageDocs[0].orienteeStaff[0] }],
  }];
  const result = evaluateEducationMatches({ coverageDocs: duplicateCoverage, date: '2026-07-14', selectedShift: 'day' });
  assert.equal(result.total, 5);
});

test('manual assignment from another shift is not reused', () => {
  const result = evaluateEducationMatches({ coverageDocs, manualAssignments, date: '2026-07-14', selectedShift: 'day' });
  const row = result.rows.find((item: any) => item.entry.employeeId === 'E024');
  assert.equal(row?.manual, undefined);
  assert.equal(row?.status, 'unmatched');
});

test('legacy current-shift manual assignment remains valid in the selected context', () => {
  const legacyAssignment = {
    date: '2026-07-14',
    status: 'active',
    orienteeKey: '2026-07-14|cc|current|O23|e023',
    orienteeEmployeeId: 'E023',
    orienteeCode: 'O23',
    orienteeName: 'Orientee 23',
    targetArea: 'cc',
    targetShift: 'current',
    trainerEmployeeId: 'T023',
  };
  const singleOrienteeCoverage = [{ ...coverageDocs[0], orienteeStaff: [coverageDocs[0].orienteeStaff[2]] }];
  const result = evaluateEducationMatches({
    coverageDocs: singleOrienteeCoverage,
    manualAssignments: [legacyAssignment],
    date: '2026-07-14',
    selectedShift: 'day',
  });
  assert.equal(result.rows[0]?.status, 'manual');
});

test('all matched means no unassigned or unmatched reminder count', () => {
  const matchedCoverage = [{
    ...coverageDocs[0],
    orienteeStaff: [coverageDocs[0].orienteeStaff[0], coverageDocs[0].orienteeStaff[2]],
  }];
  const result = evaluateEducationMatches({ coverageDocs: matchedCoverage, manualAssignments, date: '2026-07-14', selectedShift: 'day' });
  assert.equal(result.matched, 2);
  assert.equal(result.unmatched + result.unassigned, 0);
});

test('Education recipients require 9D followed by at least one digit', () => {
  assert.equal(isEducation9DCode('9D'), false);
  assert.equal(isEducation9DCode('9D1'), true);
  assert.equal(isEducation9DCode('9DA'), false);
  assert.equal(isEducation9DCode('D9'), false);
  assert.equal(isEducation9DCode('O9D'), false);
});

test('daily dedupe key is deterministic per date and employee', () => {
  const first = educationReminderDedupeKey('2026-07-14', '9001');
  assert.equal(first, educationReminderDedupeKey('2026-07-14', '9001'));
  assert.notEqual(first, educationReminderDedupeKey('2026-07-15', '9001'));
  assert.notEqual(first, educationReminderDedupeKey('2026-07-14', '9002'));
});

test('Load Stats route context is authoritative and reminder uses Riyadh calendar date', () => {
  const loadStatsSource = fs.readFileSync(path.join(process.cwd(), 'app', 'LoadStatsScreen.tsx'), 'utf8');
  assert.match(loadStatsSource, /params\?\.group \|\| route\?\.params\?\.initialGroup/);
  assert.match(loadStatsSource, /routeContextActive && routeInitialDate && routeInitialShift/);
  assert.match(loadStatsSource, /\{ date: routeInitialDate, shift: routeInitialShift \}/);

  const functionsSource = fs.readFileSync(path.join(process.cwd(), 'functions', 'index.js'), 'utf8');
  const reminderStart = functionsSource.indexOf('exports.dailyOrienteeEducationMatchingReminder');
  const reminderEnd = functionsSource.indexOf('exports.sendPushOnNotificationCreated', reminderStart);
  const reminderSource = functionsSource.slice(reminderStart, reminderEnd);
  assert.match(reminderSource, /schedule\("0 6,18 \* \* \*"\)/);
  assert.match(reminderSource, /timeZone\("Asia\/Riyadh"\)/);
  assert.match(reminderSource, /runDailyClinicalProgressReminderSweep\(scheduledAt\)/);
  assert.match(reminderSource, /if \(riyadhHour\(scheduledAt\) !== 6\) return null/);
  assert.match(reminderSource, /const today = toRiyadhIsoDate\(scheduledAt\);/);
  assert.doesNotMatch(reminderSource, /operational|serviceDate|addDaysIsoDate/);
});

console.log(`\n${passed} focused Load Stats/orientee/reminder checks passed.`);
