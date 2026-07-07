import {
  buildOwnerApprovalGateChecklist,
  summarizeOwnerApprovalGateChecklist,
} from "./ownerApprovalGate";
import { buildPlanningGovernanceAudit } from "./planningGovernanceAudit";
import { evaluatePlanningGoNoGoGate } from "./planningGoNoGoGate";
import { buildPlanningQualityScorecard } from "./planningQualityScorecard";
import {
  buildPlanningRiskRegister,
  summarizePlanningRiskRegister,
} from "./planningRiskRegister";

export interface PlanningGovernancePreviewModel {
  title: string;
  subtitle: string;
  localOnly: true;
  goNoGoDecision: "NO_GO";
  qualityScore: number;
  qualityGrade: string;
  approvalTotal: number;
  approvalBlocked: number;
  approvalReadyForReview: number;
  riskTotal: number;
  highRisks: number;
  unmitigatedRisks: number;
  canProceedToAssignments: false;
  canProceedToFirebase: false;
  canProceedToAutoScheduling: false;
  canProceedToPublish: false;
  approvalLines: readonly string[];
  riskLines: readonly string[];
  goNoGoReasons: readonly string[];
  safetyLines: readonly string[];
}

export function buildPlanningGovernancePreviewModel(): PlanningGovernancePreviewModel {
  const checklist = buildOwnerApprovalGateChecklist();
  const approvalSummary = summarizeOwnerApprovalGateChecklist(checklist);
  const scorecard = buildPlanningQualityScorecard();
  const riskRegister = buildPlanningRiskRegister();
  const riskSummary = summarizePlanningRiskRegister(riskRegister);
  const gate = evaluatePlanningGoNoGoGate();
  const audit = buildPlanningGovernanceAudit();

  return {
    title: "Planning Governance + Owner Gates",
    subtitle: "Owner approval, risk, and go/no-go layer. It intentionally blocks planning actions.",
    localOnly: true,
    goNoGoDecision: audit.goNoGoDecision,
    qualityScore: scorecard.score,
    qualityGrade: scorecard.grade,
    approvalTotal: approvalSummary.total,
    approvalBlocked: approvalSummary.blocked,
    approvalReadyForReview: approvalSummary.readyForOwnerReview,
    riskTotal: riskSummary.total,
    highRisks: riskSummary.high,
    unmitigatedRisks: riskSummary.unmitigated,
    canProceedToAssignments: false,
    canProceedToFirebase: false,
    canProceedToAutoScheduling: false,
    canProceedToPublish: false,
    approvalLines: checklist.items.map((item) => `${item.label}: ${item.status}`),
    riskLines: riskRegister.risks.map((risk) => `${risk.severity}: ${risk.title}`),
    goNoGoReasons: gate.reasons,
    safetyLines: [
      "Owner approval actions are disabled.",
      "Go/no-go decision is NO_GO.",
      "Assignments remain blocked.",
      "Firebase remains blocked.",
      "Auto scheduling remains blocked.",
      "Publishing remains blocked.",
      "Roster, sync, and publish flows are untouched.",
    ],
  };
}
