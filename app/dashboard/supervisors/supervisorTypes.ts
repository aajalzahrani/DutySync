import type { CoverageDay, OnDutyStaffMember } from '../coverage/coverageTypes';

export type SupervisorShift = 'DAY' | 'NIGHT';
export type SupervisorSlotShift = 'day' | 'night';
export type SupervisorGroupKey = 'cc' | 'gc';
export type SupervisorCode = 'AD' | 'PD' | 'DS' | 'GDS' | 'AN' | 'PN' | 'NS' | 'GNS';

export type SupervisorEmployee = Readonly<{
  employeeId: string;
  employeeName: string;
  code: SupervisorCode;
}>;

export type SupervisorCodeRow = Readonly<{
  code: SupervisorCode;
  employees: readonly SupervisorEmployee[];
}>;

export type SupervisorGroupProjection = Readonly<{
  expectedCodes: readonly SupervisorCode[];
  rows: readonly SupervisorCodeRow[];
}>;

export type OnDutySupervisorsProjection = Readonly<{
  shift: SupervisorShift;
  cc: SupervisorGroupProjection;
  gc: SupervisorGroupProjection;
}>;

export type SupervisorCoverageSlot = Readonly<{
  date: string;
  dateLabel: string;
  shift: SupervisorShift | SupervisorSlotShift;
  coverageDay: CoverageDay;
}>;

export type SupervisorCoverageStaff = Pick<OnDutyStaffMember, 'employeeId' | 'employeeIdNormalized' | 'employeeName' | 'rosterType' | 'shiftCode'> & Readonly<{ area?: string; sourceRosterType?: string }>;
