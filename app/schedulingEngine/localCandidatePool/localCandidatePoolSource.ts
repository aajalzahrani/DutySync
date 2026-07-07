import { createInitialLocalBoardEditorState } from "../localBoardEditor";
import type { LocalCandidatePoolEmployee } from "./localCandidatePoolTypes";

export function buildLocalCandidatePool(): readonly LocalCandidatePoolEmployee[] {
  const editorState = createInitialLocalBoardEditorState();

  return editorState.previewEmployees.map((employee, index): LocalCandidatePoolEmployee => ({
    employeeId: employee.employeeId,
    displayName: employee.displayName,
    source: "preview_only",
    availability: index === 1 ? "needs_review_preview" : "available_preview",
    eligibleShiftNames: employee.eligibleShiftNames,
    localOnly: true,
    fromProductionEmployeeRecord: false,
    selectableForRealAssignment: false,
  }));
}
