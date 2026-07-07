import { evaluatePlanningGoNoGoGate } from "./planningGoNoGoGate";

export interface PlanningGovernanceAudit {
  localOnly: true;
  approvalActionsEnabled: false;
  createsAssignment: false;
  writesFirebase: false;
  runsAutoScheduler: false;
  publishesSchedule: false;
  changesRosterSyncPublish: false;
  goNoGoDecision: "NO_GO";
  safeForPreview: boolean;
}

export function buildPlanningGovernanceAudit(): PlanningGovernanceAudit {
  const gate = evaluatePlanningGoNoGoGate();

  return {
    localOnly: true,
    approvalActionsEnabled: false,
    createsAssignment: false,
    writesFirebase: false,
    runsAutoScheduler: false,
    publishesSchedule: false,
    changesRosterSyncPublish: false,
    goNoGoDecision: gate.decision,
    safeForPreview:
      gate.decision === "NO_GO" &&
      !gate.canProceedToAssignments &&
      !gate.canProceedToFirebase &&
      !gate.canProceedToAutoScheduling &&
      !gate.canProceedToPublish,
  };
}
