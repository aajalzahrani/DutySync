import { summarizePublishPreparation } from "../publishPreparationReadiness";
import { buildControlledPublishRuntimeGuard } from "./controlledPublishRuntimeGuard";

export interface ControlledPublishCommandPreview {
  localOnly: true;
  dryRunOnly: true;
  commandName: "controlledPublishCommandPreview";
  executable: false;
  attempted: false;
  published: false;
  blockedBy: "publish_guard_closed";
  canMutateWorkspace: false;
  canWriteFirebase: false;
  canCreateAssignments: false;
  canWriteProductionSchedule: false;
  message: string;
}

export function buildControlledPublishCommandPreview(): ControlledPublishCommandPreview {
  const prep = summarizePublishPreparation();
  const guard = buildControlledPublishRuntimeGuard();

  return {
    localOnly: true,
    dryRunOnly: true,
    commandName: "controlledPublishCommandPreview",
    executable: false,
    attempted: false,
    published: false,
    blockedBy: "publish_guard_closed",
    canMutateWorkspace: false,
    canWriteFirebase: false,
    canCreateAssignments: false,
    canWriteProductionSchedule: false,
    message: `Publish is blocked. Diff items: ${prep.diffItemCount}. ${guard.guardLines.join(" ")}`,
  };
}
