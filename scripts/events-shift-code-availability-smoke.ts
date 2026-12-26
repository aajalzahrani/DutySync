import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  buildAssignableShiftCodeTargets,
  isNoOpCodeChange,
  selectAvailableShiftCodeTargets,
  selectCodeChangeEligibilityAssignments,
} from '../app/events/shiftCodeAvailability';
import { selectCoverageDayWithEventImpacts } from '../app/dashboard/coverage/coverageSelectors';
import { EVENT_AREA_OPTIONS } from '../app/events/eventTypes';
import type { CoverageDay, OnDutyStaffMember } from '../app/dashboard/coverage/coverageTypes';
import type { EffectiveEmployeeAssignment, EventScheduleContext } from '../app/events/eventScheduleContext';

const ROOT = path.resolve(__dirname, '..');
const read = (relative: string) => fs.readFileSync(path.join(ROOT, relative), 'utf8');

let checks = 0;
function ok(value: unknown, message: string) {
  assert.ok(value, message);
  checks += 1;
}
function equal<T>(actual: T, expected: T, message: string) {
  assert.equal(actual, expected, message);
  checks += 1;
}

function staff(id: string, code: string, area: string, shift: 'day' | 'night', category?: string): OnDutyStaffMember {
  return {
    employeeId: id,
    employeeIdNormalized: id.replace(/^0+/, '') || '0',
    employeeName: `Employee ${id}`,
    rosterType: area,
    area,
    areaLabel: area.toUpperCase(),
    category,
    categoryLabel: category,
    shift,
    shiftCode: code,
    shiftLabel: code,
  };
}

function coverageDay(input: {
  date?: string;
  day?: OnDutyStaffMember[];
  night?: OnDutyStaffMember[];
  coverage?: OnDutyStaffMember[];
} = {}): CoverageDay {
  return {
    date: input.date || '2026-08-08',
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
    onDutyStaffDay: input.day || [],
    onDutyStaffNight: input.night || [],
    coverageStaff: input.coverage || [],
    orienteeStaff: [],
  };
}

function assignment(overrides: Partial<EffectiveEmployeeAssignment> = {}): EffectiveEmployeeAssignment {
  return {
    date: '2026-08-08',
    code: 'D1',
    label: 'D1',
    area: 'cc',
    shift: 'day',
    isWorking: true,
    isOff: false,
    source: 'employee_roster',
    ...overrides,
  };
}

function context(base: EffectiveEmployeeAssignment, effective: EffectiveEmployeeAssignment): EventScheduleContext {
  return {
    days: [],
    assignments: { [base.date]: base },
    effectiveAssignments: { [effective.date]: effective },
  };
}

