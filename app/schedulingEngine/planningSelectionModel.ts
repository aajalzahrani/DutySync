import { buildCandidateConstraintMatrix } from "./candidateConstraintMatrix";
import { buildSchedulingCandidatePool } from "./candidatePoolModel";
import { buildPlanningPeriod } from "./planningPeriod";
import { buildLocalSchedulingPreferencePreviewData } from "./schedulingPreferenceLocalPreviewData";
import { buildEmptyShiftDemandModel } from "./shiftDemandModel";

export interface PlanningSelectionSnapshot {
  localOnly: true;
  selectedDateIso: string;
  selectedShiftName: string;
  selectedEmployeeId: string;
  selectedEvaluationScore: number;
  selectedEvaluationNeedsOwnerReview: boolean;
  selectedEvaluationHardBlocked: boolean;
  signalCount: number;
}

export function buildLocalPlanningSelectionSnapshot(): PlanningSelectionSnapshot {
  const period = buildPlanningPeriod({
    id: "local-selection-period",
    label: "Local Selection Preview Period",
    startDateIso: "2026-01-01",
    endDateIso: "2026-01-03",
    ramadanSensitiveDates: ["2026-01-02"],
  });

  const demand = buildEmptyShiftDemandModel(period);
  const candidates = buildSchedulingCandidatePool(buildLocalSchedulingPreferencePreviewData());
  const matrix = buildCandidateConstraintMatrix({
    candidates,
    demandCells: demand.cells.slice(0, 6),
  });

  const selected =
    matrix.evaluations.find((item) => !item.hardBlocked) || matrix.evaluations[0];

  return {
    localOnly: true,
    selectedDateIso: selected.dateIso,
    selectedShiftName: selected.shiftName,
    selectedEmployeeId: selected.employeeId,
    selectedEvaluationScore: selected.score,
    selectedEvaluationNeedsOwnerReview: selected.needsOwnerReview,
    selectedEvaluationHardBlocked: selected.hardBlocked,
    signalCount: selected.signals.length,
  };
}
