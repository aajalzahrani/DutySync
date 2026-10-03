import assert from 'node:assert/strict';

import { buildAssignableShiftCodeTargets } from '../app/events/shiftCodeAvailability';
import { selectCoverageDayWithEventImpacts } from '../app/dashboard/coverage/coverageSelectors';
import type { CoverageDay, DashboardEventImpact } from '../app/dashboard/coverage/coverageTypes';

let checks = 0;
function check(label: string, fn: () => void) {
  fn();
  checks += 1;
  console.log(`PASS ${String(checks).padStart(2, '0')} ${label}`);
}

const allowed = ['P1', 'P7', 'P11', 'P15', 'RH1', 'BR1', 'C1'];

check('default target surface does not leak Ambulatory codes into support events', () => {
  const codes = new Set(buildAssignableShiftCodeTargets('day').map((item) => item.code));
  allowed.forEach((code) => assert.equal(codes.has(code), false, code));
});

check('Code Change day target surface contains every canonical Ambulatory operational assignment', () => {
  const targets = buildAssignableShiftCodeTargets('day', { includeAmbulatoryCodeChange: true });
  const codes = new Set(targets.map((item) => item.code));
  allowed.forEach((code) => assert.equal(codes.has(code), true, code));
});

check('Code Change night target surface excludes day-only Ambulatory operational assignments', () => {
  const codes = new Set(buildAssignableShiftCodeTargets('night', { includeAmbulatoryCodeChange: true }).map((item) => item.code));
  allowed.forEach((code) => assert.equal(codes.has(code), false, code));
});

check('trainee, 9-prefix, generic Ambulatory and unknown codes never appear in the client target catalog', () => {
  const codes = new Set(buildAssignableShiftCodeTargets('day', { includeAmbulatoryCodeChange: true }).map((item) => item.code));
  ['OP1', 'OBR1', 'ORH1', 'OAC1', '9P', '9DA', '9OL', 'AMB', 'AMBULATORY', 'UNKNOWN'].forEach((code) => assert.equal(codes.has(code), false, code));
});

const baseDay: CoverageDay = {
  date: '2026-09-27', activeShift: 'day', dayShift: 1, nightShift: 0,
  ccDay: 1, ccNight: 0, gcDay: 0, gcNight: 0, erDay: 0, erNight: 0,
  activePftClinic: 0, activePrClinic: 0, activeBronchoscopyClinic: 0, activeAmbulatoryClinic: 0,
  racdCoordinator: 0, educator9D: 0, ccStaff: 1, gcStaff: 0, erStaff: 0,
  onDutyStaffDay: [{ employeeId: '100', employeeIdNormalized: '100', employeeName: 'Employee 100', rosterType: 'cc', area: 'cc', shift: 'day', shiftCode: 'D1' }],
  onDutyStaffNight: [], coverageStaff: [], orienteeStaff: [],
};

function codeChange(id: string, sequence: number, newShiftCode: string): DashboardEventImpact {
  return {
    id, employeeId: '100', employeeIdNormalized: '100', employeeName: 'Employee 100',
    eventType: 'code_change', eventTypeLabel: 'Code Change', status: 'approved_schedule_pending_update',
    startDate: '2026-09-27', endDate: '2026-09-27', affectedDates: ['2026-09-27'],
    shift: 'day', area: 'ambulatory', originalShiftCode: sequence === 1 ? 'D1' : '', newShiftCode,
    code: '', hours: 0, codeChangeSequence: sequence, createdAt: new Date(`2026-09-27T0${sequence}:00:00Z`),
  };
}

check('D1 -> P1 moves the employee out of regular CC and into PFT exactly once', () => {
  const projected = selectCoverageDayWithEventImpacts(baseDay, [codeChange('move-1', 1, 'P1')]);
  assert.equal(projected.ccDay, 0);
  assert.equal(projected.activePftClinic, 1);
  assert.equal(projected.coverageStaff.length, 1);
  assert.equal(projected.coverageStaff[0]?.category, 'pft');
  assert.equal(projected.coverageStaff[0]?.shiftCode, 'P1');
});

check('Original -> P1 -> RH1 keeps only the latest effective subtype without duplicate rows', () => {
  const projected = selectCoverageDayWithEventImpacts(baseDay, [codeChange('move-1', 1, 'P1'), codeChange('move-2', 2, 'RH1')]);
  assert.equal(projected.activePftClinic, 0);
  assert.equal(projected.activePrClinic, 1);
  assert.equal(projected.coverageStaff.length, 1);
  assert.equal(projected.coverageStaff[0]?.category, 'pr');
  assert.equal(projected.coverageStaff[0]?.shiftCode, 'RH1');
});

check('C1 preserves RACD subtype and adjusts the RACD coordinator scalar once', () => {
  const projected = selectCoverageDayWithEventImpacts(baseDay, [codeChange('move-c1', 1, 'C1')]);
  assert.equal(projected.coverageStaff.length, 1);
  assert.equal(projected.coverageStaff[0]?.category, 'racd');
  assert.equal(projected.racdCoordinator, 1);
});

console.log(`AMBULATORY CODE CHANGE CLIENT + DASHBOARD SMOKE: ${checks} PASS, 0 FAIL`);