function sourceChecks() {
  const events = read('app/EventsScreen.tsx');
  const dashboard = read('app/OperationsDashboardScreen.tsx');
  const trainerDomain = read('app/educationOperations/educationTrainerDomain.ts');
  const scheduleContext = read('app/events/eventScheduleContext.ts');
  const availability = read('app/events/shiftCodeAvailability.ts');
  const coverage = read('app/dashboard/coverage/coverageSelectors.ts');
  const officialExport = read('app/officialScheduleExport.ts');

  ok(events.includes('accessibilityLabel="Decrease duration"'), 'Duration exposes a decrement control');
  ok(events.includes('accessibilityLabel="Increase duration"'), 'Duration exposes an increment control');
  ok(!/<SemanticTextInput[\s\S]{0,300}value=\{durationDays\}/.test(events), 'Duration is no longer a free-text numeric field');
  ok(events.includes("currentAssignment?.code || 'Schedule unavailable'"), 'Current Assignment is rendered from verified schedule state');
  ok(events.includes('loadEmployeeRosterScheduleContext'), 'ordinary Events use the lightweight employee-roster schedule path');
  ok(events.includes('loadEventScheduleContext'), 'Code Change/support Events use the full availability context');
  ok(events.includes('<ShiftCodeSelectionButton label="New assignment"'), 'Code Change uses the available-code selector');
  ok(events.includes('selectedType.label} assignment'), 'Overtime/Time Owing use the same available-code selector');
  ok(!/<TextInput[\s\S]{0,350}value=\{newShiftCode\}/.test(events), 'New Shift Code is not free text');
  ok(!/<SemanticTextInput[\s\S]{0,350}value=\{code\}/.test(events), 'Overtime/Time Owing code is not free text');
  ok(events.includes('Code Change is only available when the employee is working on the selected date.'), 'Code Change has a single-shift working-assignment guard');
  ok(events.includes("const effectiveDurationDays = eventType === 'code_change' ? 1"), 'Code Change availability is limited to the selected shift date');
  ok(events.includes("if (eventType === 'code_change') setDurationDays('1');"), 'switching into Code Change clears stale multi-day duration');
  ok(events.includes('The selected code is no longer available for this shift.') && events.includes('The selected code is no longer available for every selected day.'), 'save-time availability messaging distinguishes single-shift Code Change from multi-day support Events');
  ok(scheduleContext.includes("collection(db, 'employeeRosters')"), 'Current Assignment reads the employee roster source');
  ok(scheduleContext.includes("`${type}_${employeeId}_${period.year}_p${period.period}`"), 'Current Assignment targets deterministic employee-roster period documents first');
  ok(scheduleContext.includes('if (!missingDate) return directDocs;'), 'employee-roster fallback query runs only when direct period documents are incomplete');
  ok(scheduleContext.includes("collection(db, 'shiftEvents')"), 'full availability includes active Shift Events');
  ok(scheduleContext.includes('loadConfirmedBookingLeaveImpactMap'), 'full availability includes confirmed Booking Leave impacts');
  ok(scheduleContext.includes('excludeEventId') && events.includes('excludeEventId: isAmendMode'), 'Amend schedule context excludes the Event being edited before recalculating availability');
  ok(events.includes("return eventType === 'code_change' ? targets.filter"), 'Code Change no-op filtering also applies while amending or changing Event Type');
  ok(availability.includes("{ area: 'er', codes: [...codeRange(prefix, 40, 45), `${prefix}50`] }"), 'D50/N50 are native ER targets');
  ok(availability.includes('buildSupervisorAssignmentTargets'), 'availability target catalog is extended from the canonical Supervisor assignment contract');
  ok(availability.includes('options.includeSupervisor !== true') && availability.includes('includeSupervisor?: boolean'), 'Supervisor targets remain explicit opt-in for Code Change only');
  ok(events.includes("includeSupervisor: eventType === 'code_change'"), 'New Event opts into Supervisor codes only for Code Change');
  ok(dashboard.includes('includeSupervisor: true'), 'Dashboard Quick Code Change explicitly opts into Supervisor codes');
  ok(dashboard.includes('selectAvailableShiftCodeTargets'), 'Dashboard Quick Code Change uses the shared availability selector');
  ok(dashboard.includes('loadEventScheduleContext'), 'Dashboard Quick Code Change rechecks fresh effective availability before write');
  ok(
    dashboard.includes('const getTileDefaultShift = getEducationTileDefaultShift;')
      && /export function getEducationTileDefaultShift\(tile: SelectedCoverageTile \| null\): 'day' \| 'night'/.test(trainerDomain),
    'Dashboard tile shift resolver exposes only assignable day/night values',
  );
  ok(
    trainerDomain.includes("if (selectedShift === 'day' || selectedShift === 'night') return selectedShift;"),
    'Dashboard ignores orientee current sentinel as an assignable shift',
  );
  ok(
    trainerDomain.includes("const activeShift = tile?.coverageDay?.activeShift;")
      && trainerDomain.includes("if (activeShift === 'day' || activeShift === 'night') return activeShift;"),
    'Dashboard falls back directly to the coverageDay active shift source',
  );
  ok(!dashboard.includes('buildQuickCodeChangeTargets'), 'Dashboard has no separate legacy Quick Code Change target builder');
  ok(coverage.includes("area === 'cctt_bronch'") && coverage.includes("return 'er'"), 'Coverage normalizes legacy CCTT + Bronch Event area to ER');
  ok(officialExport.includes("String(area || '').toLowerCase() === 'cctt_bronch'"), 'Official Export retains legacy CCTT + Bronch compatibility while new D50/N50 targets use ER');
}

