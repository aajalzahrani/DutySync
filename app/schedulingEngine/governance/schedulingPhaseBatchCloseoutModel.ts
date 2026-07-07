import { buildSchedulingPhaseCatalog } from "./schedulingPhaseCatalog";
import { buildSchedulingPhaseConsolidationPlan } from "./schedulingPhaseConsolidationPlan";
import { buildSchedulingPhaseReviewGate } from "./schedulingPhaseReviewGate";
import { buildSchedulingPhaseSafetyMatrix } from "./schedulingPhaseSafetyMatrix";

export interface SchedulingPhaseBatchCloseoutModel {
  title: string;
  subtitle: string;
  localOnly: true;
  cleanupOnly: true;
  reviewRequiredNow: true;
  readyForCodexReview: boolean;
  canProceedWithoutCodexReview: false;
  canProceedToRealPersistence: false;
  canProceedToAssignments: false;
  canProceedToPublishExecution: false;
  canProceedToAutoSchedulerExecution: false;
  phaseCount: number;
  safetyRowCount: number;
  consolidationItemCount: number;
  catalogLines: readonly string[];
  safetyLines: readonly string[];
  gateLines: readonly string[];
  consolidationLines: readonly string[];
  stopLines: readonly string[];
}

export function buildSchedulingPhaseBatchCloseoutModel(): SchedulingPhaseBatchCloseoutModel {
  const catalog = buildSchedulingPhaseCatalog();
  const matrix = buildSchedulingPhaseSafetyMatrix();
  const gate = buildSchedulingPhaseReviewGate();
  const consolidation = buildSchedulingPhaseConsolidationPlan();

  return {
    title: "Phase Governance Closeout",
    subtitle: "Phase 43-60 closeout, safety matrix, review gate, and cleanup plan. No behavior change.",
    localOnly: true,
    cleanupOnly: true,
    reviewRequiredNow: true,
    readyForCodexReview:
      catalog.reviewRequiredNow &&
      matrix.allSafetyRowsPass &&
      !gate.canProceedWithoutCodexReview,
    canProceedWithoutCodexReview: false,
    canProceedToRealPersistence: false,
    canProceedToAssignments: false,
    canProceedToPublishExecution: false,
    canProceedToAutoSchedulerExecution: false,
    phaseCount: catalog.items.length,
    safetyRowCount: matrix.rows.length,
    consolidationItemCount: consolidation.items.length,
    catalogLines: catalog.items.map((item) => `${item.phaseRange}: ${item.title} / ${item.status}`),
    safetyLines: matrix.safetyLines,
    gateLines: gate.gateLines,
    consolidationLines: consolidation.items.map((item) => `${item.title}: cleanup only`),
    stopLines: [
      "Stop after this phase and run Codex review.",
      "Do not add real Firebase writes.",
      "Do not add assignments.",
      "Do not add workspace mutation.",
      "Do not add publish execution.",
      "Do not add auto-scheduler execution.",
      "Next work should be cleanup/consolidation only unless separately approved.",
    ],
  };
}
