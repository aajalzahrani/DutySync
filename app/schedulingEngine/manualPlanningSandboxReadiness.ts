import { buildLocalSchedulingPreferencePreviewData } from "./schedulingPreferenceLocalPreviewData";
import { buildPlanningPeriod } from "./planningPeriod";
import { buildEmptyShiftDemandModel, summarizeShiftDemand } from "./shiftDemandModel";
import {
  evaluateManualPlanningEligibility,
  summarizeManualPlanningEligibility,
} from "./manualPlanningEligibility";

export interface ManualPlanningSandboxReadiness {
  localOnly: true;
  readyForManualSandbox: boolean;
  readyForAutoScheduling: false;
  readyForFirebase: false;
  planningDays: number;
  demandCells: number;
  coverageTargetsEntered: boolean;
  eligibilityTotal: number;
  eligibilityNeedsOwnerReview: number;
  blockers: string[];
  warnings: string[];
}

export function buildManualPlanningSandboxReadiness(): ManualPlanningSandboxReadiness {
  const planningPeriod = buildPlanningPeriod({
    id: "local-preview-period",
    label: "Local Preview Period",
    startDateIso: "2026-01-01",
    endDateIso: "2026-01-14",
    ramadanSensitiveDates: ["2026-01-02", "2026-01-03"],
  });

  const demand = buildEmptyShiftDemandModel(planningPeriod);
  const demandSummary = summarizeShiftDemand(demand);
  const preferences = buildLocalSchedulingPreferencePreviewData();

  const firstDemandCells = demand.cells.slice(0, 6);
  const eligibilityResults = preferences.flatMap((preference) =>
    firstDemandCells.map((cell) =>
      evaluateManualPlanningEligibility({
        preferences: preference,
        demandCell: cell,
      }),
    ),
  );
  const eligibilitySummary = summarizeManualPlanningEligibility(eligibilityResults);

  const blockers: string[] = [];
  const warnings: string[] = [];

  if (!planningPeriod.localOnly || !demand.localOnly) {
    blockers.push("Planning sandbox must remain local-only.");
  }

  if (!demandSummary.coverageTargetsEntered) {
    warnings.push("Coverage targets are empty. Manual sandbox can preview structure only.");
  }

  if (eligibilitySummary.needsOwnerReview > 0) {
    warnings.push("Some local preview profiles need owner review before planning.");
  }

  return {
    localOnly: true,
    readyForManualSandbox: blockers.length === 0,
    readyForAutoScheduling: false,
    readyForFirebase: false,
    planningDays: planningPeriod.days.length,
    demandCells: demandSummary.totalCells,
    coverageTargetsEntered: demandSummary.coverageTargetsEntered,
    eligibilityTotal: eligibilitySummary.total,
    eligibilityNeedsOwnerReview: eligibilitySummary.needsOwnerReview,
    blockers,
    warnings,
  };
}
