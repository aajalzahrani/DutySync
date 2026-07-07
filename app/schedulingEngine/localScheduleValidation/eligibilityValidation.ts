import { createManualPlacementSandboxPreview } from "../manualPlacementSandbox";
import type { LocalScheduleValidationIssue } from "./localScheduleValidationTypes";

export function buildEligibilityValidationIssues(): readonly LocalScheduleValidationIssue[] {
  const sandbox = createManualPlacementSandboxPreview();

  return sandbox.placements.flatMap((placement): LocalScheduleValidationIssue[] => {
    const employee = sandbox.employees.find((item) => item.employeeId === placement.employeeId);

    if (!employee) {
      return [
        {
          id: `missing-preview-employee-${placement.id}`,
          code: "shift_ineligible",
          severity: "blocked",
          title: "Missing preview employee",
          message: `Preview employee ${placement.employeeId} was not found in local sandbox.`,
          dateIso: placement.dateIso,
          employeeId: placement.employeeId,
          shiftName: placement.shiftName,
        },
      ];
    }

    if (!employee.eligibleShiftNames.includes(placement.shiftName)) {
      return [
        {
          id: `shift-ineligible-${placement.id}`,
          code: "shift_ineligible",
          severity: "warning",
          title: "Shift eligibility warning",
          message: `Preview employee ${placement.employeeId} is not marked eligible for ${placement.shiftName}.`,
          dateIso: placement.dateIso,
          employeeId: placement.employeeId,
          shiftName: placement.shiftName,
        },
      ];
    }

    return [];
  });
}
