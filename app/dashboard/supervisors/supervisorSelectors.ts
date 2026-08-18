import type {
  OnDutySupervisorsProjection,
  SupervisorCode,
  SupervisorCoverageStaff,
  SupervisorGroupProjection,
  SupervisorSlotShift,
  SupervisorShift,
} from './supervisorTypes';

export const SUPERVISOR_EXPECTED_CODES = Object.freeze({
  cc: Object.freeze({
    DAY: Object.freeze(['AD', 'PD', 'DS'] as const),
    NIGHT: Object.freeze(['AN', 'PN', 'NS'] as const),
  }),
  gc: Object.freeze({
    DAY: Object.freeze(['DS', 'GDS'] as const),
    NIGHT: Object.freeze(['NS', 'GNS'] as const),
  }),
});

export function selectOnDutySupervisors(input: Readonly<{
  coverageDay: Readonly<{ coverageStaff?: readonly SupervisorCoverageStaff[] }>;
  shift: SupervisorShift | SupervisorSlotShift;
}>): OnDutySupervisorsProjection {
  const shift = normalizeSupervisorShift(input.shift);
  const staff = Array.isArray(input.coverageDay?.coverageStaff) ? input.coverageDay.coverageStaff : [];
  const ccCodes = SUPERVISOR_EXPECTED_CODES.cc[shift];
  const gcCodes = SUPERVISOR_EXPECTED_CODES.gc[shift];
  const ccStaff = staff.filter((member) => effectiveSupervisorArea(member) === 'cc');
  const gcStaff = staff.filter((member) => effectiveSupervisorArea(member) === 'gc');

  return Object.freeze({
    shift,
    cc: projectGroup(ccStaff, ccCodes),
    gc: projectGroup(gcStaff, gcCodes),
  });
}

function projectGroup(
  staff: readonly SupervisorCoverageStaff[],
  expectedCodes: readonly SupervisorCode[],
): SupervisorGroupProjection {
  const rows = expectedCodes.map((code) => Object.freeze({
    code,
    employees: Object.freeze(staff
      .filter((member) => normalizeScheduleCode(member.shiftCode) === code)
      .map((member) => Object.freeze({
        employeeId: String(member.employeeIdNormalized || member.employeeId || '').trim(),
        employeeName: String(member.employeeName || '').trim() || 'Employee',
        code,
      }))),
  }));

  return Object.freeze({
    expectedCodes,
    rows: Object.freeze(rows),
  });
}

function normalizeScheduleCode(value: unknown) {
  return String(value || '').trim().toUpperCase();
}

function normalizeRosterType(value: unknown) {
  const rosterType = String(value || '').trim().toLowerCase();
  return rosterType === 'cc' || rosterType === 'gc' ? rosterType : '';
}

function effectiveSupervisorArea(member: SupervisorCoverageStaff) {
  const code = normalizeScheduleCode(member.shiftCode);
  if (code === 'GDS' || code === 'GNS') return 'gc';
  return normalizeRosterType(member.area)
    || normalizeRosterType(member.rosterType)
    || normalizeRosterType(member.sourceRosterType);
}

function normalizeSupervisorShift(value: unknown): SupervisorShift {
  return String(value || '').trim().toUpperCase() === 'NIGHT' ? 'NIGHT' : 'DAY';
}
