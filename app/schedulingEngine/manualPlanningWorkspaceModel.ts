import { createPlaceholderCoverageTargetPlan } from "./coverageTargetDefaults";
import type { CoverageTargetCell } from "./coverageTargetModel";
import { buildPlanningPeriod } from "./planningPeriod";
import type { SchedulingRuleShiftName } from "./schedulingRules";

export type ManualPlanningSlotStatus =
  | "not_ready"
  | "empty"
  | "blocked";

export interface ManualPlanningWorkspaceSlot {
  slotId: string;
  dateIso: string;
  shiftName: Extract<SchedulingRuleShiftName, "Day" | "Night" | "Admin">;
  requiredStaff: number;
  filledStaff: 0;
  remainingGap: number;
  status: ManualPlanningSlotStatus;
  locked: false;
  assignedEmployeeIds: readonly [];
  notes: string[];
}

export interface ManualPlanningWorkspace {
  id: string;
  label: string;
  localOnly: true;
  assignmentsAllowed: false;
  autoSchedulingAllowed: false;
  firebaseAllowed: false;
  slots: ManualPlanningWorkspaceSlot[];
  notes: string[];
}

function buildSlotFromCoverageTarget(cell: CoverageTargetCell): ManualPlanningWorkspaceSlot {
  const targetMissing = cell.requiredStaff <= 0;

  return {
    slotId: `${cell.dateIso}:${cell.shiftName}`,
    dateIso: cell.dateIso,
    shiftName: cell.shiftName,
    requiredStaff: cell.requiredStaff,
    filledStaff: 0,
    remainingGap: cell.requiredStaff,
    status: targetMissing ? "not_ready" : "empty",
    locked: false,
    assignedEmployeeIds: [],
    notes: targetMissing
      ? ["Coverage target missing. Owner must enter required staff before planning."]
      : ["Slot is empty. Manual assignment is not enabled in this sprint."],
  };
}

export function buildManualPlanningWorkspace(): ManualPlanningWorkspace {
  const period = buildPlanningPeriod({
    id: "local-manual-workspace-period",
    label: "Local Manual Workspace Period",
    startDateIso: "2026-01-01",
    endDateIso: "2026-01-07",
    ramadanSensitiveDates: ["2026-01-02", "2026-01-03"],
  });

  const coveragePlan = createPlaceholderCoverageTargetPlan(period);

  return {
    id: "local-manual-planning-workspace",
    label: "Local Manual Planning Workspace",
    localOnly: true,
    assignmentsAllowed: false,
    autoSchedulingAllowed: false,
    firebaseAllowed: false,
    slots: coveragePlan.cells.map(buildSlotFromCoverageTarget),
    notes: [
      "Workspace shell only.",
      "No employees are assigned.",
      "No schedule is generated.",
      "No Firebase integration is active.",
    ],
  };
}

export function summarizeManualPlanningWorkspace(workspace: ManualPlanningWorkspace): {
  totalSlots: number;
  notReadySlots: number;
  emptySlots: number;
  blockedSlots: number;
  totalRequiredStaff: number;
  totalFilledStaff: 0;
  totalRemainingGap: number;
} {
  const totalRequiredStaff = workspace.slots.reduce((sum, slot) => sum + slot.requiredStaff, 0);

  return {
    totalSlots: workspace.slots.length,
    notReadySlots: workspace.slots.filter((slot) => slot.status === "not_ready").length,
    emptySlots: workspace.slots.filter((slot) => slot.status === "empty").length,
    blockedSlots: workspace.slots.filter((slot) => slot.status === "blocked").length,
    totalRequiredStaff,
    totalFilledStaff: 0,
    totalRemainingGap: totalRequiredStaff,
  };
}
