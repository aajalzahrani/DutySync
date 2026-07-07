import { buildManualPlanningSandboxReadiness } from "./manualPlanningSandboxReadiness";

export interface ManualPlanningSandboxPreviewModel {
  title: string;
  subtitle: string;
  readyForManualSandbox: boolean;
  readyForAutoScheduling: false;
  readyForFirebase: false;
  planningDays: number;
  demandCells: number;
  coverageTargetsEntered: boolean;
  eligibilityTotal: number;
  eligibilityNeedsOwnerReview: number;
  safetyLines: readonly string[];
  warnings: readonly string[];
  blockers: readonly string[];
}

export function buildManualPlanningSandboxPreviewModel(): ManualPlanningSandboxPreviewModel {
  const readiness = buildManualPlanningSandboxReadiness();

  return {
    title: "Manual Planning Sandbox",
    subtitle: "Local-only structure for future manual schedule planning.",
    readyForManualSandbox: readiness.readyForManualSandbox,
    readyForAutoScheduling: false,
    readyForFirebase: false,
    planningDays: readiness.planningDays,
    demandCells: readiness.demandCells,
    coverageTargetsEntered: readiness.coverageTargetsEntered,
    eligibilityTotal: readiness.eligibilityTotal,
    eligibilityNeedsOwnerReview: readiness.eligibilityNeedsOwnerReview,
    safetyLines: [
      "No employee is assigned to any shift.",
      "No automatic schedule generation is active.",
      "No Firebase read or write is active.",
      "Coverage targets are placeholders until owner approval.",
      "Roster, sync, and publish flows are untouched.",
    ],
    warnings: readiness.warnings,
    blockers: readiness.blockers,
  };
}

export function formatManualPlanningSandboxPreviewModel(
  model: ManualPlanningSandboxPreviewModel = buildManualPlanningSandboxPreviewModel(),
): string {
  return [
    `${model.title}`,
    `Ready for manual sandbox: ${model.readyForManualSandbox ? "yes" : "no"}`,
    `Ready for auto scheduling: ${model.readyForAutoScheduling ? "yes" : "no"}`,
    `Ready for Firebase: ${model.readyForFirebase ? "yes" : "no"}`,
    `Planning days: ${model.planningDays}`,
    `Demand cells: ${model.demandCells}`,
    `Coverage targets entered: ${model.coverageTargetsEntered ? "yes" : "no"}`,
    `Eligibility checks: ${model.eligibilityTotal}`,
    `Needs owner review: ${model.eligibilityNeedsOwnerReview}`,
  ].join("\n");
}
