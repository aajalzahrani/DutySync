import { buildManualPlacementMergedBoard } from "./manualPlacementSandboxBoardMerge";
import { createManualPlacementSandboxPreview } from "./manualPlacementSandboxModel";
import { validateManualPlacementSandbox } from "./manualPlacementSandboxValidation";

export interface ManualPlacementSandboxSummary {
  localOnly: true;
  dryRunOnly: true;
  employeePreviewCount: number;
  placementPreviewCount: number;
  mergedCellCount: number;
  totalGapAfterPreviewPlacements: number;
  validForLocalPreview: boolean;
  validForAssignments: false;
  validForPersistence: false;
  validForPublish: false;
  summaryLines: readonly string[];
  validationLines: readonly string[];
}

export function summarizeManualPlacementSandbox(): ManualPlacementSandboxSummary {
  const sandbox = createManualPlacementSandboxPreview();
  const merged = buildManualPlacementMergedBoard();
  const validation = validateManualPlacementSandbox(sandbox);

  const totalGapAfterPreviewPlacements = merged.cells.reduce(
    (sum, cell) => sum + cell.previewGapAfterPlacement,
    0,
  );

  return {
    localOnly: true,
    dryRunOnly: true,
    employeePreviewCount: sandbox.employees.length,
    placementPreviewCount: sandbox.placements.length,
    mergedCellCount: merged.cells.length,
    totalGapAfterPreviewPlacements,
    validForLocalPreview: validation.validForLocalPreview,
    validForAssignments: false,
    validForPersistence: false,
    validForPublish: false,
    summaryLines: [
      `Preview employees: ${sandbox.employees.length}`,
      `Preview placements: ${sandbox.placements.length}`,
      `Merged board cells: ${merged.cells.length}`,
      `Gap after preview placements: ${totalGapAfterPreviewPlacements}`,
      "Preview placements cannot create assignments or mutate workspace.",
    ],
    validationLines: validation.issues.map((issue) => `${issue.severity.toUpperCase()}: ${issue.message}`),
  };
}
