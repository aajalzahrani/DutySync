import type { PlanningPeriod } from "./planningPeriod";
import type { SchedulingRuleShiftName } from "./schedulingRules";

export type CoverageTargetStatus =
  | "placeholder"
  | "draft"
  | "owner_review"
  | "approved_for_manual_planning";

export interface CoverageTargetCell {
  dateIso: string;
  shiftName: Extract<SchedulingRuleShiftName, "Day" | "Night" | "Admin">;
  requiredStaff: number;
  optionalStaff: number;
  status: CoverageTargetStatus;
  ownerReviewed: boolean;
  notes?: string;
}

export interface CoverageTargetPlan {
  id: string;
  planningPeriodId: string;
  label: string;
  localOnly: true;
  allowUnassignedCoverage: false;
  cells: CoverageTargetCell[];
  notes: string[];
}

export function createCoverageTargetPlan(input: {
  id: string;
  label: string;
  planningPeriod: PlanningPeriod;
  cells: CoverageTargetCell[];
  notes?: string[];
}): CoverageTargetPlan {
  return {
    id: input.id,
    planningPeriodId: input.planningPeriod.id,
    label: input.label,
    localOnly: true,
    allowUnassignedCoverage: false,
    cells: input.cells,
    notes: input.notes || [
      "Local-only coverage target plan.",
      "No assignments are created.",
      "Targets require owner approval before planning.",
    ],
  };
}
