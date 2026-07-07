import { buildLocalCandidateExplanationPreview } from "./candidateExplanationModel";
import { buildPlanningDecisionAudit } from "./planningDecisionAudit";
import {
  evaluatePlanningDecisionGuardrails,
  formatPlanningDecisionGuardrails,
} from "./planningDecisionGuardrails";
import { buildPlanningDecisionPreviewModel } from "./planningDecisionPreviewModel";
import { buildLocalPlanningSelectionSnapshot } from "./planningSelectionModel";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Planning decision guardrails smoke test failed: ${message}`);
  }
}

export function runPlanningDecisionGuardrailsSmokeTest(): void {
  const selection = buildLocalPlanningSelectionSnapshot();
  assert(selection.localOnly, "Selection snapshot should be local-only.");
  assert(!!selection.selectedEmployeeId, "Selection snapshot should include an employee ID.");
  assert(selection.signalCount > 0, "Selection snapshot should include constraint signals.");

  const explanation = buildLocalCandidateExplanationPreview();
  assert(!!explanation.employeeId, "Explanation should include employee ID.");
  assert(explanation.lines.length > 0, "Explanation should include lines.");

  const guardrails = evaluatePlanningDecisionGuardrails();
  assert(guardrails.localOnly, "Guardrails should be local-only.");
  assert(!guardrails.canCreateAssignment, "Guardrails must block assignment creation.");
  assert(!guardrails.canPersistToFirebase, "Guardrails must block Firebase persistence.");
  assert(!guardrails.canPublishSchedule, "Guardrails must block schedule publishing.");
  assert(!guardrails.canRunAutoScheduler, "Guardrails must block auto scheduling.");
  assert(guardrails.guardrails.some((item) => item.code === "assignment_disabled"), "Assignment disabled guardrail should exist.");

  const text = formatPlanningDecisionGuardrails(guardrails);
  assert(text.includes("Can create assignment: no"), "Formatted guardrails should block assignments.");

  const audit = buildPlanningDecisionAudit();
  assert(audit.safeForPreview, "Audit should confirm safe preview.");
  assert(!audit.createsAssignment, "Audit should confirm no assignments.");
  assert(!audit.writesFirebase, "Audit should confirm no Firebase writes.");

  const preview = buildPlanningDecisionPreviewModel();
  assert(preview.localOnly, "Preview should be local-only.");
  assert(!preview.canCreateAssignment, "Preview should block assignment creation.");
  assert(preview.safetyLines.some((line) => line.includes("No assignment")), "Preview safety lines should mention no assignment.");
}
