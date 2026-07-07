import { summarizeOwnerApprovalGateChecklist } from "./ownerApprovalGate";
import { buildPlanningQualityScorecard } from "./planningQualityScorecard";
import { summarizePlanningRiskRegister } from "./planningRiskRegister";

export interface PlanningGoNoGoGate {
  localOnly: true;
  decision: "NO_GO";
  canProceedToAssignments: false;
  canProceedToFirebase: false;
  canProceedToAutoScheduling: false;
  canProceedToPublish: false;
  reasons: string[];
}

export function evaluatePlanningGoNoGoGate(): PlanningGoNoGoGate {
  const approvals = summarizeOwnerApprovalGateChecklist();
  const quality = buildPlanningQualityScorecard();
  const risks = summarizePlanningRiskRegister();

  const reasons: string[] = [
    "Assignments are not enabled in this phase.",
    "Firebase persistence is not enabled in this phase.",
    "Auto scheduling is not enabled in this phase.",
    "Publishing is not enabled in this phase.",
  ];

  if (approvals.blocked > 0) {
    reasons.push("Some owner approval gates are blocked.");
  }

  if (quality.blockers.length > 0) {
    reasons.push(...quality.blockers);
  }

  if (risks.unmitigated > 0) {
    reasons.push("Some planning risks are unmitigated.");
  }

  return {
    localOnly: true,
    decision: "NO_GO",
    canProceedToAssignments: false,
    canProceedToFirebase: false,
    canProceedToAutoScheduling: false,
    canProceedToPublish: false,
    reasons,
  };
}
