import type { LocalScheduleBoardShiftName } from "../localScheduleBoard";

export interface LocalBoardEditorPreviewEmployee {
  employeeId: string;
  displayName: string;
  eligibleShiftNames: readonly LocalScheduleBoardShiftName[];
  localOnly: true;
  fromProductionEmployeeRecord: false;
}

export interface LocalBoardEditorPlacement {
  id: string;
  dateIso: string;
  shiftName: LocalScheduleBoardShiftName;
  employeeId: string;
  localOnly: true;
  previewOnly: true;
  assignmentCreationEnabled: false;
  workspaceMutationEnabled: false;
  firebaseWriteEnabled: false;
  publishEnabled: false;
}

export interface LocalBoardEditorState {
  localOnly: true;
  dryRunOnly: true;
  canSelectProductionEmployee: false;
  canCreateAssignment: false;
  canWriteFirebase: false;
  canMutateWorkspace: false;
  canPublish: false;
  previewEmployees: readonly LocalBoardEditorPreviewEmployee[];
  placements: readonly LocalBoardEditorPlacement[];
  lastBlockedReason: string | null;
  changeCount: number;
}

export type LocalBoardEditorAction =
  | {
      type: "addPreviewPlacement";
      dateIso: string;
      shiftName: LocalScheduleBoardShiftName;
      employeeId: string;
    }
  | {
      type: "removePreviewPlacement";
      placementId: string;
    }
  | {
      type: "clearPreviewPlacements";
    };
