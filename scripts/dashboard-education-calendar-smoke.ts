import assert from 'node:assert/strict';
import fs from 'node:fs';

import {
  buildDashboardContext,
  createDashboardLoadToken,
  isCurrentDashboardLoadToken,
} from '../app/dashboard/dashboardContext';
import {
  buildEducationCalendarContext,
  selectEducationCoverageForDate,
} from '../app/dashboard/educationCalendarContext';
import { isEducation9DCode } from '../app/scheduleCodeContract';

let passed = 0;

function test(name: string, run: () => void) {
  run();
  passed += 1;
  console.log(`PASS ${name}`);
}

function atRiyadh(localIso: string) {
  return new Date(`${localIso}+03:00`);
}

function educationAt(localIso: string) {
  const dashboard = buildDashboardContext({ now: atRiyadh(localIso) });
  return {
    dashboard,
    education: buildEducationCalendarContext(dashboard.educationCalendarDateKey),
  };
}

test('23:59:59 uses the current Riyadh Education date', () => {
  const { education } = educationAt('2026-07-14T23:59:59');
  assert.deepEqual(education, { todayDateKey: '2026-07-14', tomorrowDateKey: '2026-07-15' });
});

test('midnight rolls Today and Tomorrow to the next calendar dates', () => {
  const { education } = educationAt('2026-07-15T00:00:00');
  assert.deepEqual(education, { todayDateKey: '2026-07-15', tomorrowDateKey: '2026-07-16' });
});

['05:59:00', '06:59:59'].forEach((time) => {
  test(`before 07:00 at ${time} keeps Education on the Riyadh calendar date`, () => {
    const { dashboard, education } = educationAt(`2026-07-14T${time}`);
    assert.equal(dashboard.operationalServiceDateKey, '2026-07-13');
    assert.deepEqual(education, { todayDateKey: '2026-07-14', tomorrowDateKey: '2026-07-15' });
  });
});

test('07:00 changes operational context without changing Education dates', () => {
  const { dashboard, education } = educationAt('2026-07-14T07:00:00');
  assert.equal(dashboard.operationalServiceDateKey, '2026-07-14');
  assert.deepEqual(education, { todayDateKey: '2026-07-14', tomorrowDateKey: '2026-07-15' });
});

test('Education tomorrow never skips Thursday, Friday, or Saturday', () => {
  assert.equal(buildEducationCalendarContext('2026-07-16').tomorrowDateKey, '2026-07-17');
  assert.equal(buildEducationCalendarContext('2026-07-17').tomorrowDateKey, '2026-07-18');
  assert.equal(buildEducationCalendarContext('2026-07-18').tomorrowDateKey, '2026-07-19');
});

test('canonical Education predicate accepts only numbered 9D codes', () => {
  ['9D1', '9D01', '9D12'].forEach((code) => assert.equal(isEducation9DCode(code), true, code));
  ['9D', '9DA', '9D-A', 'ED', '9', '9A', 'OR', 'OT'].forEach((code) => assert.equal(isEducation9DCode(code), false, code));
});

const coverageFixture = [
  {
    date: '2026-07-14',
    coverageStaff: [
      { employeeId: 'SYN-001', employeeName: 'Synthetic One', shiftCode: '9D1', date: '2026-07-14' },
      { employeeIdNormalized: 'syn-001', employeeName: 'Synthetic One Duplicate', shiftCode: '9D1', date: '2026-07-14' },
      { employeeId: 'SYN-002', employeeName: 'Synthetic Two', shiftCode: '9D01' },
      { employeeId: 'SYN-003', employeeName: 'Synthetic Three', shiftCode: '9D12' },
      { employeeId: 'SYN-004', employeeName: 'Generic Nine Duty', shiftCode: '9A' },
      { employeeId: 'SYN-005', employeeName: 'Invalid Education', shiftCode: '9DA' },
      { employeeId: 'SYN-006', employeeName: 'Wrong Date', shiftCode: '9D6', date: '2026-07-15' },
    ],
    orienteeStaff: [
      { employeeId: 'ORI-001', employeeName: 'Synthetic Orientee One', orienteeCode: 'O1', date: '2026-07-14', rosterType: 'cc' },
      { employeeIdNormalized: 'ori-001', employeeName: 'Synthetic Orientee Duplicate', orienteeCode: 'O2', date: '2026-07-14', rosterType: 'cc' },
      { employeeId: 'ORI-002', employeeName: 'Synthetic Orientee Two', orienteeCode: 'OC2', date: '2026-07-14', rosterType: 'ambulatory' },
      { employeeId: 'ORI-003', employeeName: 'Wrong Date Orientee', orienteeCode: 'O3', date: '2026-07-15', rosterType: 'cc' },
      { employeeId: 'ORI-004', employeeName: 'Not Orientee', orienteeCode: 'OFF', date: '2026-07-14', rosterType: 'cc' },
    ],
  },
  {
    date: '2026-07-15',
    coverageStaff: [
      { employeeId: 'SYN-101', employeeName: 'Synthetic Tomorrow', shiftCode: '9D2', date: '2026-07-15' },
      { employeeId: 'SYN-102', employeeName: 'Tomorrow Non Education', shiftCode: 'ED', date: '2026-07-15' },
    ],
    orienteeStaff: [
      { employeeId: 'ORI-101', employeeName: 'Synthetic Tomorrow Orientee', orienteeCode: 'O5', date: '2026-07-15', rosterType: 'gc' },
      { employeeId: 'ORI-001', employeeName: 'Prior Day Identity', orienteeCode: 'O1', date: '2026-07-14', rosterType: 'cc' },
    ],
  },
];

