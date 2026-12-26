import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  patchDashboardCoverageDate,
  refreshSelectedCoverageTileFromDay,
  selectCoverageDayForSelectedTile,
} from '../app/dashboard/liveEventCoverageRefresh';
import type { DashboardEventImpact, SelectedCoverageTile } from '../app/dashboard/coverage/coverageTypes';
import { selectOnDutySupervisors } from '../app/dashboard/supervisors/supervisorSelectors';
import { buildAssignableShiftCodeTargets } from '../app/events/shiftCodeAvailability';

let assertions = 0;
function ok(value: unknown, message: string) {
  assert.ok(value, message);
  assertions += 1;
  console.log(`PASS: ${message}`);
}
function equal(actual: unknown, expected: unknown, message: string) {
  assert.equal(actual, expected, message);
  assertions += 1;
  console.log(`PASS: ${message}`);
}

const DATE = '2026-08-17';
const OTHER_DATE = '2026-08-18';
const context: any = {
  currentSlot: { dateKey: DATE, shift: 'NIGHT' },
};
const baseDocs = [{
  rosterType: 'cc',
  onDutyStaffNight: [{
    employeeId: '7838',
    employeeIdNormalized: '7838',
    employeeName: 'TEST EMPLOYEE',
    rosterType: 'cc',
    area: 'cc',
    shift: 'night',
    shiftCode: 'N12',
  }],
}];
const otherDay = {
  date: OTHER_DATE,
  activeShift: 'day',
  dayShift: 0,
  nightShift: 0,
  ccDay: 0,
  ccNight: 0,
  gcDay: 0,
  gcNight: 0,
  erDay: 0,
  erNight: 0,
  activePftClinic: 0,
  activePrClinic: 0,
  activeBronchoscopyClinic: 0,
  activeAmbulatoryClinic: 0,
  racdCoordinator: 0,
  educator9D: 0,
  ccStaff: 0,
  gcStaff: 0,
  erStaff: 0,
  onDutyStaffDay: [],
  onDutyStaffNight: [],
  coverageStaff: [],
  orienteeStaff: [],
};
const emptyNight = { ...otherDay, date: DATE, activeShift: 'night' };
const summary = {
  todayCoverage: emptyNight,
  nextCoverage: otherDay,
  weeklyCoverage: [emptyNight, otherDay],
  scheduleStatus: { rosterUploadId: 'roster-phase4-test' },
};
const move: DashboardEventImpact = {
  id: 'event-move',
  employeeId: '7838',
  employeeIdNormalized: '7838',
  employeeName: 'TEST EMPLOYEE',
  eventType: 'code_change',
  eventTypeLabel: 'Code Change',
  status: 'operation_closed',
  startDate: DATE,
  endDate: DATE,
  affectedDates: [DATE],
  shift: 'night',
  area: 'cc',
  originalShiftCode: 'N12',
  newShiftCode: 'N18',
};

const moved = patchDashboardCoverageDate({ summary, context, date: DATE, docs: baseDocs, impacts: [move] });
equal(moved.todayCoverage.onDutyStaffNight.length, 1, 'targeted refresh rebuilds the affected Night roster');
equal(moved.todayCoverage.onDutyStaffNight[0].shiftCode, 'N18', 'Code Change moves N12 to N18');
equal(moved.weeklyCoverage[0].onDutyStaffNight[0].shiftCode, 'N18', 'weekly surface receives the same effective Event impact');
ok(moved.weeklyCoverage[1] === otherDay, 'unaffected coverage date keeps its existing object');

const restored = patchDashboardCoverageDate({ summary: moved, context, date: DATE, docs: baseDocs, impacts: [] });
equal(restored.todayCoverage.onDutyStaffNight[0].shiftCode, 'N12', 'removing/cancelling the Event restores the raw roster code');
equal(restored.todayCoverage.onDutyStaffNight.some((member: any) => member.shiftCode === 'N18'), false, 'cancel restoration does not compound the old effective code');

const selected: SelectedCoverageTile = {
  title: 'CC Staff',
  area: 'cc',
  shift: 'night',
  value: 1,
  ideal: 1,
  date: DATE,
  staff: moved.todayCoverage.onDutyStaffNight,
  allShiftStaff: moved.todayCoverage.onDutyStaffNight,
  coverageDay: moved.todayCoverage,
  orienteeStaff: [],
  rosterCount: 1,
  adjustmentDelta: 0,
  finalNeed: 1,
  gap: 0,
};
const selectedRestoredDay = selectCoverageDayForSelectedTile(restored, selected);
ok(!!selectedRestoredDay, 'open Coverage modal resolves the refreshed day by date and shift');
const selectedRestored = refreshSelectedCoverageTileFromDay(selected, selectedRestoredDay);
ok(!!selectedRestored, 'open Coverage modal can be patched without closing');
equal(selectedRestored?.staff[0]?.shiftCode, 'N12', 'open Coverage modal reflects Event cancellation/restoration');
equal(selectedRestored?.value, 1, 'open Coverage modal count is recalculated from refreshed staff');


