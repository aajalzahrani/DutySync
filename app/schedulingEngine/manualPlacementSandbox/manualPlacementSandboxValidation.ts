import { createManualPlacementSandboxPreview, type ManualPlacementSandbox } from "./manualPlacementSandboxModel";

export type ManualPlacementValidationSeverity = "info" | "warning" | "blocked";

export interface ManualPlacementValidationIssue {
  id: string;
  severity: ManualPlacementValidationSeverity;
  message: string;
}

export interface ManualPlacementValidationResult {
  localOnly: true;
  validForLocalPreview: boolean;
  validForAssignments: false;
  validForPersistence: false;
  validForPublish: false;
  issues: readonly ManualPlacementValidationIssue[];
}

export function validateManualPlacementSandbox(
  sandbox: ManualPlacementSandbox = createManualPlacementSandboxPreview(),
): ManualPlacementValidationResult {
  const issues: ManualPlacementValidationIssue[] = [];

  sandbox.placements.forEach((placement) => {
    const employee = sandbox.employees.find((item) => item.employeeId === placement.employeeId);

    if (!employee) {
      issues.push({
        id: `missing-employee-${placement.id}`,
        severity: "blocked",
        message: `Preview employee ${placement.employeeId} does not exist in the sandbox.`,
      });
      return;
    }

    if (!employee.eligibleShiftNames.includes(placement.shiftName)) {
      issues.push({
        id: `ineligible-${placement.id}`,
        severity: "warning",
        message: `Preview employee ${placement.employeeId} is not listed as eligible for ${placement.shiftName}.`,
      });
    }
  });

  if (sandbox.placements.length > 0) {
    issues.push({
      id: "preview-only",
      severity: "info",
      message: "Placements are preview-only and cannot create assignments.",
    });
  }

  return {
    localOnly: true,
    validForLocalPreview: !issues.some((issue) => issue.severity === "blocked"),
    validForAssignments: false,
    validForPersistence: false,
    validForPublish: false,
    issues,
  };
}
