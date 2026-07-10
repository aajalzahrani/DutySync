import type {
  SchedulingAvailabilityInput,
  SchedulingCapacityReport,
  SchedulingCapacitySlotReport,
  SchedulingDemandInput,
  SchedulingEmployeeInput,
  SchedulingExceptionInput,
  SchedulingShift,
} from "./schedulingCoreTypes";

function normalizeCode(value: string): string {
  return String(value || "").trim().toUpperCase();
}

function employeeCanWorkCode(employee: SchedulingEmployeeInput, code: string): boolean {
  const target = normalizeCode(code);
  if (!employee.isActive) return false;
  if (!employee.employeeId) return false;
  if (employee.assignedTeam === "UNASSIGNED") return false;
  if (employee.excludedCodes.map(normalizeCode).includes(target)) return false;
  if (employee.eligibleCodes.length === 0) return true;
  return employee.eligibleCodes.map(normalizeCode).includes(target);
}

function dateInRange(date: string, start?: string | null, end?: string | null): boolean {
  if (start && date < start) return false;
  if (end && date > end) return false;
  return true;
}

function shiftMatches(target: SchedulingShift, value?: SchedulingShift | "FullDay" | null): boolean {
  return !value || value === "FullDay" || value === target;
}

function isUnavailable(
  employee: SchedulingEmployeeInput,
  demand: SchedulingDemandInput,
  availability: readonly SchedulingAvailabilityInput[],
): boolean {
  return availability.some(
    (item) =>
      item.employeeId === employee.employeeId &&
      item.date === demand.date &&
      shiftMatches(demand.shift, item.shift),
  );
}

function isExcluded(
  employee: SchedulingEmployeeInput,
  demand: SchedulingDemandInput,
  exceptions: readonly SchedulingExceptionInput[],
): boolean {
  return exceptions.some((item) => {
    if (item.restrictionType !== "block") return false;
    if (!dateInRange(demand.date, item.startDate, item.endDate)) return false;
    if (!shiftMatches(demand.shift, item.shift)) return false;
    if (item.employeeId && item.employeeId !== employee.employeeId) return false;
    if (item.code && normalizeCode(item.code) !== normalizeCode(demand.code)) return false;
    if (item.area && item.area !== demand.area) return false;
    return true;
  });
}

function slotId(demand: SchedulingDemandInput): string {
  return `${demand.date}:${demand.shift}:${demand.area}:${normalizeCode(demand.code)}`;
}

export function buildSchedulingCapacityReport(input: {
  employees: readonly SchedulingEmployeeInput[];
  demand: readonly SchedulingDemandInput[];
  availability: readonly SchedulingAvailabilityInput[];
  exceptions: readonly SchedulingExceptionInput[];
}): SchedulingCapacityReport {
  const profileIssues = input.employees.flatMap((employee) =>
    employee.warnings.map((warning) => `${employee.employeeId} ${employee.employeeName}: ${warning}`),
  );

  const slots: SchedulingCapacitySlotReport[] = input.demand.map((demand) => {
    const reasons: string[] = [];
    const eligibleEmployees = input.employees.filter((employee) => employeeCanWorkCode(employee, demand.code));
    const unavailableEmployees = eligibleEmployees.filter((employee) => isUnavailable(employee, demand, input.availability));
    const excludedByExceptionEmployees = eligibleEmployees.filter((employee) => isExcluded(employee, demand, input.exceptions));
    const blockedIds = new Set([
      ...unavailableEmployees.map((employee) => employee.employeeId),
      ...excludedByExceptionEmployees.map((employee) => employee.employeeId),
    ]);
    const availableEmployees = eligibleEmployees.filter((employee) => !blockedIds.has(employee.employeeId));

    if (!demand.date || !demand.code || !demand.area || demand.requiredCount <= 0) {
      reasons.push("Coverage need is missing date, area, code, or required count.");
    }
    if (eligibleEmployees.length === 0) reasons.push("No eligible employees for this code.");
    if (availableEmployees.length < demand.requiredCount) {
      reasons.push(`${availableEmployees.length}/${demand.requiredCount} employees available.`);
    }

    const shortageCount = Math.max(0, demand.requiredCount - availableEmployees.length);
    const surplusCount = Math.max(0, availableEmployees.length - demand.requiredCount);
    const status =
      !demand.date || !demand.code || !demand.area || demand.requiredCount <= 0
        ? "MISSING_DATA"
        : availableEmployees.length === 0
          ? "BLOCKED"
          : shortageCount > 0
            ? "SHORT"
            : surplusCount > 0
              ? "SURPLUS"
              : "OK";

    return {
      slotId: slotId(demand),
      ...demand,
      code: normalizeCode(demand.code),
      eligibleEmployees,
      unavailableEmployees,
      excludedByExceptionEmployees,
      availableEmployees,
      availableCount: availableEmployees.length,
      shortageCount,
      surplusCount,
      status,
      reasons,
    };
  });

  return {
    slots,
    totalRequiredCount: input.demand.reduce((sum, item) => sum + item.requiredCount, 0),
    totalAvailableCandidates: slots.reduce((sum, item) => sum + item.availableCount, 0),
    okSlots: slots.filter((item) => item.status === "OK").length,
    shortSlots: slots.filter((item) => item.status === "SHORT").length,
    surplusSlots: slots.filter((item) => item.status === "SURPLUS").length,
    blockedSlots: slots.filter((item) => item.status === "BLOCKED").length,
    missingDataSlots: slots.filter((item) => item.status === "MISSING_DATA").length,
    totalShortageCount: slots.reduce((sum, item) => sum + item.shortageCount, 0),
    profileIssues,
  };
}
