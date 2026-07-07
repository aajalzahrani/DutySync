import {
  buildOwnerApprovalGateChecklist,
  summarizeOwnerApprovalGateChecklist,
} from "./ownerApprovalGate";
import { buildPlanningGovernanceAudit } from "./planningGovernanceAudit";
import { buildPlanningGovernancePreviewModel } from "./planningGovernancePreviewModel";
import { evaluatePlanningGoNoGoGate } from "./planningGoNoGoGate";
import { buildPlanningQualityScorecard } from "./planningQualityScorecard";
import {
  buildPlanningRiskRegister,
  summarizePlanningRiskRegister,
} from "./planningRiskRegister";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Planning governance smoke test failed: ${message}`);
  }
}

export function runPlanningGovernanceSmokeTest(): void {
  const checklist = buildOwnerApprovalGateChecklist();
  const approvalSummary = summarizeOwnerApprovalGateChecklist(checklist);

  assert(checklist.localOnly, "Approval checklist should be local-only.");
  assert(!checklist.approvalActionsEnabled, "Approval actions should be disabled.");
  assert(!checklist.firebaseWritesAllowed, "Approval checklist should not allow Firebase writes.");
  assert(approvalSummary.blocked > 0, "Some approval gates should remain blocked.");

  const scorecard = buildPlanningQualityScorecard();
  assert(scorecard.localOnly, "Quality scorecard should be local-only.");
  assert(scorecard.blockers.includes("Coverage targets are missing."), "Quality scorecard should block missing coverage targets.");

  const riskRegister = buildPlanningRiskRegister();
  const riskSummary = summarizePlanningRiskRegister(riskRegister);
  assert(riskRegister.localOnly, "Risk register should be local-only.");
  assert(riskSummary.high >= 1, "Risk register should include high risk for missing coverage targets.");
  assert(riskSummary.unmitigated === 0, "All current risks should be mitigated by guardrails.");

  const gate = evaluatePlanningGoNoGoGate();
  assert(gate.localOnly, "Go/no-go gate should be local-only.");
  assert(gate.decision === "NO_GO", "Decision should remain NO_GO.");
  assert(!gate.canProceedToAssignments, "Assignments should not proceed.");
  assert(!gate.canProceedToFirebase, "Firebase should not proceed.");
  assert(!gate.canProceedToAutoScheduling, "Auto scheduling should not proceed.");
  assert(!gate.canProceedToPublish, "Publishing should not proceed.");

  const audit = buildPlanningGovernanceAudit();
  assert(audit.safeForPreview, "Governance audit should be safe for preview.");
  assert(!audit.createsAssignment, "Governance must not create assignments.");
  assert(!audit.writesFirebase, "Governance must not write Firebase.");

  const preview = buildPlanningGovernancePreviewModel();
  assert(preview.localOnly, "Preview should be local-only.");
  assert(preview.goNoGoDecision === "NO_GO", "Preview should show NO_GO.");
  assert(!preview.canProceedToAssignments, "Preview should block assignments.");
  assert(preview.safetyLines.some((line) => line.includes("Assignments remain blocked")), "Preview should include assignment safety line.");
}
