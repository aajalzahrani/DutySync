import { createLocalScheduleBoardPreview } from "../localScheduleBoard";
import type { PublishDiffPreviewItem } from "./publishPreparationTypes";

export interface PublishDiffPreview {
  localOnly: true;
  dryRunOnly: true;
  diffPreviewOnly: true;
  comparesProductionSchedule: false;
  workspaceMutationEnabled: false;
  publishExecutionEnabled: false;
  items: readonly PublishDiffPreviewItem[];
  summaryLines: readonly string[];
}

export function buildPublishDiffPreview(): PublishDiffPreview {
  const board = createLocalScheduleBoardPreview();

  const items: PublishDiffPreviewItem[] = board.cells.slice(0, 8).map((cell) => ({
    id: `diff-preview-${cell.id}`,
    dateIso: cell.dateIso,
    shiftName: cell.shiftName,
    changeType: cell.requiredStaff > 0 ? "add_preview" : "unchanged_preview",
    localOnly: true,
    fromProductionSchedule: false,
    mutatesWorkspace: false,
  }));

  return {
    localOnly: true,
    dryRunOnly: true,
    diffPreviewOnly: true,
    comparesProductionSchedule: false,
    workspaceMutationEnabled: false,
    publishExecutionEnabled: false,
    items,
    summaryLines: [
      `Diff preview items: ${items.length}`,
      "Diff is based on local preview board only.",
      "No production schedule is read.",
      "No workspace mutation is enabled.",
      "No publish execution exists.",
    ],
  };
}