const dayContext: any = { currentSlot: { dateKey: DATE, shift: 'DAY' } };
const emptyDay = { ...otherDay, date: DATE, activeShift: 'day' };
const daySummary = {
  todayCoverage: emptyDay,
  nextCoverage: otherDay,
  weeklyCoverage: [emptyDay, otherDay],
  scheduleStatus: { rosterUploadId: 'roster-supervisor-event-test' },
};
const adminCoverageDocs = [{
  rosterType: 'admin',
  coverageStaff: [{
    employeeId: '10902',
    employeeIdNormalized: '10902',
    employeeName: 'SUPERVISOR EVENT TEST',
    rosterType: 'admin',
    area: 'admin',
    areaLabel: 'ADMIN',
    category: 'adminDay',
    categoryLabel: 'Admin Day',
    shift: 'admin',
    shiftCode: '9AD',
    date: DATE,
  }],
}];

for (const target of [
  { code: 'AD', area: 'cc', group: 'cc' as const },
  { code: 'PD', area: 'cc', group: 'cc' as const },
  { code: 'DS', area: 'cc', group: 'cc' as const },
  { code: 'GDS', area: 'gc', group: 'gc' as const },
]) {
  const impact: DashboardEventImpact = {
    id: `admin-to-${target.code}`,
    employeeId: '10902',
    employeeIdNormalized: '10902',
    employeeName: 'SUPERVISOR EVENT TEST',
    eventType: 'code_change',
    eventTypeLabel: 'Code Change',
    status: 'operation_closed',
    startDate: DATE,
    endDate: DATE,
    affectedDates: [DATE],
    shift: 'day',
    area: target.area,
    originalShiftCode: '9AD',
    newShiftCode: target.code,
  };
  const effective = patchDashboardCoverageDate({
    summary: daySummary,
    context: dayContext,
    date: DATE,
    docs: adminCoverageDocs,
    impacts: [impact],
  });
  const projectedMember = effective.todayCoverage.coverageStaff.find((item: any) => item.employeeIdNormalized === '10902');
  equal(projectedMember?.shiftCode, target.code, `Code Change 9AD -> ${target.code} stays in coverageStaff`);
  equal(projectedMember?.category, 'supervisorDay', `Code Change 9AD -> ${target.code} receives Supervisor Day category`);
  equal(effective.todayCoverage.onDutyStaffDay.some((item: any) => item.employeeIdNormalized === '10902'), false, `Code Change 9AD -> ${target.code} is not counted as regular Day staff`);
  const supervisors = selectOnDutySupervisors({ coverageDay: effective.todayCoverage, shift: 'DAY' });
  equal(supervisors[target.group].rows.find((row) => row.code === target.code)?.employees.some((item) => item.employeeId === '10902'), true, `Code Change 9AD -> ${target.code} appears in On-Duty Supervisors`);
}

const adminToGds: DashboardEventImpact = {
  id: 'admin-to-gds-counting',
  employeeId: '10902',
  employeeIdNormalized: '10902',
  employeeName: 'SUPERVISOR EVENT TEST',
  eventType: 'code_change',
  eventTypeLabel: 'Code Change',
  status: 'operation_closed',
  startDate: DATE,
  endDate: DATE,
  affectedDates: [DATE],
  shift: 'day',
  area: 'gc',
  originalShiftCode: '9AD',
  newShiftCode: 'GDS',
};
const gdsEffective = patchDashboardCoverageDate({ summary: daySummary, context: dayContext, date: DATE, docs: adminCoverageDocs, impacts: [adminToGds] });
equal(gdsEffective.todayCoverage.gcDay, 0, '9AD -> GDS does not inflate regular GC Day coverage');
equal(gdsEffective.todayCoverage.gcStaff, 0, '9AD -> GDS does not inflate the active GC Staff tile');