async function main() {
  const baseDayTargets = buildAssignableShiftCodeTargets('day');
  const baseNightTargets = buildAssignableShiftCodeTargets('night');
  equal(baseDayTargets.length, 76, 'default Day catalog remains the existing 76 coverage targets');
  equal(baseNightTargets.length, 76, 'default Night catalog remains the existing 76 coverage targets');
  ok(baseDayTargets.every((item) => item.kind === 'coverage'), 'Supervisor targets are opt-in and do not leak into support assignment catalogs');
  const dayTargets = buildAssignableShiftCodeTargets('day', { includeSupervisor: true });
  const nightTargets = buildAssignableShiftCodeTargets('night', { includeSupervisor: true });
  equal(dayTargets.length, 81, 'Code Change Day picker has 76 coverage targets plus 5 group-specific Supervisor targets');
  equal(nightTargets.length, 81, 'Code Change Night picker has 76 coverage targets plus 5 group-specific Supervisor targets');

  equal(dayTargets.find((item) => item.code === 'D50')?.area, 'er', 'D50 is native ER Day');
  equal(nightTargets.find((item) => item.code === 'N50')?.area, 'er', 'N50 is native ER Night');
  ok(dayTargets.some((item) => item.area === 'er' && item.code === 'D50'), 'D50 is exposed with the ER codes');
  ok(nightTargets.some((item) => item.area === 'er' && item.code === 'N50'), 'N50 is exposed with the ER codes');
  ok(dayTargets.some((item) => item.area === 'er' && item.code === 'D45'), 'ER Day includes D45');
  ok(!dayTargets.some((item) => item.code === 'D46'), 'ER Day stops after D45');
  ok(nightTargets.some((item) => item.area === 'er' && item.code === 'N45'), 'ER Night includes N45');
  ok(!nightTargets.some((item) => item.code === 'N46'), 'ER Night stops after N45');
  ok(dayTargets.some((item) => item.key === 'cc|D1') && dayTargets.some((item) => item.key === 'gc|D1'), 'CC D1 and GC D1 remain distinct area+code targets');
  const expectedDaySupervisorKeys = ['cc|AD', 'cc|PD', 'cc|DS', 'gc|DS', 'gc|GDS'];
  const expectedNightSupervisorKeys = ['cc|AN', 'cc|PN', 'cc|NS', 'gc|NS', 'gc|GNS'];
  expectedDaySupervisorKeys.forEach((key) => ok(dayTargets.some((item) => item.key === key && item.kind === 'supervisor'), `Day Supervisor target ${key} is assignable`));
  expectedNightSupervisorKeys.forEach((key) => ok(nightTargets.some((item) => item.key === key && item.kind === 'supervisor'), `Night Supervisor target ${key} is assignable`));
  ok(dayTargets.some((item) => item.key === 'cc|DS') && dayTargets.some((item) => item.key === 'gc|DS'), 'DS remains distinct by operational group');
  ok(nightTargets.some((item) => item.key === 'cc|NS') && nightTargets.some((item) => item.key === 'gc|NS'), 'NS remains distinct by operational group');

  const occupied = selectAvailableShiftCodeTargets({
    days: [coverageDay({
      day: [staff('001', 'D1', 'cc', 'day'), staff('002', 'D1', 'gc', 'day')],
      coverage: [staff('003', 'D50', 'cctt_bronch', 'day', 'cctt_bronch')],
    })],
    shift: 'day',
  });
  ok(!occupied.some((item) => item.key === 'cc|D1'), 'occupied CC D1 is unavailable');
  ok(!occupied.some((item) => item.key === 'gc|D1'), 'occupied GC D1 is unavailable independently');
  ok(!occupied.some((item) => item.key === 'er|D50'), 'occupied D50 is unavailable from ER');

  const supervisorOccupied = selectAvailableShiftCodeTargets({
    days: [coverageDay({ day: [staff('010', 'DS', 'cc', 'day'), staff('011', 'DS', 'gc', 'day')] })],
    shift: 'day',
    includeSupervisor: true,
  });
  ok(!supervisorOccupied.some((item) => item.key === 'cc|DS'), 'occupied CC Supervisor DS is unavailable');
  ok(!supervisorOccupied.some((item) => item.key === 'gc|DS'), 'occupied GC Supervisor DS is unavailable independently');
  ok(supervisorOccupied.some((item) => item.key === 'cc|AD'), 'another free CC Supervisor target remains available');

  const ownCodeReleased = selectAvailableShiftCodeTargets({
    days: [coverageDay({ day: [staff('00123', 'D7', 'cc', 'day')] })],
    shift: 'day',
    excludedEmployeeId: '000123',
  });
  ok(ownCodeReleased.some((item) => item.key === 'cc|D7'), 'Code Change excludes the selected employee from occupancy using normalized ID');

  const intersection = selectAvailableShiftCodeTargets({
    days: [
      coverageDay({ date: '2026-08-08', day: [staff('001', 'D2', 'cc', 'day')] }),
      coverageDay({ date: '2026-08-09', day: [staff('002', 'D3', 'cc', 'day')] }),
    ],
    shift: 'day',
  });
  ok(!intersection.some((item) => item.key === 'cc|D2'), 'multi-day picker excludes a code occupied on day one');
  ok(!intersection.some((item) => item.key === 'cc|D3'), 'multi-day picker excludes a code occupied on day two');

  const baseOff = assignment({ code: 'OFF', label: 'Off Duty', shift: '', isWorking: false, isOff: true });
  const overtimeWorking = assignment({ code: 'D8', source: 'effective_coverage' });
  equal(selectCodeChangeEligibilityAssignments(context(baseOff, overtimeWorking), [baseOff.date])[0]?.isWorking, false, 'OFF base schedule stays ineligible for Code Change even with Overtime impact');

  const baseWorking = assignment();
  const leaveEffective = assignment({ label: 'Sick Leave', isWorking: false, source: 'event_unavailable' });
  equal(selectCodeChangeEligibilityAssignments(context(baseWorking, leaveEffective), [baseWorking.date])[0]?.isWorking, false, 'active leave blocks Code Change on a scheduled working day');

  const priorCodeChange = assignment({ code: 'D9', source: 'effective_coverage' });
  const eligible = selectCodeChangeEligibilityAssignments(context(baseWorking, priorCodeChange), [baseWorking.date])[0];
  equal(eligible?.isWorking, true, 'a working base schedule remains eligible after an effective Code Change');
  equal(eligible?.code, 'D1', 'Current Assignment/eligibility remains anchored to the employee roster code');
  equal(isNoOpCodeChange([priorCodeChange], { area: 'cc', code: 'D9' }), true, 'the effective current target is recognized as a no-op');
  equal(isNoOpCodeChange([priorCodeChange], { area: 'cc', code: 'D10' }), false, 'a different effective target remains actionable');

  const ccBase = coverageDay({ day: [staff('100', 'D1', 'cc', 'day')] });
  const toCctt = selectCoverageDayWithEventImpacts(ccBase, [{
    id: 'change-to-50', employeeId: '100', employeeIdNormalized: '100', employeeName: 'Employee 100',
    eventType: 'code_change', eventTypeLabel: 'Code Change', status: 'approved_schedule_pending_update',
    startDate: ccBase.date, endDate: ccBase.date, affectedDates: [ccBase.date], shift: 'day', area: 'cctt_bronch', newShiftCode: 'D50',
  }]);
  equal(toCctt.onDutyStaffDay.some((item) => item.employeeId === '100'), true, 'Code Change to D50 keeps employee in the ER duty list');
  const ccttMember = toCctt.onDutyStaffDay.find((item) => item.employeeId === '100');
  equal(ccttMember?.shiftCode, 'D50', 'Code Change to CCTT + Bronch applies D50');
  equal(ccttMember?.area, 'er', 'Code Change to D50 uses ER area');
  equal(ccttMember?.areaLabel, 'ER', 'Code Change to D50 uses the same ER staff-card area label');

  const multiMoveBase = coverageDay({ day: [staff('150', 'D1', 'cc', 'day')] });
  const multiMoved = selectCoverageDayWithEventImpacts(multiMoveBase, [
    {
      id: 'move-3', employeeId: '150', employeeIdNormalized: '150', employeeName: 'Employee 150',
      eventType: 'code_change', eventTypeLabel: 'Code Change', status: 'approved_schedule_pending_update',
      startDate: multiMoveBase.date, endDate: multiMoveBase.date, affectedDates: [multiMoveBase.date], shift: 'day', area: 'er', newShiftCode: 'D50', codeChangeSequence: 3, createdAt: '2026-08-08T10:00:00Z',
    },
    {
      id: 'move-1', employeeId: '150', employeeIdNormalized: '150', employeeName: 'Employee 150',
      eventType: 'code_change', eventTypeLabel: 'Code Change', status: 'approved_schedule_pending_update',
      startDate: multiMoveBase.date, endDate: multiMoveBase.date, affectedDates: [multiMoveBase.date], shift: 'day', area: 'cc', newShiftCode: 'D2', codeChangeSequence: 1, createdAt: '2026-08-08T12:00:00Z',
    },
    {
      id: 'move-2', employeeId: '150', employeeIdNormalized: '150', employeeName: 'Employee 150',
      eventType: 'code_change', eventTypeLabel: 'Code Change', status: 'approved_schedule_pending_update',
      startDate: multiMoveBase.date, endDate: multiMoveBase.date, affectedDates: [multiMoveBase.date], shift: 'day', area: 'gc', newShiftCode: 'D3', codeChangeSequence: 2, createdAt: '2026-08-08T11:00:00Z',
    },
  ]);
  const finalMultiMove = multiMoved.onDutyStaffDay.find((item) => item.employeeId === '150');
  equal(finalMultiMove?.shiftCode, 'D50', 'multiple same-day Code Changes are applied in movement sequence rather than input/document order');
  equal(finalMultiMove?.area, 'er', 'the last sequential Code Change determines the final operational area');

  const ccttBase = coverageDay({ coverage: [staff('200', 'D50', 'cctt_bronch', 'day', 'cctt_bronch')] });
  const fromCctt = selectCoverageDayWithEventImpacts(ccttBase, [{
    id: 'change-from-50', employeeId: '200', employeeIdNormalized: '200', employeeName: 'Employee 200',
    eventType: 'code_change', eventTypeLabel: 'Code Change', status: 'approved_schedule_pending_update',
    startDate: ccttBase.date, endDate: ccttBase.date, affectedDates: [ccttBase.date], shift: 'day', area: 'cc', newShiftCode: 'D2',
  }]);
  const movedToCc = fromCctt.onDutyStaffDay.find((item) => item.employeeId === '200');
  equal(movedToCc?.shiftCode, 'D2', 'Code Change from D50 returns employee to the selected regular duty code');
  ok(movedToCc?.category !== 'cctt_bronch', 'Code Change away from D50 clears stale CCTT + Bronch category metadata');

  const overtimeToCctt = selectCoverageDayWithEventImpacts(coverageDay(), [{
    id: 'ot-50', employeeId: '300', employeeIdNormalized: '300', employeeName: 'Employee 300',
    eventType: 'overtime', eventTypeLabel: 'Overtime', status: 'approved_schedule_pending_update',
    startDate: '2026-08-08', endDate: '2026-08-08', affectedDates: ['2026-08-08'], shift: 'day', area: 'cctt_bronch', code: 'D50',
  }]);
  equal(overtimeToCctt.onDutyStaffDay.find((item) => item.employeeId === '300')?.area, 'er', 'Overtime D50 is routed to ER coverage');

  ok(!EVENT_AREA_OPTIONS.some((item) => item.key === 'cctt_bronch'), 'CCTT + Bronch is not exposed as a new manual area for unrelated Event types');

  sourceChecks();
  console.log(`Events shift-code availability smoke passed: ${checks} assertions`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
