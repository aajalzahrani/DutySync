import { buildManualPlanningWorkspaceAudit } from "./manualPlanningWorkspaceAudit";
import {
  buildManualPlanningWorkspace,
  summarizeManualPlanningWorkspace,
} from "./manualPlanningWorkspaceModel";
import { evaluateManualPlanningWorkspaceReadiness } from "./manualPlanningWorkspaceReadiness";

export interface ManualPlanningWorkspacePreviewModel {
  title: string;
  subtitle: string;
  localOnly: true;
  readyForDisplay: boolean;
  readyForManualAssignments: false;
  readyForAutoScheduling: false;
  readyForFirebase: false;
  totalSlots: number;
  notReadySlots: number;
  emptySlots: number;
  blockedSlots: number;
  totalRequiredStaff: number;
  totalFilledStaff: 0;
  totalRemainingGap: number;
  sampleSlots: readonly {
    slotId: string;
    dateIso: string;
    shiftName: string;
    status: string;
    remainingGap: number;
  }[];
  safetyLines: readonly string[];
  warnings: readonly string[];
  blockers: readonly string[];
}

export function buildManualPlanningWorkspacePreviewModel(): ManualPlanningWorkspacePreviewModel {
  const workspace = buildManualPlanningWorkspace();
  const summary = summarizeManualPlanningWorkspace(workspace);
  const readiness = evaluateManualPlanningWorkspaceReadiness(workspace);
  const audit = buildManualPlanningWorkspaceAudit();

  return {
    title: "Manual Planning Workspace Shell",
    subtitle: "Empty local-only planning board. No assignments are created.",
    localOnly: true,
    readyForDisplay: readiness.readyForDisplay && audit.safeForLockedPreview,
    readyForManualAssignments: false,
    readyForAutoScheduling: false,
    readyForFirebase: false,
    totalSlots: summary.totalSlots,
    notReadySlots: summary.notReadySlots,
    emptySlots: summary.emptySlots,
    blockedSlots: summary.blockedSlots,
    totalRequiredStaff: summary.totalRequiredStaff,
    totalFilledStaff: summary.totalFilledStaff,
    totalRemainingGap: summary.totalRemainingGap,
    sampleSlots: workspace.slots.slice(0, 5).map((slot) => ({
      slotId: slot.slotId,
      dateIso: slot.dateIso,
      shiftName: slot.shiftName,
      status: slot.status,
      remainingGap: slot.remainingGap,
    })),
    safetyLines: [
      "The workspace is a shell only.",
      "No assignedEmployeeIds are populated.",
      "Manual assignment actions are disabled.",
      "Auto scheduling is disabled.",
      "Firebase reads and writes are disabled.",
      "Roster, sync, and publish flows are untouched.",
    ],
    warnings: readiness.warnings,
    blockers: readiness.blockers,
  };
}