const nightSupervisorDocs = [{
  rosterType: 'gc',
  onDutyStaffNight: [{
    employeeId: '22001',
    employeeIdNormalized: '22001',
    employeeName: 'GC NIGHT MOVE TEST',
    rosterType: 'gc',
    area: 'gc',
    shift: 'night',
    shiftCode: 'N12',
    date: DATE,
  }],
}];
const nightToGns: DashboardEventImpact = {
  id: 'night-to-gns',
  employeeId: '22001',
  employeeIdNormalized: '22001',
  employeeName: 'GC NIGHT MOVE TEST',
  eventType: 'code_change',
  eventTypeLabel: 'Code Change',
  status: 'operation_closed',
  startDate: DATE,
  endDate: DATE,
  affectedDates: [DATE],
  shift: 'night',
  area: 'gc',
  originalShiftCode: 'N12',
  newShiftCode: 'GNS',
};
const gnsEffective = patchDashboardCoverageDate({ summary, context, date: DATE, docs: nightSupervisorDocs, impacts: [nightToGns] });
equal(gnsEffective.todayCoverage.onDutyStaffNight.some((item: any) => item.employeeIdNormalized === '22001'), false, 'N12 -> GNS leaves regular GC Night staff');
equal(gnsEffective.todayCoverage.coverageStaff.find((item: any) => item.employeeIdNormalized === '22001')?.category, 'supervisorNight', 'N12 -> GNS enters coverageStaff as Supervisor Night');
equal(selectOnDutySupervisors({ coverageDay: gnsEffective.todayCoverage, shift: 'NIGHT' }).gc.rows.find((row) => row.code === 'GNS')?.employees.some((item) => item.employeeId === '22001'), true, 'N12 -> GNS appears in GC Night supervisors');
equal(gnsEffective.todayCoverage.gcNight, 0, 'N12 -> GNS does not remain counted as regular GC Night coverage');

const supervisorBaseDocs = [{
  rosterType: 'gc',
  coverageStaff: [{
    employeeId: '33001',
    employeeIdNormalized: '33001',
    employeeName: 'SUPERVISOR TO DUTY TEST',
    rosterType: 'gc',
    area: 'gc',
    areaLabel: 'GC',
    category: 'supervisorDay',
    categoryLabel: 'Supervisor Day',
    shift: 'supervisor',
    shiftCode: 'GDS',
    date: DATE,
  }],
}];
const gdsToDuty: DashboardEventImpact = {
  id: 'gds-to-duty',
  employeeId: '33001',
  employeeIdNormalized: '33001',
  employeeName: 'SUPERVISOR TO DUTY TEST',
  eventType: 'code_change',
  eventTypeLabel: 'Code Change',
  status: 'operation_closed',
  startDate: DATE,
  endDate: DATE,
  affectedDates: [DATE],
  shift: 'day',
  area: 'gc',
  originalShiftCode: 'GDS',
  newShiftCode: 'D12',
};
const dutyEffective = patchDashboardCoverageDate({ summary: daySummary, context: dayContext, date: DATE, docs: supervisorBaseDocs, impacts: [gdsToDuty] });
equal(dutyEffective.todayCoverage.coverageStaff.some((item: any) => item.employeeIdNormalized === '33001'), false, 'GDS -> D12 leaves coverageStaff');
equal(dutyEffective.todayCoverage.onDutyStaffDay.find((item: any) => item.employeeIdNormalized === '33001')?.shiftCode, 'D12', 'GDS -> D12 enters regular GC Day staff');
equal(dutyEffective.todayCoverage.onDutyStaffDay.find((item: any) => item.employeeIdNormalized === '33001')?.category, undefined, 'GDS -> D12 clears stale supervisor category metadata');
equal(dutyEffective.todayCoverage.gcDay, 1, 'GDS -> D12 increments regular GC Day coverage exactly once');
equal(selectOnDutySupervisors({ coverageDay: dutyEffective.todayCoverage, shift: 'DAY' }).gc.rows.find((row) => row.code === 'GDS')?.employees.length, 0, 'GDS -> D12 disappears from On-Duty Supervisors');

const daySupervisorTargets = buildAssignableShiftCodeTargets('day', { includeSupervisor: true }).filter((item) => item.kind === 'supervisor');
const nightSupervisorTargets = buildAssignableShiftCodeTargets('night', { includeSupervisor: true }).filter((item) => item.kind === 'supervisor');
const dayLabels = daySupervisorTargets.map((item) => item.label);
const nightLabels = nightSupervisorTargets.map((item) => item.label);
equal(new Set(dayLabels).size, dayLabels.length, 'Day Supervisor options have no duplicate visible labels');
equal(new Set(nightLabels).size, nightLabels.length, 'Night Supervisor options have no duplicate visible labels');
equal(daySupervisorTargets.find((item) => item.key === 'cc|DS')?.label, 'DS · Critical Care', 'CC DS is visually qualified by operational group');
equal(daySupervisorTargets.find((item) => item.key === 'gc|DS')?.label, 'DS · General Care', 'GC DS is visually qualified by operational group');
equal(nightSupervisorTargets.find((item) => item.key === 'cc|NS')?.label, 'NS · Critical Care', 'CC NS is visually qualified by operational group');
equal(nightSupervisorTargets.find((item) => item.key === 'gc|NS')?.label, 'NS · General Care', 'GC NS is visually qualified by operational group');
const emojiPattern = /\p{Extended_Pictographic}/u;
ok([...dayLabels, ...nightLabels].every((label) => !emojiPattern.test(label)), 'Supervisor option labels contain no textual emoji');

