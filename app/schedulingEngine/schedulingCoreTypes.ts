import type { ReligionGroup, ScheduleType, SchedulingHomeGroupValue } from "./types";

export type SchedulingShift = "Day" | "Night";
export type SchedulingSlotStatus = "OK" | "SHORT" | "SURPLUS" | "BLOCKED" | "MISSING_DATA";
export type SchedulingAvailabilitySource = "leave" | "manual block" | "training" | "exception" | "other";
export type SchedulingRestrictionType = "block" | "warn";

export interface SchedulingPeriodInput {
  startDate: string;
  endDate: string;
}

export interface SchedulingShiftSlot {
  date: string;
  shift: SchedulingShift;
}

export interface SchedulingEmployeeInput {
  employeeId: string;
  employeeName: string;
  isActive: boolean;
  assignedTeam: SchedulingHomeGroupValue;
  scheduleType: ScheduleType;
  eligibleCodes: string[];
  excludedCodes: string[];
  religionGroup: ReligionGroup;
  targetHours: number | null;
  maxConsecutiveOn: number;
  minOffAfterNight: number;
  warnings: string[];
}

export interface SchedulingDemandInput {
  date: string;
  shift: SchedulingShift;
  area: string;
  code: string;
  requiredCount: number;
}

export interface SchedulingAvailabilityInput {
  employeeId: string;
  date: string;
  shift: SchedulingShift | "FullDay";
  reason: string;
  source: SchedulingAvailabilitySource;
}

export interface SchedulingExceptionInput {
  employeeId?: string | null;
  code?: string | null;
  area?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  shift?: SchedulingShift | "FullDay" | null;
  restrictionType: SchedulingRestrictionType;
  reason: string;
}

export interface SchedulingCapacitySlotReport {
  slotId: string;
  date: string;
  shift: SchedulingShift;
  area: string;
  code: string;
  requiredCount: number;
  eligibleEmployees: SchedulingEmployeeInput[];
  unavailableEmployees: SchedulingEmployeeInput[];
  excludedByExceptionEmployees: SchedulingEmployeeInput[];
  availableEmployees: SchedulingEmployeeInput[];
  availableCount: number;
  shortageCount: number;
  surplusCount: number;
  status: SchedulingSlotStatus;
  reasons: string[];
}

export interface SchedulingCapacityReport {
  slots: SchedulingCapacitySlotReport[];
  totalRequiredCount: number;
  totalAvailableCandidates: number;
  okSlots: number;
  shortSlots: number;
  surplusSlots: number;
  blockedSlots: number;
  missingDataSlots: number;
  totalShortageCount: number;
  profileIssues: string[];
}

export interface SchedulingDraftAssignment {
  assignmentId: string;
  date: string;
  shift: SchedulingShift;
  area: string;
  code: string;
  employeeId: string;
  employeeName: string;
}

export interface SchedulingUnfilledSlot {
  slotId: string;
  date: string;
  shift: SchedulingShift;
  area: string;
  code: string;
  requiredCount: number;
  assignedCount: number;
  missingCount: number;
  reasons: string[];
}

export interface SchedulingDraftViolation {
  type:
    | "duplicate_employee_shift"
    | "unavailable_employee_assigned"
    | "ineligible_code_assigned"
    | "excluded_employee_assigned"
    | "max_consecutive_on"
    | "insufficient_rest_after_night"
    | "missing_coverage"
    | "invalid_employee_id";
  message: string;
  employeeId?: string;
  slotId?: string;
}

export interface SchedulingDraftGenerationResult {
  assignments: SchedulingDraftAssignment[];
  unfilledSlots: SchedulingUnfilledSlot[];
  warnings: string[];
  violations: SchedulingDraftViolation[];
  fairnessSummary: {
    assignedEmployees: number;
    maxAssignments: number;
    minAssignments: number;
  };
  targetHourSummary: Record<string, number>;
  coverageSummary: {
    totalDemandSlots: number;
    totalRequiredCount: number;
    totalAssignments: number;
    unfilledSlotCount: number;
  };
}
