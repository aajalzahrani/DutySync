import { buildLocalCandidateExplanationPreview } from "./candidateExplanationModel";
import { buildLocalPlanningSelectionSnapshot } from "./planningSelectionModel";

export type PlanningDecisionGuardrailCode =
  | "feature_not_ready"
  | "assignment_disabled"
  | "firebase_disabled"
  | "coverage_targets_missing"
  | "owner_review_required"
  | "no_publish_path";

export interface PlanningDecisionGuardrail {
  code: PlanningDecisionGuardrailCode;
  severity: "blocker" | "warning";
  message: string;
}

export interface PlanningDecisionGuardrailResult {
  localOnly: true;
  canCreateAssignment: false;
  canPersistToFirebase: false;
  canPublishSchedule: false;
  canRunAutoScheduler: false;
  selectedEmployeeId: string;
  selectedShiftName: string;
  guardrails: PlanningDecisionGuardrail[];
}

export function evaluatePlanningDecisionGuardrails(): PlanningDecisionGuardrailResult {
  const selection = buildLocalPlanningSelectionSnapshot();
  const explanation = buildLocalCandidateExplanationPreview();

  const guardrails: PlanningDecisionGuardrail[] = [
    {
      code: "feature_not_ready",
      severity: "blocker",
      message: "Scheduling Engine is still in local preview foundation phase.",
    },
    {
      code: "assignment_disabled",
      severity: "blocker",
      message: "Manual assignment actions are disabled in this sprint.",
    },
    {
      code: "firebase_disabled",
      severity: "blocker",
      message: "Firebase persistence is disabled.",
    },
    {
      code: "coverage_targets_missing",
      severity: "warning",
      message: "Coverage targets are placeholders and require owner approval.",
    },
    {
      code: "no_publish_path",
      severity: "blocker",
      message: "No schedule publish path exists for the Scheduling Engine.",
    },
  ];

  if (selection.selectedEvaluationNeedsOwnerReview || explanation.result === "review_required") {
    guardrails.push({
      code: "owner_review_required",
      severity: "warning",
      message: "Selected candidate/shift combination requires owner review.",
    });
  }

  return {
    localOnly: true,
    canCreateAssignment: false,
    canPersistToFirebase: false,
    canPublishSchedule: false,
    canRunAutoScheduler: false,
    selectedEmployeeId: selection.selectedEmployeeId,
    selectedShiftName: selection.selectedShiftName,
    guardrails,
  };
}

export function formatPlanningDecisionGuardrails(
  result: PlanningDecisionGuardrailResult = evaluatePlanningDecisionGuardrails(),
): string {
  return [
    `Can create assignment: ${result.canCreateAssignment ? "yes" : "no"}`,
    `Can persist to Firebase: ${result.canPersistToFirebase ? "yes" : "no"}`,
    `Can publish schedule: ${result.canPublishSchedule ? "yes" : "no"}`,
    `Can run auto scheduler: ${result.canRunAutoScheduler ? "yes" : "no"}`,
    `Guardrails: ${result.guardrails.map((item) => item.code).join(", ")}`,
  ].join("\n");
}
