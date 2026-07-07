import type { PlanningPeriod } from "./planningPeriod";
import type { CoverageTargetCell, CoverageTargetPlan } from "./coverageTargetModel";
import { createCoverageTargetPlan } from "./coverageTargetModel";

export function createPlaceholderCoverageTargetCells(period: PlanningPeriod): CoverageTargetCell[] {
  return period.days.flatMap((day) => [
    {
      dateIso: day.dateIso,
      shiftName: "Day",
      requiredStaff: 0,
      optionalStaff: 0,
      status: "placeholder",
      ownerReviewed: false,
      notes: "Owner must enter day coverage target.",
    },
    {
      dateIso: day.dateIso,
      shiftName: "Night",
      requiredStaff: 0,
      optionalStaff: 0,
      status: "placeholder",
      ownerReviewed: false,
      notes: "Owner must enter night coverage target.",
    },
    {
      dateIso: day.dateIso,
      shiftName: "Admin",
      requiredStaff: 0,
      optionalStaff: 0,
      status: "placeholder",
      ownerReviewed: false,
      notes: "Owner must enter admin target only if needed.",
    },
  ]);
}

export function createPlaceholderCoverageTargetPlan(period: PlanningPeriod): CoverageTargetPlan {
  return createCoverageTargetPlan({
    id: `${period.id}-coverage-targets`,
    label: `${period.label} Coverage Targets`,
    planningPeriod: period,
    cells: createPlaceholderCoverageTargetCells(period),
    notes: [
      "Placeholder coverage targets only.",
      "All targets are zero until owner enters approved staffing needs.",
      "Coverage targets are not connected to Firebase.",
    ],
  });
}
