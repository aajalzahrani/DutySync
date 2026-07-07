import { buildLocalCandidateExplanationPreview } from "./candidateExplanationModel";
import { buildPlanningDecisionAudit } from "./planningDecisionAudit";
import {
  evaluatePlanningDecisionGuardrails,
  formatPlanningDecisionGuardrails,
} from "./planningDecisionGuardrails";
import { buildLocalPlanningSelectionSnapshot } from "./planningSelectionModel";

export interface PlanningDecisionPreviewModel {
  title: string;
  subtitle: string;
  localOnly: true;
  selectedEmployeeId: string;
  selectedShiftName: string;
  selectedDateIso: string;
  selectedScore: number;
  explanationResult: string;
  explanationLines: readonly string[];
  canCreateAssignment: false;
  canPersistToFirebase: false;
  canPublishSchedule: false;
  canRunAutoScheduler: false;
  blockerCount: number;
  warningCount: number;
  guardrailSummary: string;
  safetyLines: readonly string[];
}

export function buildPlanningDecisionPreviewModel(): PlanningDecisionPreviewModel {
  const selection = buildLocalPlanningSelectionSnapshot();
  const explanation = buildLocalCandidateExplanationPreview();
  const guardrails = evaluatePlanningDecisionGuardrails();
  const audit = buildPlanningDecisionAudit();

  return {
    title: "Planning Decision Guardrails",
    subtitle: "Explains candidate signals while blocking assignments, Firebase, publishing, and auto-scheduling.",
    localOnly: true,
    selectedEmployeeId: selection.selectedEmployeeId,
    selectedShiftName: selection.selectedShiftName,
    selectedDateIso: selection.selectedDateIso,
    selectedScore: selection.selectedEvaluationScore,
    explanationResult: explanation.result,
    explanationLines: explanation.lines.map((line) => `${line.tone}: ${line.message}`),
    canCreateAssignment: false,
    canPersistToFirebase: false,
    canPublishSchedule: false,
    canRunAutoScheduler: false,
    blockerCount: audit.blockerCount,
    warningCount: audit.warningCount,
    guardrailSummary: formatPlanningDecisionGuardrails(guardrails),
    safetyLines: [
      "Candidate explanations are informational only.",
      "No assignment draft is created.",
      "No workspace slot is mutated.",
      "No Firebase persistence is available.",
      "No schedule publish action exists.",
      "No auto-scheduler is available.",
    ],
  };
}
