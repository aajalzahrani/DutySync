import type { LocalScheduleBoardShiftName } from "../localScheduleBoard";

export type LocalCandidatePoolSource = "preview_only";
export type LocalCandidatePoolAvailability = "available_preview" | "needs_review_preview";

export interface LocalCandidatePoolEmployee {
  employeeId: string;
  displayName: string;
  source: LocalCandidatePoolSource;
  availability: LocalCandidatePoolAvailability;
  eligibleShiftNames: readonly LocalScheduleBoardShiftName[];
  localOnly: true;
  fromProductionEmployeeRecord: false;
  selectableForRealAssignment: false;
}

export interface LocalCandidatePoolFilter {
  dateIso: string;
  shiftName: LocalScheduleBoardShiftName;
  includeNeedsReview: boolean;
}

export interface LocalCandidatePoolSuggestion {
  id: string;
  employeeId: string;
  displayName: string;
  dateIso: string;
  shiftName: LocalScheduleBoardShiftName;
  scorePreview: number;
  reasonLines: readonly string[];
  localOnly: true;
  suggestionOnly: true;
  canSelectForRealAssignment: false;
  canCreateAssignmentDraft: false;
  canWriteFirebase: false;
  canMutateWorkspace: false;
  canPublish: false;
}
