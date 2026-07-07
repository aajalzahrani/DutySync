import { buildCoverageTargetEntryLocalOnlyContract } from "./coverageTargetEntryLocalOnlyContract";
import {
  buildSampleCoverageTargetEntryReviewSummary,
} from "./coverageTargetEntryReviewSummary";
import { evaluateCoverageTargetEntryReadiness } from "./coverageTargetEntryReadiness";

export interface CoverageTargetEntryPanelModel {
  title: string;
  subtitle: string;
  localOnly: true;
  readyForLocalEditing: boolean;
  readyForOwnerReviewAction: false;
  readyForManualPlanning: false;
  readyForFirebaseWrite: false;
  readyForAssignments: false;
  status: string;
  totalCells: number;
  editedCells: number;
  requiredStaffTotal: number;
  optionalStaffTotal: number;
  contractSafe: boolean;
  reviewLines: readonly string[];
  warningLines: readonly string[];
  blockerLines: readonly string[];
  contractLines: readonly string[];
}

export function buildCoverageTargetEntryPanelModel(): CoverageTargetEntryPanelModel {
  const summary = buildSampleCoverageTargetEntryReviewSummary();
  const readiness = evaluateCoverageTargetEntryReadiness(summary);
  const contract = buildCoverageTargetEntryLocalOnlyContract();

  return {
    title: "Coverage Entry Review Summary",
    subtitle: "Summarizes local target input readiness without approving, saving, assigning, or publishing.",
    localOnly: true,
    readyForLocalEditing: readiness.readyForLocalEditing,
    readyForOwnerReviewAction: false,
    readyForManualPlanning: false,
    readyForFirebaseWrite: false,
    readyForAssignments: false,
    status: summary.status,
    totalCells: summary.totalCells,
    editedCells: summary.editedCells,
    requiredStaffTotal: summary.requiredStaffTotal,
    optionalStaffTotal: summary.optionalStaffTotal,
    contractSafe: contract.contractSafe,
    reviewLines: summary.reviewLines,
    warningLines: readiness.warnings,
    blockerLines: readiness.blockers,
    contractLines: contract.contractLines,
  };
}