test('Today card and modal share unique date-scoped staff and orientees', () => {
  const selected = selectEducationCoverageForDate(coverageFixture, '2026-07-14');
  const cardStaffCount = selected.educationStaff.length;
  const modalStaffRows = selected.educationStaff;
  const cardOrienteeCount = selected.orientees.length;
  const modalOrienteeRows = selected.orientees;
  assert.equal(cardStaffCount, 3);
  assert.equal(cardStaffCount, modalStaffRows.length);
  assert.equal(cardOrienteeCount, 2);
  assert.equal(cardOrienteeCount, modalOrienteeRows.length);
  assert.equal(new Set(modalStaffRows.map((row) => row.employeeIdNormalized || row.employeeId)).size, 3);
  assert.equal(new Set(modalOrienteeRows.map((row) => row.employeeIdNormalized || row.employeeId)).size, 2);
  assert.equal(modalStaffRows.some((row) => row.date === '2026-07-15'), false);
  assert.equal(modalOrienteeRows.some((row) => row.date === '2026-07-15'), false);
});

test('Tomorrow card and modal share the same next-date selection', () => {
  const selected = selectEducationCoverageForDate(coverageFixture, '2026-07-15');
  assert.equal(selected.dateKey, '2026-07-15');
  assert.equal(selected.educationStaff.length, 1);
  assert.equal(selected.orientees.length, 1);
  assert.equal(selected.educationStaff[0].employeeId, 'SYN-101');
  assert.equal(selected.orientees[0].employeeId, 'ORI-101');
});

test('missing date returns an empty selection instead of another day', () => {
  const selected = selectEducationCoverageForDate(coverageFixture, '2026-07-16');
  assert.equal(selected.coverageDay, null);
  assert.deepEqual(selected.educationStaff, []);
  assert.deepEqual(selected.orientees, []);
});

test('selected card and Load Stats do not change Education dates', () => {
  const dashboard = buildDashboardContext({
    now: atRiyadh('2026-07-14T10:00:00'),
    selectedDateKey: '2026-07-16',
    selectedShift: 'night',
  });
  const education = buildEducationCalendarContext(dashboard.educationCalendarDateKey);
  assert.deepEqual(education, { todayDateKey: '2026-07-14', tomorrowDateKey: '2026-07-15' });
  assert.equal(dashboard.selectedDateKey, '2026-07-16');
  assert.equal(dashboard.selectedShift, 'night');
  assert.equal(dashboard.loadStatsDateKey, '2026-07-16');
  assert.equal(dashboard.loadStatsShift, 'night');
});

test('Education date results are independent of the Node process timezone', () => {
  const previousTimezone = process.env.TZ;
  process.env.TZ = 'Pacific/Honolulu';
  try {
    const { education } = educationAt('2026-07-15T00:00:00');
    assert.deepEqual(education, { todayDateKey: '2026-07-15', tomorrowDateKey: '2026-07-16' });
  } finally {
    if (previousTimezone === undefined) delete process.env.TZ;
    else process.env.TZ = previousTimezone;
  }
});

test('Education builder and selector never resample the clock', () => {
  const source = fs.readFileSync(new URL('../app/dashboard/educationCalendarContext.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /Date\.now\s*\(/);
  assert.doesNotMatch(source, /new Date\s*\(/);
  assert.doesNotMatch(source, /toLocaleDateString\s*\(/);
});

test('post-midnight token and Education context reject the old date', () => {
  const before = buildDashboardContext({ now: atRiyadh('2026-07-14T23:59:59') });
  const after = buildDashboardContext({ now: atRiyadh('2026-07-15T00:00:00') });
  const beforeToken = createDashboardLoadToken(0, before);
  const afterToken = createDashboardLoadToken(beforeToken.id, after);
  assert.equal(isCurrentDashboardLoadToken(afterToken, beforeToken), false);
  assert.equal(buildEducationCalendarContext(before.educationCalendarDateKey).todayDateKey, '2026-07-14');
  assert.equal(buildEducationCalendarContext(after.educationCalendarDateKey).todayDateKey, '2026-07-15');
});

test('Standalone Educator Hub owns 9D cards while Dashboard keeps shared orientee selection for trainer operations', () => {
  const dashboardSource = fs.readFileSync(new URL('../app/OperationsDashboardScreen.tsx', import.meta.url), 'utf8');
  const workspaceSource = fs.readFileSync(new URL('../app/educatorHub/EducatorHubEducationWorkspace.tsx', import.meta.url), 'utf8');
  assert.match(workspaceSource, /selectEducationCoverageForDate/);
  assert.match(workspaceSource, /Today 9D/);
  assert.match(workspaceSource, /Tomorrow 9D/);
  assert.match(workspaceSource, /Upcoming 9D/);
  assert.ok(workspaceSource.includes('addIsoDateDays(calendar.todayDateKey, 2)'));
  assert.ok(dashboardSource.includes('selectEducationOrienteesForCoverageDay(day, dateKey)'));
  assert.doesNotMatch(dashboardSource, /todayEducationTile|tomorrowEducationTile|upcomingEducationTile|function EducationDayTile|function buildEducationTile/);
  assert.ok(!dashboardSource.includes('weeklyCoverage[0]?.educator9D'));
  assert.ok(!dashboardSource.includes('weeklyCoverage[1]?.educator9D'));
});

console.log(`Dashboard Education calendar smoke: ${passed}/${passed} passed`);
