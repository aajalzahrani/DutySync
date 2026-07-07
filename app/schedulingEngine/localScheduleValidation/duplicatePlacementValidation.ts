import { createManualPlacementSandboxPreview } from "../manualPlacementSandbox";
import type { LocalScheduleValidationIssue } from "./localScheduleValidationTypes";

export function buildDuplicatePlacementValidationIssues(): readonly LocalScheduleValidationIssue[] {
  const sandbox = createManualPlacementSandboxPreview();
  const grouped = new Map<string, number>();

  sandbox.placements.forEach((placement) => {
    const key = `${placement.dateIso}:${placement.employeeId}`;
    grouped.set(key, (grouped.get(key) ?? 0) + 1);
  });

  return Array.from(grouped.entries())
    .filter(([, count]) => count > 1)
    .map(([key, count]): LocalScheduleValidationIssue => {
      const [dateIso, employeeId] = key.split(":");
      return {
        id: `duplicate-placement-${dateIso}-${employeeId}`,
        code: "duplicate_same_day",
        severity: "blocked",
        title: "Duplicate same-day placement",
        message: `Preview employee ${employeeId} appears ${count} times on ${dateIso}.`,
        dateIso,
        employeeId,
      };
    });
}
