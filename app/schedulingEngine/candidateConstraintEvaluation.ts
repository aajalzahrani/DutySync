import type { SchedulingCandidateProfile } from "./candidatePoolModel";
import type { ShiftDemandCell } from "./shiftDemandModel";

export type CandidateConstraintSeverity =
  | "hard_block"
  | "soft_warning"
  | "positive_signal"
  | "neutral";

export interface CandidateConstraintSignal {
  code: string;
  severity: CandidateConstraintSeverity;
  message: string;
  scoreDelta: number;
}

export interface CandidateConstraintEvaluation {
  employeeId: string;
  dateIso: string;
  shiftName: ShiftDemandCell["shiftName"];
  score: number;
  hardBlocked: boolean;
  needsOwnerReview: boolean;
  signals: CandidateConstraintSignal[];
}

function addSignal(
  signals: CandidateConstraintSignal[],
  code: string,
  severity: CandidateConstraintSeverity,
  message: string,
  scoreDelta: number,
): void {
  signals.push({ code, severity, message, scoreDelta });
}

export function evaluateCandidateForDemandCell(input: {
  candidate: SchedulingCandidateProfile;
  demandCell: ShiftDemandCell;
}): CandidateConstraintEvaluation {
  const { candidate, demandCell } = input;
  const signals: CandidateConstraintSignal[] = [];

  if (candidate.status === "blocked") {
    addSignal(signals, "candidate_blocked", "hard_block", "Candidate profile is blocked.", -100);
  }

  if (candidate.status === "needs_owner_review") {
    addSignal(signals, "owner_review", "soft_warning", "Candidate requires owner review.", -10);
  }

  if (candidate.requiresRamadanReview) {
    addSignal(signals, "ramadan_review", "soft_warning", "Ramadan-sensitive candidate requires review.", -8);
  }

  if (candidate.avoidedShifts.includes(demandCell.shiftName)) {
    addSignal(signals, "avoided_shift", "soft_warning", `Candidate avoids ${demandCell.shiftName}.`, -12);
  }

  if (candidate.preferredShifts.includes(demandCell.shiftName)) {
    addSignal(signals, "preferred_shift", "positive_signal", `Candidate prefers ${demandCell.shiftName}.`, 10);
  }

  if (candidate.requiredShifts.includes(demandCell.shiftName)) {
    addSignal(signals, "required_shift", "positive_signal", `Candidate has required preference for ${demandCell.shiftName}.`, 15);
  }

  if (demandCell.requiredStaff <= 0) {
    addSignal(signals, "target_missing", "neutral", "Coverage target has not been entered.", 0);
  }

  if (demandCell.shiftName === "Admin" && candidate.avoidedShifts.includes("Admin")) {
    addSignal(signals, "admin_avoided", "hard_block", "Candidate avoids Admin shift.", -100);
  }

  if (!signals.length) {
    addSignal(signals, "neutral", "neutral", "No local-only constraint signal.", 0);
  }

  const score = signals.reduce((sum, signal) => sum + signal.scoreDelta, 50);
  const hardBlocked = signals.some((signal) => signal.severity === "hard_block");
  const needsOwnerReview = hardBlocked || signals.some((signal) => signal.severity === "soft_warning");

  return {
    employeeId: candidate.employeeId,
    dateIso: demandCell.dateIso,
    shiftName: demandCell.shiftName,
    score,
    hardBlocked,
    needsOwnerReview,
    signals,
  };
}
