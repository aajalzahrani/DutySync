import type { CoverageTargetDraft, CoverageTargetDraftCell } from "./coverageTargetDraftModel";
import { getCoverageTargetPreset, type CoverageTargetPresetId } from "./coverageTargetPresetModel";
import { reduceCoverageTargetDraft } from "./coverageTargetDraftReducer";

export interface CoverageTargetPresetApplicationResult {
  localOnly: true;
  presetId: CoverageTargetPresetId;
  changed: boolean;
  draft: CoverageTargetDraft;
  appliedCells: number;
  firebasePersistenceEnabled: false;
  assignmentCreationEnabled: false;
}

function applyPresetValueToCell(
  draft: CoverageTargetDraft,
  cell: CoverageTargetDraftCell,
  requiredStaff: number,
  optionalStaff: number,
): CoverageTargetDraft {
  const withRequired = reduceCoverageTargetDraft(draft, {
    type: "set_required_staff",
    dateIso: cell.dateIso,
    shiftName: cell.shiftName,
    value: requiredStaff,
  });

  return reduceCoverageTargetDraft(withRequired, {
    type: "set_optional_staff",
    dateIso: cell.dateIso,
    shiftName: cell.shiftName,
    value: optionalStaff,
  });
}

export function applyCoverageTargetPresetToDraft(
  draft: CoverageTargetDraft,
  presetId: CoverageTargetPresetId,
): CoverageTargetPresetApplicationResult {
  const preset = getCoverageTargetPreset(presetId);

  let nextDraft = draft;
  let appliedCells = 0;

  draft.cells.forEach((cell) => {
    const presetValue = preset.values.find((value) => value.shiftName === cell.shiftName);
    if (!presetValue) return;

    const beforeChangeCount = nextDraft.changeCount;
    nextDraft = applyPresetValueToCell(
      nextDraft,
      cell,
      presetValue.requiredStaff,
      presetValue.optionalStaff,
    );

    if (nextDraft.changeCount !== beforeChangeCount) {
      appliedCells += 1;
    }
  });

  return {
    localOnly: true,
    presetId,
    changed: nextDraft !== draft,
    draft: nextDraft,
    appliedCells,
    firebasePersistenceEnabled: false,
    assignmentCreationEnabled: false,
  };
}