const root = process.cwd();
const dashboardSource = fs.readFileSync(path.join(root, 'app', 'OperationsDashboardScreen.tsx'), 'utf8');
const bookingSource = fs.readFileSync(path.join(root, 'app', 'bookingScheduleImpact.ts'), 'utf8');
const phase4HelperSource = fs.readFileSync(path.join(root, 'app', 'dashboard', 'liveEventCoverageRefresh.ts'), 'utf8');
const availabilitySource = fs.readFileSync(path.join(root, 'app', 'events', 'shiftCodeAvailability.ts'), 'utf8');

ok(dashboardSource.includes("const DASHBOARD_BASE_COVERAGE_CACHE_KEY = 'dutysync:dashboard:base-coverage:v1';"), 'Dashboard keeps a raw Base Coverage cache separate from effective summary cache');
ok(dashboardSource.includes('loadBaseCoverageDocsForDates(eventDates, currentRosterUploadId)'), 'light refresh rebuilds from raw coverage docs instead of reusing effective Coverage');
ok(dashboardSource.includes('loadDashboardImpactMap(eventDates)'), 'Dashboard load path uses the listener-aware impact map');
ok(dashboardSource.includes('liveEventSnapshotReadyDatesRef.current.has(date)'), 'full/light loads reuse live Event listener snapshots when available');
ok(dashboardSource.includes('loadConfirmedBookingLeaveImpactMapStrict([date])'), 'targeted Event refresh keeps Booking Leave reconciliation strict');
ok(dashboardSource.includes('onOperationalEventCommitted={(eventId, event) => commitOperationalEventToDashboard(eventId, event)}'), 'Quick Code Change commits directly into targeted Dashboard reconciliation');
ok(dashboardSource.includes('onOperationalEventCommitted?.(mutation.eventId, mutation.event);'), 'Quick Code Change no longer requests a full Dashboard reload after callable ACK');

const listenerStart = dashboardSource.indexOf('const liveEventDatesKey = useMemo');
// Scope this legacy-listener invariant to the legacy listener itself. The
// independently exercised authorized revision/recovery controller is not the
// raw Event listener. Keep the forced-full-reload prohibition on the latter.
const listenerEnd = dashboardSource.indexOf('function markAuthorizedStreamChecking', listenerStart);
ok(listenerStart >= 0 && listenerEnd > listenerStart, 'live Event listener source range is present');
const listenerSource = dashboardSource.slice(listenerStart, listenerEnd);
ok(!listenerSource.includes('loadDashboard(true, true)'), 'live Event listener never triggers forced full Dashboard reload');
ok(listenerSource.includes('if (requiresAuthorizedCoverage) return undefined;'), 'Real authorized roles cannot attach the legacy global Events listener');
ok(listenerSource.includes('scheduleLiveEventCoverageRefresh(date)'), 'live Event listener schedules only the affected service date');
ok(listenerSource.includes('liveEventSnapshotReadyDatesRef.current.add(date)'), 'initial listener snapshots are marked authoritative for reuse');
ok(listenerSource.includes('scheduleLiveEventCoverageRefresh(date);'), 'initial listener snapshot also reconciles cached Dashboard coverage');

ok(bookingSource.includes('if (strict) throw error;'), 'strict Booking Leave loader preserves existing coverage on read failure');
ok(bookingSource.includes('export function loadConfirmedBookingLeaveImpactMapStrict'), 'strict Booking Leave API is explicitly exported');
ok(phase4HelperSource.includes('patchDashboardCoverageDate'), 'Phase 4 date patcher remains isolated in a pure Dashboard helper');
ok(!/firebase|firestore|react-native|AsyncStorage/.test(phase4HelperSource), 'Phase 4 pure helper has no runtime/Firebase dependency');
ok(availabilitySource.includes('label: `${target.code} · ${target.groupLabel}`'), 'Supervisor visible labels are generated from canonical operational group data');
ok(!emojiPattern.test(availabilitySource), 'Shift-code option source introduces no textual emoji');

console.log(`\nDashboard live Event refresh Phase 4 smoke passed: ${assertions} assertions`);
