import type {
  SchedulingAvailabilityInput,
  SchedulingDraftAssignment,
  SchedulingDraftViolation,
  SchedulingEmployeeInput,
  SchedulingExceptionInput,
  SchedulingUnfilledSlot,
} from "./schedulingCoreTypes";

function normalizeCode(value: string): string {
  return String(value || "").trim().toUpperCase();
}

export function validateSchedulingDraft(input: {
  assignments: readonly SchedulingDraftAssignment[];
  unfilledSlots: readonly SchedulingUnfilledSlot[];
  employees: readonly SchedulingEmployeeInput[];
  availability: readonly SchedulingAvailabilityInput[];
  exceptions: readonly SchedulingExceptionInput[];
}): SchedulingDraftViolation[] {
  const violations: SchedulingDraftViolation[] = [];
  const employeeById = new Map(input.employees.map((employee) => [employee.employeeId, employee]));
  const seenDateShift = new Set<string>();

  for (const assignment of input.assignments) {
    if (!assignment.employeeId) {
      violations.push({ type: "invalid_employee_id", message: "Assignment has a missing employee ID.", slotId: assignment.assignmentId });
      continue;
    }

    const duplicateKey = `${assignment.employeeId}:${assignment.date}:${assignment.shift}`;
    if (seenDateShift.has(duplicateKey)) {
      violations.push({
        type: "duplicate_employee_shift",
        message: `${assignment.employeeId} is assigned more than once on ${assignment.date} ${assignment.shift}.`,
        employeeId: assignment.employeeId,
        slotId: assignment.assignmentId,
      });
    }
    seenDateShift.add(duplicateKey);

    const employee = employeeById.get(assignment.employeeId);
    if (!employee) {
      violations.push({ type: "invalid_employee_id", message: `${assignment.employeeId} is not in the employee input.`, employeeId: assignment.employeeId });
      continue;
    }
    const code = normalizeCode(assignment.code);
    if (employee.excludedCodes.map(normalizeCode).includes(code)) {
      violations.push({ type: "ineligible_code_assigned", message: `${assignment.employeeId} is excluded from ${code}.`, employeeId: assignment.employeeId });
    }
    if (employee.eligibleCodes.length && !employee.eligibleCodes.map(normalizeCode).includes(code)) {
      violations.push({ type: "ineligible_code_assigned", message: `${assignment.employeeId} is not eligible for ${code}.`, employeeId: assignment.employeeId });
    }
    if (input.availability.some((item) =>
      item.employeeId === assignment.employeeId &&
      item.date === assignment.date &&
      (item.shift === "FullDay" || item.shift === assignment.shift)
    )) {
      violations.push({ type: "unavailable_employee_assigned", message: `${assignment.employeeId} is unavailable on ${assignment.date} ${assignment.shift}.`, employeeId: assignment.employeeId });
    }
    if (input.exceptions.some((item) =>
      item.restrictionType === "block" &&
      (!item.employeeId || item.employeeId === assignment.employeeId) &&
      (!item.code || normalizeCode(item.code) === code) &&
      (!item.area || item.area === assignment.area) &&
      (!item.shift || item.shift === "FullDay" || item.shift === assignment.shift) &&
      (!item.startDate || item.startDate <= assignment.date) &&
      (!item.endDate || item.endDate >= assignment.date)
    )) {
      violations.push({ type: "excluded_employee_assigned", message: `${assignment.employeeId} is blocked by an exception.`, employeeId: assignment.employeeId });
    }
  }

  for (const slot of input.unfilledSlots) {
    violations.push({
      type: "missing_coverage",
      message: `${slot.date} ${slot.shift} ${slot.area} ${slot.code} is missing ${slot.missingCount}.`,
      slotId: slot.slotId,
    });
  }

  return violations;
}
