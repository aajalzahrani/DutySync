import { canAddLocalPreviewPlacement } from "./localBoardEditorRules";
import type { LocalBoardEditorAction, LocalBoardEditorPlacement, LocalBoardEditorState } from "./localBoardEditorTypes";

function createPlacementId(input: {
  dateIso: string;
  shiftName: string;
  employeeId: string;
}): string {
  return `local-editor-placement-${input.dateIso}-${input.shiftName.toLowerCase()}-${input.employeeId}`;
}

export function localBoardEditorReducer(
  state: LocalBoardEditorState,
  action: LocalBoardEditorAction,
): LocalBoardEditorState {
  if (action.type === "addPreviewPlacement") {
    const rule = canAddLocalPreviewPlacement(state, action);

    if (!rule.allowed) {
      return {
        ...state,
        lastBlockedReason: rule.reason,
      };
    }

    const placement: LocalBoardEditorPlacement = {
      id: createPlacementId(action),
      dateIso: action.dateIso,
      shiftName: action.shiftName,
      employeeId: action.employeeId,
      localOnly: true,
      previewOnly: true,
      assignmentCreationEnabled: false,
      workspaceMutationEnabled: false,
      firebaseWriteEnabled: false,
      publishEnabled: false,
    };

    return {
      ...state,
      placements: [...state.placements, placement],
      lastBlockedReason: null,
      changeCount: state.changeCount + 1,
    };
  }

  if (action.type === "removePreviewPlacement") {
    const nextPlacements = state.placements.filter((placement) => placement.id !== action.placementId);

    if (nextPlacements.length === state.placements.length) {
      return {
        ...state,
        lastBlockedReason: "Preview placement was not found.",
      };
    }

    return {
      ...state,
      placements: nextPlacements,
      lastBlockedReason: null,
      changeCount: state.changeCount + 1,
    };
  }

  if (action.type === "clearPreviewPlacements") {
    if (state.placements.length === 0) {
      return {
        ...state,
        lastBlockedReason: "There are no preview placements to clear.",
      };
    }

    return {
      ...state,
      placements: [],
      lastBlockedReason: null,
      changeCount: state.changeCount + 1,
    };
  }

  return state;
}
