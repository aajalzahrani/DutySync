import { evaluatePlanningDecisionGuardrails } from "./planningDecisionGuardrails";

export interface PlanningDecisionAudit {
  localOnly: true;
  createsAssignment: false;
  mutatesWorkspace: false;
  writesFirebase: false;
  publishesSchedule: false;
  runsAutoScheduler: false;
  safeForPreview: boolean;
  blockerCount: number;
  warningCount: number;
}

export function buildPlanningDecisionAudit(): PlanningDecisionAudit {
  const guardrails = evaluatePlanningDecisionGuardrails();
  const blockerCount = guardrails.guardrails.filter((item) => item.severity === "blocker").length;
  const warningCount = guardrails.guardrails.filter((item) => item.severity === "warning").length;

  return {
    localOnly: true,
    createsAssignment: false,
    mutatesWorkspace: false,
    writesFirebase: false,
    publishesSchedule: false,
    runsAutoScheduler: false,
    safeForPreview:
      !guardrails.canCreateAssignment &&
      !guardrails.canPersistToFirebase &&
      !guardrails.canPublishSchedule &&
      !guardrails.canRunAutoScheduler,
    blockerCount,
    warningCount,
  };
}
